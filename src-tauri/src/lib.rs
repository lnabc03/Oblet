mod commands;
mod settings;
mod state;
mod storage;

#[cfg(desktop)]
use notify::EventKind;
use state::AppState;
#[cfg(desktop)]
use state::{fnv1a, window_label_for};
#[cfg(desktop)]
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};
#[cfg(desktop)]
use tauri::{Emitter, WebviewUrl, WebviewWindowBuilder};

// release 才注册单实例插件；debug 下匿名引用避免新版 Cargo 误报未使用依赖。
#[cfg(all(debug_assertions, desktop))]
use tauri_plugin_single_instance as _;

/// 内嵌 .md 文件关联图标（打进 exe，首次启动释放到同级目录供 register-md.bat 使用）
#[cfg(windows)]
const MD_ICON_BYTES: &[u8] = include_bytes!("../icons/md.ico");

/// 首次启动时将内嵌的 md.ico 释放到 exe 同级目录
#[cfg(windows)]
fn ensure_md_icon() {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let Some(dir) = exe.parent() else { return };
    let dest = dir.join("md.ico");
    if !dest.exists() {
        let _ = std::fs::write(&dest, MD_ICON_BYTES);
    }
}

/// 通过设置模块读取 allow_multi_window，避免 AppImage 下出现第二份路径规则。
#[cfg(desktop)]
fn read_allow_multi_window(app: &AppHandle) -> bool {
    settings::get_settings(app.clone())
        .map(|s| s.editor.allow_multi_window.unwrap_or(false))
        .unwrap_or(false)
}

/// Finder 的 Open With 通过 macOS RunEvent::Opened 到达，可能早于 WebView 监听器。
/// 先缓存，前端完成事件接线后一次性取走，避免冷启动丢文件。
#[derive(Default)]
struct OpenedFiles(Mutex<OpenedFilesState>);

#[derive(Default)]
struct OpenedFilesState {
    pending: Vec<String>,
    frontend_ready: bool,
}

#[tauri::command]
fn take_opened_files(app: AppHandle) -> Vec<String> {
    let state = app.state::<OpenedFiles>();
    let mut opened = state.0.lock().unwrap();
    opened.frontend_ready = true;
    std::mem::take(&mut opened.pending)
}

/// 前端可用后让 Rust 按单/多窗口设置路由 Finder 热启动文件。
#[tauri::command]
fn open_file(app: AppHandle, path: String) {
    #[cfg(desktop)]
    open_or_focus(&app, &path);
    #[cfg(mobile)]
    let _ = (app, path);
}

#[cfg(desktop)]
fn build_window(app: &AppHandle, label: &str, title: &str) -> tauri::Result<tauri::WebviewWindow> {
    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
        .title(title)
        .inner_size(960.0, 720.0)
        .transparent(!cfg!(target_os = "linux"));
    #[cfg(target_os = "macos")]
    let builder = builder.theme(Some(tauri::Theme::Dark));
    // macOS 首窗必须立即可见，否则应用激活期间可能停留在无窗口状态。
    #[cfg(target_os = "macos")]
    let builder = builder.visible(true);
    // Windows 保留首帧揭窗策略，避免透明 WebView2 启动白屏。
    #[cfg(not(target_os = "macos"))]
    let builder = builder.visible(false);

    let window = builder.build()?;
    let _ = state::FIRST_WINDOW_BUILT_MS.set(state::epoch_ms());
    #[cfg(not(target_os = "macos"))]
    {
        let fallback = window.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(3));
            if !fallback.is_visible().unwrap_or(true) {
                let _ = fallback.show();
            }
        });
    }
    Ok(window)
}

/// 激活已有窗口；若所有窗口都已关闭，则创建新的起始页窗口。
#[cfg(desktop)]
#[cfg_attr(debug_assertions, allow(dead_code))]
fn focus_or_create_empty(app: &AppHandle) {
    let windows = app.webview_windows();
    let target = windows
        .iter()
        .find(|(_, window)| window.is_focused().unwrap_or(false))
        .or_else(|| {
            windows
                .iter()
                .find(|(_, window)| window.is_visible().unwrap_or(false))
        })
        .or_else(|| windows.iter().next());
    if let Some((_label, window)) = target {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        return;
    }
    if let Err(error) = build_window(app, "main", "Oblet") {
        eprintln!("创建窗口失败: {error}");
    }
}

/// 打开文件对应窗口；已打开则聚焦。
/// 批次 7.3：allow_multi_window=false（默认）时追加到前台窗口的 tab 列表
/// 桌面专属：移动端单 Activity 单窗口，文件入口走 Intent → 前端 add-tab 链路
#[cfg(desktop)]
fn open_or_focus(app: &AppHandle, path: &str) {
    let label = window_label_for(path);
    // label 命中 ≠ 文件仍开着：Esc 退起始页后窗口保留建窗时的 label 但登记已清，
    // 只聚焦会停在起始页。登记仍在 → 聚焦去重；登记已清 → 通知该窗口重开
    if app.state::<AppState>().label_for_path(path).is_some() {
        if let Some(win) = app.get_webview_window(&label) {
            let _ = win.unminimize();
            let _ = win.set_focus();
            return;
        }

        // 拖入换过文件的窗口 label 与路径哈希不再对应，按登记路径再查一次
        if let Some(existing) = app.state::<AppState>().label_for_path(path) {
            if let Some(win) = app.get_webview_window(&existing) {
                let _ = win.unminimize();
                let _ = win.set_focus();
                return;
            }
        }
    } else if let Some(win) = app.get_webview_window(&label) {
        // 窗口是当初为这个文件建的（label 哈希相同）但已退起始页/换了内容：
        // 聚焦并让它重新打开（定向 emit，多窗口模式下不能广播到所有窗口）
        let _ = win.unminimize();
        let _ = win.set_focus();
        let _ = win.emit("add-tab", serde_json::json!({ "path": path }));
        return;
    }

    // 多窗口=关（默认）→ 加到前台窗口的 tab 列表中
    if !read_allow_multi_window(app) {
        // 找前台窗口：优先聚焦窗口，其次第一个有登记的窗口
        let target = app
            .webview_windows()
            .into_iter()
            .find(|(_, w)| w.is_focused().unwrap_or(false))
            .or_else(|| {
                app.webview_windows()
                    .into_iter()
                    .find(|(_, w)| w.is_visible().unwrap_or(false))
            });
        if let Some((_label, win)) = target {
            let _ = win.unminimize();
            let _ = win.set_focus();
            // 通知前台窗口追加 tab
            let payload = serde_json::json!({ "path": path });
            let _ = win.emit("add-tab", payload);
            return;
        }
    }

    let title = std::path::Path::new(path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Oblet")
        .to_string();

    match build_window(app, &label, &format!("Oblet - {title}")) {
        Ok(_) => {
            app.state::<AppState>().register(&label, path);
            settings::note_recent_file(app, path);
        }
        Err(e) => eprintln!("创建窗口失败: {e}"),
    }
}

/// 从命令行参数中提取第一个 .md 文件路径（相对路径基于 cwd 解析）
#[cfg(desktop)]
fn md_arg_from(argv: &[String], cwd: &str) -> Option<String> {
    argv.iter().skip(1).find_map(|arg| {
        if !is_markdown_arg(arg) {
            return None;
        }
        let p = PathBuf::from(arg);
        let abs = if p.is_absolute() {
            p
        } else {
            PathBuf::from(cwd).join(p)
        };
        Some(abs.to_string_lossy().to_string())
    })
}

#[cfg(desktop)]
fn is_markdown_arg(arg: &str) -> bool {
    let lower = arg.to_lowercase();
    [".md", ".markdown", ".mdown", ".mkd"]
        .iter()
        .any(|ext| lower.ends_with(ext))
}

/// 从命令行参数提取 --new 后的目标目录（右键「新建 Markdown 文档」经 %V 传入）
#[cfg(desktop)]
fn new_dir_arg_from(argv: &[String]) -> Option<String> {
    let mut args = argv.iter().skip(1);
    while let Some(arg) = args.next() {
        if arg == "--new" {
            return args.next().map(|d| d.trim_matches('"').to_string());
        }
        if let Some(rest) = arg.strip_prefix("--new=") {
            return Some(rest.trim_matches('"').to_string());
        }
    }
    None
}

/// 桌面端 setup：文件监听 + argv 入口 + 手工建窗（初始隐藏 + 3s 兜底揭窗）
#[cfg(desktop)]
fn desktop_setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    // 文件监听器：外部变更（如 Obsidian 保存）→ 通知对应窗口重载
    let handle = app.handle().clone();
    match notify::recommended_watcher(move |res: Result<notify::Event, notify::Error>| {
        let Ok(event) = res else { return };
        if !matches!(
            event.kind,
            EventKind::Modify(_) | EventKind::Create(_) | EventKind::Remove(_)
        ) {
            return;
        }
        // 编辑器保存常伴随一串事件，稍作去抖再读盘
        std::thread::sleep(std::time::Duration::from_millis(100));

        let norm = |p: &Path| state::canonical_key(&p.to_string_lossy());
        let state = handle.state::<AppState>();
        let watched: Vec<(String, Vec<PathBuf>)> = state
            .watched
            .lock()
            .unwrap()
            .iter()
            .map(|(k, dirs)| (k.clone(), dirs.iter().cloned().collect()))
            .collect();

        for (label, dirs) in watched {
            // 事件路径是否命中该窗口监听的任一目录
            if !event
                .paths
                .iter()
                .any(|ep| dirs.iter().any(|d| ep.starts_with(d)))
            {
                continue;
            }
            // 检查事件中涉及的 .md 文件是否在该窗口的 tab 列表中
            let windows = state.windows.lock().unwrap();
            let tab_paths: Vec<String> = windows
                .get(&label)
                .map(|(tabs, _)| tabs.clone())
                .unwrap_or_default();
            drop(windows);
            // 找到受影响的 tab 文件（事件路径与该 tab 路径匹配）
            let affected: Vec<&String> = tab_paths
                .iter()
                .filter(|tp| {
                    let norm_tp = norm(&PathBuf::from(tp));
                    event.paths.iter().any(|ep| norm(ep) == norm_tp)
                })
                .collect();
            if affected.is_empty() {
                continue;
            }
            // 检查哈希过滤：所有受影响的文件哈希都与记录一致则跳过
            let all_stale = affected.iter().all(|tp| {
                if let Ok(bytes) = std::fs::read(tp) {
                    state.is_stale_hash(tp, fnv1a(&bytes))
                } else {
                    false // 读不到 = 真被删，放行
                }
            });
            if all_stale {
                continue;
            }
            if let Some(win) = handle.get_webview_window(&label) {
                let _ = win.emit(&format!("file-changed:{label}"), ());
            }
        }
    }) {
        Ok(w) => {
            *app.state::<AppState>().watcher.lock().unwrap() = Some(w);
        }
        Err(e) => eprintln!("创建文件监听器失败: {e}"),
    }

    let argv: Vec<String> = std::env::args().collect();
    let cwd = std::env::current_dir()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();

    if let Some(path) = md_arg_from(&argv, &cwd) {
        open_or_focus(app.handle(), &path);
    } else {
        // 右键「新建 Markdown 文档」首实例：记录目标目录，前端 boot 后读取弹命名框
        if let Some(dir) = new_dir_arg_from(&argv) {
            *app.state::<AppState>().pending_new_dir.lock().unwrap() = Some(dir);
        }
        build_window(app.handle(), "main", "Oblet")?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // 启动打点：尽量早地记 exe 入口时刻（epoch ms），供前端折算 WebView2 冷启动耗时
    let _ = state::PROCESS_START_MS.set(state::epoch_ms());
    let builder = tauri::Builder::default();
    // 单实例仅 release 注册：锁按 AppID 不分 debug/release，常驻的 dev 实例持锁时，
    // zip 版 release 启动会被劫持转发到陈旧 dev 窗口——用户看到的永远是旧前端快照
    //（七轮"修复未生效"悬案的根因）。dev 不持锁，release 启动即正常自建窗口。
    // 桌面专属插件：移动端单 Activity 天然单实例，不注册（crate 也不参与移动端编译）
    #[cfg(all(not(debug_assertions), desktop))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
        // 第二实例启动：唤醒已有窗口或新开窗口
        if let Some(path) = md_arg_from(&argv, &cwd) {
            open_or_focus(app, &path);
            return;
        }
        if let Some(dir) = new_dir_arg_from(&argv) {
            // 右键「新建 Markdown 文档」：通知前台窗口弹命名框（定向 emit 避免多窗口重复弹）
            let target = app
                .webview_windows()
                .into_iter()
                .find(|(_, w)| w.is_focused().unwrap_or(false))
                .or_else(|| {
                    app.webview_windows()
                        .into_iter()
                        .find(|(_, w)| w.is_visible().unwrap_or(false))
                });
            if let Some((_label, win)) = target {
                let _ = win.unminimize();
                let _ = win.set_focus();
                let _ = win.emit("new-note-at", dir);
            }
            return;
        }
        focus_or_create_empty(app);
    }));
    builder
        .plugin(tauri_plugin_opener::init())
        // 桌面「打开文件」欢迎页按钮的原生文件对话框（与移动端 SAF 入口对齐）
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .manage(OpenedFiles::default())
        .invoke_handler(tauri::generate_handler![
            commands::get_window_file,
            commands::get_boot_marks,
            commands::print_window,
            commands::set_window_file,
            commands::read_file,
            commands::write_file,
            commands::watch_file,
            commands::set_window_effect,
            commands::resolve_image_path,
            commands::images::save_image_asset,
            commands::images::probe_image_path,
            commands::images::localize_image_assets,
            commands::images::import_image_asset,
            commands::export_to_vault,
            commands::create_note,
            commands::rename_file,
            commands::get_desktop_dir,
            commands::take_pending_new_dir,
            commands::clear_window_file,
            commands::open_url,
            commands::add_tab,
            commands::remove_tab,
            commands::switch_tab,
            settings::get_settings,
            settings::save_settings,
            take_opened_files,
            open_file,
        ])
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                window
                    .app_handle()
                    .state::<AppState>()
                    .unregister(window.label());
            }
        })
        .setup(|app| {
            // 首次启动释放内嵌的 .md 文件关联图标
            #[cfg(windows)]
            ensure_md_icon();

            // 桌面：文件监听 + argv 入口 + 手工建窗；移动端窗口由 Activity 按
            // tauri.android.conf.json 自动创建，argv 文件入口由 Intent 取代（Kotlin 桥接）
            #[cfg(desktop)]
            return desktop_setup(app);
            #[cfg(mobile)]
            {
                let _ = app;
                Ok(())
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            match event {
                tauri::RunEvent::Opened { urls } => {
                    let paths: Vec<String> = urls
                        .iter()
                        .filter_map(|url| url.to_file_path().ok())
                        .filter(|path| path.to_str().is_some_and(is_markdown_arg))
                        .map(|path| path.to_string_lossy().into_owned())
                        .collect();
                    if !paths.is_empty() {
                        let frontend_ready = {
                            let state = app.state::<OpenedFiles>();
                            let mut opened = state.0.lock().unwrap();
                            opened.pending.extend(paths);
                            opened.frontend_ready
                        };
                        // 冷启动时只入队：在 applicationDidFinishLaunching 内直接向
                        // 尚未加载的 WebView 广播会重入 AppKit。首窗会主动取走队列。
                        if frontend_ready {
                            if app.webview_windows().is_empty() {
                                focus_or_create_empty(app);
                            }
                            let _ = app.emit("opened", ());
                        }
                    }
                }
                tauri::RunEvent::Reopen {
                    has_visible_windows,
                    ..
                } => {
                    if !has_visible_windows {
                        focus_or_create_empty(app);
                    }
                }
                _ => {}
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}

#[cfg(all(test, desktop))]
mod tests {
    use super::{is_markdown_arg, md_arg_from};

    #[test]
    fn markdown_argument_resolves_relative_to_launch_directory() {
        let args = vec!["oblet".to_string(), "中文 目录/note.md".to_string()];
        assert_eq!(
            md_arg_from(&args, "/tmp/launch"),
            Some("/tmp/launch/中文 目录/note.md".to_string())
        );
    }

    #[test]
    fn markdown_argument_ignores_non_markdown_values() {
        let args = vec!["oblet".to_string(), "note.txt".to_string()];
        assert_eq!(md_arg_from(&args, "/tmp/launch"), None);
    }

    #[test]
    fn markdown_argument_accepts_case_insensitive_extension() {
        let args = vec!["oblet".to_string(), "/tmp/NOTE.MD".to_string()];
        assert_eq!(
            md_arg_from(&args, "/tmp/launch"),
            Some("/tmp/NOTE.MD".to_string())
        );
    }

    #[test]
    fn markdown_args_match_file_dialog_extensions() {
        for arg in [
            "note.md",
            "NOTE.MD",
            "note.markdown",
            "note.mdown",
            "note.mkd",
        ] {
            assert!(is_markdown_arg(arg), "should accept {arg}");
        }
        for arg in ["note.txt", "md", "note.md.png", "--new"] {
            assert!(!is_markdown_arg(arg), "should reject {arg}");
        }
    }
}

use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use crate::state::{canonical_key, fnv1a, AppState};
use crate::storage::atomic_write_file;
use notify::{RecursiveMode, Watcher};
use tauri::State;

#[cfg(target_os = "macos")]
use window_vibrancy::{
    apply_vibrancy, clear_vibrancy, NSVisualEffectMaterial, NSVisualEffectState,
};

#[derive(Debug, Serialize)]
pub struct FilePayload {
    /// 文件内容（非 UTF-8 时为 lossy 转换结果）
    pub content: String,
    /// 原文件换行符："LF" | "CRLF"
    pub newline: String,
    /// 是否只读（非 UTF-8 编码时 v1 只读）
    pub readonly: bool,
    /// 只读原因（展示给用户）
    pub readonly_reason: Option<String>,
}

#[cfg(windows)]
const DEFAULT_NEWLINE: &str = "CRLF";
#[cfg(not(windows))]
const DEFAULT_NEWLINE: &str = "LF";

/// 启动打点（性能专题 baseline）：exe 入口与首窗建成时刻（epoch ms）
#[derive(Serialize)]
pub struct BootMarks {
    pub process_start: u64,
    pub first_window_built: u64,
}

#[tauri::command]
pub fn get_boot_marks() -> BootMarks {
    BootMarks {
        process_start: *crate::state::PROCESS_START_MS.get().unwrap_or(&0),
        first_window_built: *crate::state::FIRST_WINDOW_BUILT_MS.get().unwrap_or(&0),
    }
}

/// 打开当前 WebView 的系统打印面板。
///
/// macOS 的 WKWebView 在页面脚本中调用 `window.print()` 可能静默无响应；wry 为
/// macOS 提供了原生打印入口。其他桌面平台继续在 WebView 内执行原有调用。
#[tauri::command]
pub fn print_window(window: tauri::WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        return window.print().map_err(|error| error.to_string());
    }

    #[cfg(not(target_os = "macos"))]
    {
        window
            .eval("window.print()")
            .map_err(|error| error.to_string())
    }
}

/// 取回并清空首实例启动时的 --new 目标目录（右键「新建 Markdown 文档」）
#[tauri::command]
pub fn take_pending_new_dir(state: State<AppState>) -> Option<String> {
    state.pending_new_dir.lock().unwrap().take()
}

/// 窗口 tab 信息（批次 7.3 多文档单窗口）
#[derive(Serialize, Clone)]
pub struct TabsPayload {
    /// 活跃 tab 的文件路径
    pub path: String,
    /// 所有 tab 路径（有序）
    pub tabs: Vec<String>,
    /// 当前活跃索引
    pub active_index: usize,
}

/// 当前窗口的 tab 信息（活跃路径 + 全部 tab 列表 + 索引）
#[tauri::command]
pub fn get_window_file(state: State<AppState>, window: tauri::Window) -> Option<TabsPayload> {
    state
        .get_tabs(window.label())
        .map(|(tabs, idx)| TabsPayload {
            path: tabs.get(idx).cloned().unwrap_or_default(),
            tabs,
            active_index: idx,
        })
}

/// 追加 tab 到当前窗口并切换到该 tab（批次 7.3）；若路径已在列表中则仅切换。
/// 返回更新后的 TabsPayload
#[tauri::command]
pub fn add_tab(
    app: tauri::AppHandle,
    state: State<AppState>,
    window: tauri::Window,
    path: String,
) -> Result<TabsPayload, String> {
    // 打开前校验：文件已被外部删除/移动时直接拒绝（约定错误码 NOT_FOUND），
    // 不登记窗口状态——登记了前端 reload 后会进错误页且没有 Esc 回退链路
    if !Path::new(&path).is_file() {
        return Err("NOT_FOUND".to_string());
    }
    let label = window.label().to_string();
    let idx = state.add_tab(&label, &path);
    let (tabs, _) = state.get_tabs(&label).ok_or("窗口未登记")?;
    let title = Path::new(&tabs[idx])
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Oblet");
    // 移动端无窗口标题概念，set_title 可能不受支持——失败不阻断主流程
    let _ = window.set_title(&format!("Oblet - {title}"));
    // 最近打开历史（应用菜单入口用）
    crate::settings::note_recent_file(&app, &tabs[idx]);
    Ok(TabsPayload {
        path: tabs[idx].clone(),
        tabs,
        active_index: idx,
    })
}

/// 关闭指定索引的 tab（批次 7.3）。若窗口无剩余 tab 则返回 None（前端退起始页）
#[tauri::command]
pub fn remove_tab(
    state: State<AppState>,
    window: tauri::Window,
    index: usize,
) -> Result<Option<TabsPayload>, String> {
    let label = window.label().to_string();
    let result = state.remove_tab(&label, index);
    let Some((tabs, idx)) = result else {
        return Ok(None);
    };
    let title = Path::new(&tabs[idx])
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Oblet");
    // 移动端无窗口标题概念，set_title 可能不受支持——失败不阻断主流程
    let _ = window.set_title(&format!("Oblet - {title}"));
    Ok(Some(TabsPayload {
        path: tabs[idx].clone(),
        tabs,
        active_index: idx,
    }))
}

/// 设置窗口的活跃 tab 索引（前端切 tab 后通知 Rust 换绑标题与监听）
#[tauri::command]
pub fn switch_tab(
    state: State<AppState>,
    window: tauri::Window,
    index: usize,
) -> Result<(), String> {
    let label = window.label().to_string();
    state.set_active(&label, index);
    if let Some(path) = state.path_for(&label) {
        let title = Path::new(&path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Oblet");
        // 移动端无窗口标题概念，失败不阻断主流程
        let _ = window.set_title(&format!("Oblet - {title}"));
    }
    Ok(())
}

/// 拖入 .md 换文件：更新窗口登记路径并同步标题（label 不可变，仍用旧 label）
/// 批次 7.3 起语义变为追加 tab 并切换（不再替换整个窗口内容）
#[tauri::command]
pub fn set_window_file(
    app: tauri::AppHandle,
    state: State<AppState>,
    window: tauri::Window,
    path: String,
) -> Result<TabsPayload, String> {
    add_tab(app, state, window, path)
}

#[tauri::command]
pub fn read_file(state: State<AppState>, path: String) -> Result<FilePayload, String> {
    let (payload, bytes) = read_file_payload(Path::new(&path))?;
    state.note_hash(&path, fnv1a(&bytes));
    Ok(payload)
}

fn read_file_payload(path: &Path) -> Result<(FilePayload, Vec<u8>), String> {
    let bytes = fs::read(path).map_err(|e| format!("读取文件失败: {e}"))?;
    let filesystem_readonly = fs::metadata(path)
        .map(|metadata| metadata.permissions().readonly())
        .unwrap_or(false);
    let payload = decode_file_payload(&bytes, filesystem_readonly);
    Ok((payload, bytes))
}

fn decode_file_payload(source: &[u8], filesystem_readonly: bool) -> FilePayload {
    // 剥离 UTF-8 BOM
    let bytes = if source.starts_with(&[0xEF, 0xBB, 0xBF]) {
        &source[3..]
    } else {
        source
    };

    // 换行符探测：以第一个出现的换行为准
    let newline = detect_newline(bytes);

    match String::from_utf8(bytes.to_vec()) {
        Ok(content) => FilePayload {
            content,
            newline,
            readonly: filesystem_readonly,
            readonly_reason: filesystem_readonly
                .then(|| "该文件权限为只读，已只读打开".to_string()),
        },
        Err(_) => FilePayload {
            content: String::from_utf8_lossy(bytes).into_owned(),
            newline,
            readonly: true,
            readonly_reason: Some(
                "该文件不是 UTF-8 编码（可能是 GBK），v1 暂不支持编辑，已只读打开".to_string(),
            ),
        },
    }
}

fn detect_newline(bytes: &[u8]) -> String {
    for (i, &b) in bytes.iter().enumerate() {
        if b == b'\n' {
            if i > 0 && bytes[i - 1] == b'\r' {
                return "CRLF".to_string();
            }
            return "LF".to_string();
        }
    }
    DEFAULT_NEWLINE.to_string()
}

/// 落盘前把内部 LF 还原为目标文件换行符；纯函数，便于单测。
fn apply_newline(content: &str, newline: &str) -> String {
    let normalized = content.replace("\r\n", "\n");
    if newline == "CRLF" {
        normalized.replace('\n', "\r\n")
    } else {
        normalized
    }
}

fn ensure_writable_source(path: &Path) -> Result<(), String> {
    if !path.exists() {
        return Ok(());
    }
    let metadata = fs::metadata(path).map_err(|e| format!("读取文件属性失败: {e}"))?;
    if metadata.permissions().readonly() {
        return Err("文件权限为只读，未写入".to_string());
    }
    let bytes = fs::read(path).map_err(|e| format!("读取文件失败: {e}"))?;
    let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(&bytes);
    if std::str::from_utf8(bytes).is_err() {
        return Err("文件不是 UTF-8 编码，未写入".to_string());
    }
    Ok(())
}

/// 原子写入：临时文件 + rename；换行符跟随原文件
#[tauri::command]
pub fn write_file(
    state: State<AppState>,
    path: String,
    content: String,
    newline: String,
) -> Result<(), String> {
    let p = Path::new(&path);
    ensure_writable_source(p)?;

    let output = apply_newline(&content, &newline);

    atomic_write_file(p, output.as_bytes())?;
    // 记录落盘内容哈希：文件监听器据此过滤自身写入事件
    state.note_hash(&path, fnv1a(output.as_bytes()));
    Ok(())
}

/// 监听窗口当前所有 tab 文件所在目录的外部变更（按文件名过滤，
/// 以兼容 Obsidian 等编辑器 rename 式原子保存）。
/// 同一目录被多个 tab 共享时只 watch 一次（引用计数由 HashSet 去重）。
#[tauri::command]
pub fn watch_file(
    state: State<AppState>,
    window: tauri::Window,
    path: String,
) -> Result<(), String> {
    let label = window.label().to_string();

    // 收集窗口所有 tab 涉及的目录集合
    let tabs = state
        .get_tabs(&label)
        .map(|(tabs, _)| tabs)
        .unwrap_or_else(|| vec![path.clone()]);
    let dirs: HashSet<PathBuf> = tabs
        .iter()
        .filter_map(|p| Path::new(p).parent().map(|d| d.to_path_buf()))
        .collect();

    let old_dirs = state
        .watched
        .lock()
        .unwrap()
        .get(&label)
        .cloned()
        .unwrap_or_default();
    let mut effective_dirs = old_dirs.clone();
    let mut failures = Vec::new();

    {
        let mut guard = state.watcher.lock().unwrap();
        let Some(watcher) = guard.as_mut() else {
            return Err("文件监听器不可用，外部修改将无法自动刷新".to_string());
        };
        // 只登记成功 watch 的目录；失败目录会在下次切换标签时重试。
        for dir in dirs.difference(&old_dirs) {
            match watcher.watch(dir, RecursiveMode::NonRecursive) {
                Ok(()) => {
                    effective_dirs.insert(dir.clone());
                }
                Err(error) => failures.push(format!("{}: {error}", dir.display())),
            }
        }
        // 解除不再需要的目录（且无其他窗口监听）。unwatch 失败仅影响资源回收，
        // 状态仍按用户当前标签更新，事件回调会继续按实际文件列表过滤。
        for old_dir in old_dirs.difference(&dirs) {
            effective_dirs.remove(old_dir);
            let still_needed = state
                .watched
                .lock()
                .unwrap()
                .iter()
                .any(|(other_label, dirs)| other_label != &label && dirs.contains(old_dir));
            if !still_needed {
                if let Err(error) = watcher.unwatch(old_dir) {
                    eprintln!("解除目录监听失败 {}: {error}", old_dir.display());
                }
            }
        }
    }

    state.watched.lock().unwrap().insert(label, effective_dirs);
    if failures.is_empty() {
        Ok(())
    } else {
        Err(format!("监听目录失败: {}", failures.join("; ")))
    }
}

// 窗口材质效果统一走一个命令：Windows=Mica，macOS=Vibrancy。
// 失败时前端撤销透明 CSS，继续使用可编辑的普通实色窗口。
#[tauri::command]
pub fn set_window_effect(
    window: tauri::WebviewWindow,
    effect: Option<String>,
    dark: Option<bool>,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let result = match effect.as_deref() {
            Some("mica") | Some("vibrancy") => {
                window_vibrancy::apply_mica(&window, Some(dark.unwrap_or(true)))
            }
            _ => {
                let mica = window_vibrancy::clear_mica(&window);
                let acrylic = window_vibrancy::clear_acrylic(&window);
                mica.and(acrylic)
            }
        };
        return result.map_err(|error| error.to_string());
    }

    #[cfg(target_os = "macos")]
    {
        let _ = dark;
        let result = match effect.as_deref() {
            Some("mica") | Some("vibrancy") => apply_vibrancy(
                &window,
                NSVisualEffectMaterial::HudWindow,
                Some(NSVisualEffectState::Active),
                None,
            ),
            _ => clear_vibrancy(&window).map(|_| ()),
        };
        return result.map_err(|error| error.to_string());
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let _ = (window, effect, dark);
        Ok(())
    }
}

fn user_path(raw: &str) -> Result<PathBuf, String> {
    let mut value = raw.trim();
    while value.len() >= 2 {
        let quoted = (value.starts_with('"') && value.ends_with('"'))
            || (value.starts_with('\'') && value.ends_with('\''));
        if !quoted {
            break;
        }
        value = value[1..value.len() - 1].trim();
    }
    if value.is_empty() {
        return Err("路径为空".to_string());
    }
    Ok(PathBuf::from(value))
}

/// 将 Markdown 图片源解析为本地绝对路径；路径拼接和规范化只在 Rust 完成。
#[tauri::command]
pub fn resolve_image_path(base_file: String, source: String) -> Result<String, String> {
    if source.is_empty() {
        return Err("图片路径为空".to_string());
    }
    let source_path = PathBuf::from(&source);
    let joined = if source_path.is_absolute() {
        source_path
    } else {
        Path::new(&base_file)
            .parent()
            .ok_or("无法定位 Markdown 文件目录")?
            .join(source_path)
    };
    Ok(fs::canonicalize(&joined)
        .unwrap_or(joined)
        .to_string_lossy()
        .into_owned())
}

// 保存至 Obsidian Vault（批次 7.1）：把当前 md 原文复制到用户配置的目标文件夹。
// 路径解析与拼接只在 Rust 完成；前端把用户输入作为不透明字符串传入。
// overwrite=false 且目标已存在时返回约定错误码，由前端弹确认后带 overwrite=true 重试。
#[tauri::command]
pub fn export_to_vault(
    target_dir: String,
    source_path: String,
    content: String,
    overwrite: bool,
) -> Result<String, String> {
    let file_name = Path::new(&source_path)
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("无法从源路径取得文件名")?
        .to_string();
    // 防逃逸：file_name 必须是纯文件名（路径分隔符/盘符一律拒绝）
    if file_name.is_empty()
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.contains(':')
    {
        return Err("非法文件名".to_string());
    }
    let dir = user_path(&target_dir)?;
    if !dir.is_dir() {
        // 手输子目录是常态：不存在则尽力创建（原仅安卓，v0.8.0 桌面同步——
        // 桌面路径手输成本同样高，报错不如直接建好）
        fs::create_dir_all(&dir).map_err(|e| format!("创建目录失败: {target_dir}: {e}"))?;
    }
    let dest = dir.join(&file_name);
    if dest.exists() && !overwrite {
        return Err("EXISTS".to_string());
    }
    atomic_write_file(&dest, content.as_bytes())?;
    Ok(dest.to_string_lossy().into_owned())
}

/// 起始页"新建 Markdown 文件"：在目标目录创建空 .md 文件，返回完整路径。
/// 同名冲突返回约定错误码 EXISTS，由前端确认覆盖后带 overwrite=true 重试。
#[tauri::command]
pub fn create_note(dir: String, file_name: String, overwrite: bool) -> Result<String, String> {
    // 防逃逸：file_name 必须是纯文件名（路径分隔符/盘符一律拒绝）
    if file_name.is_empty()
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.contains(':')
    {
        return Err("非法文件名".to_string());
    }
    let d = user_path(&dir)?;
    if !d.is_dir() {
        // 手输子目录是常态：不存在则尽力创建（原仅安卓，v0.8.0 桌面同步）
        fs::create_dir_all(&d).map_err(|e| format!("创建目录失败: {dir}: {e}"))?;
    }
    let dest = d.join(&file_name);
    if dest.exists() && !overwrite {
        return Err("EXISTS".to_string());
    }
    atomic_write_file(&dest, b"").map_err(|e| format!("创建文件失败: {e}"))?;
    Ok(dest.to_string_lossy().into_owned())
}

/// 起始页"新建 Markdown 文件"默认值：Windows 桌面目录 / 其余平台 Documents 目录
#[tauri::command]
#[allow(unused_variables)]
pub fn get_desktop_dir(app: tauri::AppHandle) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        let home = std::env::var("USERPROFILE").map_err(|e| format!("获取用户目录失败: {e}"))?;
        Ok(format!("{home}\\Desktop"))
    }
    // 安卓：app.path().document_dir() 是应用私有外部目录
    //（…/Android/data/<id>/files/Documents），文件管理器里极难找；
    // 已持 MANAGE_EXTERNAL_STORAGE（D0 路线 B），直接给公共 Documents
    #[cfg(target_os = "android")]
    {
        Ok("/sdcard/Documents".to_string())
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "android")))]
    {
        use tauri::Manager;
        app.path()
            .document_dir()
            .map(|p| p.to_string_lossy().into_owned())
            .map_err(|e| format!("获取 Documents 目录失败: {e}"))
    }
}

/// 重命名文档（v0.6.0）：同目录改名，同步所有窗口 tab 路径与内容哈希
#[tauri::command]
pub fn rename_file(
    state: State<AppState>,
    window: tauri::Window,
    old_path: String,
    new_name: String,
) -> Result<TabsPayload, String> {
    let clean = new_name.trim();
    if clean.is_empty()
        || clean.contains('/')
        || clean.contains('\\')
        || clean.contains(':')
        || clean.contains('<')
        || clean.contains('>')
        || clean.contains('"')
        || clean.contains('|')
        || clean.contains('?')
        || clean.contains('*')
    {
        return Err("非法文件名".to_string());
    }
    let file_name = if clean.to_lowercase().ends_with(".md") {
        clean.to_string()
    } else {
        format!("{clean}.md")
    };

    let old = PathBuf::from(&old_path);
    let parent = old.parent().ok_or_else(|| "无法定位父目录".to_string())?;
    let new_path = parent.join(&file_name);
    let new_path_str = new_path.to_string_lossy().into_owned();

    // 同一规范化路径视为无需重命名；Linux 保留大小写差异，Windows 不区分大小写。
    if canonical_key(&old_path) == canonical_key(&new_path_str) {
        return state
            .get_tabs(window.label())
            .map(|(tabs, idx)| TabsPayload {
                path: tabs.get(idx).cloned().unwrap_or_default(),
                tabs,
                active_index: idx,
            })
            .ok_or_else(|| "窗口未登记".to_string());
    }

    if new_path.exists() {
        return Err("EXISTS".to_string());
    }

    std::fs::rename(&old, &new_path).map_err(|e| format!("重命名失败: {e}"))?;
    state.rename_path(&old_path, &new_path_str);

    // 更新窗口标题（活跃 tab 名可能变化）
    let label = window.label().to_string();
    if let Some(path) = state.path_for(&label) {
        let title = Path::new(&path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Oblet");
        // 移动端无窗口标题概念，失败不阻断主流程
        let _ = window.set_title(&format!("Oblet - {title}"));
    }

    state
        .get_tabs(&label)
        .map(|(tabs, idx)| TabsPayload {
            path: tabs.get(idx).cloned().unwrap_or_default(),
            tabs,
            active_index: idx,
        })
        .ok_or_else(|| "窗口未登记".to_string())
}

/// 清除当前窗口的文件登记（Esc 退回到起始页前调用）并重置标题
#[tauri::command]
pub fn clear_window_file(state: State<AppState>, window: tauri::Window) {
    state.unregister(window.label());
    let _ = window.set_title("Oblet");
}

// 外链用系统默认浏览器打开：Tauri webview 对 target=_blank 不做任何处理，
// 悬浮窗里的网址点击会无响应（七轮反馈）。Windows 走 rundll32 零新增依赖；
// 其余平台走 tauri-plugin-opener（Android 经系统 Intent，macOS/Linux 经 open/xdg-open）
#[tauri::command]
pub fn open_url(url: String) -> Result<(), String> {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("仅支持打开 http/https 链接".to_string());
    }
    #[cfg(target_os = "windows")]
    std::process::Command::new("rundll32")
        .args(["url.dll,FileProtocolHandler", &url])
        .spawn()
        .map_err(|e| format!("打开链接失败: {e}"))?;
    #[cfg(not(target_os = "windows"))]
    tauri_plugin_opener::open_url(&url, None::<&str>).map_err(|e| format!("打开链接失败: {e}"))?;
    Ok(())
}

fn write_image_asset(markdown_path: &Path, name: &str, data: &[u8]) -> Result<String, String> {
    let dir = markdown_path.parent().ok_or("非法路径")?.join("assets");
    fs::create_dir_all(&dir).map_err(|e| format!("创建 assets 目录失败: {e}"))?;

    // Windows 非法字符净化；空名回退 image.png
    let clean: String = name
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let clean = if clean.trim().is_empty() {
        "image.png".to_string()
    } else {
        clean
    };
    let p = PathBuf::from(&clean);
    let stem = p
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("image")
        .to_string();
    let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("png");

    // 冲突去重：foo.png → foo-1.png → foo-2.png
    let mut file_name = format!("{stem}.{ext}");
    let mut i = 1;
    while dir.join(&file_name).exists() {
        file_name = format!("{stem}-{i}.{ext}");
        i += 1;
    }
    fs::write(dir.join(&file_name), data).map_err(|e| format!("写入图片失败: {e}"))?;
    Ok(format!("assets/{file_name}"))
}

/// v0.7.0 图片加载失败占位框的原因分级：ok / not_found / unreadable / not_image。
/// 读头部魔数判别常见位图格式，svg 按文本头另判（ftyp 盒覆盖 avif/heic 等 ISOBMFF）
#[tauri::command]
pub fn probe_image_path(path: String) -> Result<String, String> {
    use std::io::Read;
    let p = Path::new(&path);
    if !p.exists() {
        return Ok("not_found".into());
    }
    let mut f = fs::File::open(p).map_err(|_| "unreadable".to_string())?;
    let mut buf = [0u8; 512];
    let n = f.read(&mut buf).map_err(|_| "unreadable".to_string())?;
    let b = &buf[..n];
    let is_image = b.starts_with(b"\x89PNG\r\n\x1a\n")
        || b.starts_with(b"\xff\xd8\xff")
        || b.starts_with(b"GIF8")
        || b.starts_with(b"BM")
        || (b.len() >= 12 && b.starts_with(b"RIFF") && &b[8..12] == b"WEBP")
        || (b.len() >= 12 && &b[4..8] == b"ftyp")
        || {
            let t = String::from_utf8_lossy(b);
            let t = t.trim_start();
            t.starts_with("<svg") || t.starts_with("<?xml")
        };
    Ok(if is_image { "ok" } else { "not_image" }.into())
}

/// v0.7.0 批量转相对路径的逐项结果：source → assets/<name> 或失败原因
#[derive(Serialize)]
pub struct LocalizeItem {
    pub source: String,
    pub target: Option<String>,
    pub error: Option<String>,
}

/// v0.7.0 右键「转换图片为相对路径」：把本地绝对路径图片复制进 md 同目录 assets/。
/// 冲突策略：同名同内容直接复用引用，同名异内容 -1/-2 后缀；同一源多次引用只复制一次
/// （前端先按源去重，这里再兜底一道）。失败的项保留原引用由前端跳过。
#[tauri::command]
pub fn localize_image_assets(
    state: State<AppState>,
    window: tauri::Window,
    sources: Vec<String>,
) -> Result<Vec<LocalizeItem>, String> {
    let path = state.path_for(window.label()).ok_or("窗口未登记文件")?;
    let dir = Path::new(&path).parent().ok_or("非法路径")?.join("assets");

    let fail = |source: String, error: String| LocalizeItem {
        source,
        target: None,
        error: Some(error),
    };
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for src in sources {
        if !seen.insert(src.clone()) {
            continue;
        }
        let sp = Path::new(&src);
        if !sp.exists() {
            out.push(fail(src, "源文件不存在".into()));
            continue;
        }
        let data = match fs::read(sp) {
            Ok(d) => d,
            Err(e) => {
                out.push(fail(src, format!("读取源文件失败: {e}")));
                continue;
            }
        };
        if let Err(e) = fs::create_dir_all(&dir) {
            out.push(fail(src, format!("创建 assets 目录失败: {e}")));
            continue;
        }
        let name = sp
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("image.png")
            .to_string();
        // 保留原文件名；无扩展名不加 .png 尾巴（那是粘贴场景的猜测，这里源是真实文件）
        let (stem, ext) = match name.rfind('.') {
            Some(i) if i > 0 => (name[..i].to_string(), Some(name[i + 1..].to_string())),
            _ => (name.clone(), None),
        };
        let make_name = |i: usize| {
            let base = if i == 0 {
                stem.clone()
            } else {
                format!("{stem}-{i}")
            };
            match &ext {
                Some(e) => format!("{base}.{e}"),
                None => base,
            }
        };
        let mut chosen: Option<String> = None;
        let mut i = 0usize;
        loop {
            let file_name = make_name(i);
            let target = dir.join(&file_name);
            if !target.exists() {
                match fs::write(&target, &data) {
                    Ok(_) => chosen = Some(file_name),
                    Err(e) => out.push(fail(src.clone(), format!("写入图片失败: {e}"))),
                }
                break;
            }
            match fs::read(&target) {
                // 同名同内容：直接复用引用，不重复落盘
                Ok(existing) if existing == data => {
                    chosen = Some(file_name);
                    break;
                }
                _ => i += 1,
            }
        }
        if let Some(file_name) = chosen {
            out.push(LocalizeItem {
                source: src,
                target: Some(format!("assets/{file_name}")),
                error: None,
            });
        }
    }
    Ok(out)
}

// 粘贴图片落盘（3.7 收口）：Crepe 默认 onUpload 是 blob: 内存 URL，保存进 md
// 重开即失效——复制到 md 同目录 assets/ 并返回相对引用（对齐 Obsidian 附件行为）。
#[tauri::command]
pub fn save_image_asset(
    state: State<AppState>,
    window: tauri::Window,
    name: String,
    data: Vec<u8>,
) -> Result<String, String> {
    let path = state.path_for(window.label()).ok_or("窗口未登记文件")?;
    write_image_asset(Path::new(&path), &name, &data)
}

/// Tauri 的原生文件拖放处理器会消费 Finder 文件事件，WebView 收不到 HTML5 File。
/// 因此原生图片拖入需要按路径读取，再复用同一 assets 落盘规则。
#[tauri::command]
pub fn import_image_asset(
    state: State<AppState>,
    window: tauri::Window,
    source_path: String,
) -> Result<String, String> {
    let source = user_path(&source_path)?;
    let extension = source
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if !matches!(
        extension.as_str(),
        "avif" | "bmp" | "gif" | "ico" | "jpeg" | "jpg" | "png" | "svg" | "webp"
    ) {
        return Err("仅支持拖入常见图片文件".to_string());
    }
    let name = source
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or("图片文件名不是有效 UTF-8")?;
    let data = fs::read(&source).map_err(|e| format!("读取图片失败: {e}"))?;
    let markdown = state.path_for(window.label()).ok_or("窗口未登记文件")?;
    write_image_asset(Path::new(&markdown), name, &data)
}

#[cfg(test)]
mod tests {
    use super::{
        apply_newline, atomic_write_file, decode_file_payload, detect_newline,
        ensure_writable_source, read_file_payload, resolve_image_path, user_path,
        write_image_asset,
    };
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn test_dir(name: &str) -> PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("oblet-files-{name}-{}-{nonce}", std::process::id()))
    }

    #[test]
    fn detects_lf_and_crlf_without_rewriting_content() {
        assert_eq!(detect_newline(b"one\ntwo\n"), "LF");
        assert_eq!(detect_newline(b"one\r\ntwo\r\n"), "CRLF");
        assert_eq!(detect_newline(b"one\r\ntwo\n"), "CRLF");
    }

    #[test]
    fn empty_files_use_the_platform_default() {
        #[cfg(windows)]
        assert_eq!(detect_newline(b""), "CRLF");
        #[cfg(not(windows))]
        assert_eq!(detect_newline(b""), "LF");
    }

    #[test]
    fn newline_encoding_preserves_requested_style() {
        assert_eq!(apply_newline("a\r\nb\n", "CRLF"), "a\r\nb\r\n");
        assert_eq!(apply_newline("a\r\nb\n", "LF"), "a\nb\n");
    }

    #[test]
    fn opening_crlf_file_does_not_change_bytes_or_mtime() {
        let root = test_dir("open-only");
        let path = root.join("Frontmatter CRLF.md");
        let original = b"---\r\ntitle: test\r\n---\r\nbody\r\n";
        fs::create_dir_all(&root).unwrap();
        fs::write(&path, original).unwrap();
        let modified_before = fs::metadata(&path).unwrap().modified().unwrap();

        let (payload, source) = read_file_payload(&path).unwrap();

        assert_eq!(payload.newline, "CRLF");
        assert_eq!(payload.content.as_bytes(), original);
        assert_eq!(source, original);
        assert_eq!(fs::read(&path).unwrap(), original);
        assert_eq!(
            fs::metadata(&path).unwrap().modified().unwrap(),
            modified_before
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn reads_lf_utf8_from_chinese_path_with_spaces() {
        let root = test_dir("unicode");
        let dir = root.join("中文 目录");
        let path = dir.join("笔记 文件.md");
        fs::create_dir_all(&dir).unwrap();
        fs::write(&path, "标题\n正文\n").unwrap();

        let (payload, _) = read_file_payload(&path).unwrap();

        assert_eq!(payload.content, "标题\n正文\n");
        assert_eq!(payload.newline, "LF");
        assert!(!payload.readonly);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn filesystem_readonly_file_is_reported_and_rejected_for_writes() {
        let root = test_dir("readonly");
        let path = root.join("readonly.md");
        fs::create_dir_all(&root).unwrap();
        fs::write(&path, "unchanged\n").unwrap();
        let mut permissions = fs::metadata(&path).unwrap().permissions();
        permissions.set_readonly(true);
        fs::set_permissions(&path, permissions).unwrap();

        let (payload, _) = read_file_payload(&path).unwrap();

        assert!(payload.readonly);
        assert!(payload.readonly_reason.unwrap().contains("权限"));
        assert!(ensure_writable_source(&path).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"unchanged\n");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mut permissions = fs::metadata(&path).unwrap().permissions();
            permissions.set_mode(0o600);
            fs::set_permissions(&path, permissions).unwrap();
        }
        #[cfg(not(unix))]
        {
            let mut permissions = fs::metadata(&path).unwrap().permissions();
            permissions.set_readonly(false);
            fs::set_permissions(&path, permissions).unwrap();
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn non_utf8_file_is_readonly_and_cannot_be_overwritten() {
        let root = test_dir("non-utf8");
        let path = root.join("legacy.md");
        let original = [0x66, 0x6f, 0x80, b'\n'];
        fs::create_dir_all(&root).unwrap();
        fs::write(&path, original).unwrap();

        let payload = decode_file_payload(&original, false);

        assert!(payload.readonly);
        assert!(payload.readonly_reason.unwrap().contains("UTF-8"));
        assert!(ensure_writable_source(&path).is_err());
        assert_eq!(fs::read(&path).unwrap(), original);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn atomic_save_writes_encoded_bytes_in_same_directory() {
        let root = test_dir("atomic");
        let path = root.join("note.md");
        fs::create_dir_all(&root).unwrap();
        fs::write(&path, "old\r\n").unwrap();
        let output = apply_newline("new\nline\n", "CRLF");

        atomic_write_file(&path, output.as_bytes()).unwrap();

        assert_eq!(fs::read(&path).unwrap(), b"new\r\nline\r\n");
        assert!(!root.join(".oblet-tmp-note.md").exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn edited_crlf_frontmatter_round_trip_keeps_fences_and_line_endings() {
        let root = test_dir("frontmatter-round-trip");
        let path = root.join("属性 CRLF.md");
        let original = b"---\r\ntitle: old\r\ntags: [oblet, macos]\r\n---\r\n\r\n# Heading\r\n";
        fs::create_dir_all(&root).unwrap();
        fs::write(&path, original).unwrap();

        let (payload, _) = read_file_payload(&path).unwrap();
        assert_eq!(payload.newline, "CRLF");

        let edited = "---\ntitle: new\ntags: [oblet, macos]\n---\n\n# Heading\n\n> [!note] kept\n";
        let output = apply_newline(edited, &payload.newline);
        atomic_write_file(&path, output.as_bytes()).unwrap();
        let saved = fs::read(&path).unwrap();

        assert_eq!(
            saved,
            b"---\r\ntitle: new\r\ntags: [oblet, macos]\r\n---\r\n\r\n# Heading\r\n\r\n> [!note] kept\r\n"
        );
        assert_eq!(
            saved.windows(2).filter(|pair| *pair == b"\r\n").count(),
            edited.bytes().filter(|byte| *byte == b'\n').count()
        );
        assert!(!saved
            .iter()
            .enumerate()
            .any(|(index, byte)| *byte == b'\n' && (index == 0 || saved[index - 1] != b'\r')));
        assert!(!root.join(".oblet-tmp-属性 CRLF.md").exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn user_paths_strip_only_input_quotes_without_rewriting_separators() {
        assert_eq!(
            user_path("  \"/Users/测试/我的 笔记\"  ").unwrap(),
            PathBuf::from("/Users/测试/我的 笔记")
        );
        assert_eq!(
            user_path(r"C:\Notes/mixed").unwrap(),
            PathBuf::from(r"C:\Notes/mixed")
        );
        assert!(user_path(" '' ").is_err());
    }

    #[test]
    fn image_paths_are_joined_and_canonicalized_by_rust() {
        let root = test_dir("image-path");
        let notes = root.join("中文 笔记");
        let assets = root.join("素材");
        let markdown = notes.join("note.md");
        let image = assets.join("图 片.png");
        fs::create_dir_all(&notes).unwrap();
        fs::create_dir_all(&assets).unwrap();
        fs::write(&markdown, "note").unwrap();
        fs::write(&image, b"png").unwrap();

        assert_eq!(
            resolve_image_path(
                markdown.to_string_lossy().into_owned(),
                "../素材/图 片.png".to_string()
            )
            .unwrap(),
            fs::canonicalize(&image).unwrap().to_string_lossy()
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn imported_images_use_relative_assets_paths_and_avoid_name_collisions() {
        let root = test_dir("image-import");
        let markdown = root.join("中文 笔记.md");
        fs::create_dir_all(&root).unwrap();
        fs::write(&markdown, "note").unwrap();

        let first = write_image_asset(&markdown, "图:片.png", b"first").unwrap();
        let second = write_image_asset(&markdown, "图:片.png", b"second").unwrap();

        assert_eq!(first, "assets/图_片.png");
        assert_eq!(second, "assets/图_片-1.png");
        assert_eq!(fs::read(root.join(&first)).unwrap(), b"first");
        assert_eq!(fs::read(root.join(&second)).unwrap(), b"second");
        fs::remove_dir_all(root).unwrap();
    }
}

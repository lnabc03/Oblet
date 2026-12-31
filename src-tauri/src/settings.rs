// 设置持久化：Windows = exe 同级 data/；macOS = Application Support；Linux = XDG 配置目录；移动端 = app 私有数据目录
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::AppHandle;
#[cfg(not(target_os = "windows"))]
use tauri::Manager;

static SETTINGS_WRITE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct EditorSetting {
    // 自动保存：None/true = 开启（仅显式 false 才关——与前端复选框默认语义一致）
    #[serde(default)]
    pub auto_save: Option<bool>,
    // 排版覆盖（对齐 Obsidian appearance.json）：None 表示跟随主题。
    // 全部显式序列化（None → null）：让 settings.json 自说明，空文件也写完整默认形
    #[serde(default)]
    pub text_font: Option<String>,
    #[serde(default)]
    pub mono_font: Option<String>,
    #[serde(default)]
    pub interface_font: Option<String>,
    #[serde(default)]
    pub base_font_size: Option<u32>,
    // 光标所在块底色：None/true = 显示
    #[serde(default)]
    pub show_active_block: Option<bool>,
    // 代码块软换行：None/false = 不换行（CM 默认横向滚动）
    #[serde(default)]
    pub code_block_wrap: Option<bool>,
    // 起始页署名：None/true = 显示
    #[serde(default)]
    pub show_author: Option<bool>,
    // 窗口材质效果：None/"none" = 关；"mica"（Win11）。Acrylic 已按十一轮终审删除
    // ⚠️ Mica 功能 2026-09 暂时下架：上游 window-vibrancy#183，Win11 24H2/25H2 上
    // DWM 系统级失效（退化为纯色底），前端已停止应用，字段保留待复活
    #[serde(default)]
    pub window_effect: Option<String>,
    // 键位覆盖（4.4）：命令 id → 组合串（"Ctrl+Shift+F" 形）；None = 全部默认
    #[serde(default)]
    pub keymap: Option<std::collections::HashMap<String, String>>,
    // Obsidian Vault 目标文件夹（批次 7.1）：用户直接填到 Vault 内目标目录；
    // 规整在前端做（引号/正反斜杠/UNC），None = 未配置
    #[serde(default)]
    pub vault_dir: Option<String>,
    // 起始页"新建 Markdown 文件"落盘目录：None = 平台默认目录（get_desktop_dir 兜底）
    #[serde(default)]
    pub new_note_dir: Option<String>,
    // 允许多窗口（批次 7.3）：None/false = 单窗口多 tab 模式（默认）；true = 每文件一窗口
    #[serde(default)]
    pub allow_multi_window: Option<bool>,
    // 启动过渡动画：None/false = 关（默认）；true = 开。仅启动时由前端 main.ts 读取
    #[serde(default)]
    pub transition_animation: Option<bool>,
    // 悬浮 TOC：None/true = 显示（默认）；false = 隐藏（body.ob-toc-hidden 门控）
    #[serde(default)]
    pub toc: Option<bool>,
    // 窄屏优化：None = 自动（默认，按窗口尺寸）；Some(true/false) = 手动强制开/关
    #[serde(default)]
    pub narrow_screen_optimization: Option<bool>,
    // 图表引擎：None/"mermaid" = Mermaid（稳定默认）；"pele" = Pele 实验渲染器
    #[serde(default)]
    pub diagram_engine: Option<String>,
    // 主题模式（多主题一期）：None/"dark" = 深色（现状默认）；"light" = 浅色；"system" = 跟随系统
    #[serde(default)]
    pub theme_mode: Option<String>,
    // 主题身份（多主题二期）：None/"anuppuccin" = AnuPpuccin（默认）；其余为主题注册表 id
    #[serde(default)]
    pub theme_id: Option<String>,
    // 最近打开文件（应用菜单「最近打开」，安卓入口）：新路径置顶去重，封顶 10；None = 无记录
    #[serde(default)]
    pub recent_files: Option<Vec<String>>,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Settings {
    pub version: Option<u32>,
    #[serde(default)]
    pub editor: EditorSetting,
}

// Windows：exe 同级 data/（绿色版核心设计）
#[cfg(target_os = "windows")]
fn data_dir(_app: &AppHandle) -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(exe.parent().ok_or("无法定位 exe 目录")?.join("data"))
}

// Linux：AppImage 挂载目录只读，使用 XDG 配置目录。
// AppImage portable mode 会通过 XDG_CONFIG_HOME 重定向到同名 .config 目录。
#[cfg(target_os = "linux")]
fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map_err(|e| e.to_string())
}

#[cfg(mobile)]
fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

// 保留 macOS v0.6.0 的设置位置，升级应用包时继续读取已有偏好。
#[cfg(target_os = "macos")]
fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("data"))
        .map_err(|e| e.to_string())
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("settings.json"))
}

#[tauri::command]
pub fn get_settings(app: AppHandle) -> Result<Settings, String> {
    let p = settings_path(&app)?;
    if !p.exists() {
        // 默认值实体化：首次运行即落盘完整默认形，用户可直接看到/手改全部字段
        // 注意：bool 字段都改为 Option<bool>，None = 跟随默认（开），这里显式 None
        // 让 JSON 输出为 null（比缺失更自说明）
        let s = Settings {
            version: Some(1),
            editor: EditorSetting {
                auto_save: None, // None = 默认开启
                show_active_block: None,
                show_author: None,
                ..Default::default()
            },
        };
        save_settings(app, s.clone())?;
        return Ok(s);
    }
    let text = fs::read_to_string(&p).map_err(|e| e.to_string())?;
    // 旧版 settings.json 里已删除的 theme 字段由 serde 自动忽略
    serde_json::from_str(&text).map_err(|e| format!("settings.json 解析失败: {e}"))
}

#[tauri::command]
pub fn save_settings(app: AppHandle, settings: Settings) -> Result<(), String> {
    let _guard = SETTINGS_WRITE_LOCK
        .lock()
        .map_err(|_| "设置写入锁不可用".to_string())?;
    let dir = data_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let p = dir.join("settings.json");
    let text = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    crate::storage::atomic_write_file(&p, text.as_bytes())
}

/// 记录最近打开文件（置顶去重，封顶 10）。历史是辅助数据，任何失败都静默，不阻断主流程
pub fn note_recent_file(app: &AppHandle, path: &str) {
    let Ok(mut s) = get_settings(app.clone()) else {
        return;
    };
    // 移动端 canonicalize 归一拼写（/sdcard 与 /storage/emulated/0 同一文件系统），
    // 新增与存量条目统一归一后去重；桌面无此问题（且 canonicalize 会带 \\?\ 前缀），跳过
    #[cfg(mobile)]
    let canon = |p: &str| {
        std::fs::canonicalize(p)
            .map(|c| c.to_string_lossy().to_string())
            .unwrap_or_else(|_| p.to_string())
    };
    #[cfg(not(mobile))]
    let canon = |p: &str| p.to_string();
    let path = canon(path);
    let mut seen = std::collections::HashSet::new();
    let mut list: Vec<String> = s
        .editor
        .recent_files
        .take()
        .unwrap_or_default()
        .into_iter()
        .map(|p| canon(&p))
        .filter(|p| seen.insert(p.clone()))
        .collect();
    list.retain(|p| *p != path);
    list.insert(0, path);
    list.truncate(10);
    s.editor.recent_files = Some(list);
    let _ = save_settings(app.clone(), s);
}

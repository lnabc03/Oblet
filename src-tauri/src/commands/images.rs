use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use super::user_path;
use crate::state::AppState;
use tauri::State;

fn write_image_asset(markdown_path: &Path, name: &str, data: &[u8]) -> Result<String, String> {
    let dir = markdown_path.parent().ok_or("非法路径")?.join("assets");
    fs::create_dir_all(&dir).map_err(|e| format!("创建 assets 目录失败: {e}"))?;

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
    let path = PathBuf::from(&clean);
    let stem = path
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("image")
        .to_string();
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("png");

    let mut file_name = format!("{stem}.{extension}");
    let mut index = 1;
    while dir.join(&file_name).exists() {
        file_name = format!("{stem}-{index}.{extension}");
        index += 1;
    }
    fs::write(dir.join(&file_name), data).map_err(|e| format!("写入图片失败: {e}"))?;
    Ok(format!("assets/{file_name}"))
}

/// 图片加载失败占位框的原因分级：ok / not_found / unreadable / not_image。
#[tauri::command]
pub fn probe_image_path(path: String) -> Result<String, String> {
    use std::io::Read;
    let path = Path::new(&path);
    if !path.exists() {
        return Ok("not_found".into());
    }
    let mut file = fs::File::open(path).map_err(|_| "unreadable".to_string())?;
    let mut buffer = [0u8; 512];
    let count = file
        .read(&mut buffer)
        .map_err(|_| "unreadable".to_string())?;
    let bytes = &buffer[..count];
    let is_image = bytes.starts_with(b"\x89PNG\r\n\x1a\n")
        || bytes.starts_with(b"\xff\xd8\xff")
        || bytes.starts_with(b"GIF8")
        || bytes.starts_with(b"BM")
        || (bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP")
        || (bytes.len() >= 12 && &bytes[4..8] == b"ftyp")
        || {
            let text = String::from_utf8_lossy(bytes);
            let text = text.trim_start();
            text.starts_with("<svg") || text.starts_with("<?xml")
        };
    Ok(if is_image { "ok" } else { "not_image" }.into())
}

#[derive(Serialize)]
pub struct LocalizeItem {
    pub source: String,
    pub target: Option<String>,
    pub error: Option<String>,
}

/// 把本地绝对路径图片复制进 Markdown 同目录 assets/，并返回相对引用。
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
    for source in sources {
        if !seen.insert(source.clone()) {
            continue;
        }
        let source_path = Path::new(&source);
        if !source_path.exists() {
            out.push(fail(source, "源文件不存在".into()));
            continue;
        }
        let data = match fs::read(source_path) {
            Ok(data) => data,
            Err(error) => {
                out.push(fail(source, format!("读取源文件失败: {error}")));
                continue;
            }
        };
        if let Err(error) = fs::create_dir_all(&dir) {
            out.push(fail(source, format!("创建 assets 目录失败: {error}")));
            continue;
        }
        let name = source_path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("image.png")
            .to_string();
        let (stem, extension) = match name.rfind('.') {
            Some(index) if index > 0 => (
                name[..index].to_string(),
                Some(name[index + 1..].to_string()),
            ),
            _ => (name.clone(), None),
        };
        let make_name = |index: usize| {
            let base = if index == 0 {
                stem.clone()
            } else {
                format!("{stem}-{index}")
            };
            match &extension {
                Some(extension) => format!("{base}.{extension}"),
                None => base,
            }
        };
        let mut chosen: Option<String> = None;
        let mut index = 0usize;
        loop {
            let file_name = make_name(index);
            let target = dir.join(&file_name);
            if !target.exists() {
                match fs::write(&target, &data) {
                    Ok(_) => chosen = Some(file_name),
                    Err(error) => out.push(fail(source.clone(), format!("写入图片失败: {error}"))),
                }
                break;
            }
            match fs::read(&target) {
                Ok(existing) if existing == data => {
                    chosen = Some(file_name);
                    break;
                }
                _ => index += 1,
            }
        }
        if let Some(file_name) = chosen {
            out.push(LocalizeItem {
                source,
                target: Some(format!("assets/{file_name}")),
                error: None,
            });
        }
    }
    Ok(out)
}

/// 粘贴图片落盘并返回相对 assets/ 引用。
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

/// 原生拖入图片按路径读取，再复用同一 assets 落盘规则。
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
    use super::write_image_asset;
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn imported_images_use_relative_assets_paths_and_avoid_name_collisions() {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root: PathBuf =
            std::env::temp_dir().join(format!("oblet-image-import-{}-{nonce}", std::process::id()));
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

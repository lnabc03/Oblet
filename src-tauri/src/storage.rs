use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static NEXT_TEMP_FILE: AtomicU64 = AtomicU64::new(0);

/// 在同一目录排他创建唯一临时文件，写完后 rename，避免固定临时文件名互相覆盖。
pub(crate) fn atomic_write_file(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or("非法路径")?;
    if path.file_name().is_none() {
        return Err("非法路径".to_string());
    }

    for _ in 0..16 {
        let id = NEXT_TEMP_FILE.fetch_add(1, Ordering::Relaxed);
        let tmp: PathBuf = dir.join(format!(".oblet-tmp-{}-{id}", std::process::id()));
        let mut file = match OpenOptions::new().write(true).create_new(true).open(&tmp) {
            Ok(file) => file,
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(format!("写入临时文件失败: {error}")),
        };

        if let Err(error) = file.write_all(bytes).and_then(|_| file.sync_all()) {
            drop(file);
            let _ = fs::remove_file(&tmp);
            return Err(format!("写入临时文件失败: {error}"));
        }
        drop(file);

        // 临时文件与目标文件同目录；rename 失败时保留原文件，不退化为直接覆盖。
        return fs::rename(&tmp, path).map_err(|error| {
            let _ = fs::remove_file(&tmp);
            format!("落盘失败: {error}")
        });
    }

    Err("无法分配唯一临时文件".to_string())
}

#[cfg(test)]
mod tests {
    use super::atomic_write_file;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn concurrent_atomic_writes_never_share_a_temp_file() {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!(
            "oblet-concurrent-save-{}-{nonce}",
            std::process::id()
        ));
        fs::create_dir_all(&root).unwrap();
        let path = root.join("note.md");

        let threads: Vec<_> = (0..8)
            .map(|index| {
                let path = path.clone();
                std::thread::spawn(move || {
                    atomic_write_file(&path, format!("writer-{index}\n").as_bytes())
                })
            })
            .collect();
        for thread in threads {
            thread.join().unwrap().unwrap();
        }

        let saved = fs::read_to_string(&path).unwrap();
        assert!((0..8).any(|index| saved == format!("writer-{index}\n")));
        assert!(!fs::read_dir(&root).unwrap().any(|entry| entry
            .unwrap()
            .file_name()
            .to_string_lossy()
            .starts_with(".oblet-tmp-")));
        fs::remove_dir_all(root).unwrap();
    }
}

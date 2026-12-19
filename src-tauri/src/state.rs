use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

use notify::RecommendedWatcher;

/// 启动打点（性能专题 baseline）：exe 入口与首窗建成时刻（epoch ms，OnceLock 只记第一次）
pub static PROCESS_START_MS: OnceLock<u64> = OnceLock::new();
pub static FIRST_WINDOW_BUILT_MS: OnceLock<u64> = OnceLock::new();

pub fn epoch_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// 全局应用状态
#[derive(Default)]
pub struct AppState {
    /// 窗口 label → (有序 tab 路径列表, 当前活跃索引)
    pub windows: Mutex<HashMap<String, (Vec<String>, usize)>>,
    /// 文件监听器（notify 句柄，随 AppState 存活）
    pub watcher: Mutex<Option<RecommendedWatcher>>,
    /// 窗口 label → 正在监听的目录集合（一个窗口可监听多个目录）
    pub watched: Mutex<HashMap<String, HashSet<PathBuf>>>,
    /// 归一化路径 → 最近一次读到/写入的内容哈希（自写事件过滤 + 重复事件去重）
    pub last_hash: Mutex<HashMap<String, u64>>,
    /// 右键「新建 Markdown 文档」首实例启动时的目标目录（--new %V），前端 boot 后取走
    pub pending_new_dir: Mutex<Option<String>>,
}

impl AppState {
    /// 桌面专属（open_or_focus 建窗登记）：移动端 tab 经 add_tab 自登记
    #[cfg(desktop)]
    pub fn register(&self, label: &str, path: &str) {
        self.windows
            .lock()
            .unwrap()
            .insert(label.to_string(), (vec![path.to_string()], 0));
    }

    pub fn unregister(&self, label: &str) {
        self.windows.lock().unwrap().remove(label);
        self.watched.lock().unwrap().remove(label);
    }

    /// 返回活跃 tab 的文件路径（兼容旧调用方）
    pub fn path_for(&self, label: &str) -> Option<String> {
        self.windows
            .lock()
            .unwrap()
            .get(label)
            .map(|(tabs, idx)| tabs.get(*idx).cloned())
            .flatten()
    }

    /// 按登记路径反查窗口 label（遍历所有 tab 列表）
    /// 桌面专属（open_or_focus 去重聚焦）
    #[cfg(desktop)]
    pub fn label_for_path(&self, path: &str) -> Option<String> {
        let target = canonical_key(path);
        self.windows
            .lock()
            .unwrap()
            .iter()
            .find_map(|(label, (tabs, _))| {
                tabs.iter()
                    .any(|p| canonical_key(p) == target)
                    .then(|| label.clone())
            })
    }

    /// 追加 tab 到窗口的路径列表；若路径已在列表中则返回已有索引，否则追加并返回新索引
    pub fn add_tab(&self, label: &str, path: &str) -> usize {
        let mut map = self.windows.lock().unwrap();
        let entry = map
            .entry(label.to_string())
            .or_insert_with(|| (Vec::new(), 0));
        let target = canonical_key(path);
        if let Some(pos) = entry.0.iter().position(|p| canonical_key(p) == target) {
            entry.1 = pos;
            return pos;
        }
        entry.0.push(path.to_string());
        let idx = entry.0.len() - 1;
        entry.1 = idx;
        idx
    }

    /// 移除指定索引的 tab。返回新的 tabs 列表与活跃索引（若窗口无 tab 则删 entry 返回 None）
    pub fn remove_tab(&self, label: &str, index: usize) -> Option<(Vec<String>, usize)> {
        let mut map = self.windows.lock().unwrap();
        let entry = map.get_mut(label)?;
        if entry.0.len() <= 1 {
            map.remove(label);
            return None;
        }
        entry.0.remove(index);
        // 调整活跃索引：若被删的是活跃 tab 或之后，前移一位
        if entry.1 >= index {
            entry.1 = entry.1.saturating_sub(1);
        }
        if entry.1 >= entry.0.len() {
            entry.1 = entry.0.len() - 1;
        }
        Some((entry.0.clone(), entry.1))
    }

    /// 设置窗口的活跃 tab 索引
    pub fn set_active(&self, label: &str, index: usize) {
        if let Some(entry) = self.windows.lock().unwrap().get_mut(label) {
            if index < entry.0.len() {
                entry.1 = index;
            }
        }
    }

    /// 返回窗口的完整 tab 列表 + 活跃索引
    pub fn get_tabs(&self, label: &str) -> Option<(Vec<String>, usize)> {
        self.windows
            .lock()
            .unwrap()
            .get(label)
            .map(|(tabs, idx)| (tabs.clone(), *idx))
    }

    /// 记录路径的内容哈希（读/写文件后调用）
    pub fn note_hash(&self, path: &str, hash: u64) {
        self.last_hash
            .lock()
            .unwrap()
            .insert(canonical_key(path), hash);
    }

    /// 重命名（批次 v0.6.0）：把所有窗口 tab 列表中的 old 路径替换为 new，
    /// 并迁移内容哈希（自写事件过滤键跟路径走，否则重命名后的保存会被误判为外部变更）
    pub fn rename_path(&self, old_path: &str, new_path: &str) {
        let old_key = canonical_key(old_path);
        let new_key = canonical_key(new_path);
        {
            let mut map = self.windows.lock().unwrap();
            for (_, (tabs, _)) in map.iter_mut() {
                for p in tabs.iter_mut() {
                    if canonical_key(p) == old_key {
                        *p = new_path.to_string();
                    }
                }
            }
        }
        {
            let mut hashes = self.last_hash.lock().unwrap();
            if let Some(h) = hashes.remove(&old_key) {
                hashes.insert(new_key, h);
            }
        }
    }

    /// 事件去重判定：哈希与上次一致 = 重复事件或自身写入，返回 true 表示应忽略
    /// 桌面专属（文件监听回调；移动端 v1 不做外部变更监听，D7）
    #[cfg(desktop)]
    pub fn is_stale_hash(&self, path: &str, hash: u64) -> bool {
        let mut map = self.last_hash.lock().unwrap();
        let key = canonical_key(path);
        if map.get(&key) == Some(&hash) {
            return true;
        }
        map.insert(key, hash);
        false
    }
}

/// 路径归一化键：规范化（Windows 另加小写——Windows 不区分大小写；
/// Android/Linux 文件系统区分大小写，不能小写化，否则 A.md/a.md 撞键）
pub(crate) fn canonical_key(path: &str) -> String {
    let p = std::fs::canonicalize(path)
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| path.to_string());
    #[cfg(target_os = "windows")]
    {
        p.to_lowercase()
    }
    #[cfg(not(target_os = "windows"))]
    {
        p
    }
}

/// FNV-1a 内容哈希（用于自写事件过滤，非密码学用途）
pub fn fnv1a(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

/// 由文件路径生成稳定的窗口 label（FNV-1a 哈希，避免路径中的非法字符）
/// 桌面专属（多窗口 label；移动端单窗口 label 固定 main）
#[cfg(desktop)]
pub fn window_label_for(path: &str) -> String {
    let canonical = canonical_key(path);
    format!("file-{:016x}", fnv1a(canonical.as_bytes()))
}

#[cfg(test)]
mod tests {
    #[cfg(desktop)]
    use super::window_label_for;
    use super::{canonical_key, fnv1a};

    #[test]
    fn fnv1a_matches_known_vectors() {
        assert_eq!(fnv1a(b""), 0xcbf29ce484222325);
        assert_eq!(fnv1a(b"a"), 0xaf63dc4c8601ec8c);
        assert_eq!(fnv1a(b"foobar"), 0x85944171f73967e8);
    }

    #[cfg(desktop)]
    #[test]
    fn window_label_is_stable_and_path_specific() {
        let a = window_label_for("C:\\oblet-test\\a.md");
        let b = window_label_for("C:\\oblet-test\\b.md");
        assert_eq!(a, window_label_for("C:\\oblet-test\\a.md"));
        assert_ne!(a, b);
        assert_eq!(a.len(), "file-".len() + 16);
        assert!(a.starts_with("file-"));
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn canonical_key_preserves_case_on_case_sensitive_platforms() {
        assert_ne!(canonical_key("/tmp/A.md"), canonical_key("/tmp/a.md"));
    }
}

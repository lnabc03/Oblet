// 保存至 Obsidian Vault（批次 7.1）：把当前 md 原文复制到用户配置的 Vault 内目标文件夹。
// 复制语义（原文件不动）；文件系统路径保持不透明，由 Rust 解析与拼接。
import { invoke } from "@tauri-apps/api/core";
import { currentEditorSettings } from "../settings/typography";
import { confirmDialog, notify } from "../notify";
import { normalizeUserDirectoryInput } from "../user-path";
import { IS_MOBILE } from "../platform";

/** 保存至 Vault 主流程：导出当前 md 原文；同名冲突弹确认覆盖 */
export async function exportToVault(
  filePath: string,
  content: string
): Promise<void> {
  const raw = currentEditorSettings().vault_dir;
  if (!raw || !raw.trim()) {
    notify("请先到 设置 → 路径 填写另存目标文件夹", "warn");
    return;
  }
  const dir = normalizeUserDirectoryInput(raw, IS_MOBILE);
  if (!dir.trim()) {
    notify("另存路径为空，请到 设置 → 路径 检查", "warn");
    return;
  }
  try {
    const dest = await invoke<string>("export_to_vault", {
      targetDir: dir,
      sourcePath: filePath,
      content,
      overwrite: false,
    });
    notify(`已保存至 ${dest}`);
  } catch (e) {
    if (String(e) === "EXISTS") {
      // 自绘确认弹窗（原生 window.confirm 是浏览器默认样式，与设计语言不符）
      const ok = await confirmDialog(
        "目标目录已存在同名文件。\n\n覆盖它吗？",
        "覆盖"
      );
      if (!ok) return;
      try {
        const dest = await invoke<string>("export_to_vault", {
          targetDir: dir,
          sourcePath: filePath,
          content,
          overwrite: true,
        });
        notify(`已覆盖保存至 ${dest}`);
      } catch (e2) {
        notify(`保存失败：${e2}`, "error");
      }
    } else {
      notify(`保存失败：${e}`, "error");
    }
  }
}

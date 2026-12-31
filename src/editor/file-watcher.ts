import { invoke } from "@tauri-apps/api/core";
import { notify } from "../notify";

let warningVisible = false;

/** 注册外部修改监听；降级只提示一次，不阻断文档打开与手动保存。 */
export async function watchFile(path: string): Promise<boolean> {
  try {
    await invoke("watch_file", { path });
    warningVisible = false;
    return true;
  } catch (error) {
    console.error("[files] 外部修改监听注册失败:", error);
    if (!warningVisible) {
      warningVisible = true;
      notify("外部修改监听不可用，编辑期间请留意磁盘中的文件变化。", "warn");
    }
    return false;
  }
}

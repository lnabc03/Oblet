import { invoke } from "@tauri-apps/api/core";
import { platform } from "../platform";
import { notify } from "../notify";
import { currentEditorSettings, resolveTheme } from "../settings/typography";
import { whenMermaidIdle } from "./mermaid";

const nextAnimationFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** 预热视口外的懒装配代码块，再恢复用户滚动位置。 */
async function primeLazyCodeBlocksForPrint() {
  const scroller = document.querySelector<HTMLElement>(".markdown-rendered");
  if (!scroller) return;

  const origin = { left: scroller.scrollLeft, top: scroller.scrollTop };
  // 不用 CSS :has()：项目最低支持 macOS 11，其旧版 WKWebView 可能拒绝该选择器。
  const blocks = Array.from(
    scroller.querySelectorAll<HTMLElement>(".milkdown-code-block")
  ).filter((block) => block.querySelector(".milkdown-code-block-placeholder"));
  for (const block of blocks) {
    block.scrollIntoView({ block: "center", behavior: "auto" });
    for (let frame = 0; frame < 12; frame += 1) await nextAnimationFrame();
  }
  scroller.scrollTo({ ...origin, behavior: "auto" });
  await nextAnimationFrame();
}

let activePrintSnapshotCleanup: (() => void) | null = null;

/** 固化完整文档 DOM，避免打印面板停留期间 Crepe 回收离屏 NodeView。 */
function snapshotDocumentForPrint() {
  activePrintSnapshotCleanup?.();
  const source = document.querySelector<HTMLElement>(
    ".markdown-rendered .ProseMirror"
  );
  if (!source) return;

  const snapshot = source.cloneNode(true) as HTMLElement;
  snapshot.classList.add("ob-print-document-snapshot");
  snapshot.removeAttribute("contenteditable");
  snapshot.setAttribute("aria-hidden", "true");
  source.classList.add("ob-print-document-source");
  source.insertAdjacentElement("afterend", snapshot);
  const cleanup = () => {
    snapshot.remove();
    source.classList.remove("ob-print-document-source");
    if (activePrintSnapshotCleanup === cleanup) activePrintSnapshotCleanup = null;
  };
  activePrintSnapshotCleanup = cleanup;
  // WKWebView 的 afterprint 可能过早触发，下一次导出会主动替换旧快照。
  window.setTimeout(cleanup, 10 * 60_000);
}

/** 使用各平台可用的打印入口导出当前文档。 */
export async function printDocument(
  mountAllCodeBlocks: () => Promise<void>
): Promise<void> {
  if (!platform.isMacOS) {
    await mountAllCodeBlocks();
    await whenMermaidIdle();
    window.print();
    return;
  }

  await primeLazyCodeBlocksForPrint();
  await whenMermaidIdle();
  snapshotDocumentForPrint();
  const settings = currentEditorSettings();
  const effect = platform.effectiveWindowEffect(settings.window_effect);
  const effectOn = effect === platform.windowEffectKey;
  const dark = resolveTheme(settings.theme_mode) === "dark";
  let timer = 0;
  const restore = () => {
    window.clearTimeout(timer);
    window.removeEventListener("afterprint", restore);
    if (effectOn) {
      document.body.classList.add("ob-vibrancy");
      void invoke("set_window_effect", {
        effect: platform.windowEffectKey,
        dark,
      }).catch(() => {
        document.body.classList.remove("ob-vibrancy");
      });
    }
  };
  timer = window.setTimeout(restore, 30_000);
  window.addEventListener("afterprint", restore);
  if (effectOn) {
    document.body.classList.remove("ob-vibrancy");
    await invoke("set_window_effect", { effect: null, dark }).catch(() => {});
  }
  await nextAnimationFrame();
  await nextAnimationFrame();
  void invoke("print_window").catch((error) => {
    restore();
    notify(`打开打印对话框失败：${error}`, "error");
  });
}

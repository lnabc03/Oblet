// Oblet 编辑器装配（Crepe 底座）与文件生命周期
// 流程：取窗口文件 → 读文件 → 建 Crepe → 防抖自动保存 / 平台保存键 → 外部变更监听
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { convertFileSrc } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Crepe } from "@milkdown/crepe";
import { replaceAll, callCommand, $prose } from "@milkdown/utils";
import { editorViewCtx, serializerCtx, commandsCtx } from "@milkdown/core";
import {
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleStrongCommand,
  wrapInHeadingCommand,
  clearTextInCurrentBlockCommand,
  addBlockTypeCommand,
} from "@milkdown/preset-commonmark";
import { toggleStrikethroughCommand } from "@milkdown/preset-gfm";
import { blockConfig } from "@milkdown/plugin-block";
import { findParent, posToDOMRect } from "@milkdown/prose";
import { Plugin, PluginKey, TextSelection } from "@milkdown/prose/state";
import type { EditorView } from "@milkdown/prose/view";
import { Fragment } from "@milkdown/prose/model";
import { languages } from "@codemirror/language-data";
import { LanguageDescription, LanguageSupport, StreamLanguage } from "@codemirror/language";
import {
  currentEditorSettings,
  getSettings,
  initTypography,
  saveSettings,
  resolveTheme,
  switchTypography,
} from "../settings/typography";
import { initSettingsUI } from "../settings/ui";
import { initAppMenu } from "./appmenu";
import { IS_MOBILE } from "../platform";
import { noHoverPointer, obletPlugins } from "./plugins";
import { searchPlugin } from "./search";
import {
  configureHtml,
  configureHtmlRuntime,
  htmlPlugins,
} from "./html";
import { tocPlugin } from "./toc";
import { contextMenuPlugin, openMenu, setExportHandlers, type MenuEntry } from "./contextmenu";
import { exportToVault } from "./vault";
import { normalizeUserDirectoryInput } from "../user-path";
import { toolbarConfig, toggleCallout, toggleHighlight } from "./toolbar";
import { obletCmTheme } from "./cm-theme";
import { renderMermaidPreview, whenMermaidIdle } from "./mermaid";
import { confirmDialog, notify, promptDialog } from "../notify";
import { registerCommand } from "../commands";
import { platform } from "../platform";
const logoUrl = "/logo.png";
import {
  disableEmptyLineBr,
  frontmatterRemark,
  frontmatterSchema,
  frontmatterView,
  taskListSpaceTrim,
  tuneSerialization,
} from "./frontmatter";
// 图片块 alt 保真：覆盖上游 image-block schema（alt 不再被 ratio 槽位吞掉）
import { imageBlockFidelity } from "./image-block";
// v0.7.0 图片：自绘块级图片 node view（占位框/双参数面板/失败占位）+ 共享路径判定
import { imageBlockView, imagePanelEscGuard, setImageEditDocPath } from "./image-edit";
import { imageBlockSchema } from "@milkdown/components/image-block";
import {
  baseNameOf,
  isLocalizableImageSrc,
  pathKey,
  resolveLocalAbs,
} from "./image-paths";
import {
  createTabsModel,
  createTabArrows,
  switchToTab,
  type TabsModel,
  type TabArrows,
} from "./tabs";

interface FilePayload {
  content: string;
  newline: string;
  readonly: boolean;
  readonly_reason: string | null;
}

interface TabsPayload {
  path: string;
  tabs: string[];
  active_index: number;
}

const AUTOSAVE_DELAY = 500; // 十一轮批示写死（原 1000）
const IMAGE_FILE_RE = /\.(?:avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i;

/** 斜杠菜单「图片」项图标（复用 Crepe 内置 imageIcon 的 SVG） */
const IMG_SLASH_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g clip-path="url(#clip0_977_8075)"><path d="M19 5V19H5V5H19ZM19 3H5C3.9 3 3 3.9 3 5V19C3 20.1 3.9 21 5 21H19C20.1 21 21 20.1 21 19V5C21 3.9 20.1 3 19 3ZM14.14 11.86L11.14 15.73L9 13.14L6 17H18L14.14 11.86Z"/></g><defs><clipPath id="clip0_977_8075"><rect width="24" height="24" /></clipPath></defs></svg>`;

/** 路径归一化比较（拖放路径与登记路径可能一个规范化一个不曾） */
function samePath(a: string, b: string) {
  return pathKey(a) === pathKey(b);
}

const nextAnimationFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Crepe 为长文档里的代码块使用 IntersectionObserver 延迟装配 CodeMirror 与公式
 * 预览。打印媒体会展开整篇文档，却不会让视口外占位块进入观察范围，因此先逐个
 * 预热未装配块，再恢复用户的滚动位置。
 */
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
    // IntersectionObserver、Vue NodeView、语言包与公式预览分属数个异步阶段。
    // 留出少量帧让本地资源全部装配；总耗时仍低于离屏块 5 秒的回收延迟。
    for (let frame = 0; frame < 12; frame += 1) {
      await nextAnimationFrame();
    }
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
  // WKWebView 的 afterprint 在系统面板刚打开时就可能触发，不能据此清理；下一次
  // 导出会立即替换旧快照，长时间没有后续导出则延迟回收。
  window.setTimeout(cleanup, 10 * 60_000);
}

// ---- 图片 src 解析（3.7）：网络/data 图原样放行；本地路径经 asset 协议转换 ----
// 相对路径相对当前 md 文件所在目录解析（对齐 Ob/VSCode 惯例）；
// 渲染只影响 DOM src，文档里的 src 原文不动（保真原则的渲染侧体现）。
// v0.7.0 起判定/解析收口到 image-paths.ts（路径编辑/失败占位/批量转换共用）

export async function boot() {
  // 启动计时（性能专题 baseline）：相对 navigationStart 的毫秒数，dev 工具/冒烟脚本可读
  const bootTiming: Record<string, number> = { bootStart: performance.now() };
  (window as unknown as Record<string, unknown>).__obletBootTiming = bootTiming;

  // Rust 侧打点对齐：exe 入口/首窗建成是 epoch ms，用 performance.timeOrigin 折算——
  // exe 入口 → 页面导航开始 = OS 加载 + 单实例检查 + WebView2 运行时初始化（冷启动黑盒）
  void invoke<{ process_start: number; first_window_built: number }>("get_boot_marks")
    .then((m) => {
      if (m.process_start) {
        bootTiming.webviewColdStart = Math.round(performance.timeOrigin - m.process_start);
        if (m.first_window_built) {
          bootTiming.windowBuiltAt = Number(m.first_window_built - m.process_start);
        }
      }
    })
    .catch(() => {});

  const app = document.getElementById("app")!;
  // 并行化：设置、窗口文件和 macOS Finder 冷启动队列同时发 IPC。
  const [, initialPayload, initialOpened] = await Promise.all([
    initTypography(),
    invoke<TabsPayload | null>("get_window_file"),
    invoke<string[]>("take_opened_files").catch(() => []),
  ]);
  bootTiming.settingsAndPayloadReady = performance.now();
  void initSettingsUI(app);

  // 移动端应用菜单（左上角 ☰，appmenu.ts）：触屏上长按右键与选中工具栏互相干扰，
  // 给打开/最近/新建/设置等提供显性常驻入口；appView 在编辑器创建后回填（起始页为 null）
  let appView: EditorView | null = null;
  initAppMenu({
    getView: () => appView,
    openFile: () =>
      (
        window as unknown as { ObletNative?: { pickFile?: () => void } }
      ).ObletNative?.pickFile?.(),
    newNote: () => void createNoteIn(""),
    openPath: (p) => void openPathInTab(p),
    getRecents: async () => (await getSettings()).editor.recent_files ?? [],
  });

  // 初始化 tab 模型与箭头 UI（无论是否有初始文件）
  const tabsModel = createTabsModel([], 0);
  const tabArrows = createTabArrows(document.body);

  // tabCallbacks 在编辑器创建后赋值；空状态路径中为 null
  let tabCallbacks: Parameters<typeof switchToTab>[3] | null = null;

  // Finder 冷启动事件可能早于 WebView。单窗口模式一次登记全部标签；多窗口模式
  // 复用当前空窗打开首个文件，其余文件交回 Rust 创建独立窗口。
  if (initialOpened.length > 0) {
    const multiWindow = currentEditorSettings().allow_multi_window === true;
    let openedInCurrent = false;
    for (const [index, openedPath] of initialOpened.entries()) {
      if (!openedPath) continue;
      if (!multiWindow || (!initialPayload && index === 0)) {
        await invoke("add_tab", { path: openedPath }).catch((e) => {
          notify(`打开失败：${e}`, "error");
        });
        openedInCurrent = true;
      } else {
        await invoke("open_file", { path: openedPath }).catch((e) => {
          notify(`打开失败：${e}`, "error");
        });
      }
    }
    if (openedInCurrent) {
      location.reload();
      return;
    }
  }

  // 新建 Markdown 文件统一入口（起始页按钮 + 右键「新建 Markdown 文档」shell 命令共用）。
  // dir 非空 = 右键传入的目标目录（%V）；为空 = 走设置 new_note_dir → 平台默认目录兜底。
  async function createNoteIn(dir: string) {
    const name = await promptDialog("新建 Markdown 文件", "输入文件名（不含 .md）", "创建");
    if (!name) return;
    // 净化：去非法字符、确保以 .md 结尾
    const clean = name.replace(/[<>:"/\\|?*]/g, "").trimEnd();
    if (!clean) { notify("文件名不能为空", "warn"); return; }
    const fileName = clean.endsWith(".md") ? clean : `${clean}.md`;
    // 目标目录：右键传入目录优先 → 设置 new_note_dir（经规整管线）→ 平台默认目录兜底
    let targetDir = normalizeUserDirectoryInput(dir, IS_MOBILE);
    if (!targetDir.trim()) {
      targetDir = normalizeUserDirectoryInput(
        currentEditorSettings().new_note_dir ?? "",
        IS_MOBILE
      );
    }
    if (!targetDir.trim()) targetDir = await invoke<string>("get_desktop_dir").catch(() => "");
    if (!targetDir.trim()) { notify("无法确定新建目录，请到 设置 → 路径 填写", "warn"); return; }

    const doCreate = (overwrite: boolean) =>
      invoke<string>("create_note", { dir: targetDir, fileName, overwrite });
    let dest: string;
    try {
      dest = await doCreate(false);
    } catch (e) {
      if (String(e) !== "EXISTS") { notify(`创建失败：${e}`, "error"); return; }
      const ok = await confirmDialog(
        `目标目录已存在同名文件：${fileName}\n\n覆盖它吗？`,
        "覆盖"
      );
      if (!ok) return;
      try {
        dest = await doCreate(true);
      } catch (e2) { notify(`创建失败：${e2}`, "error"); return; }
    }

    // 打开：起始页（无编辑器）→ 登记后 reload 走编辑态；编辑态 → 追加 tab 并切换
    if (!tabCallbacks) {
      await invoke<TabsPayload>("add_tab", { path: dest }).catch((e) => notify(`打开失败：${e}`, "error"));
      location.reload();
      return;
    }
    const result = await invoke<TabsPayload>("add_tab", { path: dest }).catch(() => null);
    if (!result) { notify("打开失败", "error"); return; }
    tabArrows.show(result.tabs.length >= 2);
    await switchToTab(tabsModel, result.tabs, result.active_index, tabCallbacks);
  }

  /** 从最近打开剔除路径（文件被外部删除后历史记录自愈） */
  const removeRecent = async (p: string) => {
    try {
      const s = await getSettings();
      const list = s.editor.recent_files ?? [];
      const next = list.filter((x) => !samePath(x, p));
      if (next.length === list.length) return;
      s.editor.recent_files = next;
      await saveSettings(s);
    } catch {
      /* 历史记录是辅助数据，失败静默 */
    }
  };

  // ---- 打开路径到 tab（桌面 add-tab 事件与安卓 Intent 桥共用同一链路） ----
  const openPathInTab = async (newPath: string) => {
    if (!newPath) return;
    // 去重：已在列表中则仅切换
    const existingIdx = tabsModel.paths.findIndex(
      (p) => samePath(p, newPath)
    );
    if (existingIdx >= 0) {
      if (tabCallbacks) {
        await switchToTab(tabsModel, tabsModel.paths, existingIdx, tabCallbacks);
      } else {
        // 空状态：窗口已开且文件在列表中但未初始化编辑器 → reload
        location.reload();
      }
      return;
    }
    // 空状态（编辑器未初始化）：先登记 tab 再 reload 走正常启动。
    // 登记失败（文件已被外部删除等）停留起始页：不 reload、报错、剔除最近记录——
    // 若带病 reload，boot 读文件失败会进无 Esc 链路的红字错误页
    if (!tabCallbacks) {
      try {
        await invoke<TabsPayload>("add_tab", { path: newPath });
      } catch (e) {
        if (String(e) === "NOT_FOUND") {
          notify("文件已被删除或移动，已从最近打开移除", "warn");
          void removeRecent(newPath);
        } else {
          notify(`打开失败：${e}`, "error");
        }
        return;
      }
      location.reload();
      return;
    }
    try {
      const result = await invoke<TabsPayload>("add_tab", { path: newPath });
      tabArrows.show(result.tabs.length >= 2);
      await switchToTab(tabsModel, result.tabs, result.active_index, tabCallbacks);
    } catch (e) {
      if (String(e) === "NOT_FOUND") {
        notify("文件已被删除或移动，已从最近打开移除", "warn");
        void removeRecent(newPath);
      } else {
        notify(`打开失败：${e}`, "error");
      }
    }
  };

  // ---- add-tab 全局事件监听（单实例双击/命令行追加 tab） ----
  await listen("add-tab", (event: { payload: { path: string } }) => {
    void openPathInTab(event.payload?.path);
  });

  // 安卓「打开方式」桥：MainActivity 把 Intent 解析成真实路径后，
  // 轮询等本函数出现再投递（冷启动时 WebView 加载慢于 Intent 到达）
  (window as unknown as Record<string, unknown>).__obletOpenFromIntent = (
    p: string
  ) => {
    void openPathInTab(p);
  };
  // Finder 热启动：队列防止事件早于监听器；多窗口设置由 Rust 统一路由。
  const processOpenedFiles = async () => {
    const paths = await invoke<string[]>("take_opened_files").catch(() => []);
    if (paths.length === 0) return;
    if (currentEditorSettings().allow_multi_window === true) {
      for (const openedPath of paths) {
        if (!openedPath) continue;
        await invoke("open_file", { path: openedPath }).catch((e) => {
          notify(`打开失败：${e}`, "error");
        });
      }
      return;
    }
    let addedWithoutEditor = false;
    for (const openedPath of paths) {
      if (!openedPath) continue;
      try {
        const result = await invoke<TabsPayload>("add_tab", { path: openedPath });
        if (!tabCallbacks) {
          addedWithoutEditor = true;
          continue;
        }
        tabArrows.show(result.tabs.length >= 2);
        await switchToTab(tabsModel, result.tabs, result.active_index, tabCallbacks);
      } catch (e) {
        notify(`打开失败：${e}`, "error");
      }
    }
    if (addedWithoutEditor) location.reload();
  };
  await listen("opened", () => {
    void processOpenedFiles();
  });
  void processOpenedFiles();

  // ---- new-note-at 事件监听（右键「新建 Markdown 文档」转发到运行中的实例） ----
  await listen("new-note-at", (event: { payload: string }) => {
    if (event.payload) void createNoteIn(event.payload);
  });

  if (!initialPayload) {
    // boot 期打开失败（文件被外部删除）跨 reload 的提示
    const bootErr = sessionStorage.getItem("oblet.bootError");
    if (bootErr) {
      sessionStorage.removeItem("oblet.bootError");
      notify(bootErr, "warn");
    }
    // 重置窗口标题（Esc 退回起始页后避免残留旧文件名）
    await getCurrentWindow().setTitle("Oblet").catch(() => {});

    // 初始化空 tab 模型用于 add-tab 接收
    tabsModel.sync([], 0);

    // 不能用 app.innerHTML 赋值：会把 initSettingsUI 追加进 #app 的设置浮层一起抹掉
    // （按钮挂在 body 上幸存，点击时切换的已是脱离文档的节点 → 起始页设置打不开）
    const version = await getVersion().catch(() => "");
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.innerHTML = `
      <img class="empty-logo" src="${logoUrl}" alt="Oblet">
      <p class="empty-title">Oblet</p>
      <div class="empty-actions">
      <button class="empty-new-note">新建 Markdown 文件</button>
      <div class="empty-seg">
      <button class="empty-open-file">打开文件</button><button class="empty-recent">最近打开</button>
      </div></div>
      <p class="empty-version">v${version}</p>
      <p class="empty-author">弋鹓 | lnabc03</p>`;
    app.appendChild(empty);
    // "新建 Markdown 文件"按钮 → 走统一入口（默认目录：设置 new_note_dir → 桌面）
    empty.querySelector(".empty-new-note:not(.empty-open-file):not(.empty-recent)")?.addEventListener("click", async () => {
      await createNoteIn("");
    });
    // 「打开文件」：移动端走 SAF 选择器（ObletNative 桥）；桌面走原生文件对话框
    //（tauri-plugin-dialog）。「最近打开」在按钮下方弹最近列表（与 ☰ 菜单同数据源）
    empty.querySelector(".empty-open-file")?.addEventListener("click", async () => {
      if (IS_MOBILE) {
        (
          window as unknown as { ObletNative?: { pickFile?: () => void } }
        ).ObletNative?.pickFile?.();
        return;
      }
      const picked = await open({
        multiple: false,
        filters: [
          { name: "Markdown", extensions: ["md", "markdown", "mdown", "mkd"] },
        ],
      });
      if (typeof picked === "string") void openPathInTab(picked);
    });
    empty.querySelector(".empty-recent")?.addEventListener("click", async (e) => {
      // currentTarget 只在同步派发期有效，await 后变 null——先取坐标再 await
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const recents = (await getSettings()).editor.recent_files ?? [];
      const entries: MenuEntry[] = recents.length
        ? recents.map((p) => ({
            label: baseNameOf(p) || p,
            enabled: true,
            run: () => void openPathInTab(p),
          }))
        : [{ label: "暂无最近文件", enabled: false }];
      openMenu(r.left, r.bottom + 6, entries);
    });

    // 右键「新建 Markdown 文档」首实例：启动带 --new 目标目录时，直接弹命名框
    const pendingDir = await invoke<string | null>("take_pending_new_dir").catch(() => null);
    if (pendingDir) void createNoteIn(pendingDir);

    // 空窗口拖入 .md
    await getCurrentWindow().onDragDropEvent(async (e) => {
      if (e.payload.type !== "drop") return;
      const md = e.payload.paths.find((p) => p.toLowerCase().endsWith(".md"));
      if (!md) return;
      try {
        const result = await invoke<TabsPayload>("add_tab", { path: md });
        tabsModel.sync(result.tabs, result.active_index);
        location.reload();
      } catch (err) {
        notify(`打开失败：${err}`, "error");
      }
    });
    bootTiming.emptyStateReady = performance.now();
    return;
  }

  // 初始化 tab 列表
  tabsModel.sync(initialPayload.tabs, initialPayload.active_index);

  let path = initialPayload.path;
  let payload: FilePayload;
  try {
    payload = await invoke<FilePayload>("read_file", { path });
  } catch {
    // 窗口登记的文件在 App 关闭期间被外部删除/移动：清登记、退欢迎页、提示。
    // 否则进红字错误页——那里没有 Esc 链路，返回键也只能退后台
    await invoke("clear_window_file").catch(() => {});
    // await 剔除完成再 reload——否则 reload 杀死进行中的 IPC，历史记录删不掉
    await removeRecent(path);
    sessionStorage.setItem("oblet.bootError", "文件已被删除或移动，已从最近打开移除");
    location.reload();
    return;
  }
  bootTiming.fileRead = performance.now();

  /** 图片 DOM src 解析：远程原样；本地绝对/相对路径转 asset 协议。
   *  闭包读的是 let path，拖入换文件后 replaceAll 重渲染自动跟随新目录 */
  const toDomUrl = (src: string): string => {
    const abs = resolveLocalAbs(src, path);
    return abs ? convertFileSrc(abs) : src;
  };
  configureHtmlRuntime({
    docPath: () => path,
    toDomUrl,
    openPath: (target) => openPathInTab(target),
  });
  // 图片路径编辑/失败占位插件的文档路径取值器（拖入换文件后闭包 path 更新即跟随）
  setImageEditDocPath(() => path);

  // 编辑器容器：对齐 Ob 阅读视图类名
  const host = document.createElement("div");
  host.className = "markdown-rendered";
  app.appendChild(host);

  // 只读横幅（拖入换文件时按新文件的只读状态增删）
  let banner: HTMLElement | null = null;
  const updateBanner = () => {
    if (payload.readonly_reason) {
      if (!banner) {
        banner = document.createElement("div");
        banner.className = "readonly-banner";
        app.prepend(banner);
      }
      banner.textContent = payload.readonly_reason;
    } else {
      banner?.remove();
      banner = null;
    }
  };
  updateBanner();

  // ---- 保存状态机 ----
  let dirty = false;
  let saving = false;
  let pendingSave = false;
  let suppressSave = false; // replaceAll 期间不触发自动保存
  let saveTimer: number | undefined;
  // 内容与磁盘一致的判定基准（getMarkdown 总是 LF，比较前归一化）
  let lastContent = payload.content.replace(/\r\n/g, "\n");

  /** 立即保存；返回是否成功（只读视为成功——无需保存） */
  const flushSave = async (): Promise<boolean> => {
    if (payload.readonly || !crepe) return true;
    if (saving) {
      pendingSave = true;
      return true;
    }
    const md = crepe.getMarkdown();
    // 内容与磁盘一致：不写回（未编辑不写回的最后防线）
    if (md === lastContent) {
      dirty = false;
      return true;
    }
    saving = true;
    try {
      await invoke("write_file", { path, content: md, newline: payload.newline });
      lastContent = md;
      dirty = false;
      return true;
    } catch (e) {
      console.error("保存失败:", e);
      notify(`保存失败：${e}`, "error");
      return false;
    } finally {
      saving = false;
      if (pendingSave) {
        pendingSave = false;
        void flushSave();
      }
    }
  };

  const scheduleSave = () => {
    dirty = true;
    // 自动保存开关走设置；延迟按十一轮批示写死 500ms
    const ed = currentEditorSettings();
    if (ed.auto_save === false) return;
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => void flushSave(), AUTOSAVE_DELAY);
  };

  // ---- tab 切换桥接（闭包暴露给 tabs.ts 的 switchToTab） ----
  tabCallbacks = {
    getCrepe: () => crepe,
    getSuppressSave: () => suppressSave,
    setSuppressSave: (v: boolean) => { suppressSave = v; },
    getDirty: () => dirty,
    setDirty: (v: boolean) => { dirty = v; },
    getLastContent: () => lastContent,
    setLastContent: (v: string) => { lastContent = v; },
    getPayload: () => ({ newline: payload.newline, readonly: payload.readonly, readonly_reason: payload.readonly_reason }),
    setPayload: (p: { newline: string; readonly: boolean; readonly_reason: string | null }) => {
      payload.newline = p.newline;
      payload.readonly = p.readonly;
      payload.readonly_reason = p.readonly_reason;
    },
    updateBanner,
    setPath: (p: string) => { path = p; },
    clearSearch: () => {
      // 清空搜索高亮状态（如果搜索插件暴露了清理方法）
      // searchPlugin 暂无公开 clear API，通过关闭搜索浮层来清理
      document.querySelector(".ob-search")?.remove();
      document.querySelectorAll(".ob-search-highlight").forEach((el) => {
        const parent = el.parentNode;
        if (parent) {
          parent.replaceChild(document.createTextNode(el.textContent || ""), el);
          parent.normalize();
        }
      });
    },
  };

  // 初始化活跃 tab 的缓存
  tabsModel.updateCurrent({
    content: payload.content.replace(/\r\n/g, "\n"),
    newline: payload.newline,
    readonly: payload.readonly,
    readonly_reason: payload.readonly_reason,
    dirty: false,
  });

  /** 按相对位置切标签：命令与箭头 UI 共用，空列表时静默忽略。 */
  const switchTabBy = (delta: number) => {
    if (!tabCallbacks || tabsModel.count === 0) return;
    const target =
      (tabsModel.activeIndex + delta + tabsModel.count) % tabsModel.count;
    void switchToTab(tabsModel, tabsModel.paths, target, tabCallbacks).then(() => {
      tabArrows.show(tabsModel.count >= 2);
    });
  };

  // 注册 tab 导航快捷键
  registerCommand({
    id: "next-tab",
    title: "切换到下一个标签页",
    defaultCombo: platform.shortcutFor("next-tab"),
    run: () => switchTabBy(1),
  });

  registerCommand({
    id: "prev-tab",
    title: "切换到上一个标签页",
    defaultCombo: platform.shortcutFor("prev-tab"),
    run: () => switchTabBy(-1),
  });

  // 箭头点击事件
  tabArrows.onLeftClick(() => switchTabBy(-1));
  tabArrows.onRightClick(() => switchTabBy(1));
  tabArrows.show(tabsModel.count >= 2);

  // 平台默认保存键（经命令注册表统一派发，键位可在设置中覆盖）
  registerCommand({
    id: "save",
    title: "保存",
    defaultCombo: platform.shortcutFor("save"),
    run: () => {
      window.clearTimeout(saveTimer);
      void flushSave();
    },
  });

  // 平台默认另存键（批次 7 细节调整：进快捷键列表，可改键）
  registerCommand({
    id: "save-vault",
    title: "另存",
    defaultCombo: platform.shortcutFor("save-vault"),
    run: () => void exportToVault(path, crepe.getMarkdown()),
  });

  const crepe = new Crepe({
    root: host,
    defaultValue: payload.content,
    features: {
      [Crepe.Feature.AI]: false,
      [Crepe.Feature.TopBar]: false,
      [Crepe.Feature.Placeholder]: false, // 关掉空行 "Please enter" 提示
    },
    featureConfigs: {
      [Crepe.Feature.CodeMirror]: {
        // 块级公式（$$ 在模型里是 language=LaTeX 的代码块）：
        // Crepe latex 特性自带 KaTeX 预览渲染，这里只需默认隐藏源码编辑栏，
        // 点工具栏 Edit 才展开
        previewOnlyByDefault: true,
        // 语言列表：Crepe 不传 languages 时会以空数组覆盖组件默认配置，
        // 导致语言选择弹出空白——显式传入 language-data 全量预设（高亮按需懒加载）
        // + mermaid（无 CM 语法包，给空 stream 语言纯占位让候选列表能选到；
        //   LanguageDescription.of 必填 load/support 之一，漏了会在启动时抛 RangeError）
        languages: [
          ...languages,
          LanguageDescription.of({
            name: "mermaid",
            alias: ["mmd"],
            // token 必须消费字符推进 stream（StreamParser 契约），空转会被 CM 判为死循环抛
            // "Stream parser failed to advance stream"，连带代码块组件挂载失败、mermaid 预览出不来
            support: new LanguageSupport(
              StreamLanguage.define({
                token: (stream) => {
                  stream.next();
                  return null;
                },
              })
            ),
          }),
        ],
        // 多主题一期 1C：覆盖默认 oneDark——全 CSS 变量驱动（--ctp-*），
        // 深浅切换零重配置自动跟随（见 cm-theme.ts）
        theme: obletCmTheme,
        // Mermaid 图表预览（mermaid.ts）：latex 特性 wrap 后非 latex 语言落到这里；
        // crepe feature 加载顺序 code-mirror 先于 latex，故本配置会被 latex 包成 prev，互不顶掉
        renderPreview: renderMermaidPreview,
      },
      // 斜杠菜单删减（项配置为 null 即不列出，语法本身不受影响）：
      // 去掉 Quote/Divider/H4-H6/Image/Math，保留 Text、H1-H3、三种列表、Code、Table
      [Crepe.Feature.BlockEdit]: {
        // 触屏设备编辑器左侧留白窄（约 72px），默认 offset 16 会把 66px 宽的
        // 手柄推出左屏外（实测 left=-10）；无悬停设备贴边放（offset 0 正好落进留白）
        blockHandle: {
          getOffset: () => (noHoverPointer() ? 0 : 16),
        },
        textGroup: { h4: null, h5: null, h6: null, quote: null, divider: null },
        advancedGroup: { image: null, math: null },
        // v0.7.0：图片入口回归——插入空图片块，渲染为占位框（「设置图片」按钮
        // 弹双参数面板填 alt 与路径；双参数面板/占位框实现见 image-edit.ts）
        buildMenu: (builder) => {
          builder.getGroup("advanced").addItem("image-placeholder", {
            label: "Image",
            icon: IMG_SLASH_ICON,
            onRun: (ctx) => {
              const commands = ctx.get(commandsCtx);
              commands.call(clearTextInCurrentBlockCommand.key);
              commands.call(addBlockTypeCommand.key, {
                nodeType: imageBlockSchema.type(ctx),
              });
            },
          });
        },
      },
      // 快捷操作栏追加：==高亮== 开关 + callout 包裹（见 toolbar.ts）
      [Crepe.Feature.Toolbar]: toolbarConfig,
      // 图片：本地路径（绝对/相对）经 asset 协议渲染（块级与行内共用此钩子）
      [Crepe.Feature.ImageBlock]: {
        proxyDomURL: toDomUrl,
        // 粘贴/拖入图片落盘：Crepe 默认 blob: 内存 URL 保存后重开即失效，
        // 复制到 md 同目录 assets/ 并返回相对引用（对齐 Obsidian 附件行为）
        onUpload: async (file: File) => {
          const data = Array.from(new Uint8Array(await file.arrayBuffer()));
          return await invoke<string>("save_image_asset", {
            name: file.name || "image.png",
            data,
          });
        },
      },
    },
  });

  // 只有真实用户编辑才标脏：插件自动修正（trailing 补尾段、列表重编号等）
  // 走 appendTransaction，其事务带 appendedTransaction 元数据，过滤掉；
  // 打字/粘贴/撤销/工具栏命令都是直接派发的事务，正常标脏
  const userEditTracker = $prose(
    () =>
      new Plugin({
        key: new PluginKey("oblet-user-edit-tracker"),
        appendTransaction(trs) {
          if (
            !suppressSave &&
            !payload.readonly &&
            trs.some(
              (tr) => tr.docChanged && tr.getMeta("appendedTransaction") == null
            )
          ) {
            scheduleSave();
          }
          return null;
        },
      })
  );

  crepe.addFeature((editor) =>
    editor
      .use(obletPlugins)
      .use(imageBlockFidelity.ctx)
      .use(imageBlockFidelity.node)
      .use(imageBlockView)
      .use(imagePanelEscGuard)
      .use(frontmatterSchema.node)
      .use(frontmatterSchema.ctx)
      .use(frontmatterView)
      .use(frontmatterRemark.options)
      .use(frontmatterRemark.plugin)
      .use(taskListSpaceTrim.options)
      .use(taskListSpaceTrim.plugin)
      .use(userEditTracker)
      .use(searchPlugin)
      .use(tocPlugin)
      .use(contextMenuPlugin)
      .use(htmlPlugins)
      .use(disableEmptyLineBr)
  );

  // 序列化保真（必须在 create 前的 config 阶段生效）
  crepe.editor.config(tuneSerialization);
  crepe.editor.config(configureHtml);
  // 块手柄活动节点过滤修正：Crepe 原版只用 findParent 查祖先链，但 math_inline
  // 是行内节点不在祖先链上——坐标落在 KaTeX 元素内时 nodeAt 返回 math_inline
  // 本身，手柄就以公式 span 为基准定位（叠在行文字上而非块左侧）。
  // 补上“节点本身”判断（selectRootNodeByDom 对 false 会自动上探父块）。
  // 注意自身判断只针对 math_inline：table/blockquote 是期望的活动节点
  // （上探终点），否掉会让上探冲出文档根导致手柄永不显示。
  crepe.editor.config((ctx) => {
    ctx.set(blockConfig.key, {
      filterNodes: (pos, node) => {
        if (node.type.name === "math_inline") return false;
        if (
          findParent((n) =>
            ["table", "blockquote", "math_inline"].includes(n.type.name)
          )(pos)
        )
          return false;
        return true;
      },
    });
  });

  await crepe.create();
  const editorView = crepe.editor.ctx.get(editorViewCtx);
  appView = editorView;
  bootTiming.crepeCreated = performance.now();
  // 移动端选区工具栏与系统浮动操作菜单叠屏（两者都定位在选区上方，系统菜单
  // 盖住 Crepe 工具栏致其不可点）：floating-ui 每次定位（style 属性变化）后
  // 把 Crepe 工具栏改到选区下方，系统菜单留上方，两者皆可用。
  // 注意工具栏 absolute 定位在 .milkdown 容器内（offsetParent 非 body），
  // 视口坐标必须换算成容器坐标再写 style.top
  if (IS_MOBILE) {
    let tries = 0;
    const armToolbarShift = () => {
      const tb = document.querySelector<HTMLElement>(".milkdown-toolbar");
      if (!tb) {
        // 工具栏元素首次更新时才挂载，等它出现
        if (tries++ < 60) window.setTimeout(armToolbarShift, 250);
        return;
      }
      let adjusting = false;
      const adjust = () => {
        if (adjusting || tb.dataset.show !== "true") return;
        const { from, to } = editorView.state.selection;
        if (from === to) return;
        const rect = posToDOMRect(editorView, from, to);
        const desiredClient = Math.min(
          rect.bottom + 8,
          window.innerHeight - tb.offsetHeight - 8
        );
        const parentTop = tb.offsetParent instanceof HTMLElement
          ? tb.offsetParent.getBoundingClientRect().top
          : 0;
        const desired = desiredClient - parentTop;
        const cur = parseFloat(tb.style.top || "0");
        if (Number.isFinite(cur) && Math.abs(cur - desired) > 2) {
          adjusting = true;
          tb.style.top = `${desired}px`;
          adjusting = false;
        }
      };
      new MutationObserver(adjust).observe(tb, {
        attributes: true,
        attributeFilter: ["style", "data-show"],
      });
    };
    armToolbarShift();
  }
  if (payload.readonly) crepe.setReadonly(true);
  // 末尾空段落不落地：trailing 插件为"文末可点击"在列表/表格/代码块结尾后
  // 自动补一个空段落，序列化会多出 EOF 空行——既污染原文，又击穿 flushSave
  // "内容与磁盘一致不写回"的防线（仅打开就更新 mtime）。在序列化出口统一剥除：
  // 解析侧本就不为尾部空行生成节点，剥除后往返字节级稳定；编辑中用户回车
  // 产生的末尾空段落同型处理（markdown 语义折叠多余空行，视觉无差）。
  crepe.editor.action((ctx) => {
    ctx.update(serializerCtx, (prev) => (doc) => {
      let md = prev(doc);
      let n = 0;
      for (let i = doc.childCount - 1; i >= 0; i--) {
        const c = doc.child(i);
        if (c.type.name === "paragraph" && c.content.size === 0) n++;
        else break;
      }
      while (n > 0 && md.endsWith("\n\n")) {
        md = md.slice(0, -1);
        n--;
      }
      return md;
    });
  });
  // Crepe.create 期间 Milkdown 内部可能产生修正事务（如 schema 规范化），
  // userEditTracker 的 appendTransaction 钩子会误判为"用户编辑"置 dirty=true。
  // 创建完毕后重置，后续只有真实编辑才标脏；一并清掉已排上的自动保存定时器，
  // 否则它会带着 create 期的瞬态内容在 500ms 后误触发一次落盘
  dirty = false;
  window.clearTimeout(saveTimer);
  await invoke("watch_file", { path });

  // 格式化快捷键（十轮 #4）：经命令注册表统一派发（捕获阶段拦截 + preventDefault，
  // PM 收不到按键，不会与 Milkdown 内置 Mod-b/Mod-i 重复触发）；默认组合可在设置中覆盖。
  // 只读文件全部静默放行（命令会真实改文档，不能靠 PM editable 挡）
  const editable = () => !payload.readonly;
  registerCommand({
    id: "bold",
    title: "加粗",
    defaultCombo: platform.shortcutFor("bold"),
    run: () => {
      if (editable()) crepe.editor.action(callCommand(toggleStrongCommand.key));
    },
  });
  registerCommand({
    id: "italic",
    title: "斜体",
    defaultCombo: platform.shortcutFor("italic"),
    run: () => {
      if (editable()) crepe.editor.action(callCommand(toggleEmphasisCommand.key));
    },
  });
  registerCommand({
    id: "inline-code",
    title: "行内代码",
    defaultCombo: platform.shortcutFor("inline-code"),
    run: () => {
      if (editable()) crepe.editor.action(callCommand(toggleInlineCodeCommand.key));
    },
  });
  registerCommand({
    id: "strikethrough",
    title: "删除线",
    defaultCombo: "Ctrl+K",
    run: () => {
      if (editable()) crepe.editor.action(callCommand(toggleStrikethroughCommand.key));
    },
  });
  registerCommand({
    id: "highlight",
    title: "高亮",
    defaultCombo: platform.shortcutFor("highlight"),
    run: () => {
      if (editable())
        crepe.editor.action((ctx) => toggleHighlight(ctx.get(editorViewCtx)));
    },
  });
  registerCommand({
    id: "callout",
    title: "Callout 包裹",
    defaultCombo: platform.shortcutFor("callout"),
    run: () => {
      if (editable())
        crepe.editor.action((ctx) =>
          toggleCallout(ctx.get(editorViewCtx), "note", { revertAnyType: true })
        );
    },
  });
  // 选中当前行：PM 的"行"= 光标所在文本块内容（软换行的视觉行不可寻址）；
  // 选区跨块时覆盖首尾块的全部内容。只读也允许（纯选区操作不改文档）
  registerCommand({
    id: "select-line",
    title: "选中当前行",
    defaultCombo: "Ctrl+D",
    run: () => {
      crepe.editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const { $from, $to } = view.state.selection;
        view.dispatch(
          view.state.tr.setSelection(
            TextSelection.create(view.state.doc, $from.start(), $to.end())
          )
        );
        view.focus();
      });
    },
  });
  for (let level = 1; level <= 6; level++) {
    registerCommand({
      id: `heading-${level}`,
      title: `${level} 级标题`,
      defaultCombo: platform.shortcutFor("heading", level),
      remappable: false, // 十二轮批示：标题键位写死，不进设置列表
      run: () => {
        if (!editable()) return;
        crepe.editor.action((ctx) => {
          // toggle 语义：已是该级标题 → 切回正文（level 0 → setBlockType(paragraph)）
          const view = ctx.get(editorViewCtx);
          const parent = view.state.selection.$from.parent;
          const cur = parent.type.name === "heading" ? parent.attrs.level : 0;
          callCommand(wrapInHeadingCommand.key, cur === level ? 0 : level)(ctx);
        });
      },
    });
  }

  // 自动化验证钩子（repro-dist/repro-webview 专用）：合成键盘事件无法驱动 DOM 选区
  // （浏览器忽略非可信按键的默认行为），选区建立与序列化断言经此句柄进行
  (window as unknown as Record<string, unknown>).__oblet = {
    /** 启动计时（性能专题 baseline） */
    bootTiming,
    selectLastParagraph: () =>
      crepe.editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const doc = view.state.doc;
        let pos = -1;
        doc.descendants((node, p) => {
          if (node.type.name === "paragraph") pos = p;
        });
        if (pos < 0) return;
        const node = doc.nodeAt(pos)!;
        view.dispatch(
          view.state.tr.setSelection(
            TextSelection.create(doc, pos + 1, pos + 1 + node.content.size)
          )
        );
        view.focus();
      }),
    getMarkdown: () => crepe.getMarkdown(),
    /** 主题切换冒烟（多主题一期）：走正式保存+广播链路 */
    testSetTheme: (mode: "dark" | "light" | "system" | null) =>
      switchTypography({ theme_mode: mode }),
    /** 主题身份切换冒烟（多主题二期）：走正式保存+广播链路 */
    testSetThemeId: (id: string | null) =>
      switchTypography({ theme_id: id }),
    /** 双引擎图表冒烟：走正式设置保存+广播链路 */
    testSetDiagramEngine: (engine: "mermaid" | "pele" | null) =>
      switchTypography({ diagram_engine: engine }),
    /** 重置文档（验证脚本用）：多段测试同窗口连续跑时避免状态污染 */
    reset: (content: string) =>
      crepe.editor.action(replaceAll(content)),
    /** v0.6.0 验证钩子：驱动 rename_file 并同步本地缓存（跳过 promptDialog，冒烟用） */
    testRename: async (newName: string) => {
      const result = await invoke<TabsPayload>("rename_file", {
        oldPath: path,
        newName,
      });
      tabsModel.renamePath(path, result.tabs, result.active_index);
      path = result.path;
      return result;
    },
    /** 批次 7.1 验证钩子：驱动真实导出链路（菜单同款 handler） */
    testExportVault: () => exportToVault(path, crepe.getMarkdown()),
    /** v0.7.0 验证钩子：驱动真实批量转相对路径链路（菜单同款 handler） */
    testLocalizeImages: () => localizeImages(),
    /** 批次 7.1 验证钩子：写 vault_dir 并刷新设置缓存（模拟设置面板保存） */
    testSetVaultDir: async (dir: string | null) => {
      const s = await invoke<{ editor: Record<string, unknown> }>("get_settings");
      s.editor.vault_dir = dir;
      await invoke("save_settings", { settings: s });
      await initTypography(); // 幂等：重新读盘应用 + 刷新 currentEditorSettings 缓存
    },
    /** 批次 7.3 验证钩子：tab 信息 */
    tabs: {
      count: () => tabsModel.count,
      activeIndex: () => tabsModel.activeIndex,
      activePath: () => tabsModel.activePath,
      paths: () => tabsModel.paths,
    },
    /** 悬浮 TOC 验证钩子（读插件 DOM，不触内部状态） */
    toc: {
      count: () => document.querySelectorAll(".ob-toc-item").length,
      items: () =>
        Array.from(document.querySelectorAll<HTMLElement>(".ob-toc-item")).map((el) => ({
          text: el.querySelector(".ob-toc-item-text")?.textContent ?? "",
          depth: el.dataset.actualDepth,
          active: el.dataset.active === "true",
        })),
      activeIndex: () => {
        const el = document.querySelector<HTMLElement>('.ob-toc-item[data-active="true"]');
        return el ? Number(el.dataset.index) : -1;
      },
    },
  };

  // Esc：多 tab → 关当前 tab；单 tab → 退起始页（有未保存内容时弹确认）。
  // 设置面板开时其 Esc handler 会 stopImmediatePropagation，这里不会收到事件。
  // 确认弹窗/提示框开时有自己的 Esc handler 也会吞事件。
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    // 二次保险：弹窗/提示框打开时不抢
    if (document.querySelector(".ob-confirm-overlay")) return;
    e.preventDefault();
    e.stopPropagation();
    (async () => {
      // 多 tab：关闭当前 tab
      if (tabsModel.count > 1) {
        if (dirty && !payload.readonly) {
          const autoSave = currentEditorSettings().auto_save;
          if (autoSave === false) {
            const choice = await confirmDialog("有未保存的更改，关闭前要保存吗？", "保存", "丢弃");
            if (choice === null) return;
            if (choice) {
              window.clearTimeout(saveTimer);
              if (!(await flushSave())) return;
            }
          } else {
            window.clearTimeout(saveTimer);
            if (!(await flushSave())) return;
          }
        }
        const curIdx = tabsModel.activeIndex;
        const result = await invoke<TabsPayload | null>("remove_tab", { index: curIdx });
        if (!result) {
          // 无剩余 tab → 退起始页
          await invoke("clear_window_file");
          location.reload();
          return;
        }
        tabArrows.show(result.tabs.length >= 2);
        await switchToTab(tabsModel, result.tabs, result.active_index, tabCallbacks!);
        return;
      }
      // 单 tab：退起始页
      if (dirty && !payload.readonly) {
        const choice = await confirmDialog("有未保存的更改，返回起始页前要保存吗？", "保存", "丢弃");
        if (choice === null) return;
        if (choice) {
          window.clearTimeout(saveTimer);
          if (!(await flushSave())) return;
        }
      }
      await invoke("clear_window_file");
      location.reload();
    })();
  }, true);

  // 批次 7 导出动作注入右键菜单（菜单插件拿不到这里的 path/crepe 闭包）
  // 打印前强制挂载全部代码块：Crepe 的 CM 实例由 IntersectionObserver 懒挂载
  // （视口外只有无高亮的 placeholder <pre>，离开视口 5s 后还会拆回 placeholder），
  // 不处理则打印页里只有视口附近的代码块带高亮。快速滚一遍全文触发挂载后回位，
  // 在 5s teardown 窗口内完成打印（print 对话框阻塞 JS，期间不会 teardown）
  const mountAllCodeBlocks = async (): Promise<void> => {
    const scroller = document.querySelector<HTMLElement>(".markdown-rendered");
    if (!scroller) return;
    const prev = scroller.scrollTop;
    const step = Math.max(200, Math.floor(scroller.clientHeight * 0.8));
    for (let y = 0; y < scroller.scrollHeight; y += step) {
      scroller.scrollTop = y;
      // IO 回调与 CM 首渲染都要等帧
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    scroller.scrollTop = prev;
    // 等 placeholder 清零 + 按需加载的语言包落地
    for (let i = 0; i < 20 && document.querySelector(".milkdown-code-block-placeholder"); i++)
      await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 300));
  };
  const doPrint = () => {
    void (async () => {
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
      void invoke("print_window").catch((err) => {
        restore();
        notify(`打开打印对话框失败：${err}`, "error");
      });
    })();
  };
  // v0.6.0 重命名当前文档：预填原文件名（去 .md），Rust rename_file 落盘并同步
  // 所有窗口 tab 路径与内容哈希，本地迁移缓存 key + path 闭包，监听自动适配（目录不变）
  const doRename = async () => {
    const oldName = baseNameOf(path).replace(/\.md$/i, "");
    const name = await promptDialog(
      "重命名文档",
      "输入新文件名（不含 .md）",
      "重命名",
      "取消",
      oldName
    );
    if (!name) return;
    const clean = name.replace(/[<>:"/\\|?*]/g, "").trimEnd();
    if (!clean) {
      notify("文件名不能为空", "warn");
      return;
    }
    try {
      const result = await invoke<TabsPayload>("rename_file", {
        oldPath: path,
        newName: clean,
      });
      tabsModel.renamePath(path, result.tabs, result.active_index);
      path = result.path;
      void invoke("watch_file", { path: result.path }).catch(() => {});
      notify("已重命名");
    } catch (e) {
      if (String(e) === "EXISTS") notify("目标已存在同名文件", "warn");
      else notify(`重命名失败：${e}`, "error");
    }
  };
  // v0.7.0 右键「转换图片为相对路径（assets/）」：扫描文档内本地绝对路径图片
  // 及 assets/ 外的相对路径图片（块级+行内），统一按文档目录解析为绝对源路径后交给
  // Rust 复制（同内容复用、异内容 -1 后缀、逐源去重）。成功的引用单事务改写 src
  // （可 Ctrl+Z 撤销、自动保存自然生效），失败的保留原样并汇总
  const localizeImages = async () => {
    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
    if (!view) return;
    const targets: { pos: number; src: string }[] = [];
    view.state.doc.descendants((node, pos) => {
      const src = (node.attrs.src as string) ?? "";
      if (
        (node.type.name === "image-block" || node.type.name === "image") &&
        isLocalizableImageSrc(src, path)
      ) {
        const abs = resolveLocalAbs(src, path);
        if (abs) targets.push({ pos, src: abs });
      }
      return true;
    });
    if (!targets.length) {
      notify("没有需要转换的图片");
      return;
    }
    interface LocalizeItem {
      source: string;
      target: string | null;
      error: string | null;
    }
    try {
      const items = await invoke<LocalizeItem[]>("localize_image_assets", {
        sources: [...new Set(targets.map((t) => t.src))],
      });
      const map = new Map(
        items.filter((i) => i.target).map((i) => [i.source, i.target as string])
      );
      const failed = items.filter((i) => i.error);
      // setNodeAttribute 只改属性不动文档结构，同一事务内 pos 稳定
      if (map.size) {
        const tr = view.state.tr;
        for (const t of targets) {
          const rel = map.get(t.src);
          if (rel) tr.setNodeAttribute(t.pos, "src", rel);
        }
        view.dispatch(tr);
      }
      const okCount = targets.filter((t) => map.has(t.src)).length;
      if (failed.length) {
        notify(
          `已转换 ${okCount} 张，跳过 ${failed.length} 张：${failed[0].error}（${failed[0].source}）`,
          "warn"
        );
      } else {
        notify(`已转换 ${okCount} 张图片到 assets/`);
      }
    } catch (e) {
      notify(`转换图片失败：${e}`, "error");
    }
  };
  setExportHandlers({
    // 7.1 保存至 Vault：复制语义以编辑器当前内容为准（getMarkdown 与 Ctrl+S 同源）
    vault: () => void exportToVault(path, crepe.getMarkdown()),
    // 7.2 导出 PDF：跟随当前深浅模式打印（2026-09-09 用户拍板，替代一期的强制浅色——
    // print-color-adjust: exact 已在基座设置，深色底色无需用户开"背景图形"即可上纸）
    // D9：移动端 window.print() 链路在 Android WebView 行为不同，初版隐藏入口
    print: IS_MOBILE ? undefined : doPrint,
    // v0.6.0 重命名文档：同目录改名（预填原文件名），Rust 同步 tab 路径/哈希，本地迁移缓存
    rename: () => void doRename(),
    // v0.7.0 转换图片为相对路径（assets/）
    localizeImages: () => void localizeImages(),
    getDocPath: () => path,
  });
  // Ctrl+P 接管系统打印：统一走 doPrint（浅色 swap + 代码块全挂载），可改键。
  // 移动端不注册（D9 初版隐藏导出 PDF）
  if (!IS_MOBILE) {
    registerCommand({
      id: "print",
      title: "导出为 PDF",
      defaultCombo: platform.shortcutFor("print"),
      run: doPrint,
    });
  }
  // CDP 冒烟钩子：打印挂载逻辑本体（repro-print-hl 验证用）
  (
    (window as unknown as Record<string, unknown>).__oblet as Record<string, unknown>
  ).testMountCodeBlocks = mountAllCodeBlocks;

  // 外链点击调系统默认浏览器：webview 对 target=_blank 不处理（悬浮窗网址点击无响应）。
  // 只劫持浮层里的链接（链接预览悬浮窗等）；正文 .ProseMirror 内的 a 是编辑态，
  // 点击是定位光标，不能拦。capture 阶段拦截，抢在浮层自身处理器之前
  document.addEventListener(
    "click",
    (e) => {
      const el = e.target;
      if (!(el instanceof Element)) return;
      const a = el.closest("a[href]");
      if (!a || a.closest(".ProseMirror")) return;
      const href = a.getAttribute("href") || "";
      if (!/^https?:\/\//i.test(href)) return;
      e.preventDefault();
      e.stopPropagation();
      invoke("open_url", { url: href }).catch((err) =>
        notify(`打开链接失败：${err}`, "error")
      );
    },
    true
  );

  // ---- 外部变更：无脏内容自动重载，有则提示 ----
  const winLabel = getCurrentWindow().label;
  await listen(`file-changed:${winLabel}`, async () => {
    if (!dirty && !saving) {
      let fresh: FilePayload;
      try {
        fresh = await invoke<FilePayload>("read_file", { path });
      } catch {
        notify("文件已被外部删除或移动。", "warn");
        return;
      }
      payload.newline = fresh.newline;
      lastContent = fresh.content.replace(/\r\n/g, "\n");
      suppressSave = true;
      crepe.editor.action(replaceAll(fresh.content));
      suppressSave = false;
    } else {
      notify("文件已被外部修改，当前有未保存内容，未自动重载。", "warn");
    }
  });

  // ---- 原生文件拖入：Markdown 切换 tab；图片复制进 assets 并插入块 ----
  // Tauri 开启原生拖放处理器后会消费 Finder 文件事件，WebView 收不到 HTML5
  // DragEvent，因此图片不能只依赖 Crepe 的 onUpload。
  await getCurrentWindow().onDragDropEvent(async (e) => {
    if (e.payload.type !== "drop") return;
    const md = e.payload.paths.find((p) => p.toLowerCase().endsWith(".md"));
    if (!md) {
      const images = e.payload.paths.filter((candidate) =>
        IMAGE_FILE_RE.test(candidate)
      );
      if (!images.length) return;
      if (payload.readonly) {
        notify("当前文件为只读，不能插入图片。", "warn");
        return;
      }

      try {
        const sources: string[] = [];
        for (const sourcePath of images) {
          sources.push(
            await invoke<string>("import_image_asset", { sourcePath })
          );
        }
        const scaleFactor = await getCurrentWindow().scaleFactor();
        const point = e.payload.position.toLogical(scaleFactor);
        crepe.editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const image = view.state.schema.nodes["image-block"];
          if (!image) throw new Error("编辑器没有图片块类型");
          const insertAt =
            view.posAtCoords({ left: point.x, top: point.y })?.pos ??
            view.state.selection.from;
          const nodes = sources.flatMap((src) => {
            const node = image.createAndFill({ src, caption: "", ratio: 1 });
            return node ? [node] : [];
          });
          if (!nodes.length) return;
          view.dispatch(
            view.state.tr
              .replaceWith(insertAt, insertAt, Fragment.fromArray(nodes))
              .scrollIntoView()
          );
        });
      } catch (err) {
        notify(`插入图片失败：${err}`, "error");
      }
      return;
    }
    if (samePath(md, path)) return;

    // 去重：已在列表中则仅切换
    const existingIdx = tabsModel.paths.findIndex((p) => samePath(p, md));
    if (existingIdx >= 0) {
      await switchToTab(tabsModel, tabsModel.paths, existingIdx, tabCallbacks!);
      return;
    }

    // 先落盘当前文件；保存失败则不追加，避免丢内容
    window.clearTimeout(saveTimer);
    if (dirty && !(await flushSave())) {
      notify("当前文件保存失败，未打开新文件。", "error");
      return;
    }

    try {
      const result = await invoke<TabsPayload>("add_tab", { path: md });
      tabArrows.show(result.tabs.length >= 2);
      await switchToTab(tabsModel, result.tabs, result.active_index, tabCallbacks!);
    } catch (err) {
      notify(`打开失败：${err}`, "error");
    }
  });
}

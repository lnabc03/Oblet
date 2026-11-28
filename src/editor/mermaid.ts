// 图表预览：code_block(language=mermaid) 的渲染侧预览，挂在 Crepe 代码块组件
// 的 renderPreview 钩子上（KaTeX 同通道——crepe latex 特性 wrap 后非 latex 语言落到这里）。
// 序列化零感知：文档节点仍是代码块，SVG 只活在预览面板，保存/打印走原文。
// 默认 Mermaid；设置可切 Pele（实验）。Mermaid 走 themeVariables 快照 + 主题变化重渲染，
// Pele 走 CSS 变量实时跟随；带用户 init 的图始终回退 Mermaid。
import { currentEditorSettings, type DiagramEngine } from "../settings/typography";

type Mermaid = typeof import("mermaid").default;
type Pele = typeof import("pele");
type ApplyPreview = (value: null | string | HTMLElement) => void;

const selectedEngine = (): DiagramEngine =>
  currentEditorSettings().diagram_engine === "pele" ? "pele" : "mermaid";
let observedEngine = selectedEngine();
// 引擎切换代际：旧引擎的异步 Promise 不得晚到覆盖新引擎预览
let engineRevision = 0;
// 已完成全量换引擎重渲染的代际；未追平期间禁止把后续主题变化降级为“仅回退块”渲染
let appliedEngineRevision = 0;

let mermaidP: Promise<Mermaid> | null = null;
let peleP: Promise<Pele> | null = null;
const loadMermaid = (): Promise<Mermaid> =>
  (mermaidP ??= import("mermaid").then((m) => {
    m.default.initialize({
      startOnLoad: false,
      securityLevel: "strict", // 禁 HTML 标签/click 事件，SVG 输出可安全 innerHTML（面板另有 DOMPurify 兜底）
      suppressErrorRendering: true, // 语法错误由我们自己画兜底框，不让 mermaid 注入错误图
      theme: "base", // base + themeVariables 才能自定义配色
    });
    return m.default;
  }));

// Pele 主入口注册全部内置图类型；仍放在与 Mermaid 相同的懒加载边界后。
const loadPele = (): Promise<Pele> => (peleP ??= import("pele"));

/** 从当前生效主题读字面值配色（body computed 已按 主题×深浅 求值完毕） */
const readThemeVars = (): Record<string, unknown> => {
  const cs = getComputedStyle(document.body);
  const v = (name: string, fb: string) => cs.getPropertyValue(name).trim() || fb;
  const bg = v("--ob-bg", "#1e1e1e");
  const bgAlt = v("--ob-bg-alt", bg);
  const text = v("--ob-text", "#d4d4d4");
  const textMut = v("--ob-text-mut", text);
  const accent = v("--ob-accent", "#7b6cd9");
  const border = v("--ob-border", "rgba(127,127,127,0.3)");
  const dark = document.body.classList.contains("theme-dark");
  // 多色图表（饼/韦恩/git 分支）用的可辨识彩色盘；首色为主题色，深浅通用
  const P = ["#7b6cd9", "#4c9aff", "#63c2a3", "#e8a87c", "#c78fd6", "#5fb3d4", "#e6b84c", "#e88a8a"];
  const pieFill = P.map((c) => c).concat(P.slice(0, 4));
  return {
    darkMode: dark,
    // 用 bg（笔记背景色）而非 transparent：mermaid 多处用 isDark(background) 判断明暗
    //（venn 文字明暗、git 分支明暗等），transparent 会被判成浅色导致深色模式颜色放反；
    // 视觉上 bg 与笔记背景同色，无突兀背景块
    background: bg,
    primaryColor: bgAlt, // 节点填充
    primaryTextColor: text,
    primaryBorderColor: accent,
    secondaryColor: bg,
    secondaryTextColor: textMut,
    tertiaryColor: bg,
    tertiaryTextColor: textMut,
    mainBkg: bgAlt,
    nodeBkg: bgAlt,
    nodeBorder: accent,
    nodeTextColor: text,
    clusterBkg: bg, // 子图底
    clusterBorder: border,
    edgeLabelBackground: bg,
    lineColor: accent,
    textColor: text,
    titleColor: text,
    labelBackground: bg,
    fontFamily: cs.fontFamily,
    // 时序图（actor 头部圆圈走 actorBkg；底部标签框/生命线是硬编码，见 CSS 覆盖）
    actorBkg: bgAlt,
    actorBorder: accent,
    actorTextColor: text,
    actorLineColor: accent,
    signalColor: textMut,
    signalTextColor: text,
    labelBoxBkgColor: bgAlt,
    labelBoxBorderColor: accent,
    labelTextColor: text,
    loopTextColor: text,
    noteBkgColor: bgAlt,
    noteBorderColor: accent,
    noteTextColor: text,
    activationBkgColor: bg,
    activationBorderColor: accent,
    // 序号徽章圆底与数字共用此变量（同色即隐形）——仅作兜底，实际由 CSS 分离双色
    //（徽章底 bg-alt、数字正文色，深浅自适应；见 obsidian-base.css 与 CLAUDE.md 坑）
    sequenceNumberColor: textMut,
    // 类图关系标签（"持有/读取/实现"这类纯文字节点）
    relationLabelBackground: bgAlt,
    relationLabelColor: text,
    labelBackgroundColor: bgAlt,
    classText: text,
    // 实体关系图表格
    attributeBackgroundColorOdd: bgAlt,
    attributeBackgroundColorEven: bg,
    entityBorder: accent,
    // 甘特（doneTask 会被 base updateColors 重算成 mainContrastColor，见 CSS 覆盖）
    taskBkgColor: bgAlt,
    taskBorderColor: accent,
    taskTextColor: text,
    taskTextLightColor: text,
    taskTextDarkColor: text,
    taskTextOutsideColor: textMut,
    taskTextClickableColor: accent,
    activeTaskBkgColor: accent,
    activeTaskBorderColor: accent,
    todayLineColor: accent,
    sectionBkgColor: bg,
    sectionBkgColor2: bg,
    altSectionBkgColor: bg,
    gridColor: border,
    critBkgColor: "#e06c75",
    critBorderColor: "#e06c75",
    // 饼图（默认从 primary/secondary/tertiary 派生单色系——显式给彩色）
    ...Object.fromEntries(pieFill.map((c, i) => [`pie${i + 1}`, c])),
    pieTitleTextColor: text,
    pieSectionTextColor: dark ? bg : "#ffffff",
    pieLegendTextColor: text,
    pieStrokeColor: bg,
    pieOuterStrokeColor: bg,
    // git 图分支色（darkMode 下 mermaid 会再 lighten 25%）
    ...Object.fromEntries(P.map((c, i) => [`git${i}`, c])),
    commitLabelBackground: bgAlt,
    commitLabelColor: text,
    branchLabelColor: text,
    tagLabelBackground: bgAlt,
    tagLabelColor: text,
    // 韦恩图（默认单色系——显式给彩色）
    ...Object.fromEntries(P.map((c, i) => [`venn${i + 1}`, c])),
    vennTitleTextColor: text,
    vennSetTextColor: text,
    // Cynefin 框架（v12 新图，base 主题默认浅色象限——嵌套对象覆盖为深色系）
    cynefin: {
      complexBg: dark ? "#2c4033" : "#c8e6c9",
      complicatedBg: dark ? "#2c3a4d" : "#bbdefb",
      chaoticBg: dark ? "#4d3232" : "#ffcdd2",
      clearBg: dark ? "#40382a" : "#fff9c4",
      confusionBg: dark ? "#3d334a" : "#d1c4e9",
      cliffColor: "#e06c75",
      boundaryColor: accent,
      arrowColor: accent,
      textColor: text,
      labelColor: text,
    },
    // XY 图表（默认 plotColorPalette 全是浅色——深色下给深色盘）
    xyChart: {
      plotColorPalette: dark
        ? "#7b6cd9,#4c9aff,#63c2a3,#e8a87c,#c78fd6,#5fb3d4,#e6b84c,#e88a8a"
        : "#5a4fb8,#2f6fd6,#2e9e74,#c07a3e,#9a5fb0,#2f7fa0,#b08a1e,#c05555",
    },
    // 需求图
    requirementBackground: bgAlt,
    requirementBorderColor: accent,
    requirementTextColor: text,
    // 象限图
    quadrantTitleFill: text,
    quadrantXAxisTextFill: text,
    quadrantYAxisTextFill: text,
    quadrantPointFill: accent,
    quadrantPointTextFill: text,
    quadrantInternalBorderStrokeFill: accent,
    quadrantExternalBorderStrokeFill: accent,
  };
};

let idSeq = 0;
let inFlight = 0;
const idleWaiters: Array<() => void> = [];
const track = <T>(p: Promise<T>): Promise<T> => {
  inFlight++;
  return p.finally(() => {
    inFlight--;
    if (inFlight === 0) idleWaiters.splice(0).forEach((r) => r);
  });
};
/** 打印链路用：等所有图表（Mermaid/Pele）渲染落定（挂载是异步的，打早了会出 Loading 占位） */
export const whenMermaidIdle = (): Promise<void> =>
  inFlight === 0
    ? Promise.resolve()
    : Promise.race([
        new Promise<void>((r) => idleWaiters.push(r)),
        new Promise<void>((r) => setTimeout(r, 4000)), // 兜底防死等
      ]);

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// 拆分 Mermaid frontmatter（YAML 配置块）：主题 init 必须插在其后，否则 `---` 会被图表解析器当语法。
interface MermaidFrontmatter {
  block: string;
  rest: string;
  hasConfig: boolean;
}
const splitMermaidFrontmatter = (content: string): MermaidFrontmatter => {
  const m = content.match(/^\s*(---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$))/);
  if (!m) return { block: "", rest: content, hasConfig: false };
  return {
    block: m[1],
    rest: content.slice(m[0].length),
    hasConfig: /^\s*config\s*:/m.test(m[2]),
  };
};

// 拆分用户自带的 init 指令（仅识别文档开头，mermaid 官方惯例位置）：
// 用户指令后置 + 我方变量收敛到仅字体——mermaid 对多 init 按序深度合并、后者覆盖，
// 用户的 theme/themeVariables 因而完整生效（如 %%{init: {'theme':'forest'}}%% 覆盖默认配色）
const splitUserInit = (content: string): { init: string | null; rest: string } => {
  const m = content.match(/^\s*(%%\{init:([\s\S]*?)\}%%)/);
  if (!m) return { init: null, rest: content };
  return { init: m[1], rest: content.slice(m[0].length).replace(/^\s*\n/, "") };
};

const buildInitDirective = (withThemeVars: boolean): string => {
  const init: Record<string, unknown> = {
    theme: "base",
    look: "classic", // v12 部分图默认 neo 外观（节点投影发光），宣传图感过重，回退经典平面风
    themeVariables: withThemeVars
      ? readThemeVars()
      : { fontFamily: getComputedStyle(document.body).fontFamily }, // 用户有 init：只保字体一致性
  };
  return `%%{init: ${JSON.stringify(init)}}%%`;
};

const renderMermaidSvg = async (content: string): Promise<string> => {
  const mermaid = await loadMermaid();
  // init 指令按次注入配色（v12 render 不再收 config 参数；指令随文本走，天然免疫并发配置串扰），
  // 不改文档原文——只在渲染入参上拆合。frontmatter 必须保持在最前，主题 init 插在其后。
  const frontmatter = splitMermaidFrontmatter(content);
  const { init, rest } = splitUserInit(frontmatter.rest);
  const themed = `${frontmatter.block}${buildInitDirective(!init && !frontmatter.hasConfig)}\n${rest}${init ? `\n${init}` : ""}`;
  const { svg } = await mermaid.render(`ob-mmd-${idSeq++}`, themed);
  return svg;
};

const renderPeleSvg = async (content: string): Promise<string> => {
  const pele = await loadPele();
  const cs = getComputedStyle(document.body);
  // render() 在模块加载后同步完成；颜色全部引用 --pele-*，主题类切换无需重渲染。
  // 与 Mermaid strict 对齐：禁远程图片和 click 导航；Crepe 面板仍做 SVG DOMPurify。
  return pele.render(content, {
    idPrefix: `ob-pele-${idSeq++}`,
    fontFamily: cs.fontFamily,
    fontSize: Number.parseFloat(cs.fontSize) || 16,
    links: false,
    images: false,
  }).svg;
};

// Pele 尚不等价支持 Mermaid theme/themeVariables。带 init 或 frontmatter config 的图
// 保守回退 Mermaid，避免 forest 等用户配置被静默忽略；普通图才进入 Pele 实验路径。
// init 不限于文档开头（现有多 init 合并逻辑只处理开头，但回退判断应宁宽勿漏）。
const hasMermaidConfig = (content: string): boolean =>
  /%%\{\s*init\s*:/.test(content) || splitMermaidFrontmatter(content).hasConfig;
const engineForContent = (content: string, selected: DiagramEngine): DiagramEngine =>
  selected === "pele" && hasMermaidConfig(content) ? "mermaid" : selected;

interface RenderedDiagram {
  engine: DiagramEngine;
  svg: string;
}
const renderDiagram = async (
  content: string,
  engine: DiagramEngine
): Promise<RenderedDiagram> => ({
  engine,
  svg: await (engine === "pele" ? renderPeleSvg(content) : renderMermaidSvg(content)),
});
const wrapDiagram = ({ engine, svg }: RenderedDiagram): string =>
  `<div class="ob-mermaid${engine === "pele" ? " ob-pele" : ""}" data-diagram-engine="${engine}">${svg}</div>`;

const renderError = (err: unknown, engine: DiagramEngine): string => {
  const msg = err instanceof Error ? err.message : String(err);
  const firstLine = msg.split("\n")[0].replace(/[:：]\s*$/, ""); // mermaid 报错首行自带冒号尾巴
  const label = engine === "pele" ? "Pele 语法错误（实验）" : "Mermaid 语法错误";
  return `<div class="ob-mermaid-error" data-diagram-engine="${engine}">${label}：${escapeHtml(firstLine)}</div>`;
};

// 活跃预览注册表：content → 该内容的所有 apply 回调（同内容多块共享一次渲染结果）
// 供主题切换全量重渲染；容量封顶防编辑会话残留堆积（只影响"陈旧内容不再跟随主题"，无正确性问题）
const active = new Map<string, Set<ApplyPreview>>();
const ACTIVE_CAP = 120;
const register = (content: string, apply: ApplyPreview) => {
  let set = active.get(content);
  if (!set) {
    if (active.size >= ACTIVE_CAP) active.delete(active.keys().next().value!);
    set = new Set();
    active.set(content, set);
  }
  set.add(apply);
};

const rerenderAll = async (only?: DiagramEngine) => {
  const revision = engineRevision;
  const selected = selectedEngine();
  for (const [content, applies] of active) {
    const engine = engineForContent(content, selected);
    if (only && engine !== only) continue;
    let html: string;
    try {
      html = wrapDiagram(await track(renderDiagram(content, engine)));
    } catch (e) {
      html = renderError(e, engine);
    }
    // 切换引擎期间旧批次即使已完成也不得覆盖新批次
    if (revision !== engineRevision) return;
    for (const apply of applies) {
      try {
        apply(html);
      } catch {
        /* 组件已卸载 */
      }
    }
  }
  if (revision === engineRevision) appliedEngineRevision = revision;
};

// Mermaid：body 主题类 swap → 防抖全量重渲染。
// Pele：普通主题变化只改 CSS 变量；仅 ob-diagram-pele 导致的引擎变化需要重渲染。
let themeTimer: ReturnType<typeof setTimeout> | null = null;
new MutationObserver(() => {
  const next = selectedEngine();
  const engineChanged = next !== observedEngine;
  if (engineChanged) {
    observedEngine = next;
    engineRevision++;
  }
  if (active.size === 0) {
    // 无已挂载预览即无旧引擎任务；后续新渲染直接使用当前引擎，代际视为已追平
    appliedEngineRevision = engineRevision;
    return;
  }
  // Pele 普通主题变化无需重渲染；但其中 init 回退块实际仍是 Mermaid，必须单独重渲染。
  // 全量换引擎尚未追平代际时直接跳过，避免降级任务清掉待执行的全量任务。
  const fallbackOnly = next === "pele" && !engineChanged;
  if (fallbackOnly) {
    if (engineRevision !== appliedEngineRevision) return;
    if (![...active.keys()].some((content) => engineForContent(content, next) === "mermaid")) {
      return;
    }
  }
  if (themeTimer) clearTimeout(themeTimer);
  themeTimer = setTimeout(() => {
    themeTimer = null;
    void rerenderAll(fallbackOnly ? "mermaid" : undefined);
  }, 150);
}).observe(document.body, { attributes: true, attributeFilter: ["class"] });

/** Crepe 代码块 renderPreview 钩子：mermaid → 异步渲染；其余语言 → null（交还 latex/默认链路） */
export const renderMermaidPreview = (
  language: string,
  content: string,
  applyPreview: ApplyPreview
): null | undefined => {
  if (language.toLowerCase() !== "mermaid" || content.trim().length === 0) return null;
  register(content, applyPreview);
  const engine = engineForContent(content, selectedEngine());
  const revision = engineRevision;
  // undefined = 异步预览，组件先显示 Loading；模块加载后 Pele render 本身同步完成。
  void track(renderDiagram(content, engine))
    .then((result) => {
      if (revision === engineRevision) applyPreview(wrapDiagram(result));
    })
    .catch((e) => {
      if (revision === engineRevision) applyPreview(renderError(e, engine));
    });
  return undefined;
};

/** 冒烟钩子：当前注册表大小、所选引擎与重渲染路径 */
export const mermaidDebug = {
  activeCount: () => active.size,
  selectedEngine,
  rerenderAll,
};

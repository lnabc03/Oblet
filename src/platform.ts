// 平台探测（安卓适配）：前端唯一的平台判定来源，UI 隐藏/交互降级/字体默认值共用
/** 移动端（Android/iOS WebView） */
export const IS_MOBILE = /Android|iPhone|iPad/i.test(globalThis.navigator?.userAgent ?? "");

/** Windows 桌面，用于路径默认值等平台差异。 */
export const IS_WINDOWS = /Windows/i.test(globalThis.navigator?.userAgent ?? "");

/** 粗指针（触屏）环境：hover 类交互需降级为点按（移动设备与桌面触屏均为 true）。
 *  注意不能只看 (pointer: coarse)：接了鼠标的安卓模拟器上报 fine，
 *  但 hover: none 同样是"无悬停能力"——真机两者必中其一，桌面鼠标皆否 */
export const COARSE_POINTER =
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  (window.matchMedia("(pointer: coarse)").matches ||
    window.matchMedia("(hover: none)").matches);
export type PlatformKind = "macos" | "windows" | "other";
export type ShortcutId =
  | "next-tab"
  | "prev-tab"
  | "save"
  | "save-vault"
  | "search"
  | "print"
  | "settings"
  | "toggle-pin"
  | "bold"
  | "italic"
  | "inline-code"
  | "highlight"
  | "callout"
  | "heading";

export interface PlatformIdentity {
  platform?: string;
  userAgent?: string;
  userAgentData?: { platform?: string };
}

export interface ShortcutModifiers {
  ctrl?: boolean;
  meta?: boolean;
  alt?: boolean;
  shift?: boolean;
}

export interface PlatformModule {
  readonly isMacOS: boolean;
  readonly isWindows: boolean;
  readonly windowEffectKey: "mica" | "vibrancy";
  readonly windowEffectLabel: string;
  shortcutFor(id: ShortcutId, headingLevel?: number): string;
  primaryShortcut(key: string): string;
  formatShortcut(modifiers: ShortcutModifiers, key: string): string;
  joinDisplayPath(dir: string, fileName: string): string;
  effectiveWindowEffect(value: string | null | undefined): string | null;
}

export function detectPlatform(identity: PlatformIdentity): PlatformKind {
  const hint = [
    identity.userAgentData?.platform,
    identity.platform,
    identity.userAgent,
  ]
    .filter(Boolean)
    .join(" ");

  if (/Windows|Win32|Win64/i.test(hint)) return "windows";
  if (/Macintosh|Mac OS X|MacIntel|MacPPC|Mac68K/i.test(hint)) return "macos";
  return "other";
}

const shortcutDefaults: Record<
  Exclude<ShortcutId, "heading">,
  { macOS: string; windows: string }
> = {
  "next-tab": { macOS: "Cmd+Shift+]", windows: "Alt+ArrowRight" },
  "prev-tab": { macOS: "Cmd+Shift+[", windows: "Alt+ArrowLeft" },
  save: { macOS: "Cmd+S", windows: "Ctrl+S" },
  "save-vault": { macOS: "Cmd+Shift+S", windows: "Ctrl+O" },
  search: { macOS: "Cmd+F", windows: "Ctrl+F" },
  print: { macOS: "Cmd+P", windows: "Ctrl+P" },
  settings: { macOS: "Cmd+,", windows: "Ctrl+/" },
  "toggle-pin": { macOS: "Cmd+Shift+P", windows: "Alt+P" },
  bold: { macOS: "Cmd+B", windows: "Ctrl+B" },
  italic: { macOS: "Cmd+I", windows: "Ctrl+I" },
  "inline-code": { macOS: "Cmd+`", windows: "Ctrl+`" },
  highlight: { macOS: "Cmd+Shift+H", windows: "Ctrl+H" },
  callout: { macOS: "Cmd+Option+A", windows: "Alt+A" },
};

export function platformFor(kind: PlatformKind): PlatformModule {
  const isMacOS = kind === "macos";
  const isWindows = kind === "windows";
  const pathSeparator = isWindows ? "\\" : "/";
  const windowEffectKey = isMacOS ? "vibrancy" : "mica";

  return Object.freeze({
    isMacOS,
    isWindows,
    windowEffectKey,
    windowEffectLabel: isMacOS ? "Vibrancy 材质" : "Mica 材质",
    shortcutFor(id: ShortcutId, headingLevel?: number): string {
      if (id === "heading") {
        if (!Number.isInteger(headingLevel) || headingLevel! < 1 || headingLevel! > 6) {
          throw new RangeError("heading shortcut level must be between 1 and 6");
        }
        return `${isMacOS ? "Cmd" : "Alt"}+${headingLevel}`;
      }
      const defaults = shortcutDefaults[id];
      return isMacOS ? defaults.macOS : defaults.windows;
    },
    primaryShortcut(key: string): string {
      return `${isMacOS ? "Cmd" : "Ctrl"}+${key}`;
    },
    formatShortcut(modifiers: ShortcutModifiers, key: string): string {
      const parts: string[] = [];
      if (isMacOS) {
        if (modifiers.meta) parts.push("Cmd");
        if (modifiers.ctrl) parts.push("Ctrl");
        if (modifiers.alt) parts.push("Option");
      } else {
        if (modifiers.ctrl) parts.push("Ctrl");
        if (modifiers.meta) parts.push("Cmd");
        if (modifiers.alt) parts.push("Alt");
      }
      if (modifiers.shift) parts.push("Shift");
      parts.push(key);
      return parts.join("+");
    },
    joinDisplayPath(dir: string, fileName: string): string {
      if (!dir) return fileName;
      if (dir.endsWith("/") || dir.endsWith("\\")) return dir + fileName;
      return dir + pathSeparator + fileName;
    },
    effectiveWindowEffect(value: string | null | undefined): string | null {
      if (value !== "mica" && value !== "vibrancy") return null;
      return windowEffectKey;
    },
  });
}

export function resolveShortcut(
  defaultCombo: string,
  override: string | null | undefined,
  remappable = true
): string {
  return remappable ? (override ?? defaultCombo) : defaultCombo;
}

const shortcutBlockSelector = "input, textarea, select, .settings-overlay";

export function shouldHandleShortcutTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return true;
  const closest = (target as { closest?: (selector: string) => unknown }).closest;
  return typeof closest !== "function" || !closest.call(target, shortcutBlockSelector);
}

const runtimeNavigator: PlatformIdentity =
  typeof navigator === "undefined"
    ? {}
    : {
        platform: navigator.platform,
        userAgent: navigator.userAgent,
        userAgentData: (
          navigator as Navigator & { userAgentData?: { platform?: string } }
        ).userAgentData,
      };

export const platform = platformFor(detectPlatform(runtimeNavigator));

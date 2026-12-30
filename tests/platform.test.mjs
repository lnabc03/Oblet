import test from "node:test";
import assert from "node:assert/strict";
import {
  detectPlatform,
  platformFor,
  resolveShortcut,
  shouldHandleShortcutTarget,
} from "../src/platform.ts";

test("detects macOS and Windows from browser identity hints", () => {
  assert.equal(detectPlatform({ platform: "MacIntel" }), "macos");
  assert.equal(detectPlatform({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" }), "macos");
  assert.equal(detectPlatform({ platform: "Win32" }), "windows");
  assert.equal(detectPlatform({ userAgentData: { platform: "Windows" } }), "windows");
  assert.equal(detectPlatform({ platform: "Linux x86_64" }), "other");
});

test("platform defaults preserve Windows and use native macOS combinations", () => {
  const macOS = platformFor("macos");
  const windows = platformFor("windows");
  const cases = [
    ["next-tab", "Cmd+Shift+]", "Alt+ArrowRight"],
    ["prev-tab", "Cmd+Shift+[", "Alt+ArrowLeft"],
    ["save", "Cmd+S", "Ctrl+S"],
    ["save-vault", "Cmd+Shift+S", "Ctrl+O"],
    ["search", "Cmd+F", "Ctrl+F"],
    ["settings", "Cmd+,", "Ctrl+/"],
    ["toggle-pin", "Cmd+Shift+P", "Alt+P"],
    ["bold", "Cmd+B", "Ctrl+B"],
    ["italic", "Cmd+I", "Ctrl+I"],
    ["inline-code", "Cmd+`", "Ctrl+`"],
    ["highlight", "Cmd+Shift+H", "Ctrl+H"],
    ["callout", "Cmd+Option+A", "Alt+A"],
  ];

  for (const [id, macCombo, windowsCombo] of cases) {
    assert.equal(macOS.shortcutFor(id), macCombo);
    assert.equal(windows.shortcutFor(id), windowsCombo);
  }
  for (let level = 1; level <= 6; level++) {
    assert.equal(macOS.shortcutFor("heading", level), `Cmd+${level}`);
    assert.equal(windows.shortcutFor("heading", level), `Alt+${level}`);
  }
});

test("macOS formats Command, Control and Option without conflating them", () => {
  const macOS = platformFor("macos");

  assert.equal(macOS.primaryShortcut("V"), "Cmd+V");
  assert.equal(macOS.formatShortcut({ meta: true }, "S"), "Cmd+S");
  assert.equal(macOS.formatShortcut({ ctrl: true }, "S"), "Ctrl+S");
  assert.equal(
    macOS.formatShortcut({ meta: true, alt: true, shift: true }, "A"),
    "Cmd+Option+Shift+A"
  );
});

test("Windows formatting keeps Ctrl and Alt defaults unchanged", () => {
  const windows = platformFor("windows");

  assert.equal(windows.primaryShortcut("V"), "Ctrl+V");
  assert.equal(windows.formatShortcut({ ctrl: true }, "S"), "Ctrl+S");
  assert.equal(
    windows.formatShortcut({ alt: true, shift: true }, "ArrowRight"),
    "Alt+Shift+ArrowRight"
  );
});

test("path display uses the selected platform separator", () => {
  assert.equal(platformFor("macos").joinDisplayPath("/Users/demo/Notes", "a.md"), "/Users/demo/Notes/a.md");
  assert.equal(platformFor("windows").joinDisplayPath("C:\\Notes", "a.md"), "C:\\Notes\\a.md");
  assert.equal(platformFor("macos").joinDisplayPath("/Users/demo/Notes/", "a.md"), "/Users/demo/Notes/a.md");
});

test("window effect values normalize to the selected platform", () => {
  const macOS = platformFor("macos");
  const windows = platformFor("windows");

  assert.equal(macOS.effectiveWindowEffect("mica"), "vibrancy");
  assert.equal(macOS.effectiveWindowEffect("vibrancy"), "vibrancy");
  assert.equal(windows.effectiveWindowEffect("vibrancy"), "mica");
  assert.equal(windows.effectiveWindowEffect("mica"), "mica");
  assert.equal(windows.effectiveWindowEffect("none"), null);
});

test("custom keymap overrides stay verbatim and fixed commands ignore them", () => {
  assert.equal(resolveShortcut("Cmd+S", "Ctrl+Alt+S", true), "Ctrl+Alt+S");
  assert.equal(resolveShortcut("Cmd+1", "Ctrl+1", false), "Cmd+1");
  assert.equal(resolveShortcut("Ctrl+F", undefined, true), "Ctrl+F");
});

test("shortcut dispatch stays out of search and settings inputs", () => {
  const target = (matchedSelector) => ({
    closest: (selector) =>
      selector.split(", ").includes(matchedSelector) ? {} : null,
  });

  for (const selector of ["input", "textarea", "select", ".settings-overlay"]) {
    assert.equal(shouldHandleShortcutTarget(target(selector)), false);
  }
  assert.equal(shouldHandleShortcutTarget(target(".editor")), true);
  assert.equal(shouldHandleShortcutTarget(null), true);
});

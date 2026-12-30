import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createExclusiveKeydownCapture } from "../src/settings/keymap-capture.ts";

test("starting another shortcut capture removes the previous listener", () => {
  const window = new JSDOM().window;
  const active = [];
  const received = [];
  const capture = createExclusiveKeydownCapture(window, (value) => active.push(value));

  capture.start((event) => received.push(`old:${event.key}`));
  capture.start((event) => received.push(`new:${event.key}`));
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Tab" }));

  assert.deepEqual(received, ["new:Tab"]);
  assert.deepEqual(active, [true, false, true]);
});

test("stopping after a double-click sequence leaves no stale capture", () => {
  const window = new JSDOM().window;
  const received = [];
  let stopped = 0;
  const capture = createExclusiveKeydownCapture(window, () => {});

  // 浏览器的 dblclick 顺序是 click、click、dblclick：第二次 start 替换第一次，
  // dblclick 的 stop 必须把最后一个监听器也清掉。
  capture.start((event) => received.push(`first:${event.key}`), () => stopped++);
  capture.start((event) => received.push(`second:${event.key}`), () => stopped++);
  capture.stop();
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Tab" }));

  assert.deepEqual(received, []);
  assert.equal(stopped, 2);
});

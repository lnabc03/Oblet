import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { closeContextMenuOnEscape } from "../src/editor/contextmenu-escape.ts";

test("Escape closes an open context menu without reaching the tab handler", () => {
  const window = new JSDOM().window;
  let open = true;
  let tabHandlerCalls = 0;
  let observedDefaultPrevented = false;

  window.addEventListener(
    "keydown",
    (event) => {
      closeContextMenuOnEscape(
        event,
        () => open,
        () => {
          open = false;
        }
      );
    },
    true
  );
  window.addEventListener(
    "keydown",
    (event) => {
      tabHandlerCalls++;
      observedDefaultPrevented = event.defaultPrevented;
    },
    true
  );

  const event = new window.KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });
  window.dispatchEvent(event);

  assert.equal(open, false);
  assert.equal(tabHandlerCalls, 0);
  assert.equal(event.defaultPrevented, true);
  assert.equal(observedDefaultPrevented, false);
});

test("Escape keeps its normal behavior when the context menu is closed", () => {
  const window = new JSDOM().window;
  let tabHandlerCalls = 0;

  window.addEventListener(
    "keydown",
    (event) =>
      closeContextMenuOnEscape(event, () => false, () => {}),
    true
  );
  window.addEventListener("keydown", () => tabHandlerCalls++, true);

  window.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })
  );

  assert.equal(tabHandlerCalls, 1);
});

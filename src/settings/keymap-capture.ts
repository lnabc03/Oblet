type KeydownTarget = Pick<Window, "addEventListener" | "removeEventListener">;

/**
 * 管理设置页唯一的按键捕获监听器。
 *
 * 双击按钮会先触发两次 click；start 必须先停止旧监听器，而 dblclick 再调用 stop，
 * 才能保证“恢复默认”后没有监听器继续吞掉下一次 Tab 或快捷键。
 */
export function createExclusiveKeydownCapture(
  target: KeydownTarget,
  setActive: (active: boolean) => void
) {
  let current:
    | { listener: EventListener; onStop: () => void }
    | undefined;

  const stop = () => {
    const capture = current;
    if (!capture) return;
    current = undefined;
    target.removeEventListener("keydown", capture.listener, true);
    setActive(false);
    capture.onStop();
  };

  const start = (
    onKey: (event: KeyboardEvent) => void,
    onStop: () => void = () => {}
  ) => {
    stop();
    const listener: EventListener = (event) => onKey(event as KeyboardEvent);
    current = { listener, onStop };
    setActive(true);
    target.addEventListener("keydown", listener, true);
  };

  return { start, stop };
}

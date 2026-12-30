/**
 * 右键菜单打开时独占处理 Escape。
 *
 * 编辑器还有一个窗口级 Escape 处理器用于关闭标签页；这里必须停止同一事件继续
 * 传播，否则用户只想关菜单时会连当前文档也一起关闭。
 */
export function closeContextMenuOnEscape(
  event: KeyboardEvent,
  isOpen: () => boolean,
  close: () => void
) {
  if (event.key !== "Escape" || !isOpen()) return false;
  event.preventDefault();
  event.stopImmediatePropagation();
  close();
  return true;
}

/**
 * Keyboard behaviour for small `role="menu"` popovers (account, layers, phone More): ↑/↓ move between items
 * (wrapping), Home/End jump to the ends. A menu opened from the keyboard puts focus on its first item, so the
 * arrows work straight away; a menu opened with the mouse leaves focus where it was.
 */
import type { KeyboardEvent, MouseEvent } from "react";

const ITEMS = '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled), [role="menuitemradio"]:not(:disabled)';

export function onMenuKey(e: KeyboardEvent<HTMLElement>) {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  const list = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(ITEMS));
  if (!list.length) return;
  e.preventDefault();
  const i = list.indexOf(document.activeElement as HTMLElement);
  const next = e.key === "Home" ? 0 : e.key === "End" ? list.length - 1
    : e.key === "ArrowDown" ? (i + 1) % list.length : (i <= 0 ? list.length - 1 : i - 1);
  list[next]?.focus();
}

/** Call from the trigger's onClick: when it was pressed with Enter or Space, focus the menu's first item. */
export function focusMenuIfKeyboard(e: MouseEvent<HTMLElement>, menu: () => HTMLElement | null) {
  if (e.detail !== 0) return;
  window.setTimeout(() => menu()?.querySelector<HTMLElement>(ITEMS)?.focus(), 0);
}

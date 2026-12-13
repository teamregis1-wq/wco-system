/**
 * Stack of open floating panels, so Esc closes only the TOP one and clicking a
 * panel raises it. One shared keydown listener for the whole app.
 */
type Entry = { id: string; close?: () => void };

const stack: Entry[] = [];
const listeners = new Set<() => void>();
let listening = false;

function notify() { listeners.forEach(l => l()); }

function onKey(e: KeyboardEvent) {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  for (let i = stack.length - 1; i >= 0; i--) {
    const top = stack[i];
    if (top.close) { e.preventDefault(); top.close(); return; }
  }
}

export function registerPanel(id: string, close?: () => void): () => void {
  const i = stack.findIndex(s => s.id === id);
  if (i >= 0) stack.splice(i, 1);
  stack.push({ id, close });
  if (!listening && typeof window !== "undefined") {
    window.addEventListener("keydown", onKey);
    listening = true;
  }
  notify();
  return () => {
    const j = stack.findIndex(s => s.id === id);
    if (j >= 0) stack.splice(j, 1);
    notify();
  };
}

export function raisePanel(id: string): void {
  const i = stack.findIndex(s => s.id === id);
  if (i < 0 || i === stack.length - 1) return;
  const [e] = stack.splice(i, 1);
  stack.push(e);
  notify();
}

/** Stacking order of a panel (0 = bottom), for its z-index. */
export function panelOrder(id: string): number {
  return Math.max(0, stack.findIndex(s => s.id === id));
}

export function subscribePanels(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

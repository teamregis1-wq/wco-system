"use client";

/**
 * Floating panel for the spatial workspace.
 *
 * - Draggable by its header (desktop), or with the keyboard: focus the header
 *   and use the arrow keys (Shift = 64 px steps).
 * - Resizable from the left, right and bottom edges and both bottom corners
 *   (pointer capture, rAF-throttled). The right edge is a focusable handle:
 *   ←/→ resize by 16 px (Shift 64), ↑/↓ change the height. Double-click any
 *   edge to return to the default size. Min/max per panel; never larger than
 *   the workspace safe area.
 * - Collapsible, closable (× or Esc when it is the top panel).
 * - The body scrolls internally; the header stays.
 * - Position, size and collapsed state persist per panel id (localStorage).
 *   The palette action "Reset layout" (window event atlas:reset-layout) clears them.
 * - Snaps to the workspace edges when released within 24 px of them.
 * - Kept inside the safe area (CSS vars --atlas-safe-*), so it never covers the
 *   command bar, nav dock, map controls, tool dock or status bar.
 * - Phones (< 768 px): a bottom sheet; drag the grab bar to snap between three heights.
 */
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { IconButton } from "@/components/ui/Button";
import { ICON, type IconType } from "@/components/ui/icon";
import { panelOrder, raisePanel, registerPanel, subscribePanels } from "@/lib/ui/panel-stack";
import { z } from "@/lib/ui/tokens";

type Rect = { x: number; y: number; w: number; h: number | null };
type Mode = "move" | "e" | "w" | "s" | "se" | "sw";
type Snap = "peek" | "half" | "full";

interface Props {
  /** Unique, stable id: used for storage and the Esc stack. */
  id: string;
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: IconType;
  /** Extra header buttons (IconButtons). */
  actions?: ReactNode;
  /** Replaces the default title row (icon + title) with custom header content. */
  header?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  onClose?: () => void;
  /** Initial placement when nothing is stored: "right" | "left" edge, or explicit x/y. */
  anchor?: "left" | "right";
  initial?: Partial<Rect>;
  minWidth?: number;
  maxWidth?: number;
  minHeight?: number;
  draggable?: boolean;
  resizable?: boolean;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  /** Class for the scrolling body (e.g. to manage its own layout). */
  bodyClassName?: string;
}

const SNAP_PX = 24;
const KEY = (id: string) => `atlas.panel.${id}`;
export const RESET_LAYOUT_EVENT = "atlas:reset-layout";

function safeArea() {
  const css = getComputedStyle(document.documentElement);
  const px = (name: string, fallback: number) => {
    const v = parseFloat(css.getPropertyValue(name));
    return Number.isFinite(v) ? v : fallback;
  };
  const gap = px("--atlas-gap", 12);
  return {
    left: px("--atlas-safe-left", gap), top: px("--atlas-safe-top", gap),
    right: window.innerWidth - px("--atlas-safe-right", gap),
    // The compare tray (when open) adds its height to the bottom inset.
    bottom: window.innerHeight - px("--atlas-safe-bottom", gap) - px("--atlas-tray-h", 0),
  };
}

function clamp(r: Rect, minW: number, maxW: number, minH: number): Rect {
  const a = safeArea();
  const w = Math.max(Math.min(minW, a.right - a.left), Math.min(r.w, maxW, a.right - a.left));
  const maxH = a.bottom - a.top;
  const h = r.h == null ? null : Math.max(Math.min(minH, maxH), Math.min(r.h, maxH));
  const x = Math.min(Math.max(r.x, a.left), a.right - w);
  const y = Math.min(Math.max(r.y, a.top), a.bottom - (h ?? 40));
  return { x, y, w, h };
}

function snapToEdges(r: Rect): Rect {
  const a = safeArea();
  let { x, y } = r;
  if (x - a.left < SNAP_PX) x = a.left;
  if (a.right - (x + r.w) < SNAP_PX) x = a.right - r.w;
  if (y - a.top < SNAP_PX) y = a.top;
  if (r.h != null && a.bottom - (y + r.h) < SNAP_PX) y = a.bottom - r.h;
  return { ...r, x, y };
}

/** Stored layout. dockRight: the panel was against the right safe edge and stays there when the window changes size. */
function load(id: string): { rect: Rect; collapsed: boolean; snap?: Snap; dockRight?: boolean } | null {
  try {
    const raw = localStorage.getItem(KEY(id));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function save(id: string, rect: Rect, collapsed: boolean, snap: Snap, dockRight: boolean) {
  try { localStorage.setItem(KEY(id), JSON.stringify({ rect, collapsed, snap, dockRight })); } catch { /* storage unavailable */ }
}

/** Within 2 px of the right safe edge. */
function atRightEdge(r: Rect): boolean {
  return Math.abs(safeArea().right - (r.x + r.w)) < 2;
}

const CURSOR: Record<Exclude<Mode, "move">, string> = { e: "ew", w: "ew", s: "ns", se: "nwse", sw: "nesw" };

export function FloatingPanel({
  id, title, subtitle, icon: Icon, actions, header, children, footer, onClose, anchor = "right", initial,
  minWidth = 260, maxWidth = 720, minHeight = 120, draggable = true, resizable = true, collapsible = true,
  defaultCollapsed = false, bodyClassName,
}: Props) {
  const titleId = useId();
  const [rect, setRect] = useState<Rect | null>(null);
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [dragging, setDragging] = useState<Mode | null>(null);
  const [sheet, setSheet] = useState<Snap>("half");
  const drag = useRef<{ mode: Mode; sx: number; sy: number; start: Rect } | null>(null);
  const frame = useRef<number | null>(null);
  const pending = useRef<Rect | null>(null);
  const rectRef = useRef<Rect | null>(null);
  rectRef.current = rect;
  // Right-docked panels follow the right edge when the window is resized or reopened at another width.
  const dockedRight = useRef(anchor === "right");

  // Stacking order (re-render when the stack changes).
  const order = useSyncExternalStore(subscribePanels, () => panelOrder(id), () => 0);

  const defaultRect = useCallback((): Rect => {
    const a = safeArea();
    const w = initial?.w ?? 320;
    return {
      x: initial?.x ?? (anchor === "right" ? a.right - w : a.left),
      y: initial?.y ?? a.top,
      w, h: initial?.h ?? null,
    };
  }, [anchor, initial?.w, initial?.x, initial?.y, initial?.h]);

  // Initial placement: stored → explicit → anchored to an edge.
  useEffect(() => {
    const stored = load(id);
    let r = stored?.rect ?? defaultRect();
    if (stored?.dockRight) r = { ...r, x: safeArea().right - r.w };
    setRect(clamp(r, minWidth, maxWidth, minHeight));
    if (stored) { setCollapsed(stored.collapsed); if (stored.snap) setSheet(stored.snap); }
    // Only on mount: later changes come from the user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // "Reset layout" from the command palette.
  useEffect(() => {
    const reset = () => { setRect(clamp(defaultRect(), minWidth, maxWidth, minHeight)); setCollapsed(defaultCollapsed); setSheet("half"); };
    window.addEventListener(RESET_LAYOUT_EVENT, reset);
    return () => window.removeEventListener(RESET_LAYOUT_EVENT, reset);
  }, [defaultRect, minWidth, maxWidth, minHeight, defaultCollapsed]);

  // Esc stack membership. The latest onClose is read through a ref, so a parent
  // passing a new callback each render does not re-register (and re-raise) the panel.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closable = !!onClose;
  useEffect(() => registerPanel(id, closable ? () => onCloseRef.current?.() : undefined), [id, closable]);

  // Keep inside the viewport when the window is resized.
  useEffect(() => {
    const onResize = () => setRect(r => (r
      ? clamp(dockedRight.current ? { ...r, x: safeArea().right - r.w } : r, minWidth, maxWidth, minHeight) : r));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [minWidth, maxWidth, minHeight]);

  useEffect(() => {
    if (!rect) return;
    dockedRight.current = atRightEdge(rect);
    save(id, rect, collapsed, sheet, dockedRight.current);
  }, [id, rect, collapsed, sheet]);

  const isDesktop = () => window.matchMedia("(min-width: 768px)").matches;

  function panelHeight(): number {
    return document.getElementById(`atlas-panel-${id}`)?.getBoundingClientRect().height ?? 240;
  }

  function start(e: PointerEvent<HTMLElement>, mode: Mode) {
    if (e.button !== 0 || !rectRef.current || !isDesktop()) return;
    if (mode === "move" && (!draggable || (e.target as HTMLElement).closest("button, a, input, select, textarea"))) return;
    if (mode !== "move" && !resizable) return;
    e.preventDefault();
    e.stopPropagation();                       // never let the map pan under a handle
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { mode, sx: e.clientX, sy: e.clientY, start: { ...rectRef.current, h: rectRef.current.h ?? panelHeight() } };
    setDragging(mode);
    if (mode !== "move") document.body.dataset.resizing = CURSOR[mode];
    raisePanel(id);
  }

  function move(e: PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    const s = d.start;
    let next: Rect;
    switch (d.mode) {
      case "move": next = { ...s, x: s.x + dx, y: s.y + dy, h: rectRef.current?.h ?? null }; break;
      case "e":    next = { ...s, w: s.w + dx }; break;
      case "w":    { const w = Math.max(minWidth, Math.min(maxWidth, s.w - dx)); next = { ...s, x: s.x + (s.w - w), w }; break; }
      case "s":    next = { ...s, h: (s.h ?? 0) + dy }; break;
      case "se":   next = { ...s, w: s.w + dx, h: (s.h ?? 0) + dy }; break;
      case "sw":   { const w = Math.max(minWidth, Math.min(maxWidth, s.w - dx)); next = { ...s, x: s.x + (s.w - w), w, h: (s.h ?? 0) + dy }; break; }
    }
    pending.current = clamp(next, minWidth, maxWidth, minHeight);
    if (frame.current == null) {
      frame.current = requestAnimationFrame(() => { frame.current = null; if (pending.current) setRect(pending.current); });
    }
  }

  function end() {
    if (!drag.current) return;
    if (frame.current != null) { cancelAnimationFrame(frame.current); frame.current = null; }
    if (pending.current) setRect(pending.current);
    pending.current = null;
    if (drag.current.mode === "move") setRect(r => (r ? snapToEdges(r) : r));
    drag.current = null;
    setDragging(null);
    delete document.body.dataset.resizing;
  }

  function resetSize() {
    const d = defaultRect();
    setRect(r => (r ? clamp({ ...r, w: d.w, h: d.h }, minWidth, maxWidth, minHeight) : r));
  }

  function onHeaderKey(e: KeyboardEvent<HTMLDivElement>) {
    if (!rect || !draggable || !isDesktop() || e.target !== e.currentTarget) return;
    const step = e.shiftKey ? 64 : 16;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    setRect(clamp({ ...rect, x: rect.x + d[0], y: rect.y + d[1] }, minWidth, maxWidth, minHeight));
  }

  function onHandleKey(e: KeyboardEvent<HTMLDivElement>) {
    if (!rect) return;
    const step = e.shiftKey ? 64 : 16;
    const h = rect.h ?? panelHeight();
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); resetSize(); return; }
    if (!d) return;
    e.preventDefault();
    setRect(clamp({ ...rect, w: rect.w + d[0], h: d[1] ? h + d[1] : rect.h }, minWidth, maxWidth, minHeight));
  }

  // Phones: drag the grab bar between three heights.
  const grab = useRef<{ y: number } | null>(null);
  function grabStart(e: PointerEvent<HTMLDivElement>) {
    e.preventDefault(); e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    grab.current = { y: e.clientY };
  }
  function grabEnd(e: PointerEvent<HTMLDivElement>) {
    if (!grab.current) return;
    const dy = e.clientY - grab.current.y;
    grab.current = null;
    const steps: Snap[] = ["peek", "half", "full"];
    const i = steps.indexOf(sheet);
    if (Math.abs(dy) < 12) { setSheet(steps[(i + 1) % 3]); return; }   // tap cycles
    setSheet(steps[Math.max(0, Math.min(2, i + (dy < 0 ? 1 : -1) * (Math.abs(dy) > 160 ? 2 : 1)))]);
  }

  if (!rect) return null;
  const maxH = `calc(100vh - var(--atlas-safe-top) - var(--atlas-safe-bottom) - var(--atlas-tray-h, 0px))`;
  const handle = (mode: Exclude<Mode, "move">, extra?: Record<string, unknown>) => (
    <div className={`rz rz--${mode}`} data-active={dragging === mode} onPointerDown={e => start(e, mode)}
      onPointerMove={move} onPointerUp={end} onPointerCancel={end} onDoubleClick={resetSize} {...extra} />
  );

  return (
    <section id={`atlas-panel-${id}`} className="atlas atlas-panel" role="dialog" aria-modal="false" aria-labelledby={titleId}
      data-anchor={anchor} data-draggable={draggable} data-dragging={dragging === "move"} data-collapsed={collapsed} data-snap={collapsed ? undefined : sheet}
      onPointerDown={() => raisePanel(id)}
      style={{
        left: rect.x, top: rect.y, width: rect.w,
        height: collapsed ? "auto" : rect.h ?? "auto", maxHeight: collapsed ? undefined : maxH,
        zIndex: z.panel + order,
      }}>
      <div className="sheet-grab" role="button" tabIndex={0} aria-label="Resize sheet"
        onPointerDown={grabStart} onPointerUp={grabEnd} onPointerCancel={() => { grab.current = null; }}
        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSheet(s => (s === "peek" ? "half" : s === "half" ? "full" : "peek")); } }} />
      <div className="atlas-panel__head" onPointerDown={e => start(e, "move")}
        onPointerMove={move} onPointerUp={end} onPointerCancel={end}
        tabIndex={draggable ? 0 : -1} onKeyDown={onHeaderKey}
        aria-label={draggable ? "Panel header: use the arrow keys to move the panel" : undefined}>
        {header ?? (
          <>
            {Icon && <Icon size={ICON.md} strokeWidth={ICON.stroke} aria-hidden style={{ color: "var(--atlas-ink-soft)", flexShrink: 0 }} />}
            <h2 id={titleId} className="atlas-panel__title">
              {title}{subtitle && <span className="atlas-panel__sub">{subtitle}</span>}
            </h2>
          </>
        )}
        {header && <span id={titleId} hidden>{title}</span>}
        {actions}
        {collapsible && (
          <IconButton size="sm" icon={collapsed ? ChevronDown : ChevronUp}
            label={collapsed ? "Expand panel" : "Collapse panel"} onClick={() => setCollapsed(c => !c)} />
        )}
        {onClose && <IconButton size="sm" icon={X} label="Close panel" onClick={onClose} />}
      </div>
      {!collapsed && <div className={`atlas-panel__body${bodyClassName ? ` ${bodyClassName}` : ""}`}>{children}</div>}
      {!collapsed && footer && (
        <div style={{ borderTop: "1px solid rgba(18,61,50,0.08)", padding: "8px 12px", flexShrink: 0 }}>{footer}</div>
      )}
      {!collapsed && resizable && (
        <>
          {handle("w")}
          {handle("e", { role: "separator", tabIndex: 0, "aria-orientation": "vertical", "aria-label": "Resize panel",
                          "aria-valuenow": Math.round(rect.w), "aria-valuemin": minWidth, "aria-valuemax": maxWidth, onKeyDown: onHandleKey })}
          {handle("s")}
          {handle("se")}
          {handle("sw")}
        </>
      )}
    </section>
  );
}

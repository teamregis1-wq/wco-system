"use client";

/**
 * Document surface for table-heavy workspace views, placed between the nav
 * dock, command bar and status bar. "full" covers the map (dimmed behind);
 * "split" takes the left part so the map stays visible on the right;
 * "side" / "wide" are fixed-width left panels (route planning, forecasting).
 *
 * side / wide / split: drag the right edge to resize (keyboard: focus the
 * handle, ←/→ 16 px, Shift 64 px; Enter or double-click resets). The width
 * persists per panel (localStorage) and "Reset layout" clears it. The panel's
 * right edge is published as --atlas-doc-right so map controls sit beside it.
 * `collapsible`: on phones a header button folds it so the map can be used.
 * `yieldOnPhone`: on phones, fold it while this is true (a result sheet is open), so only one sheet
 * shares the small screen; it unfolds again when the flag clears, unless the user changed it meanwhile.
 * A bare header (only the minimize button) floats in the corner; once the body scrolls it becomes a slim band
 * with the panel's name, so scrolled content and table headers pass under a surface instead of under a lone icon.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { ChevronDown, ChevronUp, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { FoldButton, FoldPill, useFold } from "@/components/ui/Fold";
import { RESET_LAYOUT_EVENT } from "@/components/ui/FloatingPanel";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";

const MIN_W = 320;
const key = (label: string) => `atlas.doc.${label}`;

export default function DocPanel({ mode, title, subtitle, actions, children, label, collapsible, eyebrow, yieldOnPhone }: {
  mode: "full" | "split" | "side" | "wide";
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  label: string;
  collapsible?: boolean;
  /** Small uppercase label or chip above the title. */
  eyebrow?: ReactNode;
  /** Phones: fold the panel while true (see above). Needs `collapsible`. */
  yieldOnPhone?: boolean;
}) {
  const { map } = useWorkspace();
  const [collapsed, setCollapsed] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const autoFolded = useRef(false);
  useEffect(() => {
    if (!collapsible || !window.matchMedia("(max-width: 767px)").matches) return;
    if (yieldOnPhone) { setCollapsed(c => { if (!c) autoFolded.current = true; return true; }); }
    else if (autoFolded.current) { autoFolded.current = false; setCollapsed(false); }
  }, [yieldOnPhone, collapsible]);
  const [width, setWidth] = useState<number | null>(null);
  const [active, setActive] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const drag = useRef<{ sx: number; w: number } | null>(null);
  const frame = useRef<number | null>(null);
  const resizable = mode !== "full";
  // Side / wide / split panels can be minimized to a small tab so the map gets the whole screen (remembered per panel).
  const [foldedState, setFolded] = useFold(`doc.${label}`, false);
  const folded = resizable && foldedState;

  const maxW = () => Math.max(MIN_W, Math.min(960, window.innerWidth - (ref.current?.getBoundingClientRect().left ?? 76) - 320));
  const clampW = useCallback((w: number) => Math.round(Math.max(MIN_W, Math.min(maxW(), w))), []);

  useEffect(() => {
    if (!resizable) return;
    try { const v = Number(localStorage.getItem(key(label))); if (v > 0) setWidth(clampW(v)); } catch { /* ignore */ }
    const reset = () => { setWidth(null); try { localStorage.removeItem(key(label)); } catch { /* ignore */ } };
    window.addEventListener(RESET_LAYOUT_EVENT, reset);
    return () => window.removeEventListener(RESET_LAYOUT_EVENT, reset);
  }, [label, resizable, clampW]);

  useEffect(() => {
    if (!resizable || width == null) return;
    try { localStorage.setItem(key(label), String(width)); } catch { /* ignore */ }
  }, [label, width, resizable]);

  // Publish the right edge for the map controls (0 in full mode and on phones).
  useEffect(() => {
    const el = ref.current;
    const root = document.documentElement;
    if (!el || mode === "full" || folded) { root.style.setProperty("--atlas-doc-right", "0px"); return; }
    const publish = () => {
      const phone = window.matchMedia("(max-width: 767px)").matches;
      root.style.setProperty("--atlas-doc-right", phone ? "0px" : `${Math.round(el.getBoundingClientRect().right)}px`);
    };
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    window.addEventListener("resize", publish);
    return () => { ro.disconnect(); window.removeEventListener("resize", publish); root.style.setProperty("--atlas-doc-right", "0px"); };
  }, [mode, folded]);

  function start(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { sx: e.clientX, w: ref.current?.getBoundingClientRect().width ?? 480 };
    setActive(true);
    document.body.dataset.resizing = "ew";
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    const w = clampW(d.w + e.clientX - d.sx);
    if (frame.current == null) frame.current = requestAnimationFrame(() => { frame.current = null; setWidth(w); });
  }
  function end() {
    if (!drag.current) return;
    drag.current = null;
    setActive(false);
    delete document.body.dataset.resizing;
    map?.invalidateSize();
  }
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const cur = width ?? ref.current?.getBoundingClientRect().width ?? 480;
    const step = e.shiftKey ? 64 : 16;
    if (e.key === "ArrowLeft") { e.preventDefault(); setWidth(clampW(cur - step)); }
    else if (e.key === "ArrowRight") { e.preventDefault(); setWidth(clampW(cur + step)); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); resetWidth(); }
  }
  function resetWidth() {
    setWidth(null);
    try { localStorage.removeItem(key(label)); } catch { /* ignore */ }
  }

  return (
    <>
      {mode === "full" && <div className="ws-doc-dim" aria-hidden />}
      {folded && <FoldPill label={label} icon={PanelLeftOpen} onClick={() => setFolded(false)} className="ws-doc-tab" />}
      <section ref={ref} className="atlas ws-doc" data-mode={mode} data-collapsed={collapsible && collapsed} data-folded={folded || undefined} data-scrolled={scrolled || undefined} aria-label={label} hidden={folded}
        style={resizable && width != null ? { right: "auto", width } : undefined}>
        {(title || actions || collapsible || resizable) && (
          // No title, eyebrow, subtitle or actions: the header is only the minimize button, so it floats in the
          // corner (ws-doc__head--bare) instead of drawing an empty band above the module's own page header.
          <header className={title || eyebrow || subtitle || actions ? "ws-doc__head" : "ws-doc__head ws-doc__head--bare"}>
            <div style={{ minWidth: 0, flex: "1 1 220px", display: "grid", gap: 2 }}>
              {!(title || eyebrow || subtitle || actions) && <span className="ws-doc__mini" aria-hidden>{label}</span>}
              {eyebrow && <div className="t-label">{eyebrow}</div>}
              {title && <h1 className="t-title">{title}</h1>}
              {subtitle && <div className="t-meta">{subtitle}</div>}
            </div>
            {actions && <div className="ws-doc__actions">{actions}</div>}
            {resizable && <FoldButton label="Minimize panel" icon={PanelLeftClose} onClick={() => setFolded(true)} />}
            {collapsible && (
              <button type="button" className="atlas-btn atlas-btn--sm ws-doc__collapse" aria-expanded={!collapsed}
                onClick={() => { autoFolded.current = false; setCollapsed(c => !c); }}>
                {collapsed ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
                {collapsed ? "Show panel" : "Show map"}
              </button>
            )}
          </header>
        )}
        <div className="ws-doc__body" onScroll={e => { const s = e.currentTarget.scrollTop > 24; if (s !== scrolled) setScrolled(s); }}>{children}</div>
        {resizable && (
          <div className="rz rz--e" data-active={active} role="separator" tabIndex={0} aria-orientation="vertical"
            aria-label="Resize panel" aria-valuenow={Math.round(width ?? 0) || undefined}
            onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
            onDoubleClick={resetWidth} onKeyDown={onKey} />
        )}
      </section>
    </>
  );
}

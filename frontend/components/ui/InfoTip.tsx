"use client";

/**
 * (i) button that holds an explanation (method notes, formulas, provenance
 * details) instead of putting it on the page. Opens on hover/focus and on
 * click/tap; Esc or a click elsewhere closes it.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";

export function InfoTip({ children, label = "More information" }: { children: ReactNode; label?: string }) {
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const [pinned, setPinned] = useState(false);
  const [hover, setHover] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const open = pinned || hover;

  useEffect(() => {
    if (!open || !btn.current) { setPos(null); return; }
    const r = btn.current.getBoundingClientRect();
    const left = Math.min(Math.max(8, r.left - 140 + r.width / 2), window.innerWidth - 308);
    const below = r.bottom + 8 + 160 < window.innerHeight;
    setPos({ left, top: below ? r.bottom + 6 : Math.max(8, r.top - 6 - 160) });
  }, [open]);

  useEffect(() => {
    if (!pinned) return;
    const onDown = (e: MouseEvent) => { if (!btn.current?.contains(e.target as Node)) setPinned(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setPinned(false); } };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("mousedown", onDown); window.removeEventListener("keydown", onKey, true); };
  }, [pinned]);

  return (
    <>
      <button ref={btn} type="button" className="infotip" aria-label={label} aria-expanded={open} aria-describedby={open ? id : undefined}
        onClick={e => { e.stopPropagation(); setPinned(p => !p); }}
        onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)} onBlur={() => setHover(false)}>
        <Info size={14} strokeWidth={1.75} aria-hidden />
      </button>
      {open && pos && typeof document !== "undefined" && createPortal(
        <div id={id} role="tooltip" className="atlas infotip__pop surface-panel" style={pos}>{children}</div>,
        document.body,
      )}
    </>
  );
}

"use client";

/**
 * Minimize / restore for floating surfaces (legend, summary strip, side panels, summary cards).
 * One behaviour everywhere: a minimize button on the surface, a small pill to bring it back.
 * The state is remembered per surface (localStorage) and cleared by "Reset layout".
 */
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronUp, Minus, type LucideIcon } from "lucide-react";
import { RESET_LAYOUT_EVENT } from "@/components/ui/FloatingPanel";

const storeKey = (id: string) => `atlas.fold.${id}`;

/** [folded, setFolded]; `setFolded()` toggles. Read after mount, so server and client render the default first. */
export function useFold(id: string, defaultFolded = false): [boolean, (next?: boolean) => void] {
  const [folded, setFolded] = useState(defaultFolded);
  useEffect(() => {
    try {
      const v = localStorage.getItem(storeKey(id));
      if (v === "1" || v === "0") setFolded(v === "1");
    } catch { /* ignore */ }
    const reset = () => {
      setFolded(defaultFolded);
      try { localStorage.removeItem(storeKey(id)); } catch { /* ignore */ }
    };
    window.addEventListener(RESET_LAYOUT_EVENT, reset);
    return () => window.removeEventListener(RESET_LAYOUT_EVENT, reset);
  }, [id, defaultFolded]);
  const set = useCallback((next?: boolean) => {
    setFolded(cur => {
      const n = next ?? !cur;
      try { localStorage.setItem(storeKey(id), n ? "1" : "0"); } catch { /* ignore */ }
      return n;
    });
  }, [id]);
  return [folded, set];
}

/** The small "minimize" control placed in a surface's header. */
export function FoldButton({ label, onClick, icon: Icon = Minus }: { label: string; onClick: () => void; icon?: LucideIcon }) {
  return (
    <button type="button" className="fold-btn" aria-label={label} title={label} onClick={onClick}>
      <Icon size={14} strokeWidth={2} aria-hidden />
    </button>
  );
}

/** What a minimized surface leaves behind: one compact pill that restores it. */
export function FoldPill({ label, onClick, icon: Icon, lead, className, style }: {
  label: string; onClick: () => void; icon?: LucideIcon; lead?: ReactNode; className?: string; style?: CSSProperties;
}) {
  return (
    <button type="button" className={`fold-pill${className ? ` ${className}` : ""}`} style={style} aria-expanded={false}
      aria-label={`Show ${label.toLowerCase()}`} title={`Show ${label.toLowerCase()}`} onClick={onClick}>
      {Icon && <Icon size={14} strokeWidth={1.9} aria-hidden />}
      {lead}
      <span>{label}</span>
      <ChevronUp size={14} strokeWidth={2} aria-hidden className="fold-pill__chev" />
    </button>
  );
}

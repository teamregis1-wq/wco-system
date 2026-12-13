"use client";

/**
 * InfoSheet: the floating "information sheet" for a module's key results (Overview summary,
 * route summary). A light mint glass panel with a pull tab on its top-left edge; the tab carries the title
 * and folds the sheet down to just the tab. `aside` sits on the tab row's right (filter chip,
 * close button). Keep the module's positioning class (ws-strip / ws-summary) in `className`.
 *
 * SheetViz: tiny visuals for a StatTile `bar`: Meter (share of a whole), Segments (parts,
 * one emphasized), Columns (a short series). Decorative; the tile's text carries the meaning.
 */
import { forwardRef, useEffect, useRef, type ReactNode, type RefObject } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";

export const InfoSheet = forwardRef<HTMLElement, {
  title: string; icon?: LucideIcon; folded: boolean; onToggle: () => void;
  info?: ReactNode; aside?: ReactNode; className?: string; label?: string; children: ReactNode;
}>(function InfoSheet({ title, icon: Icon, folded, onToggle, info, aside, className, label, children }, ref) {
  return (
    <section ref={ref} className={`atlas isheet${className ? ` ${className}` : ""}`} data-folded={folded || undefined} aria-label={label ?? title}>
      <div className="isheet__tabrow">
        <div className="isheet__tab">
          <button type="button" className="isheet__toggle" aria-expanded={!folded} onClick={onToggle}
            title={folded ? `Show ${title.toLowerCase()}` : `Hide ${title.toLowerCase()}`}>
            <span className="isheet__grip" aria-hidden />
            {Icon && <Icon size={14} strokeWidth={2} aria-hidden />}
            <span className="isheet__title">{title}</span>
            <ChevronDown size={14} strokeWidth={2.2} aria-hidden className="isheet__chev" />
          </button>
          {info}
        </div>
        {aside && <div className="isheet__aside">{aside}</div>}
      </div>
      <div className="isheet__body">{children}</div>
    </section>
  );
});

/** When the values change, each child of `host` grows or shrinks from its old size to the new one (transform
 *  only; transform-origin is set in styles/motion.css). Nothing moves on first show, so unfolding the sheet
 *  replays nothing. Reduced motion: the bars simply take their new size. */
function useResizeFrom(host: RefObject<HTMLElement>, sizes: number[], axis: "x" | "y") {
  const sig = sizes.map(s => s.toFixed(1)).join(",");
  const prev = useRef({ sig, sizes });
  useEffect(() => {
    const old = prev.current;
    prev.current = { sig, sizes };
    const el = host.current;
    if (old.sig === sig || !el || typeof el.animate !== "function") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    [...el.children].forEach((c, i) => {
      const a = old.sizes[i], b = sizes[i];
      if (a === undefined || !(b > 0) || a === b) return;
      const s = Math.max(0, a / b).toFixed(3);
      (c as HTMLElement).animate([{ transform: axis === "x" ? `scaleX(${s})` : `scaleY(${s})`, offset: 0 }],
        { duration: 480, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
    });
    // `sig` stands for `sizes` (a new array every render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
}

/** Share of a whole: a thin track with one fill. */
export function Meter({ value, max, tone = "mint" }: { value: number; max: number; tone?: "mint" | "sun" }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const ref = useRef<HTMLSpanElement>(null);
  useResizeFrom(ref, [pct], "x");
  return <span className="sv-meter" data-tone={tone} ref={ref}><span style={{ width: `${pct.toFixed(1)}%` }} /></span>;
}

/** Parts of a whole side by side; an emphasized part stays bright, the rest dim. */
export function Segments({ parts, total }: { parts: { value: number; color: string; emph?: boolean }[]; total?: number }) {
  const sum = total ?? parts.reduce((s, p) => s + p.value, 0);
  const anyEmph = parts.some(p => p.emph);
  return (
    <span className="sv-seg">
      {sum > 0 && parts.filter(p => p.value > 0).map((p, i) => (
        <span key={i} style={{ width: `${((p.value / sum) * 100).toFixed(2)}%`, background: p.color, opacity: anyEmph && !p.emph ? 0.35 : 1 }} />
      ))}
    </span>
  );
}

/** A short series as columns (forecast weeks: amber, as on every chart), scaled between its own low and high
 *  so week-to-week change is visible; the last column can be accented. */
export function Columns({ values, accentLast = false }: { values: number[]; accentLast?: boolean }) {
  const lo = Math.min(...values), hi = Math.max(...values);
  const h = (v: number) => (hi > lo ? 30 + ((v - lo) / (hi - lo)) * 70 : 65);
  const ref = useRef<HTMLSpanElement>(null);
  useResizeFrom(ref, values.map(h), "y");
  return (
    <span className="sv-cols" ref={ref}>
      {values.map((v, i) => (
        <span key={i} data-accent={accentLast && i === values.length - 1 ? "true" : undefined}
          style={{ height: `${h(v).toFixed(1)}%` }} />
      ))}
    </span>
  );
}

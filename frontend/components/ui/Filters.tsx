"use client";

/**
 * Filters (Design Update 5): a surface-tint FilterContainer with the basic filters always
 * visible, an AdvancedFilters section (collapsed by default) for less-used ones, and an
 * active-filter summary with "Reset filters" (secondary).
 */
import { useId, useState, type ReactNode } from "react";
import { ChevronDown, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ICON } from "@/components/ui/icon";

export interface ActiveFilter { key: string; label: string; onClear: () => void }

export function FilterContainer({ children, active = [], onReset, label = "Filters", foldOnPhone = false }: {
  children: ReactNode; active?: ActiveFilter[]; onReset?: () => void; label?: string;
  /** Phones: the fields fold behind a "Filters (n)" toggle so the results stay in view; the active chips stay visible. */
  foldOnPhone?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section className="fc s-tint" aria-label={label} data-fold={foldOnPhone ? (open ? "open" : "closed") : undefined}>
      {foldOnPhone && (
        <button type="button" className="adv__toggle fc__toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(o => !o)}>
          <ChevronDown size={ICON.sm} strokeWidth={ICON.stroke} aria-hidden className="adv__chev" />
          {label}{active.length > 0 && <span className="adv__count atlas-mono">{active.length}</span>}
        </button>
      )}
      <div className="fc__row" id={id}>{children}</div>
      {active.length > 0 && (
        <div className="fc__active" aria-live="polite">
          <span className="t-meta">{active.length} active</span>
          {active.map(f => (
            <button key={f.key} type="button" className="fc__chip" onClick={f.onClear} aria-label={`Clear filter: ${f.label}`}>
              {f.label}<X size={12} strokeWidth={2} aria-hidden />
            </button>
          ))}
          {onReset && <Button size="sm" variant="ghost" icon={RotateCcw} onClick={onReset}>Reset filters</Button>}
        </div>
      )}
    </section>
  );
}

/** Collapsible section for less-used filters; collapsed by default. */
export function AdvancedFilters({ children, label = "Advanced filters", count = 0, defaultOpen = false }: {
  children: ReactNode; label?: string; count?: number; defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className="adv" data-open={open || undefined}>
      <button type="button" className="adv__toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(o => !o)}>
        <ChevronDown size={ICON.sm} strokeWidth={ICON.stroke} aria-hidden className="adv__chev" />
        {label}{count > 0 && <span className="adv__count atlas-mono">{count}</span>}
      </button>
      {open && <div id={id} className="adv__body">{children}</div>}
    </div>
  );
}

/** A labelled filter field (label above the control). */
export function FilterField({ label, children, info }: { label: string; children: ReactNode; info?: ReactNode }) {
  return (
    <label className="ff">
      <span className="ff__label t-label">{label}{info}</span>
      {children}
    </label>
  );
}

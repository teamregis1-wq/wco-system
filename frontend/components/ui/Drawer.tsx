"use client";

/**
 * Right-side drawer (Design Update 5) for connected workflows (Add / Edit establishment)
 * while the map stays visible and usable. Non-modal: no backdrop; Esc closes it through the
 * shared panel stack; focus moves in on open and back to the opener on close.
 * Stepper: the steps of a workflow, each clickable once reached.
 */
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import { registerPanel } from "@/lib/ui/panel-stack";
import { IconButton } from "@/components/ui/Button";

export function Drawer({ title, subtitle, onClose, children, footer, toolbar, width = 440, label, className }: {
  title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode;
  /** Sticky action row (Back / Next / Save). */
  footer?: ReactNode;
  /** A row under the header that stays put while the body scrolls (e.g. tabs). */
  toolbar?: ReactNode;
  width?: number; label?: string; className?: string;
}) {
  const id = useId();
  const box = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const unregister = registerPanel(`drawer-${id}`, () => closeRef.current());
    const first = box.current?.querySelector<HTMLElement>("input, select, textarea, button:not([data-close])");
    (first ?? box.current)?.focus();
    return () => { unregister(); opener?.focus?.(); };
  }, [id]);
  return (
    <aside ref={box} className={`atlas drawer s-flat${className ? ` ${className}` : ""}`} role="dialog" aria-modal="false" aria-labelledby={`${id}-t`} aria-label={label}
      tabIndex={-1} style={{ width: `min(${width}px, calc(100vw - 16px))` }}>
      <header className="drawer__head">
        <div style={{ minWidth: 0 }}>
          <h2 id={`${id}-t`} className="atlas-h2">{title}</h2>
          {subtitle && <div className="t-meta" style={{ marginTop: 2 }}>{subtitle}</div>}
        </div>
        <IconButton size="sm" icon={X} label="Close" data-close onClick={onClose} />
      </header>
      {toolbar && <div className="drawer__bar">{toolbar}</div>}
      <div className="drawer__body">{children}</div>
      {footer && <footer className="drawer__foot">{footer}</footer>}
    </aside>
  );
}

export interface Step { id: string; label: string; error?: boolean }

export function Stepper({ steps, current, reached = current, onSelect }: {
  steps: Step[]; current: number;
  /** Highest step index reached so far (steps up to it are clickable). */
  reached?: number;
  onSelect?: (i: number) => void;
}) {
  return (
    <ol className="stepper" aria-label="Steps">
      {steps.map((s, i) => {
        const state = s.error ? "error" : i === current ? "current" : i < current || i <= reached ? (i < current ? "done" : "reached") : "todo";
        const clickable = !!onSelect && i <= reached && i !== current;
        return (
          <li key={s.id} className="stepper__item" data-state={state} aria-current={i === current ? "step" : undefined}>
            <button type="button" className="stepper__btn" disabled={!clickable} onClick={() => onSelect?.(i)}>
              <span className="stepper__dot atlas-mono" aria-hidden>{state === "done" ? <Check size={12} strokeWidth={2.5} /> : i + 1}</span>
              <span className="stepper__label">{s.label}</span>
              {s.error && <span className="sr-only"> (has errors)</span>}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

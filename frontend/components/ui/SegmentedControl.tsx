"use client";

/**
 * Segmented control: one choice among 2–4 views or modes (radio group; arrow keys move). The selected
 * segment is a raised thumb that slides from the old choice to the new one.
 */
import { useRef } from "react";
import { ICON, type IconType } from "@/components/ui/icon";
import { useSlideIndicator } from "@/components/ui/slide-indicator";

export interface Segment<T extends string> { id: T; label: string; icon?: IconType; count?: number }

export function SegmentedControl<T extends string>({ options, value, onChange, label, size = "md" }: {
  options: Segment<T>[]; value: T; onChange: (v: T) => void; label: string; size?: "sm" | "md";
}) {
  const box = useRef<HTMLDivElement>(null);
  // The raised thumb slides to the chosen segment (styles/motion.css).
  useSlideIndicator(box, '.seg__btn[aria-checked="true"]', [value, options.length]);
  const key = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const i = options.findIndex(o => o.id === value);
    const next = options[(i + (e.key === "ArrowRight" ? 1 : options.length - 1)) % options.length];
    onChange(next.id);
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-id="${next.id}"]`)?.focus());
  };
  return (
    <div ref={box} className="seg" role="radiogroup" aria-label={label} data-size={size} onKeyDown={key}>
      {options.map(o => (
        <button key={o.id} type="button" role="radio" aria-checked={o.id === value} data-id={o.id}
          tabIndex={o.id === value ? 0 : -1} className="seg__btn" onClick={() => onChange(o.id)}>
          {o.icon && <o.icon size={ICON.sm} strokeWidth={ICON.stroke} aria-hidden />}
          {o.label}
          {o.count != null && <span className="seg__count atlas-mono">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

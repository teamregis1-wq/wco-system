import type { ReactNode } from "react";

/** Format a number with fixed decimals and thousands separators (tabular in CSS). */
export function fmt(value: number | null | undefined, digits = 0): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

interface ReadoutProps {
  value: number | null | undefined;
  /** Always shown: L/week, km, min, %, … */
  unit?: string;
  digits?: number;
  size?: "md" | "lg" | "xl";
  /** e.g. a <ProvenanceChip/> after the unit. */
  after?: ReactNode;
  /** Accessible description of the number, if the visual context is not enough. */
  label?: string;
}

/** A number with its unit, in mono tabular figures: "1,234.5 L/week". */
export function Readout({ value, unit, digits = 0, size = "md", after, label }: ReadoutProps) {
  return (
    <span className={`atlas-readout${size !== "md" ? ` atlas-readout--${size}` : ""}`} aria-label={label}>
      <span className="atlas-readout__value">{fmt(value, digits)}</span>
      {unit && <span className="atlas-readout__unit">{unit}</span>}
      {after}
    </span>
  );
}

/** Keyboard key, e.g. <Kbd>Ctrl</Kbd> <Kbd>K</Kbd>. */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="atlas-kbd">{children}</kbd>;
}

/** Uppercase, letter-spaced section label. */
export function SectionLabel({ children, as: Tag = "div", className }: { children: ReactNode; as?: "div" | "h2" | "h3" | "span"; className?: string }) {
  return <Tag className={`atlas-label${className ? ` ${className}` : ""}`} style={{ margin: 0 }}>{children}</Tag>;
}

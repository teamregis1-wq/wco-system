/**
 * GroupBox: an uppercase label above a rounded container that groups related information,
 * controls or actions (Update 2 group boxes, Update 5 surfaces). StatTile: one key figure.
 *   variant "default" quiet inset · "raised" important results · "tint" form/filter groups ·
 *   "flat" white for dense data.
 */
import type { ReactNode } from "react";
import Link from "next/link";
import { InfoTip } from "@/components/ui/InfoTip";
import { SettleValue } from "@/components/ui/SettleValue";

export type GroupVariant = "default" | "raised" | "tint" | "flat";

export function GroupBox({ label, info, actions, variant = "default", children, className, id, level = 2 }: {
  label?: ReactNode; info?: ReactNode; actions?: ReactNode; variant?: GroupVariant;
  children: ReactNode; className?: string; id?: string;
  /** Heading level: 2 under a page title (default); 3 inside a drawer, floating panel or another section. */
  level?: 2 | 3;
}) {
  const H = level === 3 ? "h3" : "h2";
  const surface = variant === "raised" ? " s-raised" : variant === "tint" ? " s-tint" : variant === "flat" ? " s-flat" : "";
  return (
    <section className={`grp${className ? ` ${className}` : ""}`} id={id}>
      {(label || actions) && (
        <div className="grp__head">
          {label && <H className="t-label grp__label">{label}{info}</H>}
          {actions && <div className="grp__actions">{actions}</div>}
        </div>
      )}
      <div className={`box gbox${surface}`}>{children}</div>
    </section>
  );
}

/**
 * StatTile: one key figure in a key-figures band (`.stat-grid`, dark "information sheet" style).
 * Visible = optional step number → label → value (+ unit, + one delta chip) → optional bar → one
 * short `meta` line (wrap key words in <b> to emphasize them). Method notes and longer context
 * go into the (i) popover. `emph` marks the band's headline number (amber accent). With `href` /
 * `onClick` the whole tile is the control.
 */
export function StatTile({ label, value, unit, context, info, chip, delta, variant = "raised", href, onClick, pressed, title, meta, bar, emph, step }: {
  label: ReactNode;
  /** Pre-formatted value; "—" when there is no data (never 0 for missing). */
  value: ReactNode;
  unit?: ReactNode;
  /** Secondary text: shown in the (i) popover, not on the card. */
  context?: ReactNode;
  /** More (i) popover content (merged with `context`). */
  info?: ReactNode;
  /** Small quiet chip next to the label (e.g. FORECAST) where two kinds of value could be confused. */
  chip?: ReactNode;
  /** One compact delta chip under the value, e.g. fmtDelta(3.4) → "▲ 3.4%". */
  delta?: { text: string; tone?: "up" | "down" | "neutral" };
  variant?: "raised" | "flat";
  href?: string;
  onClick?: () => void;
  pressed?: boolean;
  /** Accessible name / tooltip for a clickable card. */
  title?: string;
  /** One short visible line under the value; <b> inside is emphasized. */
  meta?: ReactNode;
  /** A small visual under the value (SheetViz: Meter, Segments, Columns). */
  bar?: ReactNode;
  /** The band's headline figure: value in the emphasis accent. */
  emph?: boolean;
  /** Position in a reading sequence ("01"), shown before the label. */
  step?: string;
}) {
  const popover = context || info ? (
    <InfoTip label={`About ${typeof label === "string" ? label : "this figure"}`}>
      {context}{context && info ? " " : null}{info}
    </InfoTip>
  ) : null;
  const body = (
    <>
      <div className="stat__label t-label">
        <span className="stat__label-main">{step && <span className="stat__step" aria-hidden>{step}</span>}<span className="stat__label-text">{label}</span></span>{chip && <span className="stat__chip">{chip}</span>}
      </div>
      {/* When a filter changes the figure, the new number settles in (never on first show). */}
      <div className="stat__value"><SettleValue value={value} />{unit && <span className="t-unit">{unit}</span>}
        {delta && <span className="stat__delta" data-tone={delta.tone ?? "neutral"}>{delta.text}</span>}</div>
      {bar && <div className="stat__bar" aria-hidden>{bar}</div>}
      {meta && <div className="stat__meta">{meta}</div>}
    </>
  );
  const cls = `stat ${variant === "raised" ? "s-raised" : "s-flat"}${href || onClick ? " stat--link" : ""}${emph ? " stat--emph" : ""}`;
  // A clickable card is a stretched link/button BESIDE the content (never around it), so the (i) is not nested in it.
  const name = title ?? (typeof label === "string" ? label : undefined);
  const hit = href ? <Link href={href} className="stat__hit" aria-label={name} title={title} />
    : onClick ? <button type="button" className="stat__hit" onClick={onClick} aria-pressed={pressed} aria-label={name} title={title} />
    : null;
  // The (i) sits in the card's top-right corner, outside the label flow.
  return <div className={`${cls}${popover ? " stat--info" : ""}`} data-pressed={pressed ? "true" : undefined}>{hit}{body}{popover && <span className="stat__info">{popover}</span>}</div>;
}
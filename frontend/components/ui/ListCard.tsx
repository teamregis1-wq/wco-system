"use client";

/**
 * List card (establishments, stops, saved routes). Design Update 2: one box per card,
 * content limited to the class mark, name, ID, ONE key number and ONE small visual.
 *   monogram tile tinted by class (+ small class icon) · name · ID in mono
 *   right column (when `viz` is given): the key number over its mini visual
 *   otherwise a bottom row: chips on the left, the key number or a status on the right
 *   optional star → pins to Compare
 * Selected: mint wash, emerald 2 px left indicator, bold name, emerald value.
 * Long names are truncated to one line; the full name is the card's tooltip.
 */
import type { ReactNode } from "react";
import { Star } from "lucide-react";
import { iconFor, monogram, monogramStyle } from "@/lib/establishments/class-meta";
import type { IconType } from "@/components/ui/icon";
import { Highlight } from "@/components/ui/Highlight";

export function Monogram({ name, type, icon, size }: { name: string; type?: string; icon?: IconType; size?: number }) {
  const Icon = icon ?? (type ? iconFor(type) : undefined);
  const style = type ? monogramStyle(type) : { background: "rgba(18,61,50,0.08)", color: "#123D32" };
  return (
    <span className="lc__mono" style={{ ...style, ...(size ? { width: size, height: size } : null) }} aria-hidden>
      {monogram(name)}
      {Icon && <Icon strokeWidth={1.75} style={{ color: style.color }} />}
    </span>
  );
}

export function ListCard({
  name, id, type, icon, chips, value, unit, status, statusColor, selected, onClick, starred, onStar, query, title, extra, viz,
}: {
  /** One small visual (WcoBar, Sparkline, PotentialMeter …) shown under the key number. */
  viz?: ReactNode;
  name: string;
  /** Shown in mono under the name (e.g. RS001). */
  id?: string;
  type?: string;
  icon?: IconType;
  chips?: ReactNode;
  value?: string;
  unit?: string;
  status?: string;
  statusColor?: string;
  selected?: boolean;
  onClick?: () => void;
  starred?: boolean;
  onStar?: () => void;
  /** Highlights matching characters in the name and ID. */
  query?: string;
  title?: string;
  extra?: ReactNode;
}) {
  // The key number sits in the right column when there is a visual, or when it is the only extra content.
  // A row action (extra) joins the value in that column, under it, instead of sitting alone on a bottom row.
  const side = viz != null || (value != null && !chips && !status);
  return (
    <div className="lc" role="button" tabIndex={0} aria-current={selected || undefined} title={title ?? name}
      onClick={onClick} onKeyDown={e => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); onClick?.(); } }}>
      <Monogram name={name} type={type} icon={icon} />
      <div className="lc__top">
        <span className="lc__name">{query ? <Highlight text={name} query={query} /> : name}</span>
        {onStar && (
          <button type="button" className="atlas-btn atlas-btn--ghost atlas-btn--icon atlas-btn--sm lc__star" aria-pressed={!!starred}
            aria-label={starred ? `Remove ${name} from compare` : `Pin ${name} to compare`} title={starred ? "In compare" : "Pin to compare"}
            onClick={e => { e.stopPropagation(); onStar(); }}>
            <Star size={16} strokeWidth={1.75} aria-hidden />
          </button>
        )}
      </div>
      {side && (
        <div className="lc__side">
          {value != null && <span className="lc__value">{value}{unit && <span className="t-unit">{unit}</span>}</span>}
          {viz != null && <span className="lc__viz">{viz}</span>}
          {extra != null && <span className="lc__act">{extra}</span>}
        </div>
      )}
      {id && <span className="lc__id">{query ? <Highlight text={id} query={query} /> : id}</span>}
      {!side && (chips || value || status || extra) && (
        <div className="lc__bottom">
          {chips}
          {extra}
          {value != null && <span className="lc__value">{value}{unit && <span className="t-unit">{unit}</span>}</span>}
          {status && <span className="lc__status" style={statusColor ? { color: statusColor } : undefined}>{status}</span>}
        </div>
      )}
    </div>
  );
}

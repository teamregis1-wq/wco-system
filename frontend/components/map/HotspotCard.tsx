"use client";

/**
 * Gi* hotspot info card: exactly six rows (type, name, latitude, longitude,
 * estimated WCO, hotspot score). `preview` on hover (non-interactive); `pinned`
 * after a click, tap, Enter or Space: close button, selectable values, copy
 * coordinates, and a footer with Details and a route action (Plan a route, or the label the page passes).
 *
 * Values come from /establishments and /gis/hotspots only:
 *   ESTIMATED WCO = mean weekly WCO (L/week, the only unit), modeled estimate explained in an (i) tooltip
 *   HOTSPOT SCORE = Gi* z-score (gi_star_z), 2 decimals, with the class chip
 * Missing values show "—" with the reason in a tooltip, never 0.
 */
import { forwardRef, type CSSProperties } from "react";
import { Copy, FileText, Route, X } from "lucide-react";
import { iconFor } from "@/lib/establishments/class-meta";
import { hotspotKey } from "@/lib/map/hotspot";
import { InfoTip } from "@/components/ui/InfoTip";
import { classColor, classLabel, hotspotPalette } from "@/lib/ui/tokens";
import { Button, IconButton } from "@/components/ui/Button";
import { toast } from "@/components/layout/Toast";

export interface HotspotDatum {
  id: number;
  name: string;
  type: string;
  lat: number;
  lng: number;
  /** Mean weekly WCO (L/week); null = no estimate. */
  avgLiters: number | null;
  /** Gi* z-score; null = not in the hotspot analysis. */
  z: number | null;
  /** /gis/hotspots category (high | medium | low | coldspot); null when absent. */
  category: string | null;
}

const fmt = (v: number, d: number) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

interface Props {
  d: HotspotDatum;
  mode: "preview" | "pinned";
  style?: CSSProperties;
  onClose?: () => void;
  onDetails?: () => void;
  /** Omitted when there is no route module for this map. */
  onRoute?: () => void;
  /** What the route action does here (default: opens the route planner with this stop). */
  routeLabel?: string;
}

export const HotspotCard = forwardRef<HTMLDivElement, Props>(function HotspotCard({ d, mode, style, onClose, onDetails, onRoute, routeLabel = "Plan a route" }, ref) {
  const key = hotspotKey(d.category);
  const pal = key ? hotspotPalette[key] : null;
  const Icon = iconFor(d.type);
  const pinned = mode === "pinned";
  const coords = `${d.lat.toFixed(6)}, ${d.lng.toFixed(6)}`;
  const copy = () => void navigator.clipboard?.writeText(coords).then(() => toast("Copied", "success"),
    () => toast("Clipboard unavailable in this browser.", "warning"));

  return (
    <div ref={ref} className="atlas hs-card" data-mode={mode} style={style}
      role={pinned ? "dialog" : "tooltip"} aria-label={pinned ? `Hotspot details: ${d.name}` : undefined} tabIndex={pinned ? -1 : undefined}>
      {/* Accent in the marker colour (Gi* class); the type row keeps the type colour. */}
      <span className="hs-card__accent" style={{ background: pal?.color ?? classColor[d.type] }} aria-hidden />
      {pinned && onClose && <IconButton size="sm" icon={X} label="Close" className="hs-card__close" onClick={onClose} />}
      <dl className="box kv" data-selectable style={{ marginTop: pinned ? 22 : 2 }}>
        <dt>Establishment type</dt>
        <dd style={{ gap: 6 }}>
          <span aria-hidden style={{ width: 10, height: 10, borderRadius: "50%", background: classColor[d.type], flexShrink: 0 }} />
          <Icon size={14} strokeWidth={1.75} aria-hidden style={{ color: "var(--atlas-ink-soft)" }} />
          {classLabel[d.type] ?? d.type}
        </dd>
        <dt>Establishment name</dt>
        <dd className="hs-card__name" style={{ fontWeight: 700 }}>{d.name}</dd>
        <dt>Latitude</dt>
        <dd style={{ gap: 2 }}>
          <span className="atlas-mono">{d.lat.toFixed(6)}</span>
          {pinned && <IconButton size="sm" icon={Copy} label="Copy latitude, longitude" onClick={copy} />}
        </dd>
        <dt>Longitude</dt>
        <dd><span className="atlas-mono">{d.lng.toFixed(6)}</span></dd>
        <dt>Estimated WCO{pinned && <InfoTip label="About Estimated WCO">Modeled synthetic estimate based on establishment type, not a measured or collected volume.</InfoTip>}</dt>
        <dd style={{ gap: 6 }}>
          {d.avgLiters != null ? <>
            <span className="atlas-mono">{fmt(d.avgLiters, 1)}</span>
            <span className="t-unit" style={{ marginLeft: 0 }}>L/week</span>
          </> : <span title="No estimate">—</span>}
        </dd>
        <dt>Hotspot score</dt>
        <dd style={{ gap: 6 }}>
          {d.z != null && pal ? <>
            <span className="atlas-mono">{fmt(d.z, 2)}</span>
            <span className="hs-chip" style={{ ["--hs-c" as string]: pal.color, ["--hs-ink" as string]: pal.ink } as CSSProperties}>{pal.label}</span>
          </> : <span title="Not in hotspot analysis">—</span>}
        </dd>
      </dl>
      {pinned && (onDetails || onRoute) && (
        <div className="hs-card__foot">
          {onDetails && <Button size="sm" icon={FileText} onClick={onDetails}>Details</Button>}
          {onRoute && <Button size="sm" icon={Route} onClick={onRoute}>{routeLabel}</Button>}
        </div>
      )}
    </div>
  );
});

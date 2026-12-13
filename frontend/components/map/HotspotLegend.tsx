"use client";

/**
 * Map legends for the two "Colour by" modes, drawn with the same flat halo specimens as the map:
 *   TypeLegend    – establishment type: Fast food (red), Restaurant (orange), Fried food (blue), with counts
 *   HotspotLegend – Gi* class: every class with its real count, sized as on the map
 *                   (24 / 22 / 20 px by confidence); classes with 0 are muted
 *                   (the analysis never produces the 90 % classes or a separate 99 % cold class).
 */
import type { ReactNode } from "react";
import { FlatSwatch } from "@/components/map/FlatSwatch";
import { GI_PARAMS_NOTE, HOTSPOT_ORDER, hotspotKey, hotspotKeyStyle, typeStyle } from "@/lib/map/hotspot";
import { classLabel, hotspotPalette, type HotspotKey } from "@/lib/ui/tokens";
import { InfoTip } from "@/components/ui/InfoTip";

/** Type order in legends (matches the spec: fast food, restaurants, fried food). */
export const TYPE_ORDER = ["fast_food", "restaurant", "fried_food"].filter(t => t in classLabel)
  .concat(Object.keys(classLabel).filter(t => !["fast_food", "restaurant", "fried_food"].includes(t)));

/** "Colour by" switch: the two point layers are mutually exclusive. */
export function ColourBy({ value, onChange }: { value: "class" | "gi"; onChange: (v: "class" | "gi") => void }) {
  return (
    <div className="ws-legend__seg" role="radiogroup" aria-label="Colour by">
      {([["class", "Establishment type"], ["gi", "Hotspot"]] as const).map(([k, l]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k}
          className="atlas-btn atlas-btn--sm" onClick={() => onChange(k)}>{l}</button>
      ))}
    </div>
  );
}

export function hotspotCounts(categories: (string | null | undefined)[]): Record<HotspotKey, number> {
  const c = Object.fromEntries(HOTSPOT_ORDER.map(k => [k, 0])) as Record<HotspotKey, number>;
  categories.forEach(cat => { const k = hotspotKey(cat); if (k) c[k] += 1; });
  return c;
}

/** Legend specimens are drawn as at zoom 15 (12 px discs, 3 / 7 px rings) so rows stay compact. */
const LEGEND_ZOOM = 15;
function Cell({ children }: { children: ReactNode }) {
  return <span aria-hidden style={{ width: 28, height: 24, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{children}</span>;
}

export function TypeLegend({ counts }: { counts?: Record<string, number> }) {
  return (
    <div style={{ display: "grid", gap: 0 }}>
      {TYPE_ORDER.map(t => (
        <div key={t} className="ws-legend__row">
          <Cell><FlatSwatch style={typeStyle(t)} zoom={LEGEND_ZOOM} cell={24} /></Cell>
          <span>{classLabel[t] ?? t}</span>
          {counts && <span className="atlas-mono atlas-soft">{counts[t] ?? 0}</span>}
        </div>
      ))}
    </div>
  );
}

export interface LegendRow { category: string | null | undefined; type?: string }

export function HotspotLegend({ rows, noRecords, showNs = true, info = true, palette = hotspotPalette }: {
  rows: LegendRow[]; noRecords?: number; showNs?: boolean; info?: boolean;
  /** Alternative palette for comparisons (defaults to the hotspot tokens). */
  palette?: Record<HotspotKey, { color: string; ink: string; label: string }>;
}) {
  const counts = hotspotCounts(rows.map(r => r.category));
  return (
    <div style={{ display: "grid", gap: 0 }}>
      {HOTSPOT_ORDER.filter(k => showNs || k !== "ns").map(k => {
        const n = counts[k] ?? 0;
        return (
          <div key={k} className="ws-legend__row" style={{ opacity: n === 0 ? 0.5 : 1 }}
            title={n === 0 ? "No establishments in this class" : undefined}>
            <Cell><FlatSwatch style={hotspotKeyStyle(k, { pulse: false }, palette)} zoom={LEGEND_ZOOM} cell={24} /></Cell>
            <span>{palette[k].label}{k === "ns" ? " (hidden unless shown)" : ""}</span>
            <span className="atlas-mono atlas-soft">{n}</span>
          </div>
        );
      })}
      {noRecords != null && noRecords > 0 && (
        <div className="ws-legend__row t-meta">
          <span style={{ width: 28 }} aria-hidden />
          <span>No WCO records (not drawn)</span><span className="atlas-mono">{noRecords}</span>
        </div>
      )}
      {info && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
          <span className="t-meta">Getis-Ord Gi* · size = confidence</span>
          <InfoTip label="About the Gi* hotspot layer">
            {GI_PARAMS_NOTE} Disc size shows the confidence level (×1.1 at 99 %, ×1.0 at 95 %, ×0.9 at 90 % of the disc size at the current zoom); hot spots at 99 % pulse from zoom 14.
          </InfoTip>
        </div>
      )}
    </div>
  );
}

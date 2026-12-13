/**
 * Marker presentation for establishment points (no statistics here).
 *
 * "Color by" (workspace markerColor) switches the WHOLE point layer, never both at once:
 *   class → establishment-type markers: flat discs in the type colour (classColor)
 *   gi    → Gi* hotspot markers: flat discs in the Gi* class colour; size = the zoom row's disc
 *           (lib/map/markerScale.ts) × 0.9 / 1.0 / 1.1 for 90 / 95 / 99 % confidence;
 *           "not significant" is a small dot without rings (hidden unless shown).
 *
 * The backend (app/routers/gis.py _categorize, unadjusted two-tailed z) produces four classes:
 *   high (z ≥ 2.576) → Hot spot 99% · medium (z ≥ 1.960) → Hot spot 95%
 *   coldspot (z ≤ −1.960) → Cold spot 95% · low → Not significant
 * The 90 % and Cold 99 % styles exist for completeness; no establishment falls into them.
 */
import { classColor, classInk, classYellow, color, hotspotPalette, hotspotYellow, type HotspotKey } from "@/lib/ui/tokens";
import type { FlatState, FlatStyle } from "@/lib/map/flat-style";
import { CONFIDENCE_FACTOR, NS_FACTOR, clusterBucket } from "@/lib/map/markerScale";

/** The existing analysis parameters (backend app/routers/gis.py), for (i) popovers. */
export const GI_PARAMS_NOTE = "Getis-Ord Gi* · binary distance band (GIS_BAND_M, default 1,500 m), focal point included · "
  + "unadjusted two-tailed z: z ≥ 2.576 → Hot spot 99%, z ≥ 1.96 → Hot spot 95%, z ≤ −1.96 → Cold spot 95%, otherwise not significant. "
  + "The analysis has no 90% bins and no separate 99% cold class, so those always show 0.";

export const HOTSPOT_ORDER: HotspotKey[] = ["hot99", "hot95", "hot90", "cold99", "cold95", "cold90", "ns"];

export function hotspotKey(category: string | null | undefined): HotspotKey | null {
  switch (category) {
    case "high": return "hot99";
    case "medium": return "hot95";
    case "coldspot": return "cold95";
    case "low": return "ns";
    default: return null;            // not in the hotspot analysis (no records)
  }
}

/** Disc size multiplier by confidence (× the zoom row's disc size). */
export const CONF_K: Record<HotspotKey, number> = {
  hot99: CONFIDENCE_FACTOR[99], hot95: CONFIDENCE_FACTOR[95], hot90: CONFIDENCE_FACTOR[90],
  cold99: CONFIDENCE_FACTOR[99], cold95: CONFIDENCE_FACTOR[95], cold90: CONFIDENCE_FACTOR[90], ns: NS_FACTOR,
};

type Palette = Record<HotspotKey, { color: string; ink: string }>;

/** Establishment-type marker style (type layer). */
export function typeStyle(type: string, extra: Partial<FlatStyle> = {}): FlatStyle {
  return { fill: classColor[type] ?? color.muted, ink: classInk[type] ?? "#FFFFFF", yellow: !!classYellow[type], kind: "point", ...extra };
}

/** Gi* hotspot marker style for one establishment; null when it is not in the analysis. */
export function hotspotStyle(category: string | null | undefined, extra: Partial<FlatStyle> & { state?: FlatState } = {}): FlatStyle | null {
  const key = hotspotKey(category);
  if (!key) return null;
  return hotspotKeyStyle(key, extra);
}
export function hotspotKeyStyle(key: HotspotKey, extra: Partial<FlatStyle> = {}, palette: Palette = hotspotPalette): FlatStyle {
  const p = palette[key];
  return { fill: p.color, ink: p.ink, kind: "point", k: CONF_K[key], rings: key !== "ns", pulse: key === "hot99", yellow: !!hotspotYellow[key],
           ...extra, ...(key === "ns" ? { label: "" } : null) };
}
/** Cluster of one Gi* class (22 / 26 / 30 px at zoom ≥ 16, smaller when zoomed out). */
export function clusterStyle(key: HotspotKey, n: number, palette: Palette = hotspotPalette): FlatStyle {
  const p = palette[key];
  return { fill: p.color, ink: p.ink, kind: "cluster", bucket: clusterBucket(n), label: String(n), rings: true, yellow: !!hotspotYellow[key] };
}
/** Disc text for a number: up to 3 digits as is, then compact ("1.5k", "12k"). */
export function discNumber(v: number): string {
  const n = Math.round(v);
  if (n < 1000) return String(n);
  return n < 10_000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n / 1000)}k`;
}

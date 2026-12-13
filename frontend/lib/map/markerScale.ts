/**
 * Map marker sizes by zoom (Design Update 4 final): the ONE place the table lives.
 *
 * Icons are never recreated per zoom. On every zoom change applyMarkerScale() writes CSS
 * variables on the map container (--marker-size, --ring-1, --ring-2, cluster sizes and
 * label/pulse switches); discs and rings size themselves from them (styles/atlas-ui.css, .fm-*).
 * Static specimens (legends, /design) get the same variables inline via scaleVars(zoom).
 * Leaflet-free: safe for SSR.
 */

export interface ScaleRow {
  /** Applies to zooms up to and including this value. */
  maxZoom: number;
  /** Individual disc diameter, px. */
  disc: number;
  /** Ring spreads, px (0 = no rings). */
  ring1: number;
  ring2: number;
  /** Cluster disc for < 10 / < 50 / ≥ 50 establishments, px (never above CLUSTER_MAX). */
  cluster: [number, number, number];
  /** Numbers inside individual discs (the optional "Marker label"). */
  pointLabels: boolean;
}

export const MARKER_SCALE: ScaleRow[] = [
  { maxZoom: 12,       disc: 6,  ring1: 0, ring2: 0, cluster: [14, 16, 18], pointLabels: false },
  { maxZoom: 13,       disc: 8,  ring1: 2, ring2: 4, cluster: [16, 18, 22], pointLabels: false },
  { maxZoom: 14,       disc: 10, ring1: 3, ring2: 6, cluster: [18, 22, 26], pointLabels: false },
  { maxZoom: 15,       disc: 12, ring1: 3, ring2: 7, cluster: [20, 24, 28], pointLabels: false },
  { maxZoom: Infinity, disc: 14, ring1: 4, ring2: 8, cluster: [22, 26, 30], pointLabels: true },
];

/** Hotspot confidence multipliers on the row's disc size (90 / 95 / 99 %). */
export const CONFIDENCE_FACTOR = { 90: 0.9, 95: 1.0, 99: 1.1 } as const;
/** "Not significant" dots (hotspot layer, if shown). */
export const NS_FACTOR = 0.6;
/** A cluster disc is never larger than this (radius ≤ 15 px). */
export const CLUSTER_MAX = 30;
/** Cluster numbers are drawn only on discs at least this large. */
export const CLUSTER_NUMBER_MIN = 16;

export const HOVER_SCALE = 1.15;
export const SELECTED_SCALE = 1.25;
export const SELECTED_MIN = 10;

/** Ring opacities: [ring-1, ring-2]. Yellow uses stronger rings so they stay visible on light basemaps. */
export const RING_ALPHA = {
  normal: [0.24, 0.10] as [number, number],
  yellow: [0.30, 0.14] as [number, number],
  hover1: 0.38,
  selected: [0.38, 0.16] as [number, number],
};

/** Transparent hit area around every disc (px). */
export const HIT_AREA = { pointer: 24, touch: 36 };

export const PULSE_MIN_ZOOM = 14;
export const LABEL_MIN_ZOOM = 17;

export const clusterBucket = (n: number): 1 | 2 | 3 => (n < 10 ? 1 : n < 50 ? 2 : 3);

export function scaleFor(zoom: number): ScaleRow {
  const z = Math.round(zoom);
  return MARKER_SCALE.find(r => z <= r.maxZoom) ?? MARKER_SCALE[MARKER_SCALE.length - 1];
}

/** Rendered individual-disc diameter at a zoom (before hover / selected). */
export const discAt = (zoom: number, k = 1) => scaleFor(zoom).disc * k;

/** CSS variables for a zoom. `null` = remove the variable (use the CSS fallback). */
export function scaleVars(zoom: number): Record<string, string | null> {
  const r = scaleFor(zoom);
  const [c1, c2, c3] = r.cluster.map(c => Math.min(c, CLUSTER_MAX));
  const hidden = "transparent";
  return {
    "--marker-size": `${r.disc}px`,
    "--ring-1": `${r.ring1}px`,
    "--ring-2": `${r.ring2}px`,
    "--cluster-1": `${c1}px`,
    "--cluster-2": `${c2}px`,
    "--cluster-3": `${c3}px`,
    // Text colour switches (unset = the disc's own ink colour).
    "--fm-cn1": c1 < CLUSTER_NUMBER_MIN ? hidden : null,
    "--fm-cn2": c2 < CLUSTER_NUMBER_MIN ? hidden : null,
    "--fm-cn3": c3 < CLUSTER_NUMBER_MIN ? hidden : null,
    "--fm-pl": r.pointLabels ? null : hidden,
    "--fm-pulse-display": Math.round(zoom) >= PULSE_MIN_ZOOM ? null : "none",
  };
}

/** Same variables as an inline style object (specimens). */
export function scaleStyle(zoom: number): Record<string, string> {
  return Object.fromEntries(Object.entries(scaleVars(zoom)).filter((e): e is [string, string] => e[1] != null));
}

/** Write the variables on an element (the map container). */
export function applyMarkerScale(el: HTMLElement, zoom: number) {
  for (const [k, v] of Object.entries(scaleVars(zoom))) {
    if (v == null) el.style.removeProperty(k); else el.style.setProperty(k, v);
  }
}

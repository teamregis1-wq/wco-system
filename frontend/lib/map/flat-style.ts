/**
 * Flat halo marker style (Design Update 4 final): the Leaflet-free part, safe for SSR
 * (legends, /design specimens, panels). Leaflet icons live in lib/map/flat-marker.ts.
 *
 * A marker is a flat solid disc (no border, gradient, highlight, shadow or blur) over two
 * zero-blur box-shadow rings: 0 0 0 var(--ring-1) C/0.24, 0 0 0 var(--ring-2) C/0.10
 * (yellow 0.30 / 0.14). Sizes come from the zoom table in lib/map/markerScale.ts through CSS
 * variables, so an icon never depends on the zoom. States (no outlines): hover → disc ×1.15,
 * ring-1 0.38 · selected → disc ×1.25 (min 10 px), rings 0.38 / 0.16, raised · dimmed → 35 %, no rings.
 */
import { RING_ALPHA } from "@/lib/map/markerScale";

export const RING_PANE = "atlas-rings";
export const DISC_PANE = "atlas-discs";

export type FlatState = "normal" | "selected" | "dimmed";

export interface FlatStyle {
  fill: string;
  /** Number colour inside the disc (WCAG AA against `fill`). */
  ink: string;
  /** Individual establishment (sized by --marker-size × k) or a cluster (sized by its count bucket). */
  kind?: "point" | "cluster";
  /** Size multiplier on --marker-size (hotspot confidence, proportional symbols). Default 1. */
  k?: number;
  /** Cluster count bucket: < 10 / < 50 / ≥ 50. */
  bucket?: 1 | 2 | 3;
  label?: string;
  state?: FlatState;
  /** Halo rings (false for "not significant" dots). */
  rings?: boolean;
  pulse?: boolean;
  /** Yellow fills use stronger rings (RING_ALPHA.yellow). */
  yellow?: boolean;
}

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/** CSS custom properties shared by the map icons, legends and /design specimens. */
export function flatVars(s: FlatStyle): Record<string, string> {
  const [a1, a2] = s.yellow ? RING_ALPHA.yellow : RING_ALPHA.normal;
  const [s1, s2] = RING_ALPHA.selected;
  return {
    "--fm-c": s.fill,
    "--fm-ink": s.ink,
    "--fm-k": String(s.k ?? 1),
    "--fm-a1": rgba(s.fill, a1),
    "--fm-a2": rgba(s.fill, a2),
    "--fm-a1h": rgba(s.fill, RING_ALPHA.hover1),
    "--fm-a1s": rgba(s.fill, s1),
    "--fm-a2s": rgba(s.fill, s2),
    "--fm-pulse": s.fill,
  };
}

/** Data attributes the CSS sizes and styles the disc / ring by. */
export function flatAttrs(s: FlatStyle): Record<string, string> {
  const a: Record<string, string> = { "data-kind": s.kind ?? "point", "data-state": s.state ?? "normal" };
  if (s.kind === "cluster") a["data-b"] = String(s.bucket ?? 1);
  const n = (s.label ?? "").length;
  if (n >= 3) a["data-long"] = n >= 4 ? "4" : "3";
  return a;
}

/** z-index offset inside a pane: selected on top, dimmed at the bottom. */
export const flatZ = (s: FlatStyle, base = 0) => (s.state === "selected" ? 5000 : s.state === "dimmed" ? -1000 : base);

/** Rings are drawn unless switched off or the marker is dimmed. */
export const hasRings = (s: FlatStyle) => s.rings !== false && s.state !== "dimmed";

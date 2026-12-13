/**
 * A flat halo marker as a static specimen (legends, /design, print legend): the halo rings
 * under the flat disc, centred in a fixed cell, sized exactly as the map draws it at `zoom`
 * (same CSS variables as the map container, lib/map/markerScale.ts). SSR-safe (no Leaflet).
 */
import type { CSSProperties } from "react";
import { flatAttrs, flatVars, hasRings, type FlatStyle } from "@/lib/map/flat-style";
import { scaleStyle } from "@/lib/map/markerScale";

export function FlatSwatch({ style, zoom = 16, cell = 34, hover, title }: {
  style: FlatStyle; zoom?: number; cell?: number; hover?: boolean; title?: string;
}) {
  const vars = flatVars(style) as CSSProperties;
  const attrs = flatAttrs(style);
  return (
    <span className="fm-swatch" style={{ width: cell, height: cell, ...(scaleStyle(zoom) as CSSProperties) }}
      role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      {hasRings(style) && <span className="fm-ring" {...attrs} data-hover={hover || undefined} data-pulse={style.pulse || undefined} style={vars} />}
      <span className="fm-disc" {...attrs}
        style={{ ...vars, ...(hover && style.state !== "selected" ? { transform: "scale(1.15)" } : null) }}>{style.label}</span>
    </span>
  );
}

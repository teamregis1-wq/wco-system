/**
 * Render the /gis/kde density grid (values 0–1, row 0 = north) to a PNG data
 * URL for a Leaflet ImageOverlay. Only the colouring is done here; the KDE
 * itself is computed by the backend (gis.py) and is not changed.
 */
import { greenRamp } from "@/lib/ui/tokens";

export type Rgba = [number, number, number, number];

/** Grid → PNG. `colorAt(value, edgeFade)` returns RGBA for one cell. */
export function gridToDataUrl(grid: number[][], colorAt: (v: number, edgeFade: number) => Rgba): string {
  if (!grid.length || !grid[0].length) return "";
  const rows = grid.length, cols = grid[0].length;
  const canvas = document.createElement("canvas");
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(cols, rows);
  const FADE_BAND = 0.18;   // the outer 18 % of the grid fades out, hiding the grid's rectangular edge
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const edgeFade = Math.min(r / (rows * FADE_BAND), (rows - 1 - r) / (rows * FADE_BAND),
                                c / (cols * FADE_BAND), (cols - 1 - c) / (cols * FADE_BAND), 1);
      const [rv, gv, bv, av] = colorAt(grid[r][c], Math.max(0, edgeFade));
      const i = (r * cols + c) * 4;
      img.data[i] = rv; img.data[i + 1] = gv; img.data[i + 2] = bv; img.data[i + 3] = av;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

/** Relative density below this is left transparent (removes the faint grid border). */
export const KDE_THRESHOLD = 0.13;

function hex(c: string): [number, number, number] {
  return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
}

const RAMP = greenRamp.slice(1).map(hex);   // skip the near-white first step

/** ATLAS green ramp: light green (low) → forest (high relative density). */
export function atlasHeat(v: number, edgeFade: number): Rgba {
  if (v < KDE_THRESHOLD) return [0, 0, 0, 0];
  const t = (v - KDE_THRESHOLD) / (1 - KDE_THRESHOLD);
  const pos = t * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(pos));
  const s = pos - i;
  const [a, b] = [RAMP[i], RAMP[i + 1]];
  const alpha = Math.round(Math.min(200, Math.pow(t, 0.5) * 190 * edgeFade));
  return [Math.round(a[0] + s * (b[0] - a[0])), Math.round(a[1] + s * (b[1] - a[1])),
          Math.round(a[2] + s * (b[2] - a[2])), alpha];
}

/** Legend stops for atlasHeat, from low to high relative density. */
export const ATLAS_HEAT_LEGEND = greenRamp.slice(1);

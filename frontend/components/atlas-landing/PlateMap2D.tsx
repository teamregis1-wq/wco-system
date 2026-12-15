"use client";

/**
 * Flat map of the catalog: the same Esri imagery as the 3D plate, duotoned with an SVG colour matrix, and one
 * dot per establishment in its type colour. Used as the hero's no-WebGL fallback and as the linked map in
 * Data Insights (a focused barangay rings its establishments and dims the rest).
 */
import { useId, type ReactNode } from "react";
import { SITE_BOUNDS, SITE_LIST, TILES, TILE_URL } from "./geo";
import { TYPE_COLOR } from "./palette";

export const S = 1000; // unit space → SVG user units
/** Rounded so server and browser render the same attribute strings (their Math.log/tan differ in the last digits). */
const f = (n: number) => Math.round(n * 100) / 100;

interface Props {
  on: boolean[];
  focus?: number | null;
  className?: string;
  /** Crop to the catalog (default) or show the whole imagery block. */
  crop?: boolean;
  /** Frame a part of the plate instead (unit space); overrides crop. Dots keep their size relative to the frame. */
  bounds?: { u0: number; u1: number; v0: number; v1: number };
  title: string;
  /** Drawn over the dots, in the same coordinates (unit space × S). */
  children?: ReactNode;
  /** Makes each lit dot a target (pointer only; the views offer keyboard controls of their own). */
  onDot?: (i: number) => void;
}

export default function PlateMap2D({ on, focus = null, className = "", crop = true, bounds, title, children, onDot }: Props) {
  const id = useId().replace(/:/g, "");
  const b = bounds ?? (crop ? SITE_BOUNDS : { u0: 0, u1: 1, v0: 0, v1: 1 });
  const vb = `${f(b.u0 * S)} ${f(b.v0 * S)} ${f((b.u1 - b.u0) * S)} ${f((b.v1 - b.v0) * S)}`;
  const tiles: { x: number; y: number; col: number; row: number }[] = [];
  for (let row = 0; row < TILES.n; row++) for (let col = 0; col < TILES.n; col++) {
    const u0 = col / TILES.n, v0 = row / TILES.n, d = 1 / TILES.n;
    if (u0 + d < b.u0 || u0 > b.u1 || v0 + d < b.v0 || v0 > b.v1) continue;
    tiles.push({ x: TILES.x0 + col, y: TILES.y0 + row, col, row });
  }
  const tile = S / TILES.n;
  const r = f((b.u1 - b.u0) * S * (bounds || crop ? 0.011 : 0.0042));
  return (
    <svg className={`al-map2d ${className}`} viewBox={vb} preserveAspectRatio="xMidYMid slice" role="img" aria-label={title}>
      <defs>
        <filter id={`duo-${id}`} colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values={[
            0.069, 0.135, 0.026, 0, 0.024,
            0.141, 0.276, 0.054, 0, 0.078,
            0.105, 0.207, 0.040, 0, 0.059,
            0, 0, 0, 1, 0].join(" ")} />
        </filter>
        <radialGradient id={`fade-${id}`} cx="50%" cy="50%" r="62%">
          <stop offset="55%" stopColor="#06140F" stopOpacity="0" />
          <stop offset="100%" stopColor="#06140F" stopOpacity="0.9" />
        </radialGradient>
      </defs>
      <rect x={f(b.u0 * S)} y={f(b.v0 * S)} width={f((b.u1 - b.u0) * S)} height={f((b.v1 - b.v0) * S)} fill="#06140F" />
      <g filter={`url(#duo-${id})`}>
        {tiles.map(t => (
          <image key={`${t.x}-${t.y}`} href={TILE_URL(t.x, t.y)} x={t.col * tile} y={t.row * tile} width={tile + 0.5} height={tile + 0.5} />
        ))}
      </g>
      <rect x={f(b.u0 * S)} y={f(b.v0 * S)} width={f((b.u1 - b.u0) * S)} height={f((b.v1 - b.v0) * S)} fill={`url(#fade-${id})`} />
      <g>
        {SITE_LIST.map(s => {
          const lit = on[s.t] && (focus == null || focus === s.b);
          const ring = focus != null && focus === s.b && on[s.t];
          return (
            <g key={s.i} className="al-map2d__dot" style={{ opacity: lit ? 1 : 0.16, cursor: onDot && lit ? "pointer" : undefined }} onClick={onDot && lit ? () => onDot(s.i) : undefined}>
              {ring && <circle cx={f(s.u * S)} cy={f(s.v * S)} r={f(r * 2.3)} fill="none" stroke="#C5F24A" strokeWidth={f(r * 0.35)} />}
              <circle cx={f(s.u * S)} cy={f(s.v * S)} r={f(r * 1.9)} fill={TYPE_COLOR[s.t]} opacity={0.22} />
              <circle cx={f(s.u * S)} cy={f(s.v * S)} r={r} fill={TYPE_COLOR[s.t]} />
            </g>
          );
        })}
      </g>
      {children}
    </svg>
  );
}

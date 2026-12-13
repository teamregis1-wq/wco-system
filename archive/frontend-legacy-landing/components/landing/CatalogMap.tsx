"use client";

/**
 * Static map of the study catalog for the public landing page (no API access
 * before sign-in). Drawn as SVG from lib/landing-catalog.ts:
 *  - points coloured by class
 *  - shading = density of SITES (Gaussian kernel, 350 m, computed here), not oil volume
 *  - barangay labels at the mean position of their catalog sites
 *  - graticule in decimal degrees, scale bar, north arrow
 * Equirectangular projection scaled by cos(latitude): accurate enough at city scale.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { CATALOG_BARANGAYS, CATALOG_POINTS, CATALOG_TYPES } from "@/lib/landing-catalog";
import { atlasHeat, gridToDataUrl } from "@/lib/kde";
import { classColor, color } from "@/lib/tokens";

const M_PER_DEG = 111_320;
const BANDWIDTH_M = 350;

export default function CatalogMap() {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 900, h: 700 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(e => { const r = e[0].contentRect; if (r.width && r.height) setSize({ w: r.width, h: r.height }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    const lats = CATALOG_POINTS.map(p => p[2]), lngs = CATALOG_POINTS.map(p => p[3]);
    const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2;
    const k = Math.cos((lat0 * Math.PI) / 180);
    const padLat = (Math.max(...lats) - Math.min(...lats)) * 0.14, padLng = (Math.max(...lngs) - Math.min(...lngs)) * 0.14;
    return { lat0, k, minLat: Math.min(...lats) - padLat, maxLat: Math.max(...lats) + padLat,
             minLng: Math.min(...lngs) - padLng, maxLng: Math.max(...lngs) + padLng };
  }, []);

  // Fit the padded extent into the box (both axes in "latitude degrees").
  const { w, h } = size;
  const bw = (geo.maxLng - geo.minLng) * geo.k, bh = geo.maxLat - geo.minLat;
  const s = Math.min(w / bw, h / bh);
  const ox = (w - bw * s) / 2, oy = (h - bh * s) / 2;
  const X = (lng: number) => ox + (lng - geo.minLng) * geo.k * s;
  const Y = (lat: number) => oy + (geo.maxLat - lat) * s;
  // Visible extent (the box may be wider or taller than the data extent).
  const vis = { minLng: geo.minLng - ox / (geo.k * s), maxLng: geo.minLng + (w - ox) / (geo.k * s),
                maxLat: geo.maxLat + oy / s, minLat: geo.maxLat - (h - oy) / s };

  const heat = useMemo(() => {
    if (typeof document === "undefined") return "";
    const cols = 160, rows = Math.round(cols * ((geo.maxLat - geo.minLat) / ((geo.maxLng - geo.minLng) * geo.k)));
    const grid: number[][] = [];
    let max = 0;
    for (let r = 0; r < rows; r++) {
      const lat = geo.maxLat - ((r + 0.5) / rows) * (geo.maxLat - geo.minLat);
      const row: number[] = [];
      for (let c = 0; c < cols; c++) {
        const lng = geo.minLng + ((c + 0.5) / cols) * (geo.maxLng - geo.minLng);
        let v = 0;
        for (const p of CATALOG_POINTS) {
          const dy = (p[2] - lat) * M_PER_DEG, dx = (p[3] - lng) * M_PER_DEG * geo.k;
          v += Math.exp(-(dx * dx + dy * dy) / (2 * BANDWIDTH_M * BANDWIDTH_M));
        }
        row.push(v); if (v > max) max = v;
      }
      grid.push(row);
    }
    return gridToDataUrl(grid.map(r => r.map(v => v / (max || 1))), atlasHeat);
  }, [geo]);

  const labels = useMemo(() => CATALOG_BARANGAYS.map((name, i) => {
    const pts = CATALOG_POINTS.filter(p => p[1] === i);
    return { name, n: pts.length, lat: pts.reduce((a, p) => a + p[2], 0) / pts.length,
             lng: pts.reduce((a, p) => a + p[3], 0) / pts.length, east: Math.max(...pts.map(p => p[3])) };
  }).filter(l => l.n > 0), []);

  // Graticule every 0.02°.
  const step = 0.02;
  const lngLines: number[] = [], latLines: number[] = [];
  for (let v = Math.ceil(vis.minLng / step) * step; v <= vis.maxLng; v += step) lngLines.push(+v.toFixed(4));
  for (let v = Math.ceil(vis.minLat / step) * step; v <= vis.maxLat; v += step) latLines.push(+v.toFixed(4));

  // Scale bar: a round distance close to 120 px.
  const mPerPx = M_PER_DEG / s;
  const nice = [250, 500, 1000, 2000, 5000].find(m => m / mPerPx >= 80) ?? 5000;
  const barPx = nice / mPerPx;

  return (
    <div ref={box} className="lp-map" role="img"
      aria-label={`Map of the ${CATALOG_POINTS.length} catalog establishments in Batangas City, coloured by class, with site-density shading`}>
      <svg width={w} height={h} style={{ display: "block" }}>
        <rect width={w} height={h} fill={color.bg} />
        {lngLines.map(v => <line key={`x${v}`} x1={X(v)} x2={X(v)} y1={0} y2={h} stroke={color.line} />)}
        {latLines.map(v => <line key={`y${v}`} x1={0} x2={w} y1={Y(v)} y2={Y(v)} stroke={color.line} />)}
        {heat && <image href={heat} x={X(geo.minLng)} y={Y(geo.maxLat)} width={X(geo.maxLng) - X(geo.minLng)} height={Y(geo.minLat) - Y(geo.maxLat)}
          preserveAspectRatio="none" opacity={0.85} />}
        {CATALOG_POINTS.map((p, i) => (
          // Flat halo dot (Design Update 4): no white outline; one 2 px ring at 30 % of the type colour.
          <circle key={i} cx={X(p[3])} cy={Y(p[2])} r={3.6} fill={classColor[CATALOG_TYPES[p[0]]]}
            stroke={classColor[CATALOG_TYPES[p[0]]]} strokeOpacity={0.3} strokeWidth={4} paintOrder="stroke" />
        ))}
        {/* Labels after the points (with a halo) so dots never strike through them; placed
            just east of the barangay's easternmost site. */}
        {labels.map(l => (
          <text key={l.name} x={X(l.east) + 8} y={Y(l.lat) + 3} className="lp-map__brgy">{l.name}</text>
        ))}
        {lngLines.map(v => <text key={`lx${v}`} x={X(v) + 3} y={h - 6} className="lp-map__grat">{v.toFixed(2)}° E</text>)}
        {latLines.map(v => <text key={`ly${v}`} x={w - 4} y={Y(v) - 3} textAnchor="end" className="lp-map__grat">{v.toFixed(2)}° N</text>)}
        <g transform={`translate(28, 34)`} aria-hidden>
          <path d="M0 -18 L7 6 L0 1 L-7 6 Z" fill={color.ink} />
          <text y={20} textAnchor="middle" className="lp-map__grat" style={{ fontWeight: 600 }}>N</text>
        </g>
        <g transform={`translate(20, ${h - 30})`} aria-hidden>
          <rect width={barPx} height={4} fill={color.ink} />
          <rect width={barPx / 2} height={4} fill="#fff" stroke={color.ink} strokeWidth={1} />
          <text y={-5} className="lp-map__grat">0</text>
          <text x={barPx} y={-5} textAnchor="end" className="lp-map__grat">{nice >= 1000 ? `${nice / 1000} km` : `${nice} m`}</text>
        </g>
      </svg>
    </div>
  );
}

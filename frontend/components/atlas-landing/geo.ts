/**
 * Geometry for the landing page, computed from the public catalog only (lib/landing-catalog.ts):
 * Web-Mercator projection onto the 3D plate, hex binning (establishments per cell), a straight-line
 * nearest-neighbour tour and a kernel density grid of establishment locations. No WCO quantities.
 */
import { BARANGAYS, NOT_STATED, SITES, TYPES, type EstType } from "@/lib/landing-catalog";

/** Imagery block under the plate: 7 × 7 Esri World Imagery tiles at zoom 14, the whole city (every one of the
 *  368 establishments lies inside it). */
export const TILES = { z: 14, x0: 13699, y0: 7556, n: 7 } as const;
export const TILE_URL = (x: number, y: number) =>
  `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${TILES.z}/${y}/${x}`;
export const IMAGERY_CREDIT = "Imagery © Esri — Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community";

/** World units across the plate. */
export const PLATE = 12;
const WORLD = 2 ** TILES.z;
const mercX = (lng: number) => ((lng + 180) / 360) * WORLD;
const mercY = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * WORLD;
};

/** Ground width of the imagery block in km (Web-Mercator tile width at the city's latitude × tiles). */
export const BLOCK_KM = (40075.016686 / 2 ** TILES.z) * Math.cos((13.756 * Math.PI) / 180) * TILES.n;
/** Ground km per plate world unit. */
export const KM_PER_PLATE_UNIT = BLOCK_KM / PLATE;

/** Fraction of the imagery block (0..1, east and south). */
export function toUnit(lat: number, lng: number): [number, number] {
  return [(mercX(lng) - TILES.x0) / TILES.n, (mercY(lat) - TILES.y0) / TILES.n];
}
/** Plate coordinates: x east, z south (towards the camera). */
export function toPlate(lat: number, lng: number): [number, number] {
  const [u, v] = toUnit(lat, lng);
  return [(u - 0.5) * PLATE, (v - 0.5) * PLATE];
}

export interface Site { i: number; x: number; z: number; type: EstType; t: number; barangay: string; b: number; u: number; v: number }
export const SITE_LIST: Site[] = SITES.map(([lat, lng, t, b], i) => {
  const [x, z] = toPlate(lat, lng);
  const [u, v] = toUnit(lat, lng);
  return { i, x, z, t, type: TYPES[t], b, barangay: BARANGAYS[b], u, v };
});

/** Bounds of the catalog in unit space, padded, for the 2D views. */
export const SITE_BOUNDS = (() => {
  const us = SITE_LIST.map(s => s.u), vs = SITE_LIST.map(s => s.v);
  const pad = 0.035;
  return { u0: Math.min(...us) - pad, u1: Math.max(...us) + pad, v0: Math.min(...vs) - pad, v1: Math.max(...vs) + pad };
})();

export const TYPE_COUNT = TYPES.map((_, t) => SITE_LIST.filter(s => s.t === t).length);
export const BARANGAY_COUNTS = BARANGAYS.map((name, b) => ({
  name, b, stated: name !== NOT_STATED, total: SITE_LIST.filter(s => s.b === b).length,
  byType: TYPES.map((_, t) => SITE_LIST.filter(s => s.b === b && s.t === t).length),
}));
/** Establishments whose address names no barangay. */
export const UNSTATED_COUNT = SITE_LIST.filter(s => BARANGAYS[s.b] === NOT_STATED).length;

/* ── Hex bins (pointy along z) ─────────────────────────────────────────────── */
/** Hex circumradius in plate units, chosen so a cell is about 400 m across its flats. */
export const HEX_R = 0.4 / (Math.sqrt(3) * KM_PER_PLATE_UNIT);
/** A cell's width across its flats, in metres, for captions. */
export const HEX_CELL_M = Math.round(Math.sqrt(3) * HEX_R * KM_PER_PLATE_UNIT * 1000);
export interface HexCell { q: number; r: number; x: number; z: number; sites: number[] }
function hexRound(q: number, r: number): [number, number] {
  const s = -q - r;
  let rq = Math.round(q), rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return [rq, rr];
}
export const HEX_CELLS: HexCell[] = (() => {
  const map = new Map<string, HexCell>();
  for (const s of SITE_LIST) {
    const r = s.z / (1.5 * HEX_R);
    const q = s.x / (Math.sqrt(3) * HEX_R) - r / 2;
    const [hq, hr] = hexRound(q, r);
    const key = `${hq},${hr}`;
    let c = map.get(key);
    if (!c) {
      c = { q: hq, r: hr, x: Math.sqrt(3) * HEX_R * (hq + hr / 2), z: 1.5 * HEX_R * hr, sites: [] };
      map.set(key, c);
    }
    c.sites.push(s.i);
  }
  return Array.from(map.values());
})();
/** Most establishments in one cell (columns are scaled to it). */
export const HEX_MAX = Math.max(...HEX_CELLS.map(c => c.sites.length));

/* ── Straight-line nearest-neighbour tour (the workspace uses OSRM road distances) ── */
export function nearestNeighbourTour(ids: number[], start: number): number[] {
  const left = new Set(ids.filter(i => i !== start));
  const tour = [start];
  let cur = SITE_LIST[start];
  while (left.size) {
    let best = -1, bd = Infinity;
    for (const j of Array.from(left)) {
      const s = SITE_LIST[j];
      const d = (s.u - cur.u) ** 2 + (s.v - cur.v) ** 2;
      if (d < bd) { bd = d; best = j; }
    }
    tour.push(best);
    left.delete(best);
    cur = SITE_LIST[best];
  }
  return tour;
}

/** Gaussian kernel density of establishment locations on a w × h grid over SITE_BOUNDS (count, not WCO). */
export function densityGrid(w: number, h: number, bandwidth: number, types: boolean[]) {
  const { u0, u1, v0, v1 } = SITE_BOUNDS;
  const out = new Float32Array(w * h);
  const pts = SITE_LIST.filter(s => types[s.t]);
  const k = 1 / (2 * bandwidth * bandwidth);
  let max = 0;
  for (let y = 0; y < h; y++) {
    const v = v0 + ((y + 0.5) / h) * (v1 - v0);
    for (let x = 0; x < w; x++) {
      const u = u0 + ((x + 0.5) / w) * (u1 - u0);
      let sum = 0;
      for (const p of pts) sum += Math.exp(-((p.u - u) ** 2 + (p.v - v) ** 2) * k);
      out[y * w + x] = sum;
      if (sum > max) max = sum;
    }
  }
  return { grid: out, max };
}

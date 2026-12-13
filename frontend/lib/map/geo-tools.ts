/**
 * Pure geometry for the workspace tools (measure, drop pin, draw area).
 * Distances are geodesic (haversine, metres): STRAIGHT, never road distance.
 * Tested in lib/__tests__/geo-tools.test.ts.
 */
import { haversineM, type LatLng } from "../routing/nav-geo";   // relative: also used by vitest (no @/ alias there)

export type { LatLng };

/** Even-odd ray casting; `poly` is an open ring of vertices (first ≠ last). */
export function pointInPolygon(p: LatLng, poly: LatLng[]): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    const crosses = (a.lat > p.lat) !== (b.lat > p.lat)
      && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng;
    if (crosses) inside = !inside;
  }
  return inside;
}

/** Rectangle (two opposite corners) as a 4-vertex polygon. */
export function rectToPolygon(a: LatLng, b: LatLng): LatLng[] {
  return [
    { lat: a.lat, lng: a.lng }, { lat: a.lat, lng: b.lng },
    { lat: b.lat, lng: b.lng }, { lat: b.lat, lng: a.lng },
  ];
}

/** Segment lengths and total of a measured path, metres. */
export function pathLengths(points: LatLng[]): { segments: number[]; total: number } {
  const segments: number[] = [];
  for (let i = 1; i < points.length; i++) segments.push(haversineM(points[i - 1], points[i]));
  return { segments, total: segments.reduce((s, x) => s + x, 0) };
}

/** The `n` items nearest to `p` by straight-line distance. */
export function nearest<T>(p: LatLng, items: T[], at: (t: T) => LatLng, n = 5): { item: T; meters: number }[] {
  return items.map(item => ({ item, meters: haversineM(p, at(item)) }))
              .sort((x, y) => x.meters - y.meters).slice(0, n);
}

/** Metres → "850 m" / "1.24 km" (finer than the navigation format, for measuring). */
export function formatMeters(m: number): string {
  if (!Number.isFinite(m)) return "—";
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10_000 ? 2 : 1)} km`;
}

/**
 * Shareable view state for map modules, kept in the URL query:
 *   v=lat,lng,zoom   ly=layer,layer   sel=id   col=class|gi   hide=class,class
 *   area=lat,lng;lat,lng;…   af=1 (filter to area)   cmp=id,id   pin=lat,lng   qf=hot|missing
 * Saved views store the same query string in localStorage.
 * Pure functions (no DOM) except the two storage helpers. Tested in
 * lib/__tests__/view-state.test.ts.
 */
import type { LatLng } from "./geo-tools";

export interface ViewState {
  view?: { lat: number; lng: number; zoom: number };
  layers?: string[];
  selected?: number | null;
  color?: "class" | "gi";
  hiddenClasses?: string[];
  area?: LatLng[] | null;
  areaFilter?: boolean;
  compare?: number[];
  pin?: LatLng | null;
  /** Quick filter from the chip row. */
  quick?: "all" | "hot" | "missing";
}

const num = (s: string | undefined) => (s == null || s === "" ? NaN : Number(s));
const ids = (s: string | null) => (s ?? "").split(",").map(Number).filter(n => Number.isInteger(n) && n > 0);
const okLat = (x: number) => Number.isFinite(x) && x >= -90 && x <= 90;
const okLng = (x: number) => Number.isFinite(x) && x >= -180 && x <= 180;

function point(s: string): LatLng | null {
  const [a, b] = s.split(",");
  const lat = num(a), lng = num(b);
  return okLat(lat) && okLng(lng) ? { lat, lng } : null;
}

export function parseViewState(query: string): ViewState {
  const q = new URLSearchParams(query.startsWith("?") ? query.slice(1) : query);
  const out: ViewState = {};
  const v = q.get("v")?.split(",").map(Number);
  if (v && v.length === 3 && okLat(v[0]) && okLng(v[1]) && Number.isFinite(v[2]) && v[2] >= 3 && v[2] <= 20) {
    out.view = { lat: v[0], lng: v[1], zoom: Math.round(v[2]) };
  }
  // "ly" replaced "l" when the Gi* hotspot layer became the default: links saved before
  // that (l=establishments,…) would otherwise keep switching the hotspot layer off.
  if (q.has("ly")) out.layers = (q.get("ly") ?? "").split(",").filter(Boolean);
  if (q.has("sel")) { const s = Number(q.get("sel")); out.selected = Number.isInteger(s) && s > 0 ? s : null; }
  const col = q.get("col");
  if (col === "class" || col === "gi") out.color = col;
  if (q.has("hide")) out.hiddenClasses = (q.get("hide") ?? "").split(",").filter(Boolean);
  if (q.has("area")) {
    const pts = (q.get("area") ?? "").split(";").map(point).filter((p): p is LatLng => !!p);
    out.area = pts.length >= 3 ? pts : null;
    out.areaFilter = q.get("af") === "1" && pts.length >= 3;
  }
  if (q.has("cmp")) out.compare = ids(q.get("cmp")).slice(0, 4);
  if (q.has("pin")) out.pin = point(q.get("pin") ?? "");
  const qf = q.get("qf");
  if (qf === "hot" || qf === "missing") out.quick = qf;
  return out;
}

const r5 = (x: number) => Number(x.toFixed(5));

export function serializeViewState(s: ViewState): string {
  const q = new URLSearchParams();
  if (s.view) q.set("v", `${r5(s.view.lat)},${r5(s.view.lng)},${s.view.zoom}`);
  if (s.layers) q.set("ly", s.layers.join(","));
  if (s.selected) q.set("sel", String(s.selected));
  if (s.color && s.color !== "class") q.set("col", s.color);
  if (s.hiddenClasses?.length) q.set("hide", s.hiddenClasses.join(","));
  if (s.area && s.area.length >= 3) {
    q.set("area", s.area.map(p => `${r5(p.lat)},${r5(p.lng)}`).join(";"));
    if (s.areaFilter) q.set("af", "1");
  }
  if (s.compare?.length) q.set("cmp", s.compare.join(","));
  if (s.pin) q.set("pin", `${r5(s.pin.lat)},${r5(s.pin.lng)}`);
  if (s.quick && s.quick !== "all") q.set("qf", s.quick);
  // URLSearchParams encodes "," and ";"; keep them readable in shared links.
  return q.toString().replace(/%2C/g, ",").replace(/%3B/g, ";");
}

// ── Saved views (localStorage) ───────────────────────────────────────────────

export interface SavedView { id: string; name: string; query: string; savedAt: string }
const KEY = "atlas.savedViews";

export function loadSavedViews(): SavedView[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter(x => x && typeof x.name === "string" && typeof x.query === "string") : [];
  } catch { return []; }
}

export function storeSavedViews(views: SavedView[]): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(views)); return true; } catch { return false; }
}

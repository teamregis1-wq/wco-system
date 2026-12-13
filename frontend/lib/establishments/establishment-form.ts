/**
 * Helpers for the Add / Edit establishment workflow (no data logic, no WCO estimates).
 *
 *  - WCO codes: the next free code for a type, derived from the EXISTING codes (prefix and digit
 *    width as used in the data), and live format validation against the existing pattern.
 *    The backend rule (unique, 1–20 characters) is unchanged and remains the authority.
 *  - Location: the backend's study-area box (mirrored so the error shows before saving) and a
 *    non-blocking "usual extent of Batangas City" warning (no boundary polygon exists in the
 *    database or the frontend, so an approximate extent box is used).
 *  - Possible duplicates: a similar name within 20 m (warning only).
 *  - API validation errors mapped back to the step and field they belong to.
 */
import { haversineM } from "../routing/nav-geo";   // relative: also used by vitest (no @/ alias there)

export interface CodeRow { wco_code: string; type: string }

const CODE_RE = /^([A-Za-z]+)(\d+)$/;

/** Fallback prefixes when a type has no codes yet (letters of the type, upper case). */
const FALLBACK_PREFIX: Record<string, string> = { fast_food: "FF", restaurant: "RS", fried_food: "FR" };

/** The prefix and digit width used for a type in the existing codes (most common prefix). */
export function codeScheme(type: string, rows: CodeRow[]): { prefix: string; width: number } {
  const counts = new Map<string, number>();
  let width = 3;
  rows.filter(r => r.type === type).forEach(r => {
    const m = r.wco_code.match(CODE_RE);
    if (!m) return;
    const p = m[1].toUpperCase();
    counts.set(p, (counts.get(p) ?? 0) + 1);
    width = Math.max(width, m[2].length);
  });
  const prefix = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? FALLBACK_PREFIX[type] ?? type.slice(0, 2).toUpperCase();
  return { prefix, width };
}

/** Next free code for a type: highest number used with that prefix (any type, any status) + 1. */
export function nextFreeCode(type: string, rows: CodeRow[]): string {
  const { prefix, width } = codeScheme(type, rows);
  const taken = new Set(rows.map(r => r.wco_code.toUpperCase()));
  let max = 0;
  rows.forEach(r => {
    const m = r.wco_code.match(CODE_RE);
    if (m && m[1].toUpperCase() === prefix) max = Math.max(max, Number(m[2]));
  });
  let n = max + 1;
  let code = `${prefix}${String(n).padStart(width, "0")}`;
  while (taken.has(code)) { n += 1; code = `${prefix}${String(n).padStart(width, "0")}`; }
  return code;
}

/** Live check of a typed code: format (as the existing codes are written) and uniqueness. */
export function checkCode(code: string, rows: CodeRow[], ignoreId?: string): string | null {
  const c = code.trim();
  if (!c) return "Enter a WCO code.";
  if (c.length > 20) return "At most 20 characters.";
  const allMatch = rows.length > 0 && rows.every(r => CODE_RE.test(r.wco_code));
  if (allMatch && !CODE_RE.test(c)) return "Use letters followed by digits, like the existing codes (e.g. FF041).";
  if (rows.some(r => r.wco_code.toLowerCase() === c.toLowerCase() && r.wco_code !== ignoreId)) return "This code is already in use.";
  return null;
}

/** Backend study area (app/core/config.py study_area_*): saving outside it is refused. */
export const STUDY_AREA = { latMin: 13.2, latMax: 14.4, lngMin: 120.3, lngMax: 121.8 };
/** Usual extent of Batangas City incl. Verde Island (approximate box; warning only). */
export const CITY_EXTENT = { latMin: 13.50, latMax: 13.90, lngMin: 120.95, lngMax: 121.22 };

export const inBox = (lat: number, lng: number, b: typeof STUDY_AREA) =>
  lat >= b.latMin && lat <= b.latMax && lng >= b.lngMin && lng <= b.lngMax;

export const CITY_WARNING = "This location is outside Batangas City's usual extent. Check the coordinates.";

/** Validates typed coordinates; returns field errors (blocking) only. */
export function checkCoords(latS: string, lngS: string): { latitude?: string; longitude?: string } {
  const out: { latitude?: string; longitude?: string } = {};
  const lat = Number(latS), lng = Number(lngS);
  if (latS.trim() === "" || !Number.isFinite(lat)) out.latitude = "Enter a latitude, or pick the location on the map.";
  else if (lat < -90 || lat > 90) out.latitude = "Latitude must be between −90 and 90.";
  if (lngS.trim() === "" || !Number.isFinite(lng)) out.longitude = "Enter a longitude, or pick the location on the map.";
  else if (lng < -180 || lng > 180) out.longitude = "Longitude must be between −180 and 180.";
  if (!out.latitude && !out.longitude && !inBox(lat, lng, STUDY_AREA)) {
    out.latitude = "Outside the study area accepted by the server (Batangas). Check the coordinates (latitude first).";
  }
  return out;
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();

/** Similar names: equal after normalising, one contains the other, or ≥ 60 % of words shared. */
export function similarNames(a: string, b: string): boolean {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const A = new Set(x.split(" ")), B = new Set(y.split(" "));
  const shared = [...A].filter(w => B.has(w)).length;
  return shared / Math.min(A.size, B.size) >= 0.6;
}

export interface NearRow { id: number; name: string; latitude: number; longitude: number; wco_code: string }

/** Establishments with a similar name within `radius` m (default 20 m). */
export function nearbyDuplicates(name: string, lat: number, lng: number, rows: NearRow[], selfId?: number, radius = 20): (NearRow & { d: number })[] {
  if (!name.trim() || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
  return rows.filter(r => r.id !== selfId)
    .map(r => ({ ...r, d: haversineM({ lat, lng }, { lat: r.latitude, lng: r.longitude }) }))
    .filter(r => r.d <= radius && similarNames(name, r.name))
    .sort((a, b) => a.d - b.d);
}

/** Which workflow step a server field belongs to. */
export const FIELD_STEP: Record<string, number> = {
  name: 0, address: 0, type: 1, wco_code: 1, latitude: 2, longitude: 2, barangay: 2,
};

/** Parses a FastAPI error body into a general message and per-field messages. */
export function parseApiError(status: number, body: unknown): { message: string; fields: Record<string, string> } {
  const fields: Record<string, string> = {};
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (Array.isArray(detail)) {
    const general: string[] = [];
    detail.forEach((d: { loc?: (string | number)[]; msg?: string }) => {
      const msg = String(d?.msg ?? "Invalid value").replace(/^Value error,\s*/, "");
      const field = (d?.loc ?? []).filter(p => p !== "body").map(String)[0];
      if (field && field in FIELD_STEP) fields[field] = msg;
      // Model-level checks (study area) have no field: they concern the coordinates.
      else if (/study area|coordinates|latitude|longitude/i.test(msg)) fields.latitude = msg;
      else general.push(msg);
    });
    return { message: general.join("; ") || "Please correct the highlighted fields.", fields };
  }
  const text = typeof detail === "string" ? detail : `Request failed (${status}).`;
  if (status === 409 && /code/i.test(text)) fields.wco_code = text;
  else if (/study area|coordinates/i.test(text)) fields.latitude = text;
  return { message: text, fields };
}

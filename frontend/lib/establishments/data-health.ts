/**
 * Data Health checks, computed on the frontend from data the app already loads
 * (/establishments?active_only=false, /gis/hotspots, /wco/last-collection).
 * Read-only: nothing here changes data.
 *
 *  no_records   active establishment with no weekly WCO record
 *  no_address   address empty
 *  duplicate    same normalised name as another establishment within 20 m
 *  stale        last record is more than 14 days older than the newest record
 *               in the whole dataset (so the check is about the data, not today's date)
 *  out_of_area  coordinates outside the Batangas City search box used for place search
 *
 * Missing coordinates cannot occur: latitude/longitude are NOT NULL in the database.
 */
import { haversineM } from "../routing/nav-geo";

export const DUPLICATE_RADIUS_M = 20;
export const STALE_DAYS = 14;
/** lng1, lat1, lng2, lat2 — same box as lib/map/geocode SEARCH_VIEWBOX. */
export const CITY_BOX = { minLng: 120.90, maxLng: 121.20, minLat: 13.60, maxLat: 13.90 };

export type IssueKind = "no_records" | "no_address" | "duplicate" | "stale" | "out_of_area";

export const ISSUE_LABEL: Record<IssueKind, { title: string; explain: string }> = {
  no_records:  { title: "No WCO records", explain: "Active establishments without a single weekly record. They have no estimate, rank, Gi* score or forecast." },
  no_address:  { title: "Missing address", explain: "The address field is empty." },
  duplicate:   { title: `Possible duplicates within ${DUPLICATE_RADIUS_M} m`, explain: `Same name (ignoring case and punctuation) and less than ${DUPLICATE_RADIUS_M} m apart.` },
  stale:       { title: "Stale records", explain: `Last weekly record is more than ${STALE_DAYS} days older than the newest record in the dataset.` },
  out_of_area: { title: "Outside the city area", explain: "Coordinates fall outside the Batangas City bounding box (longitude 120.90–121.20, latitude 13.60–13.90)." },
};

export interface HealthEstablishment {
  id: number; name: string; wco_code: string; latitude: number; longitude: number;
  address: string | null; is_active: boolean;
}

export interface Issue {
  kind: IssueKind;
  id: number;
  /** Plain-language detail, e.g. "last record 2026-10-05, 35 days before 2026-11-09". */
  detail: string;
  /** For duplicates: the other establishment's id. */
  otherId?: number;
}

export const normaliseName = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const dayDiff = (a: string, b: string) =>
  Math.round((new Date(b + "T00:00:00").getTime() - new Date(a + "T00:00:00").getTime()) / 86_400_000);

export function checkHealth(
  ests: HealthEstablishment[],
  withRecords: Set<number>,
  lastRecord: Record<string, string>,
): { issues: Issue[]; newest: string | null } {
  const issues: Issue[] = [];
  const dates = Object.values(lastRecord).filter(Boolean).sort();
  const newest = dates.length ? dates[dates.length - 1] : null;

  for (const e of ests) {
    if (e.is_active && !withRecords.has(e.id)) issues.push({ kind: "no_records", id: e.id, detail: "No weekly records" });
    if (!e.address || !e.address.trim()) issues.push({ kind: "no_address", id: e.id, detail: "Address is empty" });
    const last = lastRecord[String(e.id)];
    if (e.is_active && last && newest) {
      const gap = dayDiff(last, newest);
      if (gap > STALE_DAYS) issues.push({ kind: "stale", id: e.id, detail: `Last record ${last}, ${gap} days before ${newest}` });
    }
    const b = CITY_BOX;
    if (e.longitude < b.minLng || e.longitude > b.maxLng || e.latitude < b.minLat || e.latitude > b.maxLat) {
      issues.push({ kind: "out_of_area", id: e.id, detail: `${e.latitude.toFixed(5)}, ${e.longitude.toFixed(5)}` });
    }
  }

  // Duplicates: group by normalised name, then compare positions within a group.
  const groups = new Map<string, HealthEstablishment[]>();
  for (const e of ests) {
    const k = normaliseName(e.name);
    if (!k) continue;
    const g = groups.get(k);
    if (g) g.push(e); else groups.set(k, [e]);
  }
  groups.forEach(g => {
    for (let i = 0; i < g.length; i++) {
      for (let j = i + 1; j < g.length; j++) {
        const d = haversineM({ lat: g[i].latitude, lng: g[i].longitude }, { lat: g[j].latitude, lng: g[j].longitude });
        if (d < DUPLICATE_RADIUS_M) {
          const m = `${d.toFixed(1)} m`;
          issues.push({ kind: "duplicate", id: g[i].id, otherId: g[j].id, detail: `${m} from ${g[j].wco_code}` });
          issues.push({ kind: "duplicate", id: g[j].id, otherId: g[i].id, detail: `${m} from ${g[i].wco_code}` });
        }
      }
    }
  });

  return { issues, newest };
}

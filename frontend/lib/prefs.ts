/**
 * Local display preferences (this browser only, localStorage; no backend).
 *
 *  markerColor  default establishment colouring on the map: class or Gi* category
 *  startView    map view used when a session starts (null = city extent)
 *  basemap      "" = the default basemap (lib/map/basemaps.ts: CARTO Positron when its key is set), or the
 *               id of the basemap the user picked. Stored as "basemapV2" so choices saved before the
 *               light basemap existed (always "streets") do not hide the new default.
 *  hotspotLabel text inside Gi* hotspot discs: none (default) | WCO rank | L/week
 *
 * WCO is shown in L/week only (Design Update 5): there is no unit preference and no conversion.
 *  hotspotShowNs show "Not significant" establishments on the hotspot layer (default off)
 */
import { useSyncExternalStore } from "react";

export interface Prefs {
  markerColor: "class" | "gi";
  startView: { lat: number; lng: number; zoom: number } | null;
  basemap: string;
  hotspotLabel: "none" | "rank" | "week";
  hotspotShowNs: boolean;
}

const KEY = "atlas.prefs";
const DEFAULTS: Prefs = { markerColor: "class", startView: null, basemap: "", hotspotLabel: "none", hotspotShowNs: false };
const listeners = new Set<() => void>();
let cache: Prefs | null = null;

function read(): Prefs {
  if (cache) return cache;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    cache = {
      markerColor: v.markerColor === "gi" ? "gi" : "class",
      startView: v.startView && Number.isFinite(v.startView.lat) && Number.isFinite(v.startView.lng) && Number.isFinite(v.startView.zoom)
        ? { lat: v.startView.lat, lng: v.startView.lng, zoom: v.startView.zoom } : null,
      basemap: typeof v.basemapV2 === "string" ? v.basemapV2 : "",
      // "lmo" (L/month labels) was removed: stored choices become L/week labels.
      hotspotLabel: v.hotspotLabel === "rank" ? "rank" : v.hotspotLabel === "week" || v.hotspotLabel === "lmo" ? "week" : "none",
      hotspotShowNs: v.hotspotShowNs === true,
    };
  } catch { cache = { ...DEFAULTS }; }
  return cache;
}

export function getPrefs(): Prefs {
  return typeof window === "undefined" ? DEFAULTS : read();
}

export function setPrefs(patch: Partial<Prefs>) {
  cache = { ...read(), ...patch };
  const { basemap, ...rest } = cache;
  try { localStorage.setItem(KEY, JSON.stringify({ ...rest, basemapV2: basemap })); } catch { /* storage unavailable: keep in memory */ }
  listeners.forEach(l => l());
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(
    fn => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    read,
    () => DEFAULTS,
  );
}

/** The one WCO unit (Design Update 5): litres per week, as recorded. No conversions anywhere. */
export const WCO_UNIT = "L/week";

/** Kept as a hook for existing call sites; always L/week (factor 1). */
export function useVolumeUnit() {
  return { factor: 1, unit: WCO_UNIT, short: WCO_UNIT } as const;
}
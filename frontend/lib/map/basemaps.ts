/**
 * Basemaps: the single place where tile providers are configured (see docs/basemaps.md).
 * The first enabled entry is the default. To turn a provider off, set `enabled: false`.
 *
 *  light      CARTO Positron (DEFAULT). Needs a free CARTO basemaps API key in
 *             NEXT_PUBLIC_CARTO_KEY (requests without a key are watermarked), so it is only
 *             enabled when the key is set; until then the default falls back to OSM streets.
 *  streets    OpenStreetMap standard tiles.
 *  satellite  Esri World Imagery (keyless endpoint, enabled by the project owner's decision;
 *             see docs/basemaps.md for the licensing notes).
 *
 * Every map in the app (workspace map, print sheets, pickers, route maps, navigation) takes its
 * tiles from here.
 */
import { usePrefs } from "@/lib/prefs";

export type BasemapId = "light" | "streets" | "satellite";

export interface Basemap {
  id: BasemapId;
  label: string;
  /** Leaflet tile URL template. */
  url: string;
  /** Leaflet subdomains for {s} (when the URL uses it). */
  subdomains?: string;
  /** Shown in the map attribution control whenever the basemap is active (required by the provider). */
  attribution: string;
  maxZoom: number;
  /** Thumbnail tile for the layer button (z/x/y of a point). */
  thumb: (z: number, x: number, y: number) => string;
  /** Imagery: map overlays need their high-contrast treatment. */
  dark?: boolean;
  enabled: boolean;
}

const CARTO_KEY = process.env.NEXT_PUBLIC_CARTO_KEY ?? "";

export const BASEMAPS: Basemap[] = [
  {
    id: "light",
    label: "Light (CARTO Positron)",
    url: `https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key=${CARTO_KEY}`,
    subdomains: "abcd",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, &copy; <a href="https://carto.com/attribution/">CARTO</a>',
    maxZoom: 20,
    thumb: (z, x, y) => `https://a.basemaps.cartocdn.com/light_all/${z}/${x}/${y}.png?key=${CARTO_KEY}`,
    enabled: CARTO_KEY.length > 0,   // ← one-line switch (needs NEXT_PUBLIC_CARTO_KEY)
  },
  {
    id: "streets",
    label: "Streets (OpenStreetMap)",
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    subdomains: "abc",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
    thumb: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
    enabled: true,                   // ← one-line switch
  },
  {
    id: "satellite",
    label: "Satellite (Esri World Imagery)",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri &mdash; Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community",
    maxZoom: 19,
    thumb: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
    dark: true,
    enabled: true,                   // ← one-line switch; see docs/basemaps.md
  },
];

export const ENABLED_BASEMAPS = BASEMAPS.filter(b => b.enabled);
export const DEFAULT_BASEMAP = ENABLED_BASEMAPS[0];

export function basemapById(id: string | null | undefined): Basemap {
  return ENABLED_BASEMAPS.find(b => b.id === id) ?? DEFAULT_BASEMAP;
}

/** The basemap chosen in this browser (falls back to the default). */
export function useBasemap(): Basemap {
  return basemapById(usePrefs().basemap);
}

/** Props for a react-leaflet <TileLayer> of a basemap. */
export const tileProps = (b: Basemap) => ({
  url: b.url, attribution: b.attribution, maxZoom: b.maxZoom, ...(b.subdomains ? { subdomains: b.subdomains } : null),
});

/**
 * Place search via OpenStreetMap Nominatim, biased to the Batangas City area.
 * Shared by LocationPicker and the workspace PlaceSearch (same request as before).
 */
export interface PlaceResult { display_name: string; lat: string; lon: string }

/** lng1,lat1,lng2,lat2 */
export const SEARCH_VIEWBOX = "120.90,13.90,121.20,13.60";

export async function searchPlaces(q: string): Promise<PlaceResult[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=ph` +
              `&viewbox=${SEARCH_VIEWBOX}&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: { "Accept-Language": "en" } });
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  return res.json();
}

/** Barangays offered by the establishment form (existing list; free text is still accepted by the API). */
export const BARANGAYS = [
  "Poblacion", "Kumintang Ibaba", "Kumintang Ilaya", "Sta. Clara",
  "Pallocan West", "Pallocan East", "Libjo", "Bolbok", "Cuta",
  "Calicanto", "Alangilan", "Gulod Labac", "Gulod Itaas", "Bagong Sikat",
];

/**
 * Barangay of a point by reverse geocoding (OpenStreetMap Nominatim), matched against `options`
 * (same rule the establishment form has always used). null when nothing matches or the request fails.
 */
export async function reverseBarangay(lat: number, lng: number, options: string[] = BARANGAYS): Promise<string | null> {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`,
      { headers: { "Accept-Language": "en" } });
    if (!res.ok) return null;
    const addr = (await res.json()).address ?? {};
    const candidate: string = addr.suburb ?? addr.neighbourhood ?? addr.village ?? addr.quarter ?? "";
    const n = (s: string) => s.toLowerCase().trim();
    if (!candidate) return null;
    return options.find(b => n(b) === n(candidate) || n(candidate).includes(n(b)) || n(b).includes(n(candidate))) ?? null;
  } catch {
    return null;
  }
}
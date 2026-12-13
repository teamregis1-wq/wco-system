/**
 * Pure geometry + turn-by-turn helpers for live navigation (no React, no Leaflet).
 *
 * Distances are metres on a sphere (haversine). Snapping projects a point onto
 * each segment in a local equirectangular plane, which is accurate to well
 * under a metre at city scale. Tested in lib/__tests__/nav-geo.test.ts.
 */

export type LatLng = { lat: number; lng: number };

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function haversineM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial compass bearing a → b, 0–360° (0 = north, 90 = east). */
export function bearingDeg(a: LatLng, b: LatLng): number {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
            Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** The point `distM` metres from `p` along compass bearing `bearing`. */
export function destinationPoint(p: LatLng, bearing: number, distM: number): LatLng {
  const d = distM / R, b = rad(bearing), la = rad(p.lat), lo = rad(p.lng);
  const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
  const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
  return { lat: deg(la2), lng: ((deg(lo2) + 540) % 360) - 180 };
}

// ── Route line ───────────────────────────────────────────────────────────────

export interface PreparedLine {
  pts: LatLng[];
  /** cum[i] = distance along the line from pts[0] to pts[i], metres. */
  cum: number[];
  total: number;
}

export function prepareLine(latlngs: [number, number][]): PreparedLine {
  const pts = latlngs.map(([lat, lng]) => ({ lat, lng }));
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + haversineM(pts[i - 1], pts[i]));
  return { pts, cum, total: cum[cum.length - 1] ?? 0 };
}

export interface Snap {
  point: LatLng;        // closest point on the line
  segIndex: number;     // segment pts[segIndex] → pts[segIndex + 1]
  alongM: number;       // distance along the line to `point`
  offsetM: number;      // distance from the input point to the line
}

/** Closest point on the line to `p` (global minimum over all segments). */
export function snapToLine(line: PreparedLine, p: LatLng): Snap {
  const { pts, cum } = line;
  if (pts.length === 1) return { point: pts[0], segIndex: 0, alongM: 0, offsetM: haversineM(pts[0], p) };
  // Same sphere as haversineM, so offsets and along-route distances agree.
  const mPerLat = (Math.PI / 180) * R, mPerLng = mPerLat * Math.cos(rad(p.lat));
  let best: Snap = { point: pts[0], segIndex: 0, alongM: 0, offsetM: Infinity };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const ax = (a.lng - p.lng) * mPerLng, ay = (a.lat - p.lat) * mPerLat;
    const bx = (b.lng - p.lng) * mPerLng, by = (b.lat - p.lat) * mPerLat;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const cx = ax + t * dx, cy = ay + t * dy;
    const off = Math.hypot(cx, cy);
    if (off < best.offsetM) {
      const point = { lat: a.lat + t * (b.lat - a.lat), lng: a.lng + t * (b.lng - a.lng) };
      best = { point, segIndex: i, alongM: cum[i] + t * (cum[i + 1] - cum[i]), offsetM: off };
    }
  }
  return best;
}

/** Point `d` metres along the line (clamped), with the direction of travel there. */
export function pointAtDistance(line: PreparedLine, d: number): { point: LatLng; bearing: number; segIndex: number } {
  const { pts, cum, total } = line;
  if (pts.length < 2) return { point: pts[0], bearing: 0, segIndex: 0 };
  const x = Math.max(0, Math.min(total, d));
  let i = 0;
  while (i < pts.length - 2 && cum[i + 1] < x) i++;
  const seg = cum[i + 1] - cum[i];
  const t = seg > 0 ? (x - cum[i]) / seg : 0;
  const a = pts[i], b = pts[i + 1];
  return { point: { lat: a.lat + t * (b.lat - a.lat), lng: a.lng + t * (b.lng - a.lng) }, bearing: bearingDeg(a, b), segIndex: i };
}

/** Split the line at a snapped point into the travelled and remaining parts ([lat, lng] arrays). */
export function splitAt(line: PreparedLine, snap: Snap): { traveled: [number, number][]; remaining: [number, number][] } {
  const ll = (p: LatLng): [number, number] => [p.lat, p.lng];
  const traveled = line.pts.slice(0, snap.segIndex + 1).map(ll);
  traveled.push(ll(snap.point));
  const remaining: [number, number][] = [ll(snap.point), ...line.pts.slice(snap.segIndex + 1).map(ll)];
  return { traveled, remaining };
}

// ── Steps (OSRM maneuvers) ───────────────────────────────────────────────────

export interface NavStep {
  type: string;
  modifier: string | null;
  name: string;
  ref: string | null;
  distance_m: number;
  duration_s: number;
  bearing_after: number | null;
  exit: number | null;
}

/** Distance along the route at which each step's maneuver happens. */
export function stepStarts(steps: NavStep[]): number[] {
  const out: number[] = [];
  let acc = 0;
  for (const s of steps) { out.push(acc); acc += s.distance_m; }
  return out;
}

/** Index of the step being driven at `alongM` (the last one whose maneuver is behind us). */
export function currentStepIndex(starts: number[], alongM: number): number {
  let i = 0;
  while (i < starts.length - 1 && starts[i + 1] <= alongM + 1e-6) i++;
  return i;
}

/**
 * Seconds left: the unfinished share of the current step plus every later step.
 * Uses OSRM's per-step durations (road speeds), not a constant speed.
 */
export function remainingSeconds(steps: NavStep[], starts: number[], alongM: number,
                                 fallback?: { totalM: number; totalS: number }): number {
  if (!steps.length) {
    if (!fallback || fallback.totalM <= 0) return 0;
    return Math.max(0, (fallback.totalM - alongM) / fallback.totalM) * fallback.totalS;
  }
  const i = currentStepIndex(starts, alongM);
  const s = steps[i];
  const doneInStep = Math.max(0, alongM - starts[i]);
  const frac = s.distance_m > 0 ? Math.max(0, 1 - doneInStep / s.distance_m) : 0;
  let t = s.duration_s * frac;
  for (let k = i + 1; k < steps.length; k++) t += steps[k].duration_s;
  return t;
}

// ── Instruction text ─────────────────────────────────────────────────────────

const ORDINAL = ["", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th"];
const CARDINAL = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];

/** Navigation-style distance: "50 m", "200 m", "1.2 km". */
export function formatDistance(m: number): string {
  if (!isFinite(m)) return "—";
  if (m < 100) return `${Math.max(0, Math.round(m / 10) * 10)} m`;
  if (m < 1000) return `${Math.round(m / 50) * 50} m`;
  return `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`;
}

function road(s: NavStep): string {
  if (s.name && s.ref) return `${s.name} (${s.ref})`;
  return s.name || s.ref || "";
}

/** The maneuver as a sentence: "Turn left onto P. Burgos St". */
export function instructionText(s: NavStep, destinationName?: string): string {
  const mod = s.modifier ?? "";
  const onto = road(s) ? ` onto ${road(s)}` : "";
  switch (s.type) {
    case "depart": {
      const dir = s.bearing_after != null ? CARDINAL[Math.round(s.bearing_after / 45) % 8] : "";
      return `Head ${dir}${road(s) ? ` on ${road(s)}` : ""}`.replace(/\s+/g, " ").trim();
    }
    case "arrive":
      return destinationName ? `Arrive at ${destinationName}` : "Arrive at your destination";
    case "roundabout":
    case "rotary":
    case "exit roundabout":
    case "exit rotary":
      return s.exit ? `At the roundabout, take the ${ORDINAL[s.exit] ?? `${s.exit}th`} exit${onto}`
                    : `Enter the roundabout${onto}`;
    case "roundabout turn":
      return `At the roundabout, turn ${mod || "ahead"}${onto}`;
    case "merge":
      return `Merge${mod ? ` ${mod}` : ""}${onto}`;
    case "on ramp":
      return `Take the ramp${mod ? ` on the ${mod}` : ""}${onto}`;
    case "off ramp":
      return `Take the exit${mod ? ` on the ${mod}` : ""}${onto}`;
    case "fork":
      return `Keep ${mod || "straight"} at the fork${onto}`;
    case "end of road":
      return `At the end of the road, turn ${mod || "ahead"}${onto}`;
    case "new name":
      return `Continue${onto || " straight"}`;
    case "continue":
      return mod && mod !== "straight" ? `Keep ${mod}${onto}` : `Continue straight${onto}`;
    default: // "turn", "notification", "use lane", unknown future types
      if (mod === "uturn") return `Make a U-turn${onto}`;
      if (!mod || mod === "straight") return `Continue straight${onto}`;
      return `Turn ${mod}${onto}`;
  }
}

/** "In 200 m, turn left onto P. Burgos St." (or the bare sentence when very close). */
export function bannerText(s: NavStep, distanceM: number, destinationName?: string): string {
  const sentence = instructionText(s, destinationName);
  // Street names often end in an abbreviation ("P. Burgos St."): don't add a second period.
  const end = /[.!?]$/.test(sentence) ? "" : ".";
  if (distanceM < 15) return `${sentence}${end}`;
  return `In ${formatDistance(distanceM)}, ${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}${end}`;
}

/** Arrow rotation for the maneuver icon (degrees; 0 = straight up), or a special icon. */
export function maneuverIcon(s: NavStep | null): { kind: "arrow"; rotate: number } | { kind: "roundabout" | "arrive" | "uturn" } {
  if (!s) return { kind: "arrow", rotate: 0 };
  if (s.type === "arrive") return { kind: "arrive" };
  if (s.type.includes("roundabout") || s.type.includes("rotary")) return { kind: "roundabout" };
  const angles: Record<string, number> = {
    straight: 0, "slight right": 40, right: 90, "sharp right": 135,
    "slight left": -40, left: -90, "sharp left": -135,
  };
  if (s.modifier === "uturn") return { kind: "uturn" };
  return { kind: "arrow", rotate: angles[s.modifier ?? "straight"] ?? 0 };
}

/**
 * TypeScript mirrors of the backend Pydantic schemas used by the Collector Finder
 * (backend/app/schemas/schemas.py). Keep field names and literals in sync.
 */

export type EstablishmentType = "restaurant" | "fast_food" | "fried_food";
export type WcoBasis = "latest_week" | "avg_4_weeks" | "forecast_next_week";
export type CostMetric = "distance" | "duration";
export type RoutingSource = "osrm" | "estimated";
export type CollectorFlag = "forecast_fallback" | "stale_data" | "estimated_distance" | "no_wco_data";

// ── POST /analysis/collector-ranking ─────────────────────────────────────────

/** CollectorRankingRequest. Unknown fields are rejected by the API (422). */
export interface CollectorRankingRequest {
  origin_lat: number;
  origin_lng: number;
  top_n?: number;                 // 1–50, default 10
  search_radius_km?: number;      // > 0, ≤ COLLECTOR_MAX_RADIUS_KM (50), default 10
  weight_volume?: number;         // 0 = nearest only … 1 = most WCO only; default 0.5
  wco_basis?: WcoBasis;
  min_wco_liters?: number;
  establishment_types?: EstablishmentType[] | null;
  barangays?: string[] | null;
  cost_metric?: CostMetric;
}

/** CollectorRankingResult */
export interface CollectorRankingResult {
  rank: number;
  establishment_id: number;
  wco_code: string;
  name: string;
  type: string;
  barangay: string | null;
  lat: number;
  lng: number;
  data_source: string;
  wco_liters: number;                 // L/week on wco_basis_used
  wco_basis_used: WcoBasis;
  wco_data_date: string | null;       // ISO date
  road_distance_km: number;
  road_duration_min: number;
  straight_line_km: number;
  volume_score: number;               // 0–1, relative to this response
  proximity_score: number;
  composite_score: number;
  liters_per_km: number;
  flags: CollectorFlag[];
}

/** CollectorRankingResponse */
export interface CollectorRankingResponse {
  origin: { lat: number; lng: number };
  parameters: Required<Omit<CollectorRankingRequest, "establishment_types" | "barangays">> & {
    establishment_types: EstablishmentType[] | null;
    barangays: string[] | null;
  };
  routing_source: RoutingSource;
  candidates_considered: number;
  excluded_below_min_wco: number;
  excluded_unreachable: number;
  ranked_count: number;
  results: CollectorRankingResult[];
  model_version: string | null;
  warnings: string[];
  units: Record<string, string>;
  cached: boolean;
  generated_at: string;
}

// ── POST /routes/compute (point-to-point) ────────────────────────────────────

export interface PointToPointResponse {
  source_id: number | null;
  target_id: number;
  origin: { type: "establishment" | "coordinate"; lat: number; lng: number };
  algorithm: string;
  distance_basis: "road" | "straight_line";
  total_distance_m: number;
  estimated_travel_min: number;
  geometry: [number, number][] | null;          // [[lat, lng], ...]
  geometry_geojson: GeoJSONLineFeature | null;  // road geometry only; null = nothing to draw
}

// ── POST /routes/compute?mode=… (Fastest / Shortest) ────────────────────────

export type RouteMode = "fastest" | "shortest" | "both";
export type RouteChoice = "fastest" | "shortest";

/** GeoJSONLineString */
export interface GeoJSONLineString {
  type: "LineString";
  coordinates: [number, number][];             // [lng, lat]
}

/** RouteStepOut: one OSRM maneuver (steps=true) */
export interface RouteStepOut {
  type: string;                                 // depart | turn | new name | roundabout | arrive | …
  modifier: string | null;                      // left | right | slight left | straight | uturn | …
  name: string;
  ref: string | null;
  distance_m: number;
  duration_s: number;
  location: { lat: number; lng: number };
  bearing_after: number | null;
  exit: number | null;
}

/** RouteOptionOut */
export interface RouteOptionOut {
  geometry: GeoJSONLineString;
  distance_km: number;
  duration_min: number;
  steps: RouteStepOut[];
  server: "fastest" | "shortest";
}

/** SnappedPoint */
export interface SnappedPoint { lat: number; lng: number; distance_m: number | null; name: string }

/** PointToPointRoutesResponse (the first fields repeat PointToPointResponse for the primary route) */
export interface PointToPointRoutesResponse extends PointToPointResponse {
  mode: RouteMode;
  routing_source: "osrm" | "unavailable";
  routes: Partial<Record<RouteChoice, RouteOptionOut>>;
  primary: RouteChoice | null;
  identical: boolean;
  shortest_method: "exact" | "approximate" | null;
  snapped_origin: SnappedPoint | null;
  snapped_destination: SnappedPoint | null;
  connectors: { origin: GeoJSONLineString | null; destination: GeoJSONLineString | null };
  warnings: string[];
  cached: boolean;
}

/** One place to drive to. */
export interface NavStop { establishment_id: number; name: string; lat: number; lng: number }

/** What "Start navigation" hands to the live navigation view. */
export interface NavigationIntent {
  origin: { lat: number; lng: number };
  /** The (first) destination. */
  destination: NavStop;
  /** Multi-stop trips: every stop in visiting order (stops[0] = destination). */
  stops?: NavStop[];
  /** Route preference, kept for every leg and reroute. */
  choice: RouteChoice;
  /** The first leg if already computed (single destination); null = fetch it. */
  route: RouteOptionOut | null;
}

/** A line for RouteMapView / CollectorMarkers: [[lat, lng], ...]. */
export interface MapRouteLine {
  id: string;
  positions: [number, number][];
  color: string;
  dashed?: boolean;
  /** primary = the chosen route (bold); secondary = the other option (dimmed). */
  emphasis?: "primary" | "secondary";
  label?: string;
}

/** Route colours: Fastest solid blue, Shortest dashed magenta (both contrast with the green UI). */
export const ROUTE_STYLE: Record<RouteChoice, { color: string; dashed: boolean; label: string }> = {
  fastest:  { color: "#3D6690", dashed: false, label: "Fastest" },
  shortest: { color: "#B7791F", dashed: true,  label: "Shortest" },
};

/** GeoJSON [lng, lat] → Leaflet [lat, lng]. */
export function toLatLngs(line: GeoJSONLineString | null | undefined): [number, number][] {
  return (line?.coordinates ?? []).map(([lng, lat]) => [lat, lng] as [number, number]);
}

export interface GeoJSONLineFeature {
  type: "Feature";
  geometry: { type: "LineString"; coordinates: [number, number][] };   // [lng, lat]
  properties: { path: "road" };                 // only road geometry is ever sent
}

// ── POST /routes/collection-route ("build trip") ─────────────────────────────

/** CollectionRouteRequest */
export interface CollectionRouteRequest {
  depot_lat: number;
  depot_lng: number;
  depot_name?: string;
  establishment_ids: number[];
  wco_basis?: WcoBasis | null;
  vehicle_capacity_liters?: number | null;
}

/** RouteStop */
export interface RouteStop {
  stop_number: number;
  establishment_id: number;
  name: string;
  wco_code: string;
  barangay: string | null;
  avg_liters: number;
  lat: number;
  lng: number;
  leg_distance_km: number;
  cumulative_distance_km: number;
  leg_distance_basis: "road" | "straight_line";
  wco_liters: number | null;
  wco_basis_used: WcoBasis | null;
  cumulative_liters: number | null;
  flags: CollectorFlag[];
}

/** UnassignedStop */
export interface UnassignedStop {
  establishment_id: number;
  name: string;
  wco_liters: number;
  reason: string;
}

/** CollectionRouteResponseV2 */
export interface CollectionRouteResponse {
  depot_lat: number;
  depot_lng: number;
  depot_name: string;
  stops: RouteStop[];
  total_distance_km: number;
  total_establishments: number;
  estimated_duration_min: number;
  total_wco_liters: number;
  algorithm: string;
  computation_time_ms: number;
  geometry: [number, number][] | null;
  distance_basis: "road" | "straight_line" | "mixed";
  is_heuristic: boolean;
  warnings: string[];
  wco_basis: WcoBasis | "all_time_average";
  model_version: string | null;
  vehicle_capacity_liters: number | null;
  capacity_used_pct: number | null;
  unassigned: UnassignedStop[];
  geometry_geojson: GeoJSONLineFeature | null;
}

// ── POST /routes/demand-plan (target volume → stops and order) ───────────────

/** DemandRouteRequest */
export interface DemandRouteRequest {
  origin_lat: number;
  origin_lng: number;
  target_liters: number;
  wco_basis?: WcoBasis;
  /** Assumed weeks of accumulation since the last pickup (planning estimate). */
  accumulation_weeks?: number;
  search_radius_km?: number;
  return_to_start?: boolean;
}

/** DemandStop */
export interface DemandStop {
  sequence: number;
  establishment_id: number;
  wco_code: string;
  name: string;
  type: string;
  barangay: string | null;
  lat: number;
  lng: number;
  data_source: string;
  available_liters: number;
  weekly_liters: number;
  wco_basis_used: WcoBasis;
  planned_liters: number;
  partial: boolean;
  cumulative_liters: number;
  remaining_after_liters: number;
  leg_distance_km: number;
  cumulative_distance_km: number;
  leg_duration_min: number;
  flags: CollectorFlag[];
}

export interface DemandCandidate {
  establishment_id: number; name: string; lat: number; lng: number; available_liters: number; selected: boolean;
}

export interface DemandExcluded {
  establishment_id: number; name: string; reason: "invalid_coordinates" | "no_wco_estimate" | "unreachable";
}

/** DemandRouteResponse */
export interface DemandRouteResponse {
  status: "ok" | "insufficient" | "no_candidates" | "no_route";
  message: string;
  origin: { lat: number; lng: number };
  parameters: Required<DemandRouteRequest>;
  target_liters: number;
  planned_total_liters: number;
  max_available_liters: number;
  stops: DemandStop[];
  total_distance_km: number | null;
  return_leg_km: number | null;
  estimated_duration_min: number | null;
  method: "exact" | "heuristic" | null;
  optimal_for_candidates: boolean;
  algorithm: string;
  distance_profile: "shortest" | "fastest";
  candidates_considered: number;
  candidates: DemandCandidate[];
  excluded: DemandExcluded[];
  geometry: [number, number][] | null;
  geometry_geojson: GeoJSONLineFeature | null;
  model_version: string | null;
  warnings: string[];
  computation_time_ms: number;
  generated_at: string;
}

// ── /routes/saved ────────────────────────────────────────────────────────────

/** SavedRouteCreate */
export interface SavedRouteCreate {
  name: string;
  depot_name: string;
  depot_lat: number;
  depot_lng: number;
  total_distance_km: number;
  total_establishments: number;
  total_wco_liters: number;
  estimated_duration_min: number;
  algorithm: string;               // ≤ 100 characters
  stops_json: unknown[] | null;
  geometry_json: [number, number][] | null;
}

/** SavedRouteOut */
export interface SavedRouteOut extends SavedRouteCreate {
  id: number;
  created_at: string;
}

// ── Display helpers ──────────────────────────────────────────────────────────

export const WCO_BASIS_LABEL: Record<WcoBasis, string> = {
  latest_week: "Latest week",
  avg_4_weeks: "4-week average",
  forecast_next_week: "Forecast (next week)",
};

export const FLAG_META: Record<CollectorFlag, { label: string; title: string; bg: string; color: string }> = {
  forecast_fallback: { label: "No forecast", title: "Too little history (or no model) for a forecast; latest week used",
                       bg: "#E1EBF3", color: "#2F5E8C" },
  stale_data:        { label: "Stale", title: "No WCO record in the last 14 days",
                       bg: "#FBF3E4", color: "#8A5A12" },
  estimated_distance:{ label: "Est. distance", title: "Road routing unavailable: straight line × 1.3",
                       bg: "#FCEFD5", color: "#8A5A12" },
  no_wco_data:       { label: "No data", title: "No WCO records for this establishment",
                       bg: "#F4F8F5", color: "#4F5D55" },
};

export const TYPE_LABEL: Record<string, string> = {
  restaurant: "Restaurant", fast_food: "Fast food", fried_food: "Fried food",
};

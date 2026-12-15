/**
 * Auth token storage.
 *
 * Each page defines its own `apiFetch` (they need different error handling),
 * so this module only owns the JWT and the types shared across components.
 * The Collector Finder uses the shared `apiRequest` / `collectorApi` below.
 */
import type {
  CollectionRouteRequest, CollectionRouteResponse, CollectorRankingRequest, CollectorRankingResponse,
  DemandRouteRequest, DemandRouteResponse,
  PointToPointResponse, PointToPointRoutesResponse, RouteMode, SavedRouteCreate, SavedRouteOut,
} from "@/lib/routing/collector-types";
import { reportRouting, type RoutingState } from "@/lib/routing/routing-health";

/**
 * Base URL of the FastAPI backend, used by browser code only.
 *
 * - NEXT_PUBLIC_API_BASE set (e.g. https://<backend>.up.railway.app/api/v1, or
 *   http://localhost:8000/api/v1 for local development): the browser calls it directly.
 * - Unset: same-origin "/api/v1", which next.config.mjs proxies to BACKEND_URL.
 *
 * NEXT_PUBLIC_ values are inlined at BUILD time; change them and rebuild/redeploy.
 */
export const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || "/api/v1").replace(/\/+$/, "");

const TOKEN_KEY = "wco_token";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

/** One point on a forecast series — shared by the map, charts, and dashboard. */
export interface ForecastPoint {
  week_date: string;
  predicted_liters: number;
}

// ── Shared JSON client (used by the Collector Finder) ────────────────────────

/** An HTTP error from the API, with the server's explanation as the message. */
export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "ApiError";
  }
}

/** FastAPI errors: a string, or a list of {loc, msg} validation errors. */
function describeDetail(detail: unknown, fallback: string): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail.length) {
    return detail.map((d: { loc?: unknown[]; msg?: string }) => {
      const msg = String(d?.msg ?? "invalid value").replace(/^Value error,\s*/, "");
      const field = (d?.loc ?? []).filter(p => p !== "body" && p !== "query").join(".");
      return field ? `${field}: ${msg}` : msg;
    }).join("; ");
  }
  return fallback;
}

/** fetch() with the bearer token, JSON body/response, and readable errors. */
export async function apiRequest<T>(path: string, opts: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...opts,
      headers: {
        Authorization: `Bearer ${getToken()}`,
        "Content-Type": "application/json",
        ...(opts.headers as Record<string, string> | undefined),
      },
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new ApiError("Cannot reach the server. Make sure the backend is running.", 0);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(describeDetail(body?.detail, `Request failed (${res.status}).`), res.status);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

/** Record what kind of distances a routing response used (status-bar dot). */
function noteRouting<T>(p: Promise<T>, pick: (r: T) => RoutingState): Promise<T> {
  return p.then(r => { reportRouting(pick(r)); return r; },
                e => { if ((e as Error)?.name !== "AbortError") reportRouting("unavailable"); throw e; });
}

/** Collector Finder endpoints (see lib/routing/collector-types.ts for the shapes). */
export const collectorApi = {
  rank(body: CollectorRankingRequest, signal?: AbortSignal) {
    return noteRouting(apiRequest<CollectorRankingResponse>("/analysis/collector-ranking",
      { method: "POST", body: JSON.stringify(body), signal }),
      r => (r.routing_source === "osrm" ? "road" : "estimated"));
  },
  /** Road route from an arbitrary coordinate to one establishment. */
  routeFromOrigin(lat: number, lng: number, targetId: number, signal?: AbortSignal) {
    const q = new URLSearchParams({ origin_lat: String(lat), origin_lng: String(lng), target_id: String(targetId) });
    return apiRequest<PointToPointResponse>(`/routes/compute?${q}`, { method: "POST", signal });
  },
  /** Fastest and/or shortest road routes (with steps) from a coordinate to one establishment. */
  routeOptions(lat: number, lng: number, targetId: number, mode: RouteMode = "both", signal?: AbortSignal) {
    const q = new URLSearchParams({ origin_lat: String(lat), origin_lng: String(lng),
                                    target_id: String(targetId), mode });
    return noteRouting(apiRequest<PointToPointRoutesResponse>(`/routes/compute?${q}`, { method: "POST", signal }),
      r => (r.routing_source === "osrm" ? "road" : "unavailable"));
  },
  /** Nearest-neighbour trip from the origin through the selected establishments. */
  buildTrip(body: CollectionRouteRequest) {
    return noteRouting(apiRequest<CollectionRouteResponse>("/routes/collection-route",
      { method: "POST", body: JSON.stringify(body) }),
      r => (r.geometry ? "road" : "unavailable"));
  },
  /** Stops and order to collect a target WCO volume with the least road distance. */
  demandPlan(body: DemandRouteRequest, signal?: AbortSignal) {
    // Only a 503 means routing is down; a 422 (bad input) says nothing about OSRM.
    return apiRequest<DemandRouteResponse>("/routes/demand-plan",
      { method: "POST", body: JSON.stringify(body), signal })
      .then(r => { reportRouting("road"); return r; },
            e => { if (e instanceof ApiError && e.status === 503) reportRouting("unavailable"); throw e; });
  },
  saveRoute(body: SavedRouteCreate) {
    return apiRequest<SavedRouteOut>("/routes/saved", { method: "POST", body: JSON.stringify(body) });
  },
};

// ── Live location sharing (backend app/routers/tracking.py) ──────────────────

export interface LocationSharingConfig {
  enabled: boolean;
  interval_seconds: number;
  retention_days: number;
  live_minutes: number;
}

export interface LocationFixIn {
  lat: number;
  lng: number;
  accuracy_m: number | null;
  heading_deg: number | null;
  recorded_at: string;
  route_id?: number | null;
}

export interface LiveLocation {
  user_id: number;
  full_name: string;
  role: string;
  lat: number;
  lng: number;
  accuracy_m: number | null;
  heading_deg: number | null;
  recorded_at: string;
  received_at: string | null;
  route_id: number | null;
}

export const trackingApi = {
  config() {
    return apiRequest<LocationSharingConfig>("/analysis/collector-location/config");
  },
  share(body: LocationFixIn) {
    return apiRequest<void>("/analysis/collector-location", { method: "POST", body: JSON.stringify(body) });
  },
  /** Deletes every stored position of the signed-in user. */
  deleteMine() {
    return apiRequest<void>("/analysis/collector-location/mine", { method: "DELETE" });
  },
  /** Admins: each person's latest position within the server's live window. */
  latest(signal?: AbortSignal) {
    return apiRequest<LiveLocation[]>("/analysis/collector-locations/latest", { signal });
  },
};

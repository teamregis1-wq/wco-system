"use client";

/**
 * Shared, cached read access to the existing API for the workspace.
 *
 * Each GET path is fetched once and shared by every component that asks for it
 * (command-bar search, map layers, status bar, panels), with loading/error
 * state and `reload()`. Entries older than `ttlMs` refetch on next use. No new
 * endpoints: these are the same reads the pages already make.
 */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { apiRequest } from "@/lib/api";

type Entry<T> = { data?: T; error?: string; loading: boolean; at: number; promise?: Promise<void> };

const store = new Map<string, Entry<unknown>>();
const subs = new Map<string, Set<() => void>>();
const EMPTY: Entry<unknown> = { loading: false, at: 0 };

function emit(path: string) { subs.get(path)?.forEach(fn => fn()); }

function fetchPath(path: string): Promise<void> {
  const cur = store.get(path);
  if (cur?.promise) return cur.promise;
  const promise = apiRequest<unknown>(path)
    .then(data => { store.set(path, { data, loading: false, at: Date.now() }); })
    .catch(e => {
      const prev = store.get(path);
      store.set(path, { data: prev?.data, error: e instanceof Error ? e.message : String(e), loading: false, at: Date.now() });
    })
    .finally(() => emit(path));
  store.set(path, { ...(cur ?? EMPTY), loading: true, error: undefined, promise });
  emit(path);
  return promise;
}

/** Drop cached data (e.g. after a write) so the next read refetches. */
export function invalidate(prefix: string) {
  for (const k of Array.from(store.keys())) {
    if (k.startsWith(prefix)) { store.delete(k); emit(k); }
  }
}

export interface ApiData<T> {
  data: T | undefined;
  error: string | undefined;
  loading: boolean;
  reload: () => void;
}

export function useApiData<T>(path: string | null, ttlMs = 5 * 60_000): ApiData<T> {
  const subscribe = useCallback((fn: () => void) => {
    if (!path) return () => {};
    let set = subs.get(path);
    if (!set) subs.set(path, (set = new Set()));
    set.add(fn);
    return () => { set!.delete(fn); };
  }, [path]);
  const entry = useSyncExternalStore(subscribe,
    () => (path ? (store.get(path) as Entry<T> | undefined) ?? (EMPTY as Entry<T>) : (EMPTY as Entry<T>)),
    () => EMPTY as Entry<T>);

  useEffect(() => {
    if (!path) return;
    const e = store.get(path);
    if (!e || (!e.loading && Date.now() - e.at > ttlMs && !e.promise)) void fetchPath(path);
  }, [path, ttlMs]);

  const reload = useCallback(() => { if (path) { store.delete(path); void fetchPath(path); } }, [path]);
  return { data: entry.data, error: entry.error, loading: entry.loading || (!!path && !entry.data && !entry.error), reload };
}

// ── Typed reads used by the workspace ────────────────────────────────────────

export interface EstablishmentRow {
  id: number; wco_code: string; name: string; type: string;
  address: string | null; barangay: string | null; latitude: number; longitude: number;
  data_source: string; is_active: boolean;
}

export interface HotspotRow {
  establishment_id: number; name: string; latitude: number; longitude: number;
  barangay: string | null; type: string;
  gi_star_z: number; p_value: number; p_value_fdr: number; significant_fdr: boolean;
  category: "high" | "medium" | "low" | "coldspot";
  avg_liters: number; record_count: number; neighbor_count: number;
}

export interface GisSummary {
  total_establishments: number; total_wco_per_week: number; mean_wco_per_establishment: number;
  hotspot_counts: Record<string, number>;
  by_type: { type: string; count: number; avg_liters_per_week: number; total_liters_per_week: number }[];
}

export interface KdeGrid {
  grid: number[][]; lat_min: number; lat_max: number; lng_min: number; lng_max: number;
  steps: number; bandwidth_m: number; density_units: string;
}

export interface WcoSummary {
  month_total_liters: number; ytd_total_liters: number; current_month: number; current_year: number;
  last_updated: string | null; data_source_counts: Record<string, number>;
}

export interface WeeklyTotal { week_date: string; total_liters: number; count: number }
export interface AggregatePoint { week_date: string; total_predicted_liters: number; establishment_count: number }
export interface SavedRouteStop {
  stop_number: number; establishment_id: number; name: string; wco_code: string; barangay: string | null;
  avg_liters: number; lat: number; lng: number; leg_distance_km: number; cumulative_distance_km: number;
}
export interface SavedRoute {
  id: number; name: string; depot_name: string; depot_lat: number; depot_lng: number;
  total_distance_km: number; total_establishments: number; total_wco_liters: number; estimated_duration_min: number;
  algorithm: string; stops_json: SavedRouteStop[] | null; geometry_json: [number, number][] | null; created_at: string;
}
export interface TrainingStatusLite {
  status: "idle" | "pending" | "training" | "completed" | "failed";
  model_version: string | null; trained_at: string | null;
  metrics: { mae: number; rmse: number; r2: number; multi_step?: { horizon_weeks: number; model: { mae: number | null; rmse: number | null; r2: number | null } } } | null;
}

/** All active establishments (full record incl. address). */
export const useEstablishments = () => useApiData<EstablishmentRow[]>("/establishments");
/** Gi* per establishment with records (includes mean weekly litres). */
export const useHotspots = () => useApiData<HotspotRow[]>("/gis/hotspots");
export const useGisSummary = () => useApiData<GisSummary>("/gis/summary");
export const useKde = (enabled: boolean) => useApiData<KdeGrid>(enabled ? "/gis/kde" : null);
export const useWcoSummary = () => useApiData<WcoSummary>("/wco/summary");
/** City total litres per week (the API default is the last 26 weeks; max 104). */
export const useWeeklyTotals = (weeks = 26) => useApiData<WeeklyTotal[]>(`/wco/weekly-totals?weeks=${weeks}`);
/** The model's forecast horizon (backend FORECAST_HORIZON): every screen shows the full 13 weeks. */
export const FORECAST_WEEKS = 13;
/** Said next to every retrain control (backend services/retraining.py: a failed job never replaces the active model). */
export const RETRAIN_NOTE = "The current model keeps serving forecasts while retraining runs; if retraining fails, it stays active.";
/** One label for the retrain control everywhere. */
export const retrainLabel = (status: string | undefined) => (status === "training" ? "Training" : "Retrain now");
/** City-wide forecast over the model's full horizon. */
export const useAggregateForecast = (horizon = FORECAST_WEEKS) => useApiData<AggregatePoint[]>(`/forecast/aggregate?horizon_weeks=${horizon}`);
export const useSavedRoutes = () => useApiData<SavedRoute[]>("/routes/saved");
export const useTrainingStatus = () => useApiData<TrainingStatusLite>("/forecast/training-status", 10_000);

/**
 * Drop weeks where fewer than half of the usual number of establishments
 * reported: their total is partial and would read as a false collapse at the
 * edge of a chart. (Same rule as the previous dashboard.)
 */
export function completeWeeks<T>(rows: T[], countOf: (r: T) => number): { rows: T[]; dropped: number } {
  if (!rows.length) return { rows, dropped: 0 };
  const max = Math.max(...rows.map(countOf));
  const kept = rows.filter(r => countOf(r) >= max * 0.5);
  return { rows: kept, dropped: rows.length - kept.length };
}

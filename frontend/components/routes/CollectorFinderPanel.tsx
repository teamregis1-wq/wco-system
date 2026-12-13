"use client";

/**
 * Collector Finder: "I'm a collector at this point — which establishment is
 * nearest to me AND has the most WCO?"
 *
 * Origin: click on the shared workspace map, place search, dragging the pin,
 * or "Use my location". Every change re-queries POST /analysis/collector-ranking
 * (debounced 500 ms). Click a row or numbered pin for the road route; tick rows
 * and "Build trip" for a nearest-neighbour tour from the origin (optional
 * vehicle capacity), which can be saved to the shared route history and
 * exported as CSV. Everything is drawn on the shared map.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { FileDown, LocateFixed, Route } from "lucide-react";
import { collectorApi } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { downloadCSV } from "@/lib/establishments/csv";
import { classColor } from "@/lib/ui/tokens";
import { toast } from "@/components/layout/Toast";
import { Button } from "@/components/ui/Button";
import { Chip, ProvenanceChip } from "@/components/ui/Chip";
import { GroupBox } from "@/components/ui/GroupBox";
import { InfoTip } from "@/components/ui/InfoTip";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import PlaceSearch from "@/components/workspace/PlaceSearch";
import RankedEstablishmentList, { rankColumnsFor } from "@/components/routes/RankedEstablishmentList";
import { ColumnsMenu, useColumnVisibility } from "@/components/ui/ColumnsMenu";
import CollectorTripResult from "@/components/routes/CollectorTripResult";
import {
  TYPE_LABEL, WCO_BASIS_LABEL,
  type CollectionRouteResponse, type CollectorRankingRequest, type CollectorRankingResponse,
  type CostMetric, type EstablishmentType, type NavigationIntent, type PointToPointRoutesResponse,
  type RouteChoice, type WcoBasis,
} from "@/lib/routing/collector-types";
import RouteChoiceCard, { connectorsFor, routeLinesFor } from "@/components/routes/RouteChoiceCard";

const CollectorMarkers = dynamic(() => import("@/components/map/CollectorMarkers"), { ssr: false });
const PointPin = dynamic(() => import("@/components/workspace/RouteLayers").then(m => m.PointPin), { ssr: false });
const PlannedRoute = dynamic(() => import("@/components/workspace/RouteLayers").then(m => m.PlannedRoute), { ssr: false });
const SharedMapLayers = dynamic(() => import("@/components/workspace/RouteLayers").then(m => m.SharedMapLayers), { ssr: false });

type PickSource = "click" | "drag" | "search";

const DEBOUNCE_MS = 500;
const TOP_N_OPTIONS = [5, 10, 15, 20, 30, 50];
const RADIUS_OPTIONS = [1, 2, 3, 5, 10, 15, 20, 30, 50];
const TYPES: EstablishmentType[] = ["restaurant", "fast_food", "fried_food"];

type Origin = { lat: number; lng: number };

interface Props {
  /** Barangay names for the filter (from the establishments already loaded by the page). */
  barangays: string[];
  /** Called after a trip is saved, so the page can refresh its route history. */
  onTripSaved?: () => void;
  /** Live navigation with the chosen route. */
  onStartNavigation: (intent: NavigationIntent) => void;
  /** Start position handed over from elsewhere (e.g. a pin dropped in the GIS Explorer). */
  initialOrigin?: { lat: number; lng: number } | null;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export default function CollectorFinderPanel({ barangays, onTripSaved, onStartNavigation, initialOrigin }: Props) {
  const { can } = useAuth();
  const canSave = can("route_save");

  // ── Query inputs ──────────────────────────────────────────────────────────
  const [origin, setOrigin] = useState<Origin | null>(initialOrigin ?? null);
  const [weight, setWeight] = useState(0.5);
  const [topN, setTopN] = useState(10);
  const [radiusKm, setRadiusKm] = useState(10);
  const [basis, setBasis] = useState<WcoBasis>("latest_week");
  const [costMetric, setCostMetric] = useState<CostMetric>("distance");
  const [types, setTypes] = useState<EstablishmentType[]>([]);
  const [barangay, setBarangay] = useState("");
  const [minWco, setMinWco] = useState("");
  const [retryNonce, setRetryNonce] = useState(0);

  // ── Ranking state ─────────────────────────────────────────────────────────
  const [ranking, setRanking] = useState<CollectorRankingResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const fitNext = useRef(true);           // fit the map to the next results
  const [locating, setLocating] = useState(false);

  // ── Selection, route preview, trip ────────────────────────────────────────
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [route, setRoute] = useState<PointToPointRoutesResponse | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeChoice, setRouteChoice] = useState<RouteChoice>("fastest");
  const [routeRetry, setRouteRetry] = useState(0);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [capacity, setCapacity] = useState("");
  const [trip, setTrip] = useState<CollectionRouteResponse | null>(null);
  const [building, setBuilding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState<number | null>(null);
  const tripRef = useRef<HTMLDivElement>(null);
  const filtersRef = useRef<HTMLDetailsElement>(null);

  // Filters start open on wide screens, folded on phones.
  useEffect(() => {
    if (filtersRef.current && window.matchMedia("(min-width: 769px)").matches) filtersRef.current.open = true;
  }, []);

  // Results come first: once a start point exists the settings fold to a one-line summary
  // (unless the user opened or closed them by hand). They stay mounted, so nothing is lost.
  const [settingsOpen, setSettingsOpen] = useState(!initialOrigin);
  const settingsTouched = useRef(false);
  useEffect(() => {
    if (origin && !settingsTouched.current) setSettingsOpen(false);
  }, [origin]);
  function toggleSettings() {
    settingsTouched.current = true;
    setSettingsOpen(o => !o);
  }

  const request = useMemo<CollectorRankingRequest | null>(() => {
    if (!origin) return null;
    void retryNonce;                     // "Retry" builds a new (equal) request → re-runs the query
    const min = parseFloat(minWco);
    return {
      origin_lat: origin.lat, origin_lng: origin.lng, top_n: topN, search_radius_km: radiusKm,
      weight_volume: weight, wco_basis: basis, cost_metric: costMetric,
      min_wco_liters: isFinite(min) && min > 0 ? min : 0,
      establishment_types: types.length ? types : null,
      barangays: barangay ? [barangay] : null,
    };
  }, [origin, topN, radiusKm, weight, basis, costMetric, minWco, types, barangay, retryNonce]);

  // Debounced re-query; a newer request aborts the one in flight.
  useEffect(() => {
    if (!request) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await collectorApi.rank(request, ctrl.signal);
        setRanking(res);
        if (fitNext.current) { fitNext.current = false; setFitKey(k => k + 1); }
      } catch (e) {
        if ((e as Error)?.name === "AbortError") return;
        setError(errorText(e));
        toast(errorText(e), "error");
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [request]);

  // Keep selection / trip picks only for establishments still in the results.
  useEffect(() => {
    if (!ranking) return;
    const ids = new Set(ranking.results.map(r => r.establishment_id));
    setSelectedId(prev => (prev != null && ids.has(prev) ? prev : null));
    setChecked(prev => {
      const next = new Set(Array.from(prev).filter(id => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [ranking]);

  // Fastest + shortest road routes from the (rounded) origin to the selected establishment.
  const oLat = ranking?.origin.lat;
  const oLng = ranking?.origin.lng;
  useEffect(() => { setRouteChoice("fastest"); }, [selectedId]);
  useEffect(() => {
    if (selectedId == null || oLat == null || oLng == null) { setRoute(null); setRouteError(null); return; }
    const ctrl = new AbortController();
    setRouteLoading(true);
    setRoute(null);
    setRouteError(null);
    collectorApi.routeOptions(oLat, oLng, selectedId, "both", ctrl.signal)
      .then(res => {
        setRoute(res);
        if (res.routing_source !== "osrm") toast("Road route unavailable right now. Try again shortly.", "warning");
      })
      .catch(e => {
        if ((e as Error)?.name === "AbortError") return;
        setRouteError(errorText(e));
        toast(errorText(e), "error");
      })
      .finally(() => { if (!ctrl.signal.aborted) setRouteLoading(false); });
    return () => ctrl.abort();
  }, [selectedId, oLat, oLng, routeRetry]);

  const setOriginFrom = useCallback((lat: number, lng: number, source: PickSource | "gps") => {
    if (source === "search" || source === "gps") fitNext.current = true;
    setOrigin({ lat, lng });
  }, []);

  function locate() {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      toast("This browser cannot share its location.", "error");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      pos => { setLocating(false); setOriginFrom(pos.coords.latitude, pos.coords.longitude, "gps"); },
      err => {
        setLocating(false);
        toast(err.code === err.PERMISSION_DENIED ? "Location permission was denied."
          : err.code === err.TIMEOUT ? "Finding your location timed out. Try again or tap the map."
          : "Your location is unavailable. Tap the map instead.", "error");
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  }

  const selectRow = useCallback((id: number) => {
    setSelectedId(prev => (prev === id ? null : id));
  }, []);

  const toggleChecked = useCallback((id: number) => {
    setChecked(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  function toggleType(t: EstablishmentType) {
    setTypes(prev => (prev.includes(t) ? prev.filter(x => x !== t) : [...prev, t]));
  }

  // ── Trip ──────────────────────────────────────────────────────────────────
  async function buildTrip() {
    if (!ranking || checked.size === 0) return;
    const cap = capacity.trim() ? Number(capacity) : null;
    if (cap != null && !(cap > 0 && cap <= 100_000)) {
      toast("Vehicle capacity must be between 1 and 100,000 liters (or left empty).", "warning");
      return;
    }
    const ids = ranking.results.filter(r => checked.has(r.establishment_id)).map(r => r.establishment_id);
    setBuilding(true);
    setSavedId(null);
    try {
      const res = await collectorApi.buildTrip({
        depot_lat: ranking.origin.lat, depot_lng: ranking.origin.lng, depot_name: "Collector position",
        establishment_ids: ids, wco_basis: ranking.parameters.wco_basis, vehicle_capacity_liters: cap,
      });
      setTrip(res);
      toast(res.unassigned.length
        ? `Trip built · ${res.unassigned.length} stop(s) did not fit the capacity.`
        : `Trip built · ${res.total_establishments} stops, ${res.total_distance_km.toFixed(1)} km.`,
        res.unassigned.length ? "warning" : "success");
      setTimeout(() => tripRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBuilding(false);
    }
  }

  async function saveTrip() {
    if (!trip) return;
    setSaving(true);
    try {
      const when = new Date().toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
      const basisLabel = trip.wco_basis === "all_time_average" ? "all-time avg" : WCO_BASIS_LABEL[trip.wco_basis];
      const cap = trip.vehicle_capacity_liters != null ? ` · cap ${trip.vehicle_capacity_liters} L` : "";
      const saved = await collectorApi.saveRoute({
        name: `Collector trip · ${trip.stops.length} stops${cap} · ${basisLabel} · ${when}`.slice(0, 255),
        depot_name: trip.depot_name, depot_lat: trip.depot_lat, depot_lng: trip.depot_lng,
        total_distance_km: trip.total_distance_km, total_establishments: trip.total_establishments,
        total_wco_liters: trip.total_wco_liters, estimated_duration_min: trip.estimated_duration_min,
        algorithm: trip.algorithm, stops_json: trip.stops, geometry_json: trip.geometry,
      });
      setSavedId(saved.id);
      toast("Trip saved to route history.", "success");
      onTripSaved?.();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setSaving(false);
    }
  }

  // ── CSV exports ───────────────────────────────────────────────────────────
  function exportRanking() {
    if (!ranking?.results.length) return;
    downloadCSV(ranking.results.map(r => ({
      rank: r.rank, wco_code: r.wco_code, name: r.name, type: r.type, barangay: r.barangay ?? "",
      latitude: r.lat, longitude: r.lng,
      wco_liters_per_week: r.wco_liters, wco_basis_used: r.wco_basis_used, wco_data_date: r.wco_data_date ?? "",
      road_distance_km: r.road_distance_km, road_duration_min: r.road_duration_min,
      straight_line_km: r.straight_line_km, liters_per_week_per_km: r.liters_per_km,
      volume_score: r.volume_score, proximity_score: r.proximity_score, composite_score: r.composite_score,
      flags: r.flags.join(" "), data_source: r.data_source, routing_source: ranking.routing_source,
      weight_volume: ranking.parameters.weight_volume, cost_metric: ranking.parameters.cost_metric,
      origin_lat: ranking.origin.lat, origin_lng: ranking.origin.lng, generated_at: ranking.generated_at,
    })), `collector-ranking-${stamp()}.csv`);
  }

  function exportTrip() {
    if (!trip) return;
    downloadCSV(trip.stops.map(s => ({
      stop: s.stop_number, wco_code: s.wco_code, name: s.name, barangay: s.barangay ?? "",
      latitude: s.lat, longitude: s.lng, leg_km: s.leg_distance_km, cumulative_km: s.cumulative_distance_km,
      leg_basis: s.leg_distance_basis, wco_liters: s.wco_liters ?? s.avg_liters,
      cumulative_liters: s.cumulative_liters ?? "", wco_basis: trip.wco_basis,
      vehicle_capacity_liters: trip.vehicle_capacity_liters ?? "", flags: s.flags.join(" "),
      depot_lat: trip.depot_lat, depot_lng: trip.depot_lng, total_km: trip.total_distance_km,
    })), `collector-trip-${stamp()}.csv`);
  }

  // ── Render ────────────────────────────────────────────────────────────────
  const results = ranking?.results ?? [];
  // Ranked-list columns: 6 by default; the hidden one of km/ETA follows the ranking metric.
  const rankChoices = useMemo(() => rankColumnsFor(costMetric), [costMetric]);
  const rankCols = useColumnVisibility(`collector-ranking-${costMetric}`, rankChoices);
  const selected = results.find(r => r.establishment_id === selectedId) ?? null;
  const filterCount = (types.length > 0 ? 1 : 0) + (barangay ? 1 : 0) + (parseFloat(minWco) > 0 ? 1 : 0);
  const otherWarnings = (ranking?.warnings ?? []).filter(w => !w.startsWith("Road routing (OSRM) was unavailable"));

  return (
    <div style={{ display: "grid", gap: 12 }}>
      {/* Shared map: start pin (click the map or drag), ranked pins, route / trip. */}
      <PointPin point={origin} label="Your position" clickToSet onMove={(la, ln, src) => setOriginFrom(la, ln, src)} />
      <SharedMapLayers>
        <CollectorMarkers
          origin={origin} radiusKm={radiusKm} results={trip ? [] : results}
          selectedId={selectedId} checkedIds={checked}
          onSelect={selectRow}
          routeLines={trip ? [] : routeLinesFor(route, routeChoice)} connectors={trip ? [] : connectorsFor(route)}
          fitKey={fitKey}
        />
      </SharedMapLayers>
      {trip && (
        <PlannedRoute depot={{ lat: trip.depot_lat, lng: trip.depot_lng }} depotName={trip.depot_name} showDepot={false}
          stops={trip.stops} geometry={trip.geometry} fitKey={`trip-${trip.stops.map(s => s.establishment_id).join("-")}`} />
      )}

      {/* Configuration (steps 1–2) is grouped apart from the results (steps 3–4). */}
      <GroupBox label="1 · Starting location" variant="tint"
        actions={<Button size="sm" icon={LocateFixed} loading={locating} onClick={locate}>Use my location</Button>}>
        <div style={{ display: "grid", gap: 8 }}>
          <PlaceSearch label="Search a place" onPick={(la, ln) => setOriginFrom(la, ln, "search")} />
          <div className="t-meta">
            {origin ? <span className="atlas-mono">{origin.lat.toFixed(6)}, {origin.lng.toFixed(6)}</span>
              : "Click the map, search a place, or use your location."}
          </div>
        </div>
      </GroupBox>

      <GroupBox label="2 · Recommendation settings" variant="tint"
        actions={<Button size="sm" variant="ghost" aria-expanded={settingsOpen} aria-controls="cf-settings"
          onClick={toggleSettings}>{settingsOpen ? "Hide" : "Edit"}</Button>}>
      {!settingsOpen && (
        <p className="t-meta" style={{ margin: 0 }}>
          {Math.round(weight * 100)}% WCO · {WCO_BASIS_LABEL[basis]} · by {costMetric === "distance" ? "distance" : "travel time"} ·
          {" "}top {topN} within {radiusKm} km{filterCount > 0 ? ` · ${filterCount} filter${filterCount === 1 ? "" : "s"}` : ""}
        </p>
      )}
      <section id="cf-settings" hidden={!settingsOpen} style={{ display: settingsOpen ? "grid" : "none", gap: 10 }} aria-label="Ranking settings">
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4 }}>
            <label htmlFor="cf-weight" className="atlas-label">Priority</label>
            <span className="t-mono-sm atlas-soft">
              {Math.round((1 - weight) * 100)}% distance · {Math.round(weight * 100)}% WCO
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="t-meta">Nearest</span>
            <input id="cf-weight" type="range" min={0} max={1} step={0.05} value={weight}
              onChange={e => setWeight(Number(e.target.value))}
              aria-valuetext={`${Math.round(weight * 100)} percent weight on WCO volume`}
              style={{ flex: 1, accentColor: "var(--atlas-emerald)", minWidth: 0 }} />
            <span className="t-meta">Most WCO</span>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <div>
            <label htmlFor="cf-basis" className="atlas-label">WCO basis</label>
            <select id="cf-basis" className="ws-select" style={{ width: "100%", marginTop: 4 }} value={basis} onChange={e => setBasis(e.target.value as WcoBasis)}>
              {(Object.keys(WCO_BASIS_LABEL) as WcoBasis[]).map(b => <option key={b} value={b}>{WCO_BASIS_LABEL[b]}</option>)}
            </select>
          </div>
          <div>
            <span className="atlas-label" id="cf-rankby">Rank by</span>
            <div role="radiogroup" aria-labelledby="cf-rankby" style={{ display: "flex", gap: 4, marginTop: 4 }}>
              {([["distance", "Distance"], ["duration", "Travel time"]] as [CostMetric, string][]).map(([m, l]) => (
                <button key={m} type="button" role="radio" aria-checked={costMetric === m} className="atlas-btn atlas-btn--sm"
                  style={{ flex: 1 }} onClick={() => setCostMetric(m)}>{l}</button>
              ))}
            </div>
          </div>
        </div>

        <details ref={filtersRef}>
          <summary className="atlas-label" style={{ cursor: "pointer" }}>Filters and options</summary>
          <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <div>
                <label htmlFor="cf-topn" className="atlas-label">Show top</label>
                <select id="cf-topn" className="ws-select" style={{ width: "100%", marginTop: 4 }} value={topN} onChange={e => setTopN(Number(e.target.value))}>
                  {TOP_N_OPTIONS.map(n => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="cf-radius" className="atlas-label">Search radius</label>
                <select id="cf-radius" className="ws-select" style={{ width: "100%", marginTop: 4 }} value={radiusKm} onChange={e => setRadiusKm(Number(e.target.value))}>
                  {RADIUS_OPTIONS.map(r => <option key={r} value={r}>{r} km</option>)}
                </select>
              </div>
            </div>
            <div>
              <span className="atlas-label">Establishment type</span>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                {TYPES.map(t => (
                  <Chip key={t} swatch={classColor[t]} selected={types.includes(t)} onClick={() => toggleType(t)}>{TYPE_LABEL[t]}</Chip>
                ))}
                {types.length > 0 && <Button size="sm" variant="ghost" onClick={() => setTypes([])}>All types</Button>}
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <div>
                <label htmlFor="cf-brgy" className="atlas-label">Barangay</label>
                <select id="cf-brgy" className="ws-select" style={{ width: "100%", marginTop: 4 }} value={barangay} onChange={e => setBarangay(e.target.value)}>
                  <option value="">All barangays</option>
                  {barangays.map(b => <option key={b} value={b}>{b}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="cf-min" className="atlas-label">Min. WCO (L/week)</label>
                <input id="cf-min" className="ws-input" style={{ width: "100%", marginTop: 4 }} type="number" inputMode="decimal" min={0} step={1}
                  placeholder="0" value={minWco} onChange={e => setMinWco(e.target.value)} />
              </div>
            </div>
          </div>
        </details>
      </section>
      </GroupBox>

      <GroupBox label={<>3 · Recommendations
        <InfoTip label="About the values">WCO values are the estimated weekly potential of each establishment (L/week) on the chosen basis, not collected volumes.</InfoTip></>}
        variant="flat" className="grp--flush">
      <section aria-label="Ranked establishments" style={{ overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <div style={{ padding: "10px 12px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, rowGap: 8, flexWrap: "wrap", borderBottom: "1px solid var(--atlas-line)" }}>
          <div style={{ minWidth: 0, display: "flex", alignItems: "center", gap: 6 }} aria-live="polite">
            <span className="t-label">Suggested stops</span>
            {ranking && !loading && <span className="t-mono-sm">{results.length}/{ranking.ranked_count}</span>}
            {(!origin || loading) && <span className="t-meta">{!origin ? "Waiting for your position" : "Updating"}</span>}
            {ranking && (
              <InfoTip label="About these results">
                {results.length} of {ranking.ranked_count} establishments reachable within {ranking.parameters.search_radius_km} km{ranking.cached ? " (cached result)" : ""};
                {" "}{ranking.candidates_considered} considered
                {ranking.excluded_unreachable > 0 ? `, ${ranking.excluded_unreachable} unreachable` : ""}
                {ranking.excluded_below_min_wco > 0 ? `, ${ranking.excluded_below_min_wco} below the minimum WCO` : ""}.
                {" "}Score = {Math.round(ranking.parameters.weight_volume * 100)}% WCO volume + {Math.round((1 - ranking.parameters.weight_volume) * 100)}%
                {" "}{ranking.parameters.cost_metric === "distance" ? "road distance" : "travel time"}, scaled 0–1 within these results.
                {" "}Distances: {ranking.routing_source === "osrm" ? "road, via OSRM" : "estimated"}.
              </InfoTip>
            )}
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            {ranking && <ProvenanceChip kind={ranking.routing_source === "osrm" ? "road" : "straight"} />}
            <ColumnsMenu cols={rankChoices} visible={rankCols.visible} onToggle={rankCols.toggle} onReset={rankCols.reset} />
            <Button size="sm" icon={FileDown} disabled={!results.length} onClick={exportRanking}>CSV</Button>
          </div>
        </div>

        {ranking?.routing_source === "estimated" && (
          <div role="status" className="t-meta" style={{ padding: "8px 12px", borderBottom: "1px solid var(--atlas-line)", display: "flex", alignItems: "center", gap: 6 }}>
            <strong style={{ color: "var(--atlas-amber-ink)" }}>Estimated distances</strong>
            <InfoTip label="About estimated distances">Road routing is unavailable, so distances are straight-line × 1.3 and times assume an average speed. Rankings may change once routing returns.</InfoTip>
          </div>
        )}
        {otherWarnings.length > 0 && (
          <details className="atlas-soft" style={{ padding: "8px 12px", borderBottom: "1px solid var(--atlas-line)", fontSize: 12 }}>
            <summary style={{ cursor: "pointer", fontWeight: 600 }}>{otherWarnings.length} note{otherWarnings.length > 1 ? "s" : ""} about this ranking</summary>
            <ul style={{ margin: "4px 0 0", paddingLeft: 16 }}>{otherWarnings.map(w => <li key={w}>{w}</li>)}</ul>
          </details>
        )}

        {error && <div style={{ padding: 12 }}><ErrorState message={error} onRetry={() => setRetryNonce(n => n + 1)} /></div>}
        {!origin && (
          <div style={{ padding: 12 }}>
            <EmptyState title="Set your position">
              Click the map, search a place, or use your location. Establishments are ranked by how much WCO they have and how close they are.
            </EmptyState>
          </div>
        )}
        {origin && !ranking && loading && (
          <div aria-hidden style={{ padding: 12, display: "grid", gap: 6 }}>
            {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} height={36} />)}
          </div>
        )}
        {ranking && results.length === 0 && !loading && !error && (
          <div style={{ padding: 12 }}>
            <EmptyState title="No establishments match">
              Nothing within {ranking.parameters.search_radius_km} km matches these settings. Try a larger radius, another barangay or fewer filters.
            </EmptyState>
          </div>
        )}
        {results.length > 0 && (
          <div style={{ opacity: loading ? 0.6 : 1, transition: "opacity .15s" }}>
            <RankedEstablishmentList results={results} costMetric={ranking!.parameters.cost_metric} visible={rankCols.visible}
              selectedId={selectedId} checkedIds={checked} onSelect={selectRow} onToggle={toggleChecked} />
          </div>
        )}

        {results.length > 0 && (
          <div className="ws-batchbar" style={{ borderTop: "1px solid var(--atlas-line)", borderBottom: 0, background: "var(--atlas-surface-alt)" }}>
            <span><strong className="atlas-mono">{checked.size}</strong> in trip</span>
            <Button size="sm" variant="ghost" onClick={() => setChecked(new Set(results.slice(0, 5).map(r => r.establishment_id)))}>Top 5</Button>
            {checked.size > 0 && <Button size="sm" variant="ghost" onClick={() => setChecked(new Set())}>Clear</Button>}
            <span style={{ flex: 1 }} />
            <input aria-label="Vehicle capacity in litres (optional)" className="ws-input" type="number" inputMode="decimal" min={1} step={10}
              placeholder="Capacity L (optional)" value={capacity} onChange={e => setCapacity(e.target.value)} style={{ width: 150 }} />
            <Button size="sm" variant="primary" icon={Route} loading={building} disabled={checked.size === 0} onClick={buildTrip}>Optimize route</Button>
          </div>
        )}

      </section>
      </GroupBox>

      {selected && ranking && !trip && (
        <RouteChoiceCard
          establishment={selected} origin={ranking.origin}
          data={route} loading={routeLoading} error={routeError}
          choice={routeChoice} onChoose={setRouteChoice}
          onRetry={() => setRouteRetry(n => n + 1)} onClose={() => setSelectedId(null)}
          inTrip={checked.has(selected.establishment_id)}
          onToggleTrip={() => toggleChecked(selected.establishment_id)}
          onStartNavigation={onStartNavigation}
        />
      )}

      {trip && (
        <div ref={tripRef} style={{ scrollMarginTop: 12, display: "grid", gap: 6 }}>
          <span className="t-label">4 · Route results</span>
          <CollectorTripResult trip={trip} canSave={canSave} saving={saving} savedId={savedId}
            onSave={saveTrip} onExport={exportTrip} onClose={() => { setTrip(null); setSavedId(null); }}
            onNavigate={() => {
              const stops = trip.stops.map(s => ({ establishment_id: s.establishment_id, name: s.name, lat: s.lat, lng: s.lng }));
              onStartNavigation({ origin: { lat: trip.depot_lat, lng: trip.depot_lng },
                                  destination: stops[0], stops, choice: "fastest", route: null });
            }} />
        </div>
      )}
    </div>
  );
}

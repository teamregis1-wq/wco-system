"use client";

/**
 * Volume target (demand-based collection plan): "I'm here and I need 400 L —
 * which establishments do I visit, and in what order, for the least driving?"
 *
 * The collector sets a start point (map click, drag, place search or GPS) and a
 * required volume; POST /routes/demand-plan chooses the stops AND their order
 * together to minimise road distance (OSRM), with only the remainder collected
 * at the last stop. This is not a ranking: unchosen establishments are shown as
 * small muted dots, chosen ones numbered in visiting order.
 *
 * Available WCO is a planning estimate (weekly basis × assumed weeks of
 * accumulation); ATLAS does not track pickups or real-time stock.
 */
import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Check, FileDown, LocateFixed, Navigation, Route, Save, X } from "lucide-react";
import { collectorApi } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { downloadCSV } from "@/lib/establishments/csv";
import { fmtKm, fmtLWeek } from "@/lib/format";
import { toast } from "@/components/layout/Toast";
import { Button, IconButton } from "@/components/ui/Button";
import { ProvenanceChip } from "@/components/ui/Chip";
import { DataTable, NameCell, type Column } from "@/components/ui/DataTable";
import { GroupBox, StatTile } from "@/components/ui/GroupBox";
import { InfoTip } from "@/components/ui/InfoTip";
import { EmptyState, ErrorState } from "@/components/ui/States";
import PlaceSearch from "@/components/workspace/PlaceSearch";
import { formatMinutes } from "@/components/routes/RankedEstablishmentList";
import {
  WCO_BASIS_LABEL,
  type DemandRouteRequest, type DemandRouteResponse, type DemandStop, type NavigationIntent, type WcoBasis,
} from "@/lib/routing/collector-types";

const PointPin = dynamic(() => import("@/components/workspace/RouteLayers").then(m => m.PointPin), { ssr: false });
const PlannedRoute = dynamic(() => import("@/components/workspace/RouteLayers").then(m => m.PlannedRoute), { ssr: false });
const CandidateDots = dynamic(() => import("@/components/workspace/RouteLayers").then(m => m.CandidateDots), { ssr: false });

const MAX_TARGET_L = 100_000;
const WEEK_OPTIONS = [1, 2, 3, 4, 6, 8, 12];
const RADIUS_OPTIONS = [2, 3, 5, 10, 15, 20, 30, 50];
const EXCLUDED_REASON: Record<string, string> = {
  invalid_coordinates: "coordinates outside the study area",
  no_wco_estimate: "no WCO estimate",
  unreachable: "no road route from the start",
};
const STATUS_TITLE: Record<string, string> = {
  insufficient: "Not enough estimated WCO",
  no_candidates: "No usable establishments nearby",
  no_route: "No road route reaches the target",
};

type Pt = { lat: number; lng: number };

const L = (v: number) => fmtLWeek(v);

/** Why the target input is unusable, or null when it is a valid number of litres. */
function targetProblem(raw: string): string | null {
  if (!raw.trim()) return "Enter the volume to collect, in liters.";
  const v = Number(raw);
  if (!Number.isFinite(v)) return "Enter a number, e.g. 400.";
  if (v <= 0) return "The volume must be more than 0 L.";
  if (v > MAX_TARGET_L) return `The volume can be at most ${MAX_TARGET_L.toLocaleString()} L.`;
  return null;
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export default function DemandPlanPanel({ onStartNavigation, onSaved }: {
  onStartNavigation: (intent: NavigationIntent) => void;
  /** Called after the plan is saved to route history. */
  onSaved?: () => void;
}) {
  const { can } = useAuth();
  const canSave = can("route_save");

  const [origin, setOrigin] = useState<Pt | null>(null);
  const [locating, setLocating] = useState(false);
  const [target, setTarget] = useState("400");
  const [touched, setTouched] = useState(false);
  const [basis, setBasis] = useState<WcoBasis>("avg_4_weeks");
  const [weeks, setWeeks] = useState(1);
  const [radiusKm, setRadiusKm] = useState(10);
  const [returnToStart, setReturnToStart] = useState(false);

  const [result, setResult] = useState<DemandRouteResponse | null>(null);
  const [resultKey, setResultKey] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState<number | null>(null);

  const problem = targetProblem(target);
  const request = useMemo<DemandRouteRequest | null>(() => (origin && !problem ? {
    origin_lat: origin.lat, origin_lng: origin.lng, target_liters: Number(target),
    wco_basis: basis, accumulation_weeks: weeks, search_radius_km: radiusKm, return_to_start: returnToStart,
  } : null), [origin, problem, target, basis, weeks, radiusKm, returnToStart]);
  const requestKey = request ? JSON.stringify(request) : "";
  const stale = !!result && resultKey !== requestKey;

  function locate() {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      toast("This browser cannot share its location. Click the map instead.", "error");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      pos => { setLocating(false); setOrigin({ lat: pos.coords.latitude, lng: pos.coords.longitude }); },
      err => {
        setLocating(false);
        toast(err.code === err.PERMISSION_DENIED ? "Location permission was denied. Click the map instead."
          : err.code === err.TIMEOUT ? "Finding your location timed out. Try again or click the map."
          : "Your location is unavailable. Click the map instead.", "error");
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  }

  async function generate() {
    setTouched(true);
    if (!origin) { setError("Set a starting location first: click the map, search a place, or use your location."); return; }
    if (!request) return;
    setLoading(true); setError(null); setSavedId(null);
    try {
      const res = await collectorApi.demandPlan(request);
      setResult(res); setResultKey(JSON.stringify(request));
      if (res.status === "ok") toast(res.message, "success");
      else toast(STATUS_TITLE[res.status] ?? "No plan for these inputs.", "warning");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  async function save() {
    if (!result || result.status !== "ok") return;
    setSaving(true);
    try {
      const when = new Date().toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
      const s = await collectorApi.saveRoute({
        name: `Volume plan · ${L(result.target_liters)} L · ${result.stops.length} stops · ${when}`.slice(0, 255),
        depot_name: "Collector start", depot_lat: result.origin.lat, depot_lng: result.origin.lng,
        total_distance_km: result.total_distance_km ?? 0, total_establishments: result.stops.length,
        total_wco_liters: result.planned_total_liters, estimated_duration_min: result.estimated_duration_min ?? 0,
        algorithm: (result.method === "exact" ? "Demand plan · exact DP · OSRM road distances"
          : "Demand plan · heuristic (not guaranteed optimal) · OSRM road").slice(0, 100),
        // Same stop shape as other saved routes, so History can draw it.
        stops_json: result.stops.map(st => ({
          stop_number: st.sequence, establishment_id: st.establishment_id, name: st.name, wco_code: st.wco_code,
          barangay: st.barangay, avg_liters: st.weekly_liters, lat: st.lat, lng: st.lng,
          leg_distance_km: st.leg_distance_km, cumulative_distance_km: st.cumulative_distance_km,
          leg_distance_basis: "road", wco_liters: st.planned_liters, cumulative_liters: st.cumulative_liters,
          available_liters: st.available_liters, flags: st.flags,
        })),
        geometry_json: result.geometry,
      });
      setSavedId(s.id);
      toast("Plan saved to route history.", "success");
      onSaved?.();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setSaving(false);
    }
  }

  function exportCSV() {
    if (!result?.stops.length) return;
    downloadCSV(result.stops.map(s => ({
      sequence: s.sequence, wco_code: s.wco_code, name: s.name, barangay: s.barangay ?? "",
      latitude: s.lat, longitude: s.lng, estimated_available_l: s.available_liters, planned_collection_l: s.planned_liters,
      partial: s.partial ? "yes" : "no", remaining_after_l: s.remaining_after_liters,
      leg_km: s.leg_distance_km, cumulative_km: s.cumulative_distance_km, leg_min: s.leg_duration_min,
      wco_basis: s.wco_basis_used, accumulation_weeks: result.parameters.accumulation_weeks,
      target_l: result.target_liters, total_km: result.total_distance_km ?? "", method: result.method ?? "",
      return_to_start: result.parameters.return_to_start ? "yes" : "no",
      origin_lat: result.origin.lat, origin_lng: result.origin.lng, data_source: s.data_source,
    })), `wco-volume-plan-${stamp()}.csv`);
  }

  function navigate() {
    if (!result?.stops.length) return;
    const stops = result.stops.map(s => ({ establishment_id: s.establishment_id, name: s.name, lat: s.lat, lng: s.lng }));
    onStartNavigation({ origin: result.origin, destination: stops[0], stops, choice: "fastest", route: null });
  }

  // ── Map ───────────────────────────────────────────────────────────────────
  const ok = result?.status === "ok";
  const mapStops = useMemo(() => (ok ? result!.stops.map(s => ({
    stop_number: s.sequence, name: s.name, barangay: s.barangay, lat: s.lat, lng: s.lng,
    detail: `Collect ${L(s.planned_liters)} of ${L(s.available_liters)} L (estimated)${s.partial ? " · partial" : ""}`,
  })) : []), [ok, result]);
  const dots = useMemo(() => (result?.candidates ?? []).filter(c => !c.selected).map(c => ({
    id: c.establishment_id, name: c.name, lat: c.lat, lng: c.lng,
    detail: `${L(c.available_liters)} L estimated · not in this plan`,
  })), [result]);

  const columns: Column<DemandStop>[] = [
    { key: "n", header: "#", width: 36, align: "center", render: s => <span className="atlas-mono">{s.sequence}</span> },
    { key: "name", header: "Establishment", minWidth: 110,
      render: s => <NameCell name={s.name} id={s.wco_code}
        meta={`${s.barangay ? `${s.barangay} · ` : ""}+${fmtKm(s.leg_distance_km)} km`} /> },
    { key: "avail", header: "Avail.", label: "Estimated available (L)", unit: "L est.", numeric: true, width: 64, render: s => L(s.available_liters) },
    { key: "take", header: "Collect", unit: "L", numeric: true, width: 68, emphasis: true,
      render: s => <>{L(s.planned_liters)}{s.partial && <span className="t-meta" title="Only the remaining requirement is collected here"> partial</span>}</> },
    { key: "left", header: "Left", label: "Still needed after this stop (L)", unit: "L", numeric: true, width: 56, render: s => L(s.remaining_after_liters) },
  ];

  const otherNotes = (result?.warnings ?? []);

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <PointPin point={origin} label="Collector start" clickToSet onMove={(la, ln) => setOrigin({ lat: la, lng: ln })} />
      {result && dots.length > 0 && <CandidateDots points={dots} />}
      {ok && origin && (
        <PlannedRoute depot={result!.origin} depotName="Collector start" showDepot={false} stops={mapStops}
          geometry={result!.geometry} fitKey={`demand-${resultKey}`} />
      )}

      <GroupBox label="1 · Starting location" variant="tint"
        actions={<Button size="sm" icon={LocateFixed} loading={locating} onClick={locate}>Use my location</Button>}>
        <div style={{ display: "grid", gap: 8 }}>
          <PlaceSearch label="Search a place for the start" onPick={(la, ln) => setOrigin({ lat: la, lng: ln })} />
          <div className="t-meta" aria-live="polite">
            {origin
              ? <>Start: <span className="atlas-mono">{origin.lat.toFixed(6)}, {origin.lng.toFixed(6)}</span> · drag the pin or click the map to move it</>
              : "Click the map to place the start, search a place, or use your location."}
          </div>
        </div>
      </GroupBox>

      <GroupBox label="2 · Required WCO volume" variant="tint">
        <div style={{ display: "grid", gap: 10 }}>
          <div>
            <label htmlFor="dp-target" className="atlas-label">Volume to collect (L)</label>
            <input id="dp-target" className="ws-input" type="number" inputMode="decimal" min={1} max={MAX_TARGET_L} step={10}
              style={{ width: "100%", marginTop: 4 }} value={target} placeholder="e.g. 400"
              aria-invalid={touched && !!problem} aria-describedby="dp-target-msg"
              onChange={e => setTarget(e.target.value)} onBlur={() => setTouched(true)}
              onKeyDown={e => { if (e.key === "Enter") void generate(); }} />
            {touched && problem && <div id="dp-target-msg" role="alert" className="t-meta" style={{ color: "var(--atlas-danger, #A8423A)", marginTop: 4 }}>{problem}</div>}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span className="atlas-label">Objective</span>
            <span className="t-meta">Minimum total road distance: stops and order chosen together</span>
            <InfoTip label="How the plan is chosen">
              ATLAS picks the combination of establishments whose estimated WCO adds up to the target with the shortest road
              route from your start, and the order to visit them. It does not simply pick the largest establishments; several
              small nearby ones can make a shorter trip. Only the remaining requirement is collected at the last stop.
            </InfoTip>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <div>
              <label htmlFor="dp-basis" className="atlas-label">WCO estimate</label>
              <select id="dp-basis" className="ws-select" style={{ width: "100%", marginTop: 4 }} value={basis}
                onChange={e => setBasis(e.target.value as WcoBasis)}>
                {(Object.keys(WCO_BASIS_LABEL) as WcoBasis[]).map(b => <option key={b} value={b}>{WCO_BASIS_LABEL[b]}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="dp-weeks" className="atlas-label" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>Weeks of accumulation
                <InfoTip label="Weeks of accumulation">
                  ATLAS does not record pickups, so the oil waiting at a stop is not known. Available WCO is estimated as the
                  weekly estimate × the weeks you assume have passed since the last pickup. It is a planning assumption, not
                  confirmed stock.
                </InfoTip>
              </label>
              <select id="dp-weeks" className="ws-select" style={{ width: "100%", marginTop: 4 }} value={weeks}
                onChange={e => setWeeks(Number(e.target.value))}>
                {WEEK_OPTIONS.map(w => <option key={w} value={w}>{w} week{w > 1 ? "s" : ""}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="dp-radius" className="atlas-label">Search radius</label>
              <select id="dp-radius" className="ws-select" style={{ width: "100%", marginTop: 4 }} value={radiusKm}
                onChange={e => setRadiusKm(Number(e.target.value))}>
                {RADIUS_OPTIONS.map(r => <option key={r} value={r}>{r} km</option>)}
              </select>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 6, alignSelf: "end", paddingBottom: 6 }}>
              <input type="checkbox" checked={returnToStart} onChange={e => setReturnToStart(e.target.checked)}
                style={{ accentColor: "var(--atlas-emerald)" }} />
              <span className="t-meta">Return to the start</span>
            </label>
          </div>
        </div>
      </GroupBox>

      <Button variant="primary" icon={Route} loading={loading} disabled={!!problem && touched}
        onClick={() => void generate()}>
        {loading ? "Optimizing route…" : "Generate optimized route"}
      </Button>
      {error && <ErrorState title="Could not plan the route" message={error} onRetry={() => void generate()} />}

      {result && (
        <section className="s-raised" style={{ padding: 16, borderRadius: "var(--atlas-r-panel)", display: "grid", gap: 12 }}
          aria-label="Collection plan" aria-busy={loading}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <span className="t-label" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>3 · Collection plan
              <InfoTip label="About this plan">
                {result.algorithm || "No plan."} Road distances from OSRM ({result.distance_profile} profile).
                Available WCO: {WCO_BASIS_LABEL[result.parameters.wco_basis]} × {result.parameters.accumulation_weeks} week(s),
                an estimate, not confirmed oil. {result.candidates.length} reachable establishment(s) within {result.parameters.search_radius_km} km
                were considered. Time is driving time only. Computed in {result.computation_time_ms} ms.
              </InfoTip>
            </span>
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
              {ok && canSave && (
                <Button size="sm" icon={savedId != null ? Check : Save} loading={saving} disabled={savedId != null || stale} onClick={save}>
                  {savedId != null ? "Saved" : "Save"}
                </Button>
              )}
              {ok && <Button size="sm" icon={FileDown} onClick={exportCSV}>CSV</Button>}
              <IconButton size="sm" icon={X} label="Clear plan" onClick={() => { setResult(null); setSavedId(null); }} />
            </div>
          </div>

          {stale && (
            <div role="status" className="t-meta" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <strong style={{ color: "var(--atlas-amber-ink)" }}>Start or settings changed.</strong>
              This plan is for the previous inputs.
              <Button size="sm" variant="ghost" disabled={!request} onClick={() => void generate()}>Recalculate</Button>
            </div>
          )}

          {!ok && (
            <EmptyState title={STATUS_TITLE[result.status] ?? "No plan"}>
              {result.message}
            </EmptyState>
          )}

          {ok && (
            <>
              <div className="stat-grid stat-grid--4">
                <StatTile variant="flat" label="Required" value={L(result.target_liters)} unit="L" />
                <StatTile variant="flat" emph label="Expected collected" value={L(result.planned_total_liters)} unit="L"
                  chip={<ProvenanceChip kind="estimate" detail="Planned from estimated availability, not confirmed oil ready for pickup." />} />
                <StatTile variant="flat" label="Stops" value={result.stops.length} />
                <StatTile variant="flat" label="Road distance" value={fmtKm(result.total_distance_km)} unit="km"
                  chip={<ProvenanceChip kind="road" />} />
              </div>
              <p className="t-meta" style={{ margin: 0 }}>
                {result.method === "exact"
                  ? `Shortest plan for these ${result.candidates.length} reachable establishments (exact search over every combination and order).`
                  : "Found by a heuristic with route improvement: usually close to the shortest, but not guaranteed to be."}
                {result.estimated_duration_min != null && <> About {formatMinutes(result.estimated_duration_min)} of driving{result.parameters.return_to_start ? ", including the return" : ""}.</>}
              </p>

              <Button icon={Navigation} onClick={navigate}>Start navigation · {result.stops.length} stop{result.stops.length > 1 ? "s" : ""}</Button>

              <div style={{ display: "grid", gap: 6 }}>
                <DataTable caption="Recommended visiting sequence" columns={columns} rows={result.stops}
                  rowId={s => s.establishment_id} columnsMenu={false} />
                <div className="t-meta" style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "0 16px", flexWrap: "wrap" }}>
                  <span>{result.parameters.return_to_start
                    ? <>Return to start: <span className="atlas-mono">{fmtKm(result.return_leg_km)}</span> km</>
                    : "Ends at the last stop"}</span>
                  <span><span className="atlas-mono">{fmtKm(result.total_distance_km)}</span> km total</span>
                </div>
              </div>
            </>
          )}

          {result.excluded.length > 0 && (
            <details className="atlas-soft" style={{ fontSize: 12 }}>
              <summary style={{ cursor: "pointer", fontWeight: 600 }}>{result.excluded.length} establishment{result.excluded.length > 1 ? "s" : ""} left out</summary>
              <ul style={{ margin: "4px 0 0", paddingLeft: 16 }}>
                {result.excluded.map(x => <li key={x.establishment_id}>{x.name}: {EXCLUDED_REASON[x.reason] ?? x.reason}</li>)}
              </ul>
            </details>
          )}
          {otherNotes.length > 0 && (
            <details className="atlas-soft" style={{ fontSize: 12 }}>
              <summary style={{ cursor: "pointer", fontWeight: 600 }}>{otherNotes.length} note{otherNotes.length > 1 ? "s" : ""} about this plan</summary>
              <ul style={{ margin: "4px 0 0", paddingLeft: 16 }}>{otherNotes.map(w => <li key={w}>{w}</li>)}</ul>
            </details>
          )}
        </section>
      )}

      {!result && !error && (
        <EmptyState title="Plan a collection by volume">
          Set your start and the liters you need, then generate. ATLAS chooses which establishments to visit and in what order
          for the shortest road trip that reaches the volume.
        </EmptyState>
      )}
    </div>
  );
}

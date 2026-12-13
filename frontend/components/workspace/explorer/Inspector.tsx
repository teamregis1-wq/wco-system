"use client";

/**
 * Establishment Inspector (opens when a marker is selected) and the in-map
 * road-route panel.
 *
 * Inspector layout (Design Update 2):
 *   header   status chip (Gi* dot + WCO code, mono) · ☆ pin to compare · collapse · close
 *   hero     monogram · name (display, 2 lines max) · class mark · class · barangay (meta)
 *   tiles    EST. (WCO bar vs city max) · POTENTIAL (3-segment meter) ·
 *            ROAD DISTANCE once a road route exists, otherwise NEXT 4 WK (sparkline)
 *   GENERATION   box: estimated (MODELED), forecast 4 wk (FORECAST), rank in class,
 *                city percentile (marker), last 12 weeks (sparkline)
 *   LOCATION barangay, address (1 line), coordinates (copy, zoom to)
 *   collapsed: weekly records chart · quality tests · hot-spot statistics
 *   footer   Route here (from the dropped pin, else your location) · Open record · a line naming the start;
 *            stays visible while the body scrolls
 */
import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Copy, Crosshair, FileText, Navigation, Route, Star, X } from "lucide-react";
import { collectorApi } from "@/lib/api";
import { labelFor } from "@/lib/establishments/class-meta";
import { fmtDate } from "@/lib/format";
import { useApiData } from "@/lib/data";
import type { ForecastPoint } from "@/lib/api";
import { useVolumeUnit } from "@/lib/prefs";
import { ROUTE_STYLE, type NavigationIntent, type RouteChoice } from "@/lib/routing/collector-types";
import { giColor } from "@/lib/ui/tokens";
import { formatMinutes } from "@/components/routes/RankedEstablishmentList";
import { Button, IconButton } from "@/components/ui/Button";
import { ProvenanceChip } from "@/components/ui/Chip";
import { FloatingPanel } from "@/components/ui/FloatingPanel";
import { InfoTip } from "@/components/ui/InfoTip";
import { Monogram } from "@/components/ui/ListCard";
import {
  ClassMark, POTENTIAL_LABEL, PercentileMarker, PotentialMeter, Sparkline, WcoBar, potentialFromGi,
} from "@/components/ui/MiniViz";
import { fmt } from "@/components/ui/Readout";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { toast } from "@/components/layout/Toast";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { useExplorer } from "@/components/workspace/explorer/ExplorerStore";
import { useExplorerData, type ExplorerPoint } from "@/components/workspace/explorer/useExplorerData";

const ForecastChart = dynamic(() => import("@/components/forecast/ForecastChart"), {
  ssr: false, loading: () => <Skeleton height={140} />,
});


export const GI_TEXT: Record<string, string> = {
  high: "Hot spot, p < 0.01 (unadjusted)", medium: "Hot spot, p < 0.05 (unadjusted)", low: "Not significant", coldspot: "Cold spot, p < 0.05 (unadjusted)",
};
const GI_SHORT: Record<string, string> = { high: "Hot · p<.01", medium: "Hot · p<.05", low: "Not sig.", coldspot: "Cold · p<.05" };

interface WcoRecord { week_date: string; quantity_liters: number }
interface ForecastOut { points: ForecastPoint[]; forecast_origin: string | null; model_version: string; warnings: string[] }
interface QualityTest { id: number; sample_date: string; ffa_pct: number; viscosity_cp: number; density_gml: number }

export function copyText(text: string) {
  void navigator.clipboard?.writeText(text).then(() => toast("Copied", "success"),
    () => toast("Clipboard unavailable in this browser.", "warning"));
}

/** Rank within the establishment's class (1 = largest) and percentile among all establishments with records. */
export function rankOf(p: ExplorerPoint, all: ExplorerPoint[]) {
  if (!p.stats) return null;
  const withStats = all.filter(x => x.stats);
  const v = p.stats.avg_liters;
  const cls = withStats.filter(x => x.type === p.type);
  const classRank = 1 + cls.filter(x => x.stats!.avg_liters > v).length;
  const cityPct = withStats.length ? (withStats.filter(x => x.stats!.avg_liters <= v).length / withStats.length) * 100 : null;
  const cityRank = 1 + withStats.filter(x => x.stats!.avg_liters > v).length;
  return { classRank, classCount: cls.length, cityPct, cityRank, cityCount: withStats.length };
}

export function startRoute(setRoute: ReturnType<typeof useExplorer>["setRoute"], from: { lat: number; lng: number }, toId: number) {
  setRoute({ from, toId, data: null, loading: true, error: null, choice: "fastest" });
  collectorApi.routeOptions(from.lat, from.lng, toId, "both")
    .then(data => setRoute(r => (r && r.toId === toId ? { ...r, data, loading: false } : r)))
    .catch(e => setRoute(r => (r && r.toId === toId
      ? { ...r, loading: false, error: e instanceof Error ? e.message : String(e) } : r)));
}

export function Inspector({ point }: { point: ExplorerPoint }) {
  const { select, flyTo, addCompare, removeCompare, compare } = useWorkspace();
  const ex = useExplorer();
  const u = useVolumeUnit();
  const { points } = useExplorerData();
  const s = point.stats;
  const coords = `${point.latitude.toFixed(6)}, ${point.longitude.toFixed(6)}`;
  const rank = useMemo(() => rankOf(point, points), [point, points]);
  // "(approximate location)" at the end of an address would be cut off by truncation: shown on its own line instead.
  const APPROX = /\s*\(approximate location\)\s*$/i;
  const address = { text: (point.address ?? "").replace(APPROX, ""), approx: APPROX.test(point.address ?? "") };

  const history = useApiData<WcoRecord[]>(`/wco/records?establishment_id=${point.id}`);
  const forecast = useApiData<ForecastOut>(s ? `/forecast/${point.id}` : null);
  const quality = useApiData<QualityTest[]>(`/quality-tests?establishment_id=${point.id}`);
  const latestTest = quality.data?.slice().sort((a, b) => b.sample_date.localeCompare(a.sample_date))[0];
  const inCompare = compare.includes(point.id);
  const next4 = forecast.data?.points.slice(0, 4);
  const next4Sum = next4?.length ? next4.reduce((a, p) => a + p.predicted_liters, 0) : null;
  const route = ex.route && ex.route.toId === point.id && ex.route.data?.routing_source === "osrm" ? ex.route.data : null;
  const routeOpt = route ? (route.identical ? route.routes.fastest : route.routes[ex.route!.choice] ?? route.routes.fastest) : null;
  const cityMax = useMemo(() => Math.max(0, ...points.map(p => p.stats?.avg_liters ?? 0)), [points]);
  const potential = potentialFromGi(s?.category);
  // Last 12 recorded weeks, oldest first (the sparkline only shows when they exist).
  const spark = useMemo(() => (history.data ?? []).slice().sort((a, b) => a.week_date.localeCompare(b.week_date))
    .slice(-12).map(r => r.quantity_liters), [history.data]);

  // Route here: from the dropped pin; without one, from the device location (which becomes the pin, so the start is visible).
  const [locating, setLocating] = useState(false);
  function routeHere() {
    if (ex.pin) { startRoute(ex.setRoute, ex.pin, point.id); return; }
    // Phones have no pin tool (desktop tool dock only), so the fallback there is location access.
    const noLocation = () => toast(window.matchMedia("(max-width: 767px)").matches
      ? "Your location is unavailable. Allow location access for this site, then try again."
      : "Your location is unavailable. Drop a pin (P) on the map to set the start.", "warning");
    if (!navigator.geolocation) { noLocation(); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      pos => {
        setLocating(false);
        const from = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        ex.setPin(from);
        startRoute(ex.setRoute, from, point.id);
      },
      () => { setLocating(false); noLocation(); },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }

  function toggleCompare() {
    if (inCompare) { removeCompare(point.id); return; }
    if (addCompare(point.id)) toast(`${point.name} pinned to compare.`, "success");
    else toast("The compare tray holds 4 establishments.", "warning");
  }

  return (
    <FloatingPanel id="explorer-inspector" title={point.name} anchor="right" initial={{ w: 380 }} minWidth={320} maxWidth={640}
      onClose={() => select(null)}
      header={
        <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8 }}>
          <span className="status-chip" title={s ? GI_TEXT[s.category] : "No WCO records"}>
            <span className="status-chip__dot" style={{ background: s ? giColor[s.category] : "var(--atlas-muted)" }} aria-hidden />
            {point.wco_code}
          </span>
        </div>
      }
      actions={
        <IconButton size="sm" icon={Star} label={inCompare ? "Remove from compare" : "Pin to compare"} pressed={inCompare}
          className="lc__star" onClick={toggleCompare} />
      }
      footer={
        <div className="insp__foot" style={{ margin: "-8px -12px", borderTop: 0 }}>
          <Button variant="primary" icon={Route} loading={locating} style={{ width: "100%" }} aria-describedby="insp-route-from"
            onClick={routeHere}>
            Route here
          </Button>
          <Link href={`/establishments?records=${point.id}`} className="atlas-btn" style={{ textDecoration: "none" }}>
            <FileText size={16} strokeWidth={1.75} aria-hidden /> Open record
          </Link>
          {/* The start is always stated, never only in a tooltip. */}
          <p id="insp-route-from" className="t-meta insp__foot-note">
            {ex.pin ? "Road route from the dropped pin." : <>Starts at your location<span className="insp__pin-hint">, or drop a pin (P) to start elsewhere</span>.</>}
          </p>
        </div>
      }>
      <div className="insp__body">
        <div className="insp__hero">
          <Monogram name={point.name} type={point.type} size={40} />
          <h2 className="t-display" title={point.name}>{point.name}</h2>
          <div className="t-meta" style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
            <ClassMark type={point.type} />
            <span className="trunc" title={`${labelFor(point.type)} · ${point.barangay ?? "—"}`}>{labelFor(point.type)} · {point.barangay ?? "—"}</span>
          </div>
        </div>

        <div className="stat-tiles">
          <div className="stat-tile">
            <span className="t-label">Est. / week</span>
            <span className="t-stat">{s ? fmt(s.avg_liters * u.factor, 1) : "—"}<span className="t-unit">{u.short}</span></span>
            {s && <WcoBar value={s.avg_liters * u.factor} max={cityMax * u.factor} potential={potential} unit={u.short} />}
            {s && <ProvenanceChip kind="modeled" />}
          </div>
          <div className="stat-tile">
            <span className="t-label">Potential</span>
            <span className="t-item">{potential ? POTENTIAL_LABEL[potential].split(" ")[0] : "—"}</span>
            {s && <PotentialMeter potential={potential}
              detail={`Gi* z ${fmt(s.gi_star_z, 2)} · FDR p ${fmt(s.p_value_fdr, 3)}`} />}
          </div>
          {routeOpt ? (
            <div className="stat-tile">
              <span className="t-label">Road distance</span>
              <span className="t-stat">{fmt(routeOpt.distance_km, 2)}<span className="t-unit">km</span></span>
              <ProvenanceChip kind="road" />
            </div>
          ) : (
            <div className="stat-tile">
              <span className="t-label">Next 4 wk</span>
              <span className="t-stat">{forecast.loading && !forecast.data ? <Skeleton width={48} height={18} />
                : next4Sum != null ? fmt(next4Sum, 0) : "—"}<span className="t-unit">L</span></span>
              {forecast.error && next4Sum == null && <span className="t-meta" title={forecast.error}>Forecast unavailable</span>}
              {spark.length >= 2 && <Sparkline history={spark} forecast={(next4 ?? []).map(p => p.predicted_liters)} unit="L/week" />}
              {next4Sum != null && <ProvenanceChip kind="forecast" />}
            </div>
          )}
        </div>

        <section className="grp">
          <h3 className="t-label grp__label">
            Generation
            <InfoTip label="About these figures">
              Est. / week (tile above) = mean of the weekly records (synthetic, MODELED). Next 4 wk = sum of the next 4
              weekly LSTM predictions. Rank compares the mean with the same class; the percentile is the share of all
              establishments with records whose mean is equal or smaller. Potential follows the Gi* hot-spot class.
            </InfoTip>
          </h3>
          {s ? (
            <dl className="box kv">
              {/* The estimate and the 4-week forecast are the tiles above; a row repeats the forecast only while a
                  route replaces its tile. */}
              {routeOpt && <>
                <dt>Forecast, 4 wk <ProvenanceChip kind="forecast" /></dt>
                <dd>{forecast.loading ? <Skeleton width={60} height={12} />
                  : next4Sum != null ? <><span className="atlas-mono">{fmt(next4Sum, 1)}</span><span className="t-unit">L</span></>
                  : <span className="t-meta" title={forecast.error}>unavailable</span>}</dd>
              </>}
              {rank && <>
                <dt>Rank in class</dt>
                <dd><span className="atlas-mono">{rank.classRank}</span><span className="t-unit">of {rank.classCount}</span></dd>
                <dt>City percentile</dt>
                <dd>{rank.cityPct != null && <PercentileMarker pct={rank.cityPct} rank={rank.cityRank} of={rank.cityCount} />}
                  <span className="atlas-mono">P{fmt(rank.cityPct, 0)}</span></dd>
              </>}
              {spark.length >= 2 && <>
                <dt>Last {spark.length} weeks</dt>
                <dd><Sparkline history={spark} forecast={(forecast.data?.points ?? []).slice(0, 4).map(p => p.predicted_liters)} unit="L/week" /></dd>
              </>}
            </dl>
          ) : <p className="t-meta box" style={{ margin: 0 }}>No WCO records yet: no estimate, rank or Gi* score.</p>}
        </section>

        <section className="grp">
          <h3 className="t-label grp__label">Location</h3>
          <dl className="box kv">
            <dt>Barangay</dt><dd className="trunc" style={{ fontWeight: 500 }} title={point.barangay ?? undefined}>{point.barangay ?? "—"}</dd>
            <dt>Address</dt>
            <dd style={{ display: "grid", gap: 2, justifyItems: "end", minWidth: 0 }}>
              <span className="trunc" style={{ fontWeight: 500, maxWidth: 200 }} title={point.address ?? undefined}>{address.text || "—"}</span>
              {address.approx && <span className="t-meta">Approximate location</span>}
            </dd>
            <dt>Coordinates</dt>
            <dd style={{ gap: 2 }}>
              <span className="t-mono-sm">{coords}</span>
              <IconButton size="sm" icon={Copy} label="Copy coordinates" onClick={() => copyText(coords)} />
              <IconButton size="sm" icon={Crosshair} label="Zoom to" onClick={() => flyTo(point.latitude, point.longitude, 18)} />
            </dd>
          </dl>
        </section>

        <div className="grps" style={{ gap: 4 }}>
          <details className="more">
            <summary>Weekly records chart</summary>
            <div className="box" style={{ display: "grid", gap: 6 }}>
              <div className="t-label" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <ProvenanceChip kind="modeled" /><ProvenanceChip kind="forecast" />
                {forecast.data && (
                  <InfoTip label="About the chart">
                    Last 12 recorded weeks (solid) and the {forecast.data.points.length}-week LSTM forecast (dashed),
                    model {forecast.data.model_version}, from {forecast.data.forecast_origin}.
                  </InfoTip>
                )}
              </div>
              {history.error ? <ErrorState message={history.error} onRetry={history.reload} />
                : !history.data ? <Skeleton height={140} />
                : !history.data.length ? <p className="t-meta" style={{ margin: 0 }}>No weekly records to chart.</p>
                : <ForecastChart historical={history.data} points={forecast.data?.points ?? []} />}
              {forecast.error && <span className="t-meta">Forecast unavailable: {forecast.error}</span>}
            </div>
          </details>

          <details className="more">
            <summary>Quality tests</summary>
            {quality.error ? <span className="t-meta">Could not load quality tests: {quality.error}</span>
              : !quality.data ? <Skeleton height={14} width="70%" />
              : latestTest ? (
                <dl className="box kv">
                  <dt>Latest sample</dt><dd>{fmtDate(latestTest.sample_date)}</dd>
                  <dt>FFA</dt><dd><span className="atlas-mono">{fmt(latestTest.ffa_pct, 2)}</span><span className="t-unit">%</span></dd>
                  <dt>Viscosity</dt><dd><span className="atlas-mono">{fmt(latestTest.viscosity_cp, 1)}</span><span className="t-unit">cP</span></dd>
                  <dt>Density</dt><dd><span className="atlas-mono">{fmt(latestTest.density_gml, 3)}</span><span className="t-unit">g/mL</span></dd>
                  <dt>Tests on record</dt><dd className="atlas-mono">{quality.data.length}</dd>
                </dl>
              ) : <span className="t-meta">No quality tests recorded.</span>}
          </details>

          {s && (
            <details className="more">
              <summary>Hot-spot statistics</summary>
              <dl className="box kv">
                <dt>Gi* z</dt><dd className="atlas-mono">{fmt(s.gi_star_z, 3)}</dd>
                <dt>p (unadjusted)</dt><dd className="atlas-mono">{fmt(s.p_value, 4)}</dd>
                <dt>p (FDR)</dt><dd className="atlas-mono">{fmt(s.p_value_fdr, 4)}</dd>
                <dt>Neighbours in band</dt><dd className="atlas-mono">{s.neighbor_count}</dd>
                <dt>Weekly records</dt><dd className="atlas-mono">{s.record_count}</dd>
              </dl>
            </details>
          )}
        </div>
      </div>
    </FloatingPanel>
  );
}

export function RoutePanel({ onNavigate }: { onNavigate: (intent: NavigationIntent) => void }) {
  const ex = useExplorer();
  const { points } = useExplorerData();
  const r = ex.route;
  if (!r) return null;
  const dest = points.find(p => p.id === r.toId);
  const d = r.data;
  const ok = d?.routing_source === "osrm";
  const opt = (k: RouteChoice) => d?.routes[k];
  const chosen = d?.identical ? opt("fastest") : opt(r.choice) ?? opt("fastest");

  return (
    <FloatingPanel id="explorer-route" title={`Route to ${dest?.name ?? `#${r.toId}`}`} icon={Route} anchor="left"
      initial={{ w: 320, y: 360 }} onClose={() => ex.setRoute(null)}>
      <div style={{ padding: "10px 12px 12px", display: "grid", gap: 10 }}>
        <div className="t-meta">
          From the dropped pin <span className="t-mono-sm">{r.from.lat.toFixed(5)}, {r.from.lng.toFixed(5)}</span>
        </div>
        {r.loading ? <div style={{ display: "grid", gap: 6 }}><Skeleton height={30} /><Skeleton height={30} /></div>
          : r.error ? <ErrorState message={r.error} onRetry={() => startRoute(ex.setRoute, r.from, r.toId)} />
          : !ok ? <ErrorState title="No road route" message={d?.warnings[0] ?? "OSRM returned no road route. Nothing is drawn."}
                    onRetry={() => startRoute(ex.setRoute, r.from, r.toId)} />
          : (
            <>
              <div role="radiogroup" aria-label="Route choice" style={{ display: "grid", gap: 4 }}>
                {(d!.identical ? (["fastest"] as RouteChoice[]) : (["fastest", "shortest"] as RouteChoice[])).map(k => {
                  const o = opt(k);
                  if (!o) return null;
                  const on = d!.identical || r.choice === k;
                  return (
                    <button key={k} type="button" role="radio" aria-checked={on} className="ws-option"
                      onClick={() => ex.setRoute(cur => (cur ? { ...cur, choice: k } : cur))}>
                      <span className="ws-option__swatch" data-dashed={ROUTE_STYLE[k].dashed && !d!.identical} aria-hidden />
                      <span style={{ flex: 1, fontWeight: 600 }}>{d!.identical ? "Fastest & shortest" : ROUTE_STYLE[k].label}</span>
                      <span className="atlas-mono">{formatMinutes(o.duration_min)} · {fmt(o.distance_km, 2)} km</span>
                    </button>
                  );
                })}
              </div>
              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                <ProvenanceChip kind="road" />
                {d!.shortest_method === "approximate" && !d!.identical && (
                  <InfoTip label="About the shortest route">Shortest is the shortest of OSRM&apos;s alternative routes (approximate).</InfoTip>
                )}
              </div>
              {d!.warnings.map(w => <div key={w} className="t-meta">{w}</div>)}
              <div className="btn-equal">
                <Button size="sm" variant="primary" icon={Navigation} disabled={!chosen || !dest}
                  onClick={() => chosen && dest && onNavigate({
                    origin: r.from, choice: d!.identical ? "fastest" : r.choice, route: chosen,
                    destination: { establishment_id: dest.id, name: dest.name, lat: dest.latitude, lng: dest.longitude },
                  })}>
                  Start navigation
                </Button>
                <Button size="sm" icon={X} onClick={() => ex.setRoute(null)}>Clear route</Button>
              </div>
            </>
          )}
      </div>
    </FloatingPanel>
  );
}

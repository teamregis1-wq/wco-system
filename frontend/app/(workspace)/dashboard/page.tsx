"use client";

/**
 * Overview (replaces the dashboard): a map-led situation view.
 *  - the shared map with the KDE heat layer and establishment markers
 *  - ONE summary strip of four figures with context; clicking a figure filters the map
 *  - a "Changes & next" panel: latest recorded week (with trend), next forecast period,
 *    model status, recently saved routes, strongest hot spots
 *  - Export report (PDF): the same figures and tables, printed
 *
 * Every figure is computed on the frontend from existing endpoints:
 *  /establishments, /gis/hotspots, /gis/summary, /wco/summary, /wco/weekly-totals,
 *  /forecast/aggregate, /forecast/training-status, /routes/saved.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ListCard } from "@/components/ui/ListCard";
import { MiniHistogram, Sparkline, StackedBar, WcoBar, potentialFromGi } from "@/components/ui/MiniViz";
import { Clock, FileDown, LayoutGrid, Route as RouteIcon, X } from "lucide-react";
import {
  FORECAST_WEEKS, completeWeeks, useAggregateForecast, useEstablishments, useGisSummary, useHotspots, useSavedRoutes,
  useTrainingStatus, useWcoSummary, useWeeklyTotals,
} from "@/lib/data";
import { deferred, printWhenReady } from "@/lib/ui/print";
import { useVolumeUnit } from "@/lib/prefs";
import { classColor, classLabel, giColor } from "@/lib/ui/tokens";
import { Columns, InfoSheet, Meter, Segments } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { ProvenanceChip } from "@/components/ui/Chip";
import { FloatingPanel } from "@/components/ui/FloatingPanel";
import { SectionLabel, fmt } from "@/components/ui/Readout";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { useFold } from "@/components/ui/Fold";
import { StatTile } from "@/components/ui/GroupBox";
import { InfoTip } from "@/components/ui/InfoTip";
import { fmtDate, fmtDelta, fmtLTotal, fmtPct } from "@/lib/format";

const EstablishmentMarkers = dynamic(() => import("@/components/workspace/EstablishmentMarkers"), { ssr: false });
const HeatLayer = dynamic(() => import("@/components/workspace/HeatLayer"), { ssr: false });
const WorkspaceHotspots = dynamic(() => import("@/components/map/WorkspaceHotspots"), { ssr: false });

type Filter = { kind: "none" } | { kind: "records" } | { kind: "class"; type: string } | { kind: "hot" };
const COMPARE_WEEKS = 13;
const fmtDay = fmtDate;

export default function OverviewModule() {
  const { map, registerLayers, layers, select, selectedId, flyTo, fitBounds, compare, addCompare, removeCompare, markerColor, setMarkerColor } = useWorkspace();
  const router = useRouter();
  const u = useVolumeUnit();
  const ests = useEstablishments();
  const hotspots = useHotspots();
  const summary = useGisSummary();
  const wco = useWcoSummary();
  const weekly = useWeeklyTotals(26);
  const agg = useAggregateForecast(FORECAST_WEEKS);
  const status = useTrainingStatus();
  const saved = useSavedRoutes();

  const [filter, setFilter] = useState<Filter>({ kind: "none" });
  // Both remembered per browser: the side panel once closed stays closed; the strip can be minimized to a pill.
  const [panelClosed, setPanelClosed] = useFold("overview-next", false);
  // Narrow screens start with it closed for this visit only (not remembered).
  const [autoClosed, setAutoClosed] = useState(false);
  const panelOpen = !panelClosed && !autoClosed;
  const setPanelOpen = (v: boolean) => { setAutoClosed(false); setPanelClosed(!v); };
  const [stripFolded, setStripFolded] = useFold("overview-summary", false);
  // Phones: the map and the summary strip come first; the panel opens on request.
  // Below 1100 px the indicator tiles wrap to two rows: the panel opens on request so it never covers them.
  useEffect(() => { if (window.matchMedia("(max-width: 1100px)").matches) setAutoClosed(true); }, []);
  // Publish the indicator strip's height so the map dock (layer tile, legend) sits above it.
  const stripRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = stripRef.current, root = document.documentElement;
    if (!el) return;
    const ro = new ResizeObserver(() => root.style.setProperty("--atlas-strip-h", `${Math.ceil(el.getBoundingClientRect().height)}px`));
    ro.observe(el);
    return () => { ro.disconnect(); root.style.removeProperty("--atlas-strip-h"); };
  }, []);
  const [printing, setPrinting] = useState(false);
  const ready = useRef<() => void>(() => {});

  useEffect(() => {
    registerLayers([
      { id: "heat", label: "WCO density (KDE)", visible: true, source: "/gis/kde · relative density" },
      // One point layer; "Colour by" (map legend) draws it by establishment type or Gi* hotspot class.
      { id: "establishments", label: "Establishments", visible: true, source: "/establishments · /gis/hotspots" },
    ]);
    return () => registerLayers([]);
  }, [registerLayers]);
  const visible = (id: string) => layers.find(l => l.id === id)?.visible ?? true;

  // ── Figures ───────────────────────────────────────────────────────────────
  const all = useMemo(() => ests.data ?? [], [ests.data]);
  // Phones: the default city view leaves most sites off-screen behind the summary sheet, so the first
  // Overview visit of a session fits every establishment into the map area above the sheet.
  useEffect(() => {
    if (!map || !all.length || !window.matchMedia("(max-width: 767px)").matches) return;
    try { if (sessionStorage.getItem("atlas.overviewFit")) return; } catch { return; }
    const lats = all.map(e => e.latitude), lngs = all.map(e => e.longitude);
    const t = setTimeout(() => {
      try { sessionStorage.setItem("atlas.overviewFit", "1"); } catch { /* ignore */ }
      import("@/components/workspace/EstablishmentMarkers").then(m => {
        map.fitBounds([[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]],
          { ...m.visibleMapPadding(), maxZoom: 15, animate: false });
      });
    }, 250);   // after the summary sheet has its height
    return () => clearTimeout(t);
  }, [map, all]);
  const hs = useMemo(() => hotspots.data ?? [], [hotspots.data]);
  const byId = useMemo(() => new Map(hs.map(h => [h.establishment_id, h])), [hs]);

  const fig = useMemo(() => {
    if (!all.length || !hs.length) return null;
    const total = hs.reduce((s, h) => s + h.avg_liters, 0);
    // Class whose share of generation most exceeds its share of sites.
    const classes = Object.keys(classLabel).map(type => {
      const sites = all.filter(e => e.type === type).length;
      const gen = hs.filter(h => h.type === type).reduce((s, h) => s + h.avg_liters, 0);
      return { type, sites, siteShare: sites / all.length, genShare: total ? gen / total : 0 };
    }).filter(c => c.sites > 0);
    const lead = [...classes].sort((a, b) => (b.genShare - b.siteShare) - (a.genShare - a.siteShare))[0];
    const hot = hs.filter(h => h.category === "high" || h.category === "medium");
    const brgyCount = new Map<string, number>();
    hot.forEach(h => { const b = h.barangay ?? "—"; brgyCount.set(b, (brgyCount.get(b) ?? 0) + 1); });
    const topBrgy = Array.from(brgyCount.entries()).sort((a, b) => b[1] - a[1])[0];
    // Classes come from the unadjusted z-score (backend _categorize); FDR significance is reported separately.
    const fdr = hs.filter(h => h.significant_fdr && h.gi_star_z > 0).length;
    return { total, withRecords: hs.length, lead, hot: hot.length, high: hot.filter(h => h.category === "high").length, fdr, topBrgy };
  }, [all, hs]);

  const trend = useMemo(() => completeWeeks(weekly.data ?? [], w => w.count), [weekly.data]);
  const fc = useMemo(() => completeWeeks(agg.data ?? [], p => p.establishment_count), [agg.data]);
  const forecastFig = useMemo(() => {
    if (!fc.rows.length) return null;
    const total = fc.rows.reduce((s, p) => s + p.total_predicted_liters, 0);
    const recent = trend.rows.slice(-fc.rows.length);
    const recentTotal = recent.reduce((s, w) => s + w.total_liters, 0);
    return { total, weeks: fc.rows.length, recentWeeks: recent.length,
             change: recent.length === fc.rows.length && recentTotal ? ((total - recentTotal) / recentTotal) * 100 : null,
             first: fc.rows[0], last: fc.rows[fc.rows.length - 1], included: fc.rows[0].establishment_count };
  }, [fc.rows, trend.rows]);

  const latest = trend.rows[trend.rows.length - 1];
  const prev = trend.rows[trend.rows.length - 2];
  const wow = latest && prev && prev.total_liters ? ((latest.total_liters - prev.total_liters) / prev.total_liters) * 100 : null;
  const topHot = useMemo(() => [...hs].sort((a, b) => b.gi_star_z - a.gi_star_z).slice(0, 5), [hs]);
  const cityMax = useMemo(() => Math.max(0, ...hs.map(h => h.avg_liters)), [hs]);
  // Class mix of estimated generation (sum of mean weekly litres per class).
  const mix = useMemo(() => (hs.length ? Object.keys(classLabel).map(type => ({
    key: type, label: classLabel[type], color: classColor[type],
    value: hs.filter(h => h.type === type).reduce((s, h) => s + h.avg_liters * u.factor, 0),
  })).filter(p => p.value > 0) : null), [hs, u.factor]);
  const routes = (saved.data ?? []).slice(0, 3);

  // ── Map ───────────────────────────────────────────────────────────────────
  // Memoized: a new marker array on every render made the map re-publish its counts in a loop,
  // which kept this page re-rendering and blocked navigation away from it.
  const points = useMemo(() => {
    const matches = (id: number, type: string) => {
      const h = byId.get(id);
      switch (filter.kind) {
        case "records": return !!h;
        case "class": return type === filter.type;
        case "hot": return !!h && (h.category === "high" || h.category === "medium");
        default: return true;
      }
    };
    return all.map(e => {
      const h = byId.get(e.id);
      return { id: e.id, name: e.name, type: e.type, latitude: e.latitude, longitude: e.longitude, barangay: e.barangay,
               dim: !matches(e.id, e.type),
               detail: h ? `${fmt(h.avg_liters * u.factor, 1)} ${u.unit} mean · Gi* z ${fmt(h.gi_star_z, 2)}` : "No WCO records" };
    });
  }, [all, byId, filter, u.factor, u.unit]);
  const shownIds = useMemo(() => new Set(points.filter(p => !p.dim).map(p => p.id)), [points]);
  const filterKey = JSON.stringify(filter);
  useEffect(() => {
    if (filter.kind === "none") return;
    const pts = points.filter(p => !p.dim).map(p => [p.latitude, p.longitude] as [number, number]);
    if (pts.length) fitBounds(pts);
    // fit only when the figure filter changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);

  const toggle = (f: Filter) => setFilter(cur => (JSON.stringify(cur) === JSON.stringify(f) ? { kind: "none" } : f));
  // Filtering to hot spots shows the markers by Gi* class (the legend follows); the previous colouring returns
  // when the filter changes again, unless the user picked a colouring in the meantime.
  const colourBeforeHot = useRef<"class" | null>(null);
  useEffect(() => {
    if (filter.kind === "hot") {
      if (markerColor === "class") { colourBeforeHot.current = "class"; setMarkerColor("gi"); }
    } else if (colourBeforeHot.current) {
      colourBeforeHot.current = null;
      setMarkerColor("class");
    }
    // only on filter changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter.kind]);
  // The user switching back to type colours while filtered keeps their choice.
  const prevColour = useRef(markerColor);
  useEffect(() => {
    if (prevColour.current !== markerColor && filter.kind === "hot" && markerColor === "class") colourBeforeHot.current = null;
    prevColour.current = markerColor;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markerColor]);
  // Leaving the Overview while filtered restores the colouring too.
  useEffect(() => () => { if (colourBeforeHot.current) setMarkerColor("class"); }, [setMarkerColor]);
  const on = (f: Filter) => JSON.stringify(filter) === JSON.stringify(f);
  const filterName = filter.kind === "records" ? "with records" : filter.kind === "class" ? classLabel[filter.type] ?? filter.type
    : filter.kind === "hot" ? "hot spots, unadjusted" : "";
  const loadingFigures = (ests.loading && !ests.data) || (hotspots.loading && !hotspots.data);
  const figError = ests.error ?? hotspots.error;

  function exportPDF() {
    if (printing) return;
    const { promise, resolve } = deferred();
    ready.current = resolve;
    setPrinting(true);
    setTimeout(() => ready.current(), 50);
    void printWhenReady(promise, () => setPrinting(false), { bodyClass: "wco-ov-printing", pageCss: `
      @media print {
        @page { margin: 0.8in; size: A4 portrait; }
        body.wco-ov-printing *:not(:has(#overview-print-area)):not(#overview-print-area):not(#overview-print-area *) { display: none !important; }
        body.wco-ov-printing *:has(#overview-print-area) { display: block !important; position: static !important; margin: 0 !important;
          padding: 0 !important; width: auto !important; height: auto !important; overflow: visible !important; background: none !important;
          box-shadow: none !important; border: 0 !important; }
        #overview-print-area { position: static !important; left: auto !important; width: 100% !important; color: #202A25;
          font-family: var(--atlas-font-sans), system-ui, sans-serif; font-size: 11px; }
        #overview-print-area h1 { font-size: 16px; margin: 0 0 2px; } #overview-print-area h2 { font-size: 12px; margin: 14px 0 4px; text-transform: uppercase; letter-spacing: .06em; }
        #overview-print-area table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
        #overview-print-area th, #overview-print-area td { border-bottom: 1px solid #E5ECE7; padding: 3px 6px; text-align: left; }
        #overview-print-area td.n, #overview-print-area th.n { text-align: right; }
        #overview-print-area tr { break-inside: avoid; }
      }` });
  }

  return (
    <>
      {visible("heat") && <HeatLayer opacity={0.6} />}
      {visible("establishments") && markerColor === "gi" && (
        <WorkspaceHotspots publishCounts onlyIds={filter.kind === "none" ? undefined : shownIds}
          onDetails={id => router.push(`/explorer?sel=${id}`)} onRoute={id => router.push(`/routes?mode=tsp&ids=${id}`)} />
      )}
      {visible("establishments") && markerColor === "class" && (
        <EstablishmentMarkers points={points} total={all.length} activeId={selectedId} onPick={id => { select(id); const e = all.find(x => x.id === id); if (e) flyTo(e.latitude, e.longitude, 16); }} />
      )}

      {/* ── The summary sheet: now → who → where → next; each figure filters the map ── */}
      <InfoSheet ref={stripRef} className="ws-strip" title="Summary" icon={LayoutGrid} label="Situation summary"
        folded={stripFolded} onToggle={() => setStripFolded()}
        aside={filter.kind !== "none" ? (
          <>
            <button type="button" className="isheet__filter" onClick={() => setFilter({ kind: "none" })} title="Show all establishments">
              <span className="isheet__filter-pre">Map: </span><b>{filterName}</b><X size={13} strokeWidth={2.2} aria-hidden /><span className="sr-only">, show all</span>
            </button>
            {/* Hand the filtered sites to the route planner as stops. */}
            {shownIds.size > 0 && (
              <Button size="sm" variant="ghost" icon={RouteIcon} title="Open the route planner with these sites as stops"
                aria-label={`Plan a route through these ${shownIds.size} sites`}
                onClick={() => router.push(`/routes?mode=tsp&ids=${Array.from(shownIds).join(",")}`)}>
                <span className="isheet__act-txt">Plan route </span><span className="atlas-mono">{shownIds.size}</span>
              </Button>
            )}
          </>
        ) : undefined}>
        {figError ? <ErrorState message={figError} onRetry={() => { ests.reload(); hotspots.reload(); }} />
          : loadingFigures || !fig ? <div className="stat-grid stat-grid--4">{[0, 1, 2, 3].map(i => <div key={i} className="stat"><Skeleton height={64} /></div>)}</div>
          : (
            <div className="stat-grid stat-grid--4">
              <StatTile emph label="Average weekly WCO" chip={<ProvenanceChip kind="modeled" />}
                value={fmtLTotal(fig.total * u.factor)} unit="L/week"
                onClick={() => toggle({ kind: "records" })} pressed={on({ kind: "records" })} title="Show only establishments with weekly records"
                bar={<Meter value={fig.withRecords} max={all.length} />}
                meta={<><b>{fig.withRecords}</b> of {all.length} sites reporting</>}
                info="Sum of each site's average weekly volume over its recorded weeks: a modeled estimate from establishment type, not a measured volume. The single latest recorded week is under Changes & next. Click to show only sites with records." />
              {fig.lead && (
                <StatTile label={classLabel[fig.lead.type]} chip={<ProvenanceChip kind="modeled" />} value={fmtPct(fig.lead.genShare * 100)} unit="% of WCO"
                  onClick={() => toggle({ kind: "class", type: fig.lead!.type })} pressed={on({ kind: "class", type: fig.lead.type })}
                  title={`Show only ${classLabel[fig.lead.type]} establishments`}
                  bar={mix ? <Segments parts={mix.map(p => ({ value: p.value, color: p.color, emph: p.key === fig.lead!.type }))} /> : undefined}
                  meta={<>from <b>{fmtPct(fig.lead.siteShare * 100)}%</b> of sites</>}
                  info="The type whose share of WCO most exceeds its share of sites. Click to show only this type." />
              )}
              <StatTile label="Hot spots, unadjusted" chip={<ProvenanceChip kind="modeled" detail="Gi* is computed on the modeled weekly volumes." />}
                value={fig.hot} unit="sites"
                onClick={() => toggle({ kind: "hot" })} pressed={on({ kind: "hot" })} title="Show only hot spots (p < 0.05, unadjusted)"
                bar={<Segments total={fig.withRecords} parts={[{ value: fig.high, color: giColor.high }, { value: fig.hot - fig.high, color: giColor.medium }]} />}
                meta={fig.hot ? <><b>{fig.fdr}</b> remain after FDR correction</> : <>none at p &lt; 0.05</>}
                info={`Getis-Ord Gi* at p < 0.05, unadjusted (one test per site, ${fig.withRecords} tests): ${fig.hot} sites, ${fig.high} of them at p < 0.01. `
                  + `After Benjamini–Hochberg FDR correction, ${fig.fdr === 0 ? "none remain" : `${fig.fdr} remain`} significant, so treat these as candidate clusters, not confirmed ones.`
                  + `${fig.topBrgy ? ` Most are in ${fig.topBrgy[0]}.` : ""} Click to show only these sites.`} />
              <StatTile label={`${forecastFig?.weeks ?? FORECAST_WEEKS}-week forecast`} chip={<ProvenanceChip kind="forecast" />}
                href="/forecasting" title="Open Forecasting"
                value={agg.error ? "—" : forecastFig ? fmtLTotal(forecastFig.total) : "…"} unit="L"
                delta={forecastFig?.change != null ? { text: fmtDelta(forecastFig.change), tone: forecastFig.change >= 0 ? "up" : "down" } : undefined}
                bar={fc.rows.length > 1 ? <Columns values={fc.rows.map(p => p.total_predicted_liters)} /> : undefined}
                meta={forecastFig?.change != null ? <>vs last <b>{forecastFig.recentWeeks}</b> recorded weeks</> : forecastFig ? <>covers <b>{forecastFig.included}</b> sites</> : undefined}
                info={agg.error ? `Forecast unavailable: ${agg.error}.` : forecastFig
                  ? `LSTM forecast covering ${forecastFig.included} establishments. Opens Forecasting.` : "Opens Forecasting."} />
            </div>
          )}
      </InfoSheet>

      {/* ── Changes & next ───────────────────────────────────────────────────── */}
      {panelOpen ? (
        <FloatingPanel id="overview-next" title="Changes & next" icon={Clock} anchor="right" initial={{ w: 368 }}
          onClose={() => setPanelOpen(false)}
          actions={<Button size="sm" variant="ghost" icon={FileDown} loading={printing} onClick={exportPDF}
            title="Download the Overview as a PDF report">Report PDF</Button>}>
          <div className="grps cq" style={{ padding: 16 }}>
            {/* Same order as the summary sheet: now → who → where → next. */}
            <section className="grp">
              <h3 className="t-label grp__label">Latest recorded week
                {trend.dropped > 0 && <InfoTip label="About partial weeks">{trend.dropped} partial week{trend.dropped !== 1 ? "s" : ""} left out (fewer than half of the establishments reporting).</InfoTip>}</h3>
              {weekly.error ? <ErrorState message={weekly.error} onRetry={weekly.reload} />
                : !latest ? <Skeleton height={48} />
                : (
                  <dl className="box kv">
                    <dt>Week of {fmtDay(latest.week_date)}</dt>
                    <dd><span className="atlas-mono">{fmt(latest.total_liters, 0)}</span> L</dd>
                    {trend.rows.length >= 2 && <>
                      <dt>Last {Math.min(FORECAST_WEEKS, trend.rows.length)} weeks{fc.rows.length > 0 ? " · then forecast" : ""}</dt>
                      <dd><Sparkline history={trend.rows.slice(-FORECAST_WEEKS).map(w => w.total_liters)}
                        forecast={fc.rows.map(p => p.total_predicted_liters)} unit="L" width={112} height={22} /></dd>
                    </>}
                    <dt>Reporting</dt><dd><span className="atlas-mono">{latest.count}</span> sites</dd>
                    {wow != null && <><dt>vs previous week</dt><dd className={`atlas-mono${wow < 0 ? " t-em" : ""}`}>{wow >= 0 ? "+" : ""}{fmt(wow, 1)}%</dd></>}
                    {wco.data && <>
                      <dt>Last entry</dt><dd>{fmtDay(wco.data.last_updated)}</dd>
                      <dt>Year to date</dt><dd><span className="atlas-mono">{fmt(wco.data.ytd_total_liters, 0)}</span> L</dd>
                    </>}
                  </dl>
                )}
            </section>

            {hs.length >= 2 && mix && (
              <section className="grp">
                <h3 className="t-label grp__label">Mix by type <ProvenanceChip kind="modeled" /></h3>
                <div className="box" style={{ display: "grid", gap: 12 }}>
                  <StackedBar label="Estimated weekly WCO by type" unit={u.short} provenance="modeled" parts={mix} />
                  <MiniHistogram values={hs.map(h => h.avg_liters * u.factor)} unit={u.short}
                    label="Estimated WCO per establishment, L/week" />
                </div>
              </section>
            )}

            <section className="grp">
              <h3 className="t-label grp__label">Strongest hot spots
                <InfoTip label="About this list">Ranked by Getis-Ord Gi* z-score (unadjusted): how strongly a site and its neighbours stand out together, not volume alone. The figure is the z-score; the line under each name gives the barangay and the site&apos;s estimated L/week.</InfoTip></h3>
              {!hotspots.data ? <Skeleton height={80} /> : (
                <ol className="lc-list">
                  {topHot.map(h => (
                    <li key={h.establishment_id}>
                      {/* The value is what the list is ranked by (z); volume stays visible on the second line. */}
                      <ListCard name={h.name} type={h.type} selected={selectedId === h.establishment_id}
                        id={`${h.barangay ? `${h.barangay} · ` : ""}${fmt(h.avg_liters * u.factor, 1)} ${u.short}`}
                        onClick={() => { select(h.establishment_id); flyTo(h.latitude, h.longitude, 17); }}
                        starred={compare.includes(h.establishment_id)}
                        onStar={() => (compare.includes(h.establishment_id) ? removeCompare(h.establishment_id) : addCompare(h.establishment_id))}
                        title={`${h.name} · Gi* z ${fmt(h.gi_star_z, 2)} · ${fmt(h.avg_liters * u.factor, 1)} ${u.short}`}
                        value={fmt(h.gi_star_z, 2)} unit="z"
                        viz={<WcoBar value={h.avg_liters * u.factor} max={cityMax * u.factor} potential={potentialFromGi(h.category)} unit={u.short} width={64} />} />
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <section className="grp">
              <h3 className="t-label grp__label">Forecast <ProvenanceChip kind="forecast" />
                {status.data && (
                  <InfoTip label="About the forecast model">
                    Model {status.data.model_version ?? "none"}
                    {status.data.metrics ? `; 1-week MAE ${fmt(status.data.metrics.mae, 2)} L/week, R² ${fmt(status.data.metrics.r2, 3)} (held-out test)` : ""}
                    {status.data.status === "pending" || status.data.status === "training" ? "; retraining in progress" : ""}.
                    The {FORECAST_WEEKS}-week backtest and its derivation are in Forecasting → Model performance.
                  </InfoTip>
                )}
              </h3>
              {agg.error ? <div className="atlas-soft">{agg.error}</div>
                : !forecastFig ? <Skeleton height={36} />
                : (
                  <dl className="box kv">
                    <dt>Week of {fmtDay(forecastFig.first.week_date)}</dt>
                    <dd><span className="atlas-mono">{fmt(forecastFig.first.total_predicted_liters, 0)}</span> L</dd>
                    <dt>Total to {fmtDay(forecastFig.last.week_date)}</dt>
                    <dd><span className="atlas-mono">{fmt(forecastFig.total, 0)}</span> L</dd>
                    {status.data?.model_version && <>
                      <dt>Model</dt>
                      <dd><span className="atlas-mono">{status.data.model_version}</span>
                        {status.data.metrics && <span className="atlas-soft"> · MAE {fmt(status.data.metrics.mae, 2)} L/wk</span>}</dd>
                    </>}
                  </dl>
                )}
            </section>

            <section className="grp">
              <h3 className="t-label grp__label">Saved routes</h3>
              {saved.error ? <div className="atlas-soft">{saved.error}</div>
                : !saved.data ? <Skeleton height={48} />
                : !routes.length ? <div className="atlas-soft">No saved routes yet. <Link href="/routes">Plan one</Link>.</div>
                : (
                  <ul className="lc-list">
                    {routes.map(r => (
                      <li key={r.id}>
                        <ListCard name={r.name} icon={RouteIcon} id={`#${r.id} · ${r.total_establishments} stops`}
                          title={`${r.name} · ${fmt(r.total_wco_liters, 0)} L · open in Route Optimization`}
                          onClick={() => router.push(`/routes?mode=history&load=${r.id}`)}
                          value={fmt(r.total_distance_km, 1)} unit="km" />
                      </li>
                    ))}
                  </ul>
                )}
            </section>
          </div>
        </FloatingPanel>
      ) : (
        <div className="atlas ws-reopen">
          <Button size="sm" icon={Clock} onClick={() => setPanelOpen(true)}>Changes &amp; next</Button>
        </div>
      )}

      {/* ── PDF report (off-screen while printing) ────────────────────────── */}
      {printing && fig && (
        <div id="overview-print-area" className="wco-print-copy" aria-hidden>
          <h1>ATLAS overview: waste cooking oil, Batangas City</h1>
          <div>Generated {new Date().toLocaleString("en-PH")} · volumes are synthetic estimates (MODELED); forecasts are LSTM output (FORECAST).</div>
          <h2>Summary</h2>
          <table><tbody>
            <tr><td>Estimated generation</td><td className="n">{fmt(fig.total * u.factor, 0)} {u.unit}</td><td>{fig.withRecords} of {all.length} establishments with records</td></tr>
            {fig.lead && <tr><td>{classLabel[fig.lead.type]}</td><td className="n">{fmt(fig.lead.genShare * 100, 0)}% of generation</td><td>{fmt(fig.lead.siteShare * 100, 0)}% of sites</td></tr>}
            <tr><td>Hot spots (Gi*, p &lt; 0.05, unadjusted)</td><td className="n">{fig.hot}</td><td>{fig.high} at p &lt; 0.01; {fig.fdr} after FDR correction</td></tr>
            {forecastFig && <tr><td>Forecast, next {forecastFig.weeks} weeks</td><td className="n">{fmt(forecastFig.total, 0)} L</td><td>{forecastFig.included} establishments</td></tr>}
          </tbody></table>
          {summary.data && <>
            <h2>By class</h2>
            <table><thead><tr><th>Class</th><th className="n">Establishments</th><th className="n">Mean L/week</th><th className="n">Total L/week</th></tr></thead>
              <tbody>{summary.data.by_type.map(t => <tr key={t.type}><td>{classLabel[t.type] ?? t.type}</td><td className="n">{t.count}</td><td className="n">{fmt(t.avg_liters_per_week, 1)}</td><td className="n">{fmt(t.total_liters_per_week, 1)}</td></tr>)}</tbody></table>
          </>}
          <h2>Strongest hot spots</h2>
          <table><thead><tr><th>Establishment</th><th>Barangay</th><th className="n">Gi* z</th><th className="n">Mean L/week</th></tr></thead>
            <tbody>{topHot.map(h => <tr key={h.establishment_id}><td>{h.name}</td><td>{h.barangay ?? "—"}</td><td className="n">{fmt(h.gi_star_z, 2)}</td><td className="n">{fmt(h.avg_liters, 1)}</td></tr>)}</tbody></table>
          <h2>Weekly totals (last {Math.min(COMPARE_WEEKS, trend.rows.length)} complete weeks)</h2>
          <table><thead><tr><th>Week</th><th className="n">Total L</th><th className="n">Reporting</th></tr></thead>
            <tbody>{trend.rows.slice(-COMPARE_WEEKS).map(w => <tr key={w.week_date}><td>{w.week_date}</td><td className="n">{fmt(w.total_liters, 1)}</td><td className="n">{w.count}</td></tr>)}</tbody></table>
          {fc.rows.length > 0 && <>
            <h2>City forecast</h2>
            <table><thead><tr><th>Week</th><th className="n">Predicted L</th><th className="n">Establishments</th></tr></thead>
              <tbody>{fc.rows.map(p => <tr key={p.week_date}><td>{p.week_date}</td><td className="n">{fmt(p.total_predicted_liters, 1)}</td><td className="n">{p.establishment_count}</td></tr>)}</tbody></table>
          </>}
        </div>
      )}
    </>
  );
}

"use client";

/**
 * Analytics module: six charts from existing endpoints, each with real axes,
 * units and a source caption. Each chart can expand into a large, resizable
 * panel that also lists its values as a table.
 *
 * Cross-filtering the map (click a bar):
 *   class distribution → class · generation by barangay → barangay ·
 *   hot-spot summary → Gi* category · saved-route efficiency → draws that route.
 * The weekly trend and forecast charts are city totals (no per-establishment
 * breakdown in those endpoints), so they do not filter the map; their captions say so.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, Maximize2, X } from "lucide-react";
import {
  FORECAST_WEEKS, completeWeeks, useAggregateForecast, useEstablishments, useHotspots, useSavedRoutes, useWeeklyTotals,
  type SavedRoute,
} from "@/lib/data";
import { useVolumeUnit } from "@/lib/prefs";
import { chart as C, classColor, classLabel, giColor } from "@/lib/ui/tokens";
import { G, chartDefs } from "@/components/ui/chartDefs";
import { Button, IconButton } from "@/components/ui/Button";
import { ProvenanceChip, type Provenance } from "@/components/ui/Chip";
import { FloatingPanel } from "@/components/ui/FloatingPanel";
import { fmt } from "@/components/ui/Readout";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import DocPanel from "@/components/workspace/DocPanel";
import { InfoTip } from "@/components/ui/InfoTip";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { PageHeader } from "@/components/ui/PageHeader";
import { MTh } from "@/components/ui/DataTable";
import { fmtDate, fmtDay, fmtEff, fmtKm, fmtLWeek, fmtPct } from "@/lib/format";
import { useChartMotion } from "@/lib/ui/chart-motion";

const EstablishmentMarkers = dynamic(() => import("@/components/workspace/EstablishmentMarkers"), { ssr: false });
const PlannedRoute = dynamic(() => import("@/components/workspace/RouteLayers").then(m => m.PlannedRoute), { ssr: false });
const ForecastSeries = dynamic(() => import("@/components/forecast/ForecastSeries"), { ssr: false, loading: () => <Skeleton height={200} /> });

type ChartId = "class" | "barangay" | "trend" | "forecast" | "gi" | "routes";
type SectionId = "composition" | "time" | "hotspots";
/** At most 2–3 charts per section (Update 5). */
const SECTIONS: { id: SectionId; title: string; charts: ChartId[] }[] = [
  { id: "composition", title: "Composition", charts: ["class", "barangay"] },
  { id: "time", title: "Over time", charts: ["trend", "forecast"] },
  { id: "hotspots", title: "Hot spots and routes", charts: ["gi", "routes"] },
];
type Filter = { kind: "none" } | { kind: "class"; type: string } | { kind: "brgy"; name: string } | { kind: "gi"; cat: string } | { kind: "route"; id: number };

const GI_ORDER = ["high", "medium", "low", "coldspot"] as const;
const GI_TEXT: Record<string, string> = { high: "Hot spot, p < 0.01 (unadjusted)", medium: "Hot spot, p < 0.05 (unadjusted)", low: "Not significant", coldspot: "Cold spot, p < 0.05 (unadjusted)" };
/** Short axis labels (the full wording is in the tooltip and the values table). */
const GI_SHORT: Record<string, string> = { high: "Hot 99%", medium: "Hot 95%", low: "Not sig.", coldspot: "Cold 95%" };
const axis = { fontSize: 11, fill: C.axis };
const tip = { fontSize: 12, borderRadius: 8, border: `1px solid ${C.tooltipBorder}`, boxShadow: "0 8px 24px -10px rgba(18,61,50,0.3)", fontVariantNumeric: "tabular-nums" as const };
const shortDate = (d: string) => fmtDay(d);

export default function AnalyticsModule() {
  const u = useVolumeUnit();
  const chartMotion = useChartMotion();
  const { select, selectedId, flyTo } = useWorkspace();
  const ests = useEstablishments();
  const hotspots = useHotspots();
  const weekly = useWeeklyTotals(52);
  const agg = useAggregateForecast(FORECAST_WEEKS);
  const saved = useSavedRoutes();
  const [filter, setFilter] = useState<Filter>({ kind: "none" });
  const [expanded, setExpanded] = useState<ChartId | null>(null);
  const { registerLayers } = useWorkspace();
  useEffect(() => { registerLayers([]); }, [registerLayers]);

  const all = useMemo(() => ests.data ?? [], [ests.data]);
  const hs = useMemo(() => (hotspots.data ?? []).filter(h => !ests.data || all.some(e => e.id === h.establishment_id)), [hotspots.data, ests.data, all]);
  const byId = useMemo(() => new Map(hs.map(h => [h.establishment_id, h])), [hs]);
  const totalGen = hs.reduce((s, h) => s + h.avg_liters, 0);

  // ── Chart data (frontend arithmetic on API data) ──────────────────────────
  const classData = useMemo(() => Object.keys(classLabel).map(type => {
    const sites = all.filter(e => e.type === type).length;
    const gen = hs.filter(h => h.type === type).reduce((s, h) => s + h.avg_liters, 0);
    return { type, label: classLabel[type], sites, sitesPct: all.length ? (sites / all.length) * 100 : 0,
             genPct: totalGen ? (gen / totalGen) * 100 : 0, gen: gen * u.factor };
  }).filter(c => c.sites > 0), [all, hs, totalGen, u.factor]);

  const brgyData = useMemo(() => {
    const m = new Map<string, { total: number; n: number }>();
    hs.forEach(h => { const k = h.barangay ?? "—"; const v = m.get(k) ?? { total: 0, n: 0 }; v.total += h.avg_liters; v.n++; m.set(k, v); });
    return Array.from(m.entries()).map(([name, v]) => ({ name, total: v.total * u.factor, n: v.n })).sort((a, b) => b.total - a.total);
  }, [hs, u.factor]);

  const trend = useMemo(() => completeWeeks(weekly.data ?? [], w => w.count), [weekly.data]);
  const fc = useMemo(() => completeWeeks(agg.data ?? [], p => p.establishment_count), [agg.data]);
  const giData = useMemo(() => GI_ORDER.map(cat => ({ cat, label: GI_TEXT[cat], short: GI_SHORT[cat], n: hs.filter(h => h.category === cat).length })), [hs]);
  const routeData = useMemo(() => (saved.data ?? []).filter(r => r.total_distance_km > 0).slice(0, 12).map(r => ({
    id: r.id, label: `#${r.id}`, name: r.name, lpk: r.total_wco_liters / r.total_distance_km, km: r.total_distance_km,
    l: r.total_wco_liters, stops: r.total_establishments,
  })).reverse(), [saved.data]);

  // ── Map cross-filter ──────────────────────────────────────────────────────
  const route: SavedRoute | undefined = filter.kind === "route" ? saved.data?.find(r => r.id === filter.id) : undefined;
  const routeStops = useMemo(() => new Set((route?.stops_json ?? []).map(s => s.establishment_id)), [route]);
  // Memoized so the map does not re-publish counts on every render (see EstablishmentMarkers).
  const points = useMemo(() => {
    const matches = (e: { id: number; type: string; barangay: string | null }) => {
      const h = byId.get(e.id);
      switch (filter.kind) {
        case "class": return e.type === filter.type;
        case "brgy": return (e.barangay ?? "—") === filter.name;
        case "gi": return h?.category === filter.cat;
        case "route": return routeStops.has(e.id);
        default: return true;
      }
    };
    return all.map(e => ({
      id: e.id, name: e.name, type: e.type, latitude: e.latitude, longitude: e.longitude, barangay: e.barangay, dim: !matches(e),
      detail: byId.get(e.id) ? `${fmt(byId.get(e.id)!.avg_liters * u.factor, 1)} ${u.unit} mean` : "No WCO records",
    }));
  }, [all, byId, filter, routeStops, u.factor, u.unit]);
  const toggle = (f: Filter) => setFilter(cur => (JSON.stringify(cur) === JSON.stringify(f) ? { kind: "none" } : f));
  const filterText = filter.kind === "class" ? classLabel[filter.type] : filter.kind === "brgy" ? `Barangay ${filter.name}`
    : filter.kind === "gi" ? GI_TEXT[filter.cat] : filter.kind === "route" ? `Saved route #${filter.id}` : null;

  // ── Charts ────────────────────────────────────────────────────────────────
  // caption = method note (InfoTip beside the title); short = the one quantifying line under the chart.
  const fdrHot = hs.filter(h => h.significant_fdr && h.gi_star_z > 0).length;
  const meta: Record<ChartId, { title: string; prov: Provenance[]; caption: ReactNode; short?: ReactNode; loading: boolean; error?: string; empty: boolean; reload: () => void }> = {
    class: { title: "Type distribution", prov: ["modeled"], loading: !ests.data || !hotspots.data, error: ests.error ?? hotspots.error, empty: !classData.length, reload: () => { ests.reload(); hotspots.reload(); },
      caption: <>Share of active establishments and of estimated weekly WCO generation, per establishment type. Source: /establishments, /gis/hotspots.</> },
    barangay: { title: "Estimated WCO by barangay", prov: ["modeled"], loading: !hotspots.data, error: hotspots.error, empty: !brgyData.length, reload: hotspots.reload,
      caption: <>Sum of the establishments&apos; estimated weekly WCO (mean of weekly records), L/week. Source: /gis/hotspots.</> },
    trend: { title: "Weekly trend", prov: ["modeled"], loading: !weekly.data, error: weekly.error, empty: trend.rows.length < 2, reload: weekly.reload,
      short: <><span className="t-mono-sm">{trend.rows.length}</span> complete weeks{trend.dropped ? <> · <span className="t-mono-sm">{trend.dropped}</span> partial left out</> : null}</>,
      caption: <>City total recorded WCO per week (L/week), last {trend.rows.length} complete weeks{trend.dropped ? ` (${trend.dropped} partial left out)` : ""}. City-wide only, so it does not filter the map. Source: /wco/weekly-totals.</> },
    forecast: { title: `${FORECAST_WEEKS}-week forecast vs recorded`, prov: ["modeled", "forecast"], loading: !weekly.data || (!agg.data && !agg.error), error: weekly.error, empty: trend.rows.length < 2, reload: () => { weekly.reload(); agg.reload(); },
      short: agg.error ? <>Forecast unavailable: {agg.error}</> : fc.rows[0] ? <><span className="t-mono-sm">{fc.rows[0].establishment_count}</span> establishments forecast</> : undefined,
      caption: <>Recorded city weeks (solid) and the LSTM aggregate forecast (dashed){fc.rows[0] ? ` for ${fc.rows[0].establishment_count} establishments` : ""}.{agg.error ? ` Forecast unavailable: ${agg.error}.` : ""} City-wide only. Source: /wco/weekly-totals, /forecast/aggregate.</> },
    gi: { title: "Hot-spot summary", prov: ["modeled"], loading: !hotspots.data, error: hotspots.error, empty: !hs.length, reload: hotspots.reload,
      short: <><span className="t-mono-sm">{fdrHot}</span> hot spots significant after FDR</>,
      caption: <>Establishments per Getis-Ord Gi* class (classes use unadjusted p-values; {fdrHot} hot spots stay significant after Benjamini–Hochberg FDR correction). Source: /gis/hotspots.</> },
    routes: { title: "Saved-route efficiency", prov: ["road", "estimate"], loading: !saved.data, error: saved.error, empty: !routeData.length, reload: saved.reload,
      short: <>Latest <span className="t-mono-sm">{routeData.length}</span> saved routes · L/week per km</>,
      caption: <>Estimated weekly WCO potential of the stops per km of route (route total L/week ÷ route distance), latest {routeData.length} saved routes. These are estimates, not collected volumes. Source: /routes/saved.</> },
  };

  function chart(id: ChartId, h: number): ReactNode {
    switch (id) {
      case "class": return (
        <ResponsiveContainer width="100%" height={h}>
          <BarChart data={classData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }} barGap={2}>
            {chartDefs()}
            <CartesianGrid stroke={C.grid} strokeDasharray="3 4" vertical={false} />
            <XAxis dataKey="label" tick={axis} tickLine={false} stroke={C.grid} />
            <YAxis tick={axis} width={36} axisLine={false} tickLine={false} unit="%" />
            <Tooltip contentStyle={tip} formatter={(v: number, n: string) => [`${fmt(v, 1)}%`, n]} cursor={{ fill: C.cursor }} />
            <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v: string) => <span style={{ color: "var(--atlas-ink)" }}>{v}</span>} />
            <Bar dataKey="sitesPct" name="% of sites" fill={C.baseline} radius={[3, 3, 0, 0]} cursor="pointer" {...chartMotion}
              onClick={(d: { type: string }) => toggle({ kind: "class", type: d.type })} />
            <Bar dataKey="genPct" name="% of estimated WCO (type colour)" fill={C.barStrong} radius={[3, 3, 0, 0]} cursor="pointer" {...chartMotion}
              onClick={(d: { type: string }) => toggle({ kind: "class", type: d.type })}>
              {classData.map(c => <Cell key={c.type} fill={classColor[c.type]} fillOpacity={filter.kind === "class" && filter.type !== c.type ? 0.35 : 1} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      );
      case "barangay": return (
        <ResponsiveContainer width="100%" height={Math.max(h, brgyData.length * 18 + 30)}>
          <BarChart data={brgyData} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 0 }} barCategoryGap={2}>
            {chartDefs()}
            <CartesianGrid stroke={C.grid} strokeDasharray="3 4" horizontal={false} />
            <XAxis type="number" tick={axis} tickLine={false} stroke={C.grid} />
            <YAxis type="category" dataKey="name" tick={axis} width={124} axisLine={false} tickLine={false} interval={0} />
            <Tooltip contentStyle={tip} cursor={{ fill: C.cursor }}
              formatter={(v: number, _n, p: { payload?: { n: number } }) => [`${fmt(v, 1)} ${u.unit} · ${p.payload?.n ?? 0} establishments`, "Total"]} />
            <Bar dataKey="total" radius={[0, 3, 3, 0]} cursor="pointer" {...chartMotion}
              onClick={(d: { name: string }) => toggle({ kind: "brgy", name: d.name })}>
              {brgyData.map(b => <Cell key={b.name} fill={filter.kind === "brgy" ? (filter.name === b.name ? C.barStrong : C.barSoft) : G.grove} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      );
      case "trend": return (
        <ResponsiveContainer width="100%" height={h}>
          <AreaChart data={trend.rows} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
            {chartDefs()}
            <CartesianGrid stroke={C.grid} strokeDasharray="3 4" vertical={false} />
            <XAxis dataKey="week_date" tick={axis} tickFormatter={shortDate} interval="preserveStartEnd" minTickGap={28} tickLine={false} stroke={C.grid} />
            <YAxis tick={axis} width={52} axisLine={false} tickLine={false} tickFormatter={v => fmt(v, 0)} />
            <Tooltip contentStyle={tip} labelFormatter={l => `Week of ${shortDate(String(l))}`}
              formatter={(v: number, _n, p: { payload?: { count: number } }) => [`${fmt(v, 1)} L/week · ${p.payload?.count ?? 0} reporting`, "City total"]} />
            <Area type="monotone" dataKey="total_liters" stroke={C.recorded} strokeWidth={2.2} fill={G.groveArea} dot={false} activeDot={{ r: 4, fill: C.recorded, stroke: "#fff", strokeWidth: 2 }} {...chartMotion} />
          </AreaChart>
        </ResponsiveContainer>
      );
      case "forecast": return (
        <ForecastSeries height={h} history={trend.rows.slice(-26).map(w => ({ week: w.week_date, value: w.total_liters }))}
          forecast={fc.rows.map(p => ({ week: p.week_date, value: p.total_predicted_liters }))} />
      );
      case "gi": return (
        <ResponsiveContainer width="100%" height={h}>
          <BarChart data={giData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
            {chartDefs()}
            <CartesianGrid stroke={C.grid} strokeDasharray="3 4" vertical={false} />
            <XAxis dataKey="short" tick={axis} tickLine={false} stroke={C.grid} interval={0} />
            <YAxis allowDecimals={false} tick={axis} width={30} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={tip} cursor={{ fill: C.cursor }} formatter={(v: number) => [`${v} establishments`, "Count"]}
              labelFormatter={(_l, p) => (p?.[0]?.payload as { label?: string } | undefined)?.label ?? ""} />
            <Bar dataKey="n" radius={[3, 3, 0, 0]} cursor="pointer" {...chartMotion} onClick={(d: { cat: string }) => toggle({ kind: "gi", cat: d.cat })}>
              {giData.map(g => <Cell key={g.cat} fill={giColor[g.cat]} fillOpacity={filter.kind === "gi" && filter.cat !== g.cat ? 0.35 : 1} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      );
      case "routes": return (
        <ResponsiveContainer width="100%" height={h}>
          <BarChart data={routeData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
            {chartDefs()}
            <CartesianGrid stroke={C.grid} strokeDasharray="3 4" vertical={false} />
            <XAxis dataKey="label" tick={axis} tickLine={false} stroke={C.grid} />
            <YAxis tick={axis} width={40} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={tip} cursor={{ fill: C.cursor }}
              labelFormatter={(l: string) => routeData.find(r => r.label === l)?.name ?? l}
              formatter={(v: number, _n: string, p: { payload?: { km: number; l: number; stops: number } }) =>
                [`${fmt(v, 1)} L/week per km · ${fmt(p.payload?.l, 0)} L/week over ${fmt(p.payload?.km, 1)} km · ${p.payload?.stops} stops`, "Efficiency"]} />
            <Bar dataKey="lpk" radius={[3, 3, 0, 0]} cursor="pointer" {...chartMotion} onClick={(d: { id: number }) => toggle({ kind: "route", id: d.id })}>
              {routeData.map(r => <Cell key={r.id} fill={filter.kind === "route" ? (filter.id === r.id ? C.barStrong : C.barSoft) : G.grove} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      );
    }
  }

  function table(id: ChartId): ReactNode {
    const T = ({ head, rows }: { head: (string | [string, string])[]; rows: (string | number)[][] }) => (
      <table className="ws-metrics" aria-label="Chart values">
        <thead><tr>{head.map((h, i) => { const [l, u] = typeof h === "string" ? [h, ""] : h; return <MTh key={l + u} label={l} unit={u} align={i === 0 ? "left" : "right"} />; })}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} data-align={j === 0 ? "left" : "right"}>{c}</td>)}</tr>)}</tbody>
      </table>
    );
    switch (id) {
      case "class": return <T head={["Type", "Sites", ["Sites", "%"], ["Total", "L/week"], ["Est. WCO", "%"]]} rows={classData.map(c => [c.label, c.sites, fmtPct(c.sitesPct), fmtLWeek(c.gen), fmtPct(c.genPct)])} />;
      case "barangay": return <T head={["Barangay", "Establishments", ["Total", "L/week"]]} rows={brgyData.map(b => [b.name, b.n, fmtLWeek(b.total)])} />;
      case "trend": return <T head={["Week", ["Total", "L/week"], "Reporting"]} rows={trend.rows.map(w => [fmtDate(w.week_date), fmtLWeek(w.total_liters), w.count])} />;
      case "forecast": return <T head={["Week", ["Predicted", "L/week"], "Establishments"]} rows={fc.rows.map(p => [fmtDate(p.week_date), fmtLWeek(p.total_predicted_liters), p.establishment_count])} />;
      case "gi": return <T head={["Gi* class", "Establishments"]} rows={giData.map(g => [g.label, g.n])} />;
      case "routes": return <T head={["Route", "Stops", ["Distance", "km"], ["Est. WCO", "L/week"], ["Efficiency", "L/week·km⁻¹"]]} rows={[...routeData].reverse().map(r => [r.name, r.stops, fmtKm(r.km), fmtLWeek(r.l), fmtEff(r.lpk)])} />;
    }
  }

  function body(id: ChartId, h: number) {
    const m = meta[id];
    if (m.error) return <ErrorState message={m.error} onRetry={m.reload} />;
    if (m.loading) return <Skeleton height={h} />;
    if (m.empty) return <EmptyState title="No data yet">{id === "routes" ? "Compute or save a route in Route Optimization." : "Add weekly WCO records first."}</EmptyState>;
    return chart(id, h);
  }

  // One key finding per section, computed from the same API data as the charts.
  const findings: Record<SectionId, ReactNode> = (() => {
    const lead = [...classData].sort((a, b) => (b.genPct - b.sitesPct) - (a.genPct - a.sitesPct))[0];
    const recent = trend.rows.slice(-fc.rows.length);
    const fcMean = fc.rows.length ? fc.rows.reduce((s, p) => s + p.total_predicted_liters, 0) / fc.rows.length : null;
    const recMean = recent.length ? recent.reduce((s, w) => s + w.total_liters, 0) / recent.length : null;
    const hot = hs.filter(h => h.category === "high" || h.category === "medium");
    const hotGen = hot.reduce((s, h) => s + h.avg_liters, 0);
    return {
      composition: lead && totalGen ? <><strong>{lead.label}</strong> establishments produce <strong className="atlas-mono">{fmt(lead.genPct, 0)}%</strong> of the estimated weekly WCO from <span className="atlas-mono">{fmt(lead.sitesPct, 0)}%</span> of sites{brgyData[0] ? <>; the top barangay, <strong>{brgyData[0].name}</strong>, accounts for <span className="atlas-mono">{fmt((brgyData[0].total / (totalGen * u.factor)) * 100, 0)}%</span>.</> : "."}</> : null,
      time: fcMean != null && recMean ? <>The next <span className="atlas-mono">{fc.rows.length}</span> weeks average <strong className="atlas-mono">{fmt(fcMean, 0)} L/week</strong>, <strong className="atlas-mono">{fcMean >= recMean ? "+" : ""}{fmt(((fcMean - recMean) / recMean) * 100, 1)}%</strong> vs the last <span className="atlas-mono">{recent.length}</span> recorded weeks (<span className="atlas-mono">{fmt(recMean, 0)}</span> L/week).</> : null,
      hotspots: hs.length && totalGen ? <><strong className="atlas-mono">{hot.length}</strong> hot spots (Gi*, p &lt; 0.05, unadjusted), <span className="atlas-mono">{fmt((hot.length / hs.length) * 100, 0)}%</span> of establishments with records, produce <strong className="atlas-mono">{fmt((hotGen / totalGen) * 100, 0)}%</strong> of the estimated weekly WCO.</> : null,
    };
  })();

  return (
    <>
      <EstablishmentMarkers points={points} total={all.length} fitKey={JSON.stringify(filter)} fitOnMount activeId={selectedId}
        onPick={id => { select(id); const e = all.find(x => x.id === id); if (e) flyTo(e.latitude, e.longitude, 16); }} />
      {route && (
        <PlannedRoute depot={{ lat: route.depot_lat, lng: route.depot_lng }} depotName={route.depot_name}
          stops={route.stops_json ?? []} geometry={route.geometry_json} fitKey={`an-${route.id}`} />
      )}

      {/* 560 px "wide" panel: the map it filters stays in view, and the charts stack in one column. */}
      <DocPanel mode="wide" label="Analytics" collapsible>
        <div className="est-page">
          <PageHeader title="Analytics"
            context={filterText ? `Map filtered to ${filterText}` : "All establishments"}
            secondary={filterText ? <Button size="sm" variant="ghost" icon={X} onClick={() => setFilter({ kind: "none" })}>Clear filter</Button> : undefined}>
            <span className="t-meta" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Click a bar to filter the map
              <InfoTip label="Cross-filtering">Click a bar in the type, barangay or hot-spot charts to filter the map; click a saved route to draw it. The trend and forecast charts are city totals and do not filter.</InfoTip></span>
          </PageHeader>
          {SECTIONS.map(sec => (
            <section key={sec.id} className="an-sec" aria-label={sec.title}>
              <h2 className="t-label an-sec__title">{sec.title}</h2>
              {findings[sec.id] && (
                <div className="an-finding s-raised" role="note">
                  <span className="t-label">Key finding:</span>
                  <span className="an-finding__text">{findings[sec.id]}</span>
                </div>
              )}
              <div className="ws-charts">
                {sec.charts.map(id => (
                  <section key={id} className="grp" aria-label={meta[id].title}>
                    <div className="grp__label" style={{ justifyContent: "space-between" }}>
                      <span style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                        <h3 className="t-label" style={{ margin: 0 }}>{meta[id].title}</h3>
                        {meta[id].prov.map(p => <ProvenanceChip key={p} kind={p} />)}
                        <InfoTip label={`About ${meta[id].title}`}>{meta[id].caption}{meta[id].short ? <> ({meta[id].short})</> : null}</InfoTip>
                      </span>
                      <IconButton size="sm" icon={Maximize2} label={`Expand ${meta[id].title}`} onClick={() => setExpanded(id)} />
                    </div>
                    <div className="box ws-chart s-flat" style={{ display: "grid", gap: 6 }}>
                      {body(id, 170)}
                    </div>
                  </section>
                ))}
              </div>
            </section>
          ))}
        </div>
      </DocPanel>
      {expanded && (
        <FloatingPanel id="analytics-expanded" title={meta[expanded].title} icon={BarChart3} anchor="right" resizable
          initial={{ w: 760, h: 560 }} onClose={() => setExpanded(null)}>
          <div style={{ padding: 12, display: "grid", gap: 10 }}>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>{meta[expanded].prov.map(p => <ProvenanceChip key={p} kind={p} />)}
              <InfoTip label={`About ${meta[expanded].title}`}>{meta[expanded].caption}</InfoTip></div>
            {body(expanded, 340)}
            {!meta[expanded].loading && !meta[expanded].error && !meta[expanded].empty && table(expanded)}
          </div>
        </FloatingPanel>
      )}
    </>
  );
}

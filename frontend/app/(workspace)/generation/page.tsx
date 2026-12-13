"use client";

/**
 * WCO Generation module. Everything is MODELED (synthetic weekly records).
 * The per-establishment value is the mean of its weekly records (/gis/hotspots
 * avg_liters, L/week, the only unit).
 *
 *  - Distribution: histogram of the per-establishment means ("nice" bin widths)
 *  - By class: strip plot (one dot per establishment) with the class median
 *  - Ranking: all establishments with records, largest first
 *  - Map: proportional symbols (area ∝ value) on the shared map
 * Cross-filtering: a histogram bin, a class row or a ranking row selects
 * establishments; the map dims the rest and the ranking narrows to them.
 */
import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { completeWeeks, useEstablishments, useHotspots, useWeeklyTotals } from "@/lib/data";
import { useVolumeUnit } from "@/lib/prefs";
import { chart as C, classColor, classLabel, color } from "@/lib/ui/tokens";
import { G, chartDefs } from "@/components/ui/chartDefs";
import { median, niceStep, useElementWidth } from "@/lib/ui/use-width";
import { Chip, ProvenanceChip } from "@/components/ui/Chip";
import { FilterContainer, FilterField, type ActiveFilter } from "@/components/ui/Filters";
import { GroupBox, StatTile } from "@/components/ui/GroupBox";
import { PageHeader } from "@/components/ui/PageHeader";
import { fmt } from "@/components/ui/Readout";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import DocPanel from "@/components/workspace/DocPanel";
import { InfoTip } from "@/components/ui/InfoTip";
import { StackedBar, WcoBar, potentialFromGi } from "@/components/ui/MiniViz";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { DataTable, MTh, NameCell, type Column } from "@/components/ui/DataTable";
import { fmtDay, fmtLTotal, fmtLWeek, fmtPct } from "@/lib/format";
import { useChartMotion } from "@/lib/ui/chart-motion";

const EstablishmentMarkers = dynamic(() => import("@/components/workspace/EstablishmentMarkers"), { ssr: false });
const HeatLayer = dynamic(() => import("@/components/workspace/HeatLayer"), { ssr: false });

const ESTIMATE_INFO = "Modeled synthetic estimate based on establishment type, not a measured or collected volume.";

type Sel = { kind: "none" } | { kind: "bin"; lo: number; hi: number } | { kind: "class"; type: string };
interface Row { id: number; name: string; type: string; barangay: string | null; value: number; weeks: number; lat: number; lng: number }

export default function GenerationModule() {
  const u = useVolumeUnit();
  const chartMotion = useChartMotion();
  const { select, selectedId, flyTo, registerLayers, layers } = useWorkspace();
  const ests = useEstablishments();
  const hotspots = useHotspots();
  const [sel, setSel] = useState<Sel>({ kind: "none" });
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    registerLayers([
      { id: "symbols", label: "Generation (proportional symbols)", visible: true, source: "/gis/hotspots · mean L/week" },
      { id: "heat", label: "WCO density (KDE)", visible: false, source: "/gis/kde · relative density" },
    ]);
    return () => registerLayers([]);
  }, [registerLayers]);
  const visible = (id: string) => layers.find(l => l.id === id)?.visible ?? id === "symbols";

  const activeIds = useMemo(() => new Set((ests.data ?? []).map(e => e.id)), [ests.data]);
  const rows: Row[] = useMemo(() => (hotspots.data ?? [])
    .filter(h => !ests.data || activeIds.has(h.establishment_id))
    .map(h => ({ id: h.establishment_id, name: h.name, type: h.type, barangay: h.barangay, value: h.avg_liters * u.factor,
                 weeks: h.record_count, lat: h.latitude, lng: h.longitude }))
    .sort((a, b) => b.value - a.value), [hotspots.data, ests.data, activeIds, u.factor]);

  const max = rows.length ? rows[0].value : 0;
  const cat = useMemo(() => new Map((hotspots.data ?? []).map(h => [h.establishment_id, h.category])), [hotspots.data]);
  const step = niceStep(max, 10);
  const bins = useMemo(() => {
    const n = Math.max(1, Math.ceil(max / step) || 1);
    const out = Array.from({ length: n }, (_, i) => ({ lo: i * step, hi: (i + 1) * step, count: 0, label: "" }));
    rows.forEach(r => { const i = Math.min(n - 1, Math.floor(r.value / step)); out[i].count++; });
    out.forEach(b => { b.label = `${fmt(b.lo, step < 1 ? 1 : 0)}–${fmt(b.hi, step < 1 ? 1 : 0)}`; });
    return out;
  }, [rows, max, step]);

  const inSel = (r: Row) =>
    sel.kind === "bin" ? (r.value >= sel.lo && (r.value < sel.hi || (sel.hi >= max && r.value <= sel.hi)))
    : sel.kind === "class" ? r.type === sel.type : true;
  const chosen = rows.filter(inSel);
  const stats = (list: Row[]) => ({
    n: list.length, total: list.reduce((s, r) => s + r.value, 0),
    mean: list.length ? list.reduce((s, r) => s + r.value, 0) / list.length : null, median: median(list.map(r => r.value)),
  });
  const S = stats(chosen);

  const byClass = Object.keys(classLabel).map(type => {
    const list = rows.filter(r => r.type === type);
    return { type, list, ...stats(list) };
  }).filter(c => c.n > 0);

  // Map symbols: area proportional to the value (radius ∝ √value), 3–16 px.
  // Memoized so the map does not re-publish counts on every render (see EstablishmentMarkers).
  const points = useMemo(() => rows.map(r => {
    const on = sel.kind === "bin" ? (r.value >= sel.lo && (r.value < sel.hi || (sel.hi >= max && r.value <= sel.hi)))
      : sel.kind === "class" ? r.type === sel.type : true;
    return {
      id: r.id, name: r.name, type: r.type, latitude: r.lat, longitude: r.lng, barangay: r.barangay,
      r: max ? 3 + 13 * Math.sqrt(r.value / max) : 6, dim: !on,
      detail: `${fmt(r.value, 1)} ${u.unit} mean · ${r.weeks} weeks`,
    };
  }), [rows, sel, max, u.unit]);
  const fitKey = JSON.stringify(sel);
  const selLabel = sel.kind === "bin" ? `${fmt(sel.lo, 1)}–${fmt(sel.hi, 1)} ${u.unit}` : sel.kind === "class" ? classLabel[sel.type] : null;
  const list = showAll ? chosen : chosen.slice(0, 25);
  const error = ests.error ?? hotspots.error;
  const weekly = useWeeklyTotals(26);
  const trend = useMemo(() => completeWeeks(weekly.data ?? [], w => w.count), [weekly.data]);
  const active: ActiveFilter[] = sel.kind === "none" ? [] : [{ key: "sel", label: selLabel ?? "", onClear: () => setSel({ kind: "none" }) }];
  const loading = !hotspots.data || !ests.data;

  return (
    <>
      {visible("heat") && <HeatLayer opacity={0.55} />}
      {visible("symbols") && (
        <EstablishmentMarkers points={points} total={ests.data?.length ?? 0} activeId={selectedId}
          fitKey={fitKey} fitOnMount onPick={id => select(id)} />
      )}

      <DocPanel mode="wide" label="WCO Generation" collapsible>
        <div className="est-page">
          <PageHeader title="WCO Generation"
            context={loading ? "—" : `${rows.length} establishments with records · L/week`} />

          <FilterContainer label="Selection" active={active} onReset={() => setSel({ kind: "none" })}>
            <FilterField label="Establishment type · with records">
              <span className="chip-row">
                {byClass.map(c => (
                  <button key={c.type} type="button" className="atlas-chip atlas-chip--filter" aria-pressed={sel.kind === "class" && sel.type === c.type}
                    onClick={() => setSel(cur => (cur.kind === "class" && cur.type === c.type ? { kind: "none" } : { kind: "class", type: c.type }))}>
                    <span className="atlas-chip__swatch" style={{ background: classColor[c.type] }} aria-hidden />{classLabel[c.type] ?? c.type}
                    <span className="atlas-mono atlas-soft">{c.n}</span>
                  </button>
                ))}
              </span>
            </FilterField>
            <span className="t-meta" style={{ alignSelf: "center" }}>or click a histogram bar or a class row below</span>
          </FilterContainer>

          {error ? <ErrorState message={error} onRetry={() => { ests.reload(); hotspots.reload(); }} />
            : loading ? <LoadingState label="Loading estimated generation" />
            : !rows.length ? <EmptyState title="No WCO records yet">Add weekly records in Establishments or import them in Data Management.</EmptyState>
            : (
              <>
                <div className="stat-grid stat-grid--3">
                  <StatTile emph label={<>Estimated total{selLabel ? ` · ${selLabel}` : ""}</>} chip={<ProvenanceChip kind="modeled" />} value={fmt(S.total, 0)} unit="L/week"
                    info={<>{ESTIMATE_INFO} Each establishment&apos;s value is the mean of its weekly records.</>}
                    meta={<><b>{S.n}</b> establishments with records</>} />
                  <StatTile label="Mean per site" chip={<ProvenanceChip kind="modeled" />} value={fmt(S.mean, 1)} unit="L/week" />
                  <StatTile label="Median per site" chip={<ProvenanceChip kind="modeled" />} value={fmt(S.median, 1)} unit="L/week" />
                </div>

                <GroupBox variant="flat" label={<>Distribution
                  <InfoTip label="About the histogram">Establishments per {fmt(step, step < 1 ? 1 : 0)} L/week bin of estimated weekly generation. Click a bar to select those establishments.</InfoTip></>}>
                  <ResponsiveContainer width="100%" height={190}>
                    <BarChart data={bins} margin={{ top: 4, right: 8, left: 0, bottom: 14 }} barCategoryGap={2}>
                      {chartDefs()}
                      <CartesianGrid stroke={C.grid} strokeDasharray="3 4" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: C.axis }} interval="preserveStartEnd" tickLine={false} stroke={C.grid}
                        label={{ value: "L/week", position: "insideBottom", offset: -8, fontSize: 11, fill: C.axis }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: C.axis }} width={30} axisLine={false} tickLine={false} />
                      <Tooltip cursor={{ fill: C.cursor }} formatter={(v: number) => [`${v} establishments`, "Count"]}
                        labelFormatter={l => `${l} L/week`} contentStyle={{ fontSize: 12, borderRadius: 8, border: `1px solid ${C.tooltipBorder}`, boxShadow: "0 8px 24px -10px rgba(18,61,50,0.3)" }} />
                      <Bar dataKey="count" radius={[3, 3, 0, 0]} cursor="pointer" {...chartMotion}
                        onClick={(d: { lo: number; hi: number }) => setSel(cur => (cur.kind === "bin" && cur.lo === d.lo ? { kind: "none" } : { kind: "bin", lo: d.lo, hi: d.hi }))}>
                        {bins.map(b => (
                          <Cell key={b.lo} fill={sel.kind === "bin" && sel.lo === b.lo ? C.barStrong : sel.kind === "bin" ? C.barSoft : G.grove} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </GroupBox>

                <GroupBox variant="flat" label={<>Category comparison
                  <InfoTip label="About the strip plot">One dot per establishment; the vertical line is the type median. Click a type row to select it, a dot to select the establishment.</InfoTip></>}>
                  <div style={{ display: "grid", gap: 12 }}>
                    <StripPlot classes={byClass} max={max} unit="L/week" sel={sel}
                      onClass={type => setSel(cur => (cur.kind === "class" && cur.type === type ? { kind: "none" } : { kind: "class", type }))}
                      onDot={r => { select(r.id); flyTo(r.lat, r.lng, 16); }} activeId={selectedId} />
                    <StackedBar label="Share of estimated weekly WCO by type" unit="L/week" provenance="modeled"
                      parts={byClass.map(c => ({ key: c.type, label: classLabel[c.type] ?? c.type, value: c.total, color: classColor[c.type] }))} />
                    <table className="ws-metrics" aria-label="Estimated generation by type">
                      <thead><tr><MTh label="Type" align="left" /><MTh label="Sites" /><MTh label="Total" unit="L/week" /><MTh label="Mean" unit="L/week" /><MTh label="Median" unit="L/week" /><MTh label="Share" unit="%" /></tr></thead>
                      <tbody>{byClass.map(c => (
                        <tr key={c.type}>
                          <td><span className="atlas-chip__swatch" style={{ background: classColor[c.type] }} aria-hidden /> {classLabel[c.type]}</td>
                          <td>{c.n}</td><td>{fmtLTotal(c.total)}</td><td>{fmtLWeek(c.mean)}</td><td>{fmtLWeek(c.median)}</td>
                          <td>{fmtPct((c.total / rows.reduce((s, r) => s + r.value, 0)) * 100)}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                </GroupBox>

                <GroupBox variant="flat" label={<>Time trend · city total
                  <InfoTip label="About the trend">Recorded WCO per week for the whole city (/wco/weekly-totals), last {trend.rows.length} complete weeks
                    {trend.dropped ? `; ${trend.dropped} partial week${trend.dropped !== 1 ? "s" : ""} left out (fewer than half reporting)` : ""}. City-wide, so it does not follow the selection.</InfoTip></>}>
                  {weekly.error ? <ErrorState message={weekly.error} onRetry={weekly.reload} />
                    : !weekly.data ? <LoadingState label="Loading weekly totals" rows={2} />
                    : trend.rows.length < 2 ? <EmptyState title="Not enough recorded weeks">At least two complete weeks are needed for a trend.</EmptyState>
                    : (
                      <ResponsiveContainer width="100%" height={170}>
                        <AreaChart data={trend.rows.map(w => ({ week: w.week_date, total: Math.round(w.total_liters * 10) / 10 }))} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                          {chartDefs()}
                          <CartesianGrid stroke={C.grid} strokeDasharray="3 4" vertical={false} />
                          <XAxis dataKey="week" tick={{ fontSize: 11, fill: C.axis }} tickLine={false} stroke={C.grid} minTickGap={28}
                            tickFormatter={w => fmtDay(w)} />
                          <YAxis tick={{ fontSize: 11, fill: C.axis }} width={48} axisLine={false} tickLine={false} tickFormatter={v => fmt(v, 0)} />
                          <Tooltip formatter={(v: number) => [`${fmt(v, 0)} L/week`, "City total"]} labelFormatter={w => `Week of ${w}`}
                            contentStyle={{ fontSize: 12, borderRadius: 8, border: `1px solid ${C.tooltipBorder}`, boxShadow: "0 8px 24px -10px rgba(18,61,50,0.3)" }} />
                          <Area type="monotone" dataKey="total" stroke={C.recorded} strokeWidth={2.2} fill={G.groveArea} activeDot={{ r: 4, fill: C.recorded, stroke: "#fff", strokeWidth: 2 }} {...chartMotion} />
                        </AreaChart>
                      </ResponsiveContainer>
                    )}
                </GroupBox>

                <GroupBox variant="flat" className="grp--flush" label={<>Ranking
                  <InfoTip label="About the ranking">Rank among all {rows.length} establishments with records, by estimated weekly WCO generation (L/week). Source: /gis/hotspots.</InfoTip></>}
                  actions={chosen.length > 25 ? <Chip selected={showAll} onClick={() => setShowAll(v => !v)}>{showAll ? "Top 25" : `All ${chosen.length}`}</Chip> : undefined}>
                  <DataTable caption="Ranking by estimated weekly generation" columnsMenu={false} rows={list} rowId={r => r.id}
                    activeId={selectedId} scrollActive onRowClick={r => { select(r.id); flyTo(r.lat, r.lng, 16); }}
                    columns={[
                      { key: "rank", header: "#", width: 52, align: "center", render: r => <span className="atlas-mono">{rows.indexOf(r) + 1}</span> },
                      { key: "name", header: "Establishment", minWidth: 200,
                        render: r => <NameCell name={r.name} dotColor={classColor[r.type]}
                          meta={[classLabel[r.type] ?? r.type, r.barangay && !r.name.includes(r.barangay) ? r.barangay : null].filter(Boolean).join(" · ")} /> },
                      { key: "wco", header: "Est. WCO", unit: "L/week", numeric: true, width: 136,
                        render: r => <span className="barnum"><WcoBar value={r.value} max={max} potential={potentialFromGi(cat.get(r.id))} unit="L/week" width={48} /><span className="barnum__val">{fmtLWeek(r.value)}</span></span> },
                      { key: "weeks", header: "Weeks", numeric: true, width: 80, render: r => r.weeks },
                    ] as Column<Row>[]} />
                </GroupBox>
              </>
            )}
        </div>
      </DocPanel>
    </>
  );
}
function StripPlot({ classes, max, unit, sel, onClass, onDot, activeId }: {
  classes: { type: string; list: Row[]; median: number | null }[];
  max: number; unit: string; sel: Sel; activeId: number | null;
  onClass: (type: string) => void; onDot: (r: Row) => void;
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const left = 92, right = 16, rowH = 44, top = 6, axisH = 42;   // 44 px rows: each is a touch target
  const w = Math.max(200, width);
  const plotW = w - left - right;
  // Round ticks (0, 100, 200 … not 0, 89, 178 …): a 1/2/2.5/5 × 10ⁿ step, and the axis ends on a tick.
  const step = niceStep(max, 4);
  const end = max > 0 ? Math.ceil(max / step) * step : 1;
  const x = (v: number) => left + (v / end) * plotW;
  const plotBottom = top + classes.length * rowH;
  const h = plotBottom + axisH;
  const ticks = Array.from({ length: Math.round(end / step) + 1 }, (_, i) => i * step);
  // Deterministic jitter so dots do not move between renders.
  const jitter = (id: number) => (((id * 2654435761) % 1000) / 1000 - 0.5) * (rowH * 0.5);

  return (
    <div ref={ref} style={{ width: "100%" }}>
      <svg width={w} height={h} role="img" aria-label={`Strip plot of mean generation by class, ${unit}`} style={{ display: "block" }}>
        {ticks.map(t => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={top} y2={plotBottom} stroke={C.grid} strokeDasharray="3 4" />
            <text x={x(t)} y={plotBottom + 15} fontSize={11} fill={C.axis} textAnchor="middle" style={{ fontVariantNumeric: "tabular-nums" }}>{fmt(t, 0)}</text>
          </g>
        ))}
        {classes.map((c, i) => {
          const cy = top + i * rowH + rowH / 2;
          const on = sel.kind === "class" && sel.type === c.type;
          const dimRow = sel.kind === "class" && !on;
          return (
            <g key={c.type} opacity={dimRow ? 0.35 : 1}>
              <rect x={0} y={cy - rowH / 2} width={w} height={rowH} fill={on ? color.mint : "transparent"} style={{ cursor: "pointer" }} onClick={() => onClass(c.type)} />
              <text x={4} y={cy + 4} fontSize={12} fill={color.ink} style={{ cursor: "pointer" }} onClick={() => onClass(c.type)}
                role="button" tabIndex={0} aria-pressed={on} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClass(c.type); } }}>
                {classLabel[c.type]}
              </text>
              {c.list.map(r => {
                const inBin = sel.kind !== "bin" || (r.value >= sel.lo && r.value <= sel.hi);
                return (
                  <circle key={r.id} cx={x(r.value)} cy={cy + jitter(r.id)} r={r.id === activeId ? 5.5 : 4}
                    fill={classColor[c.type]} fillOpacity={inBin ? 0.85 : 0.2} stroke={r.id === activeId ? color.ink : "#fff"} strokeWidth={r.id === activeId ? 2 : 1}
                    style={{ cursor: "pointer" }} onClick={() => onDot(r)}>
                    <title>{`${r.name}: ${fmt(r.value, 1)} ${unit}`}</title>
                  </circle>
                );
              })}
              {c.median != null && (
                <line x1={x(c.median)} x2={x(c.median)} y1={cy - rowH * 0.38} y2={cy + rowH * 0.38} stroke={C.recorded} strokeWidth={2.5} strokeLinecap="round">
                  <title>{`Median ${fmt(c.median, 1)} ${unit}`}</title>
                </line>
              )}
            </g>
          );
        })}
        {/* Axis title below the tick labels, outside the plot. */}
        <text x={left + plotW / 2} y={h - 6} fontSize={12} fill={C.axis} textAnchor="middle">Est. WCO per establishment ({unit})</text>
      </svg>
    </div>
  );
}

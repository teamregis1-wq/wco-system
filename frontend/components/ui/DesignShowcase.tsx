"use client";

/**
 * /design: development reference for the ATLAS UI primitives.
 *
 * Every number shown comes from the live API (/gis/summary, /gis/hotspots) when
 * you are signed in; signed out, the data sections show their real empty state.
 * Colour contrast ratios are calculated here from the tokens (WCAG 2.x formula).
 */
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Copy, Download, Layers, MapPin, Plus, Route, Ruler, Trash2 } from "lucide-react";
import { apiRequest, getToken } from "@/lib/api";
import { classColor, classLabel, color, fontSize, giColor, greenRamp, typeScale } from "@/lib/ui/tokens";
import { ListCard, Monogram } from "@/components/ui/ListCard";
import {
  ClassMark, MiniHistogram, POTENTIAL_LABEL, PercentileMarker, PotentialMeter, Sparkline, StackedBar, StopTimeline, WcoBar,
  potentialFromGi,
} from "@/components/ui/MiniViz";
import { useVolumeUnit } from "@/lib/prefs";
import dynamic from "next/dynamic";
import { GI_PARAMS_NOTE, HOTSPOT_ORDER, clusterStyle, discNumber, hotspotKeyStyle, typeStyle } from "@/lib/map/hotspot";
import { classInk, hotspotPalette } from "@/lib/ui/tokens";
import { scaleFor } from "@/lib/map/markerScale";
import { HotspotCard, type HotspotDatum } from "@/components/map/HotspotCard";
import { ColourBy, HotspotLegend, TYPE_ORDER, TypeLegend, hotspotCounts } from "@/components/map/HotspotLegend";
import { FlatSwatch } from "@/components/map/FlatSwatch";
import { ComponentGallery, SurfaceGallery } from "@/components/ui/ComponentGallery";
import type { MarkerLabelMode } from "@/components/map/HotspotLayer";
import { InfoTip } from "@/components/ui/InfoTip";

const HotspotPreviewMap = dynamic(() => import("@/components/map/HotspotPreviewMap"), { ssr: false, loading: () => <Skeleton height={460} /> });

const GI_NOTE = GI_PARAMS_NOTE;

function Specimen({ caption, children }: { caption: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "grid", justifyItems: "center", gap: 6, maxWidth: 140 }}>
      {children}
      <span className="t-meta" style={{ textAlign: "center" }}>{caption}</span>
    </div>
  );
}
import { Button, IconButton } from "@/components/ui/Button";
import { Chip, PROVENANCE, ProvenanceChip, type Provenance } from "@/components/ui/Chip";
import { DataTable, NameCell, type Column } from "@/components/ui/DataTable";
import { fmtLWeek, fmtScore } from "@/lib/format";
import { FloatingPanel } from "@/components/ui/FloatingPanel";
import { Kbd, Readout, SectionLabel, fmt } from "@/components/ui/Readout";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { TabPanel, Tabs } from "@/components/ui/Tabs";
import { Tooltip } from "@/components/ui/Tooltip";
import { Toaster, toast } from "@/components/layout/Toast";

interface Hotspot {
  establishment_id: number; name: string; barangay: string | null; type: string;
  gi_star_z: number; category: string; avg_liters: number; record_count: number;
  latitude: number; longitude: number;
}
interface Summary {
  total_establishments: number; total_wco_per_week: number; mean_wco_per_establishment: number;
  hotspot_counts: Record<string, number>;
  by_type: { type: string; count: number; avg_liters_per_week: number; total_liters_per_week: number }[];
}

function luminance(hex: string): number {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

const SWATCHES: { name: keyof typeof color; use: string }[] = [
  { name: "forest", use: "Navigation dock only" },
  { name: "emerald", use: "Primary actions, routes" },
  { name: "fresh", use: "Fills, selected markers" },
  { name: "mint", use: "Selected states" },
  { name: "bg", use: "App background" },
  { name: "white", use: "Panels, tables" },
  { name: "ink", use: "Primary text" },
  { name: "inkSoft", use: "Secondary text" },
  { name: "muted", use: "Large text, icons, borders" },
  { name: "line", use: "Hairlines" },
  { name: "amber", use: "Annotations, warnings (sparingly)" },
  { name: "danger", use: "Errors, destructive actions" },
];

export default function DesignShowcase() {
  const [tab, setTab] = useState("table");
  const [signedIn, setSignedIn] = useState(false);
  const [rows, setRows] = useState<Hotspot[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string | number>>(new Set());
  const [inspect, setInspect] = useState<Hotspot | null>(null);
  const [legendOpen, setLegendOpen] = useState(false);
  const [classFilter, setClassFilter] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [starred, setStarred] = useState<Set<number>>(new Set());

  const load = useCallback(async () => {
    if (!getToken()) { setSignedIn(false); return; }
    setSignedIn(true);
    setLoading(true);
    setError(null);
    try {
      const [h, s] = await Promise.all([
        apiRequest<Hotspot[]>("/gis/hotspots"),
        apiRequest<Summary>("/gis/summary"),
      ]);
      setRows(h);
      setSummary(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // ── Data for the Update 2 primitives (all from the live API) ──────────────
  const u = useVolumeUnit();
  const withRecords = useMemo(() => (rows ?? []).filter(r => r.record_count > 0), [rows]);
  const top = useMemo(() => withRecords.slice().sort((a, b) => b.avg_liters - a.avg_liters)[0] ?? null, [withRecords]);
  const cityMax = useMemo(() => Math.max(0, ...withRecords.map(r => r.avg_liters)), [withRecords]);
  const topPct = top && withRecords.length
    ? withRecords.filter(r => r.avg_liters <= top.avg_liters).length / withRecords.length * 100 : null;
  const topRank = top ? 1 + withRecords.filter(r => r.avg_liters > top.avg_liters).length : undefined;
  const [spark, setSpark] = useState<{ history: number[]; forecast: number[] } | null>(null);
  const [savedRoute, setSavedRoute] = useState<{ name: string; depot: string; stops: { name: string; leg: number; basis: string }[] } | null>(null);

  useEffect(() => {
    if (!top) return;
    let alive = true;
    Promise.all([
      apiRequest<{ week_date: string; quantity_liters: number }[]>(`/wco/records?establishment_id=${top.establishment_id}`),
      apiRequest<{ points: { week_date: string; predicted_liters: number }[] }>(`/forecast/${top.establishment_id}`).catch(() => null),
    ]).then(([recs, fc]) => {
      if (!alive) return;
      const history = recs.slice().sort((a, b) => a.week_date.localeCompare(b.week_date)).slice(-12).map(r => r.quantity_liters);
      setSpark(history.length >= 2 ? { history, forecast: (fc?.points ?? []).slice(0, 12).map(p => p.predicted_liters) } : null);
    }).catch(() => { if (alive) setSpark(null); });
    return () => { alive = false; };
  }, [top]);

  useEffect(() => {
    if (!signedIn) return;
    apiRequest<{ name: string; depot_name: string; stops_json: unknown[] | null }[]>("/routes/saved").then(list => {
      for (const r of list) {
        const stops = (r.stops_json ?? []).filter((s): s is { name: string; leg_distance_km: number; leg_distance_basis?: string } =>
          !!s && typeof s === "object" && typeof (s as { leg_distance_km?: unknown }).leg_distance_km === "number");
        if (stops.length) {
          setSavedRoute({ name: r.name, depot: r.depot_name || "Start",
            stops: stops.map(s => ({ name: s.name, leg: s.leg_distance_km, basis: s.leg_distance_basis ?? "road" })) });
          return;
        }
      }
      setSavedRoute(null);
    }).catch(() => setSavedRoute(null));
  }, [signedIn]);

  // ── Gi* hotspot markers (presentation of /gis/hotspots output) ───────────
  const [hsZoom, setHsZoom] = useState(15);
  const [hsLabel, setHsLabel] = useState<MarkerLabelMode>("none");
  const [hsNs, setHsNs] = useState(false);
  // Every class with its real count; classes with none show a muted 0.
  const classCounts = useMemo(() => hotspotCounts((rows ?? []).map(r => r.category)), [rows]);
  const hsPoints = useMemo<HotspotDatum[]>(() => (rows ?? []).map(r => ({
    id: r.establishment_id, name: r.name, type: r.type, lat: r.latitude, lng: r.longitude,
    avgLiters: r.avg_liters, z: r.gi_star_z, category: r.category,
  })), [rows]);
  // Card specimen: the establishment with the highest Gi* z (the strongest hotspot in the data).
  const topDatum = useMemo(() => [...hsPoints].sort((a, b) => (b.z ?? -99) - (a.z ?? -99))[0] ?? null, [hsPoints]);

  const visible = useMemo(
    () => (rows ?? []).filter(r => !classFilter || r.type === classFilter), [rows, classFilter]);

  const columns: Column<Hotspot>[] = [
    { key: "name", header: "Establishment", minWidth: 200, sortValue: r => r.name,
      render: r => <NameCell name={r.name} id={`ID ${r.establishment_id}`} dotColor={classColor[r.type] ?? color.muted} /> },
    { key: "type", header: "Type", width: 128, sortValue: r => r.type, render: r => classLabel[r.type] ?? r.type },
    { key: "barangay", header: "Barangay", width: 132, sortValue: r => r.barangay ?? "", render: r => r.barangay ?? "—" },
    { key: "avg", header: "Est. WCO", unit: "L/week", numeric: true, width: 112, sortValue: r => r.avg_liters, render: r => fmtLWeek(r.avg_liters) },
    { key: "z", header: "Gi* z", numeric: true, width: 88, sortValue: r => r.gi_star_z, render: r => fmtScore(r.gi_star_z) },
    { key: "n", header: "Weeks", numeric: true, width: 88, sortValue: r => r.record_count, render: r => r.record_count },
  ];

  return (
    <main className="atlas" style={{ minHeight: "100vh", background: "var(--atlas-bg)", padding: "28px 32px 80px" }}>
      <Toaster />
      <header style={{ maxWidth: 1120, margin: "0 auto 28px", display: "flex", alignItems: "flex-end", gap: 16, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <SectionLabel>Development reference · not served in production builds</SectionLabel>
          <h1 className="atlas-h1" style={{ marginTop: 4 }}>ATLAS interface primitives</h1>
          <p className="atlas-soft" style={{ margin: "6px 0 0", maxWidth: "62ch" }}>
            Tokens live in <span className="atlas-mono">lib/ui/tokens.ts</span>; components in{" "}
            <span className="atlas-mono">components/ui/</span>. Data sections below read the live API.
          </p>
        </div>
        <Button icon={Layers} onClick={() => setLegendOpen(true)}>Open legend panel</Button>
      </header>

      <div style={{ maxWidth: 1120, margin: "0 auto", display: "flex", flexDirection: "column", gap: 36 }}>
        {/* ── Colour ─────────────────────────────────────────────────────── */}
        <Section title="Colour" note="Contrast is calculated from the tokens against white (WCAG 2.x). AA body text needs 4.5:1.">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: 0,
                        border: "1px solid var(--atlas-line)", borderRadius: "var(--atlas-r-panel)", overflow: "hidden", background: "#fff" }}>
            {SWATCHES.map(s => {
              const hex = color[s.name];
              const c = contrast(hex, color.white);
              return (
                <div key={s.name} style={{ padding: 10, borderRight: "1px solid var(--atlas-line)", borderBottom: "1px solid var(--atlas-line)" }}>
                  <div style={{ height: 36, borderRadius: 4, background: hex, border: "1px solid var(--atlas-line)" }} />
                  <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
                    <span style={{ fontWeight: 600 }}>{s.name}</span>
                    <span className="atlas-mono atlas-soft">{hex}</span>
                  </div>
                  <div className="atlas-soft" style={{ fontSize: fontSize.xs }}>{s.use}</div>
                  <div className="atlas-mono" style={{ fontSize: fontSize.xs, color: c >= 4.5 ? color.emerald : color.amberInk }}>
                    {c.toFixed(2)}:1 {c >= 4.5 ? "AA text" : c >= 3 ? "large/UI only" : "fill only"}
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ display: "flex", gap: 28, flexWrap: "wrap", marginTop: 14 }}>
            <Ramp title="Establishment classes" items={Object.entries(classColor).map(([k, v]) => [classLabel[k] ?? k, v])} />
            <Ramp title="Gi* categories (/gis/hotspots)" items={[["Hot, p < 0.01", giColor.high], ["Hot, p < 0.05", giColor.medium],
              ["Not significant", giColor.low], ["Cold, p < 0.05", giColor.coldspot]]} />
            <Ramp title="Density ramp (KDE)" items={greenRamp.map((c, i) => [String(i), c])} compact />
          </div>
        </Section>

        {/* ── Type ───────────────────────────────────────────────────────── */}
        <Section title="Type scale" note="Geist Sans for the interface, Geist Mono for numbers, IDs, coordinates and units. Use only these eight steps (lib/ui/tokens.ts typeScale).">
          <div className="surface-panel" style={{ display: "grid", gridTemplateColumns: "120px 1fr", gap: "10px 16px", borderRadius: "var(--atlas-r-panel)", padding: 16, alignItems: "baseline" }}>
            {(Object.keys(typeScale) as (keyof typeof typeScale)[]).map(k => {
              const t = typeScale[k];
              const cls = `t-${k === "monoSm" ? "mono-sm" : k}`;
              // Specimens use live names and values when signed in; otherwise the token's own description.
              const r1 = rows?.[1];
              const sample = k === "display" ? (top?.name ?? "Display · entity name")
                : k === "title" ? "Establishments" : k === "item" ? (r1?.name ?? "Item · list item name")
                : k === "body" ? "Mean of the weekly records for this establishment."
                : k === "meta" ? (top ? `${classLabel[top.type] ?? top.type} · ${top.barangay ?? "—"}` : "Meta · secondary line")
                : k === "label" ? "Generation" : k === "stat" ? (top ? fmt(top.avg_liters, 1) : "Stat")
                : (top ? `ID ${top.establishment_id} · z ${fmt(top.gi_star_z, 3)}` : "Mono · IDs and coordinates");
              return (
                <Fragment key={k}>
                  <span className="t-mono-sm atlas-soft">{k} {t.size}/{t.weight}</span>
                  <span className={cls}>{sample}{k === "stat" && <span className="t-unit">L/week</span>}</span>
                </Fragment>
              );
            })}
          </div>
        </Section>

        <Section title="Surfaces" note="The six surface tokens (lib/ui/tokens.ts surfaces). Use only these; gradients are soft and carry hierarchy, not decoration. Map markers stay flat.">
          <SurfaceGallery />
        </Section>

        <Section title="Page components" note="One implementation each (Design Update 5). Live data from /gis/hotspots; nothing here changes any record.">
          <ComponentGallery rows={rows ?? null} />
        </Section>
        <Section title="Group box" note="Panel → group → rows. Label 6 px above a 10 px box; 32 px rows with hairlines; at most 5 rows, the rest behind More details.">
          {!top ? <Skeleton height={140} /> : (
            <div className="grps" style={{ maxWidth: 380 }}>
              <section className="grp">
                <h3 className="t-label grp__label">Generation <ProvenanceChip kind="modeled" /></h3>
                <dl className="box kv">
                  <dt>Estimated</dt><dd><span className="atlas-mono">{fmt(top.avg_liters * u.factor, 1)}</span><span className="t-unit">{u.short}</span></dd>
                  <dt>Weekly records</dt><dd className="atlas-mono">{top.record_count}</dd>
                  <dt>City percentile</dt><dd>{topPct != null && <PercentileMarker pct={topPct} rank={topRank} of={withRecords.length} />}<span className="atlas-mono">P{fmt(topPct, 0)}</span></dd>
                  <dt>Potential</dt><dd><PotentialMeter potential={potentialFromGi(top.category)} detail={`Gi* z ${fmt(top.gi_star_z, 2)}`} /></dd>
                  <dt>Gi* z</dt><dd className="atlas-mono">{fmt(top.gi_star_z, 2)}</dd>
                </dl>
                <details className="more">
                  <summary>More details</summary>
                  <dl className="box kv">
                    <dt>Barangay</dt><dd className="trunc" style={{ fontWeight: 500 }} title={top.barangay ?? undefined}>{top.barangay ?? "—"}</dd>
                    <dt>Class</dt><dd style={{ fontWeight: 500 }}>{classLabel[top.type] ?? top.type}</dd>
                  </dl>
                </details>
              </section>
            </div>
          )}
        </Section>

        <Section title="Stat tiles" note="Separate small boxes in a 3-column grid, 8 px apart: label on top, value below.">
          {!summary ? <Skeleton height={64} /> : (
            <div className="cq" style={{ maxWidth: 520 }}>
              <div className="stat-tiles">
                <div className="stat-tile"><span className="t-label">Sites</span><span className="t-stat">{summary.total_establishments}</span></div>
                <div className="stat-tile"><span className="t-label">Total</span><span className="t-stat">{fmt(summary.total_wco_per_week * u.factor, 0)}<span className="t-unit">{u.short}</span></span></div>
                <div className="stat-tile"><span className="t-label">Mean</span><span className="t-stat">{fmt(summary.mean_wco_per_establishment * u.factor, 1)}<span className="t-unit">{u.short}</span></span></div>
              </div>
            </div>
          )}
        </Section>

        <Section title="List card" note="One box per card, 8 px apart: class mark, name, ID, one key number, one small visual. Long names truncate; the full name is the tooltip.">
          {!rows?.length ? <Skeleton height={120} /> : (
            <ul className="lc-list" style={{ maxWidth: 420 }}>
              {rows.slice(0, 3).map((r, i) => (
                <li key={r.establishment_id}>
                  <ListCard name={r.name} type={r.type} id={r.barangay ?? undefined} selected={i === 0}
                    starred={starred.has(r.establishment_id)}
                    onStar={() => setStarred(s => { const n = new Set(s); if (n.has(r.establishment_id)) n.delete(r.establishment_id); else n.add(r.establishment_id); return n; })}
                    onClick={() => setInspect(r)} value={fmt(r.avg_liters * u.factor, 1)} unit={u.short}
                    viz={<WcoBar value={r.avg_liters * u.factor} max={cityMax * u.factor} potential={potentialFromGi(r.category)} unit={u.short} width={64} />} />
                </li>
              ))}
              {top && spark && (
                <li>
                  <ListCard name={top.name} type={top.type} id={`${top.barangay ?? "—"} · forecast`} value={fmt(spark.forecast[0], 1)} unit="L/week"
                    viz={<Sparkline history={spark.history} forecast={spark.forecast} unit="L/week" />} />
                </li>
              )}
            </ul>
          )}
        </Section>

        <Section title="Inspector" note="Default view: header, 3 stat tiles, Generation, Location. Quality, audit and raw fields are collapsed.">
          {!top ? <Skeleton height={260} /> : (
            <div className="surface-panel cq" style={{ borderRadius: 10, overflow: "hidden", maxWidth: 380 }}>
              <div className="surface-head" style={{ padding: "8px 16px", display: "flex", alignItems: "center", gap: 8 }}>
                <span className="status-chip"><span className="status-chip__dot" style={{ background: giColor[top.category] }} />{top.name.split(" ").pop()}</span>
              </div>
              <div className="grps" style={{ padding: 16 }}>
                <div className="insp__hero">
                  <Monogram name={top.name} type={top.type} size={40} />
                  <h3 className="t-display trunc" title={top.name}>{top.name}</h3>
                  <div className="t-meta" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <ClassMark type={top.type} /> {classLabel[top.type]} · {top.barangay ?? "—"}
                  </div>
                </div>
                <div className="stat-tiles">
                  <div className="stat-tile"><span className="t-label">Est. / week</span>
                    <span className="t-stat">{fmt(top.avg_liters * u.factor, 1)}<span className="t-unit">{u.short}</span></span>
                    <WcoBar value={top.avg_liters * u.factor} max={cityMax * u.factor} potential={potentialFromGi(top.category)} unit={u.short} /></div>
                  <div className="stat-tile"><span className="t-label">Potential</span>
                    <span className="t-item">{potentialFromGi(top.category) ? POTENTIAL_LABEL[potentialFromGi(top.category)!].split(" ")[0] : "—"}</span>
                    <PotentialMeter potential={potentialFromGi(top.category)} /></div>
                  <div className="stat-tile"><span className="t-label">Trend</span>
                    <span className="t-stat">{spark ? fmt(spark.history[spark.history.length - 1], 0) : "—"}<span className="t-unit">L</span></span>
                    {spark && <Sparkline history={spark.history} forecast={spark.forecast} unit="L/week" />}</div>
                </div>
                <section className="grp">
                  <h3 className="t-label grp__label">Generation</h3>
                  <dl className="box kv">
                    <dt>Estimated <ProvenanceChip kind="modeled" /></dt><dd><span className="atlas-mono">{fmt(top.avg_liters * u.factor, 1)}</span><span className="t-unit">{u.short}</span></dd>
                    {spark && <><dt>Forecast, next {Math.min(4, spark.forecast.length)} weeks <ProvenanceChip kind="forecast" /></dt>
                      <dd><span className="atlas-mono">{fmt(spark.forecast.slice(0, 4).reduce((a, b) => a + b, 0), 1)}</span><span className="t-unit">L</span></dd></>}
                    <dt>City percentile</dt><dd>{topPct != null && <PercentileMarker pct={topPct} rank={topRank} of={withRecords.length} />}<span className="atlas-mono">P{fmt(topPct, 0)}</span></dd>
                  </dl>
                </section>
                <section className="grp">
                  <h3 className="t-label grp__label">Location</h3>
                  <dl className="box kv">
                    <dt>Barangay</dt><dd className="trunc" style={{ fontWeight: 500 }}>{top.barangay ?? "—"}</dd>
                  </dl>
                </section>
                <details className="more"><summary>Quality tests</summary>
                  <p className="t-meta" style={{ margin: 0 }}>Loaded on open in the workspace Inspector.</p></details>
              </div>
            </div>
          )}
        </Section>

        <Section title="Mini visuals" note="Real data only; each has an aria-label and a tooltip with the exact value and provenance. Hover or Tab to them.">
          {!rows?.length || !summary ? <Skeleton height={160} /> : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 16 }}>
              <Viz title="WCO bar" sub="Value vs city max; tint = potential">
                {rows.slice(0, 3).map(r => (
                  <div key={r.establishment_id} style={{ display: "grid", gap: 4 }}>
                    <span className="t-meta trunc" title={r.name}>{r.name}</span>
                    <WcoBar value={r.avg_liters * u.factor} max={cityMax * u.factor} potential={potentialFromGi(r.category)} unit={u.short} />
                  </div>
                ))}
              </Viz>
              <Viz title="Potential meter" sub="Low · Medium · High (Gi* category)">
                {(["high", "medium", "low"] as const).map(k => {
                  const r = rows.find(x => potentialFromGi(x.category) === k);
                  return (
                    <div key={k} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <PotentialMeter potential={k} />
                      <span className="t-meta trunc" title={r?.name}>{r ? r.name : `No ${k} sites in the data`}</span>
                    </div>
                  );
                })}
              </Viz>
              <Viz title="Sparkline" sub={top ? `${top.name}: records solid, forecast dashed` : ""}>
                {spark ? <Sparkline history={spark.history} forecast={spark.forecast} unit="L/week" width={120} height={32} />
                  : <span className="t-meta">No records or forecast available.</span>}
              </Viz>
              <Viz title="Percentile marker" sub="City percentile on a 0–100 track">
                {rows.slice(0, 3).map(r => {
                  const p = withRecords.filter(x => x.avg_liters <= r.avg_liters).length / withRecords.length * 100;
                  return (
                    <div key={r.establishment_id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <PercentileMarker pct={p} /><span className="t-mono-sm">P{fmt(p, 0)}</span>
                    </div>
                  );
                })}
              </Viz>
              <Viz title="Class mark" sub="Dot + icon; the name is in the tooltip">
                <div style={{ display: "flex", gap: 14 }}>{Object.keys(classColor).map(k => <ClassMark key={k} type={k} size={16} />)}</div>
              </Viz>
              <Viz title="Class mix" sub="Share of weekly WCO by class (/gis/summary)">
                <StackedBar label="Weekly WCO by class" unit="L/week" provenance="modeled"
                  parts={summary.by_type.map(t => ({ key: t.type, label: classLabel[t.type] ?? t.type, value: t.total_liters_per_week, color: classColor[t.type] ?? color.muted }))} />
              </Viz>
              <Viz title="Distribution" sub="Mean weekly WCO per establishment">
                <MiniHistogram values={withRecords.map(r => r.avg_liters)} unit="L/week" label="Mean weekly WCO per establishment" width={200}
                  marker={top?.avg_liters} />
              </Viz>
              <Viz title="Stop timeline" sub={savedRoute ? `${savedRoute.name} (saved route)` : "Latest saved route"}>
                {savedRoute ? (
                  <StopTimeline stops={savedRoute.stops.map(s => s.name)} legsKm={savedRoute.stops.map(s => s.leg)}
                    provenance={savedRoute.stops.every(s => s.basis === "road") ? "road" : "straight"} startLabel={savedRoute.depot} />
                ) : <span className="t-meta">No saved route with stops yet. Save a trip in Route Optimization.</span>}
              </Viz>
            </div>
          )}
        </Section>

        <Section title="Map markers (flat halo)" note="One style for every point marker: a flat solid disc (no border, gradient, highlight, shadow or blur) over two zero-blur rings, 0 0 0 var(--ring-1) C/0.24 and 0 0 0 var(--ring-2) C/0.10 (yellow 0.30 / 0.14), drawn in a rings pane under a discs pane. Sizes follow the zoom (lib/map/markerScale.ts). Counts are from /gis/hotspots.">
          {!rows ? <Skeleton height={120} /> : (
            <div className="grps">
              <section className="grp">
                <h3 className="t-label grp__label">Color by: Establishment type (zoom ≥ 16: 14 px)</h3>
                <div className="box" style={{ display: "flex", gap: 32, flexWrap: "wrap", alignItems: "flex-end" }}>
                  {TYPE_ORDER.map(t => (
                    <Specimen key={t} caption={`${classLabel[t]} · ${classColor[t]} · numbers ${classInk[t] === "#FFFFFF" ? "white" : "dark ink"} ${fmt(contrast(classColor[t], classInk[t]), 2)}:1`}>
                      <FlatSwatch style={typeStyle(t, { label: "12" })} zoom={17} cell={44} title={classLabel[t]} />
                    </Specimen>
                  ))}
                </div>
              </section>
              <section className="grp">
                <h3 className="t-label grp__label">Color by: Gi* hotspot (muted palette) <InfoTip label="About the encoding">{GI_NOTE}</InfoTip></h3>
                <div className="box" style={{ display: "grid", gap: 12 }}>
                  {([["Gi* class", hotspotPalette]] as const).map(([name, pal]) => (
                    <div key={name} style={{ display: "flex", gap: 22, flexWrap: "wrap", alignItems: "flex-end" }}>
                      <span className="t-label" style={{ width: 120 }}>{name}</span>
                      {HOTSPOT_ORDER.map(k => (
                        <Specimen key={k} caption={`${pal[k].label} · ${pal[k].color} · ${fmt(contrast(pal[k].color, pal[k].ink), 2)}:1 · ${classCounts[k]}`}>
                          <span style={{ opacity: classCounts[k] ? 1 : 0.5 }}>
                            <FlatSwatch style={hotspotKeyStyle(k, { pulse: false, label: k === "ns" ? "" : "7" }, pal)} zoom={17} cell={44} title={pal[k].label} />
                          </span>
                        </Specimen>
                      ))}
                    </div>
                  ))}
                  <span className="t-meta">Numbers: white on red and blue, dark ink #202A25 on yellow and grey; every pair is WCAG AA (≥ 4.5:1). Size ×1.1 / ×1.0 / ×0.9 for 99 / 95 / 90 %.</span>
                </div>
              </section>
              <section className="grp">
                <h3 className="t-label grp__label">Size by zoom (one table: lib/map/markerScale.ts)</h3>
                <div className="box" style={{ overflowX: "auto" }}>
                  <table className="ws-metrics" style={{ borderCollapse: "collapse" }}>
                    <thead><tr><th style={{ textAlign: "left" }}>Marker</th>{[11, 13, 15, 17].map(z => <th key={z}>Zoom {z} · {scaleFor(z).disc} px</th>)}</tr></thead>
                    <tbody>
                      {[
                        ...TYPE_ORDER.map(t => ({ name: classLabel[t], s: typeStyle(t) })),
                        ...(["hot99", "hot95", "cold95"] as const).map(k => ({ name: hotspotPalette[k].label, s: hotspotKeyStyle(k, { pulse: false }) })),
                        ...(["hot99", "cold95"] as const).filter(k => classCounts[k] > 1).map(k => ({ name: `Cluster · ${hotspotPalette[k].label} · ${classCounts[k]}`, s: clusterStyle(k, classCounts[k]) })),
                      ].map(r => (
                        <tr key={r.name}>
                          <td style={{ textAlign: "left" }}>{r.name}</td>
                          {[11, 13, 15, 17].map(z => <td key={z} style={{ textAlign: "center" }}><FlatSwatch style={r.s} zoom={z} cell={46} /></td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <span className="t-meta">Rings: none at ≤ 12, 2/4 px at 13, 3/6 at 14, 3/7 at 15, 4/8 from 16. Cluster numbers only on discs ≥ 16 px; numbers in single discs only from zoom 16. Hit area 24 px (36 px on touch) at every zoom.</span>
                </div>
              </section>
              <section className="grp">
                <h3 className="t-label grp__label">Clusters · real class totals (zoom 17 and 13) <InfoTip label="About clusters">Clusters group markers of the same Gi* class only (hot and cold never merge). Disc by count (&lt; 10 / &lt; 50 / ≥ 50): 22 / 26 / 30 px from zoom 16, smaller when zoomed out, never above 30 px. Clicking a cluster zooms in.</InfoTip></h3>
                <div className="box" style={{ display: "flex", gap: 28, flexWrap: "wrap", alignItems: "flex-end" }}>
                  {HOTSPOT_ORDER.filter(k => k !== "ns" && classCounts[k] > 1).flatMap(k => [17, 13].map(z => (
                    <Specimen key={`${k}-${z}`} caption={`${hotspotPalette[k].label} · all ${classCounts[k]} · zoom ${z}`}>
                      <FlatSwatch style={clusterStyle(k, classCounts[k])} zoom={z} cell={48} title={`${classCounts[k]} establishments, ${hotspotPalette[k].label}`} />
                    </Specimen>
                  )))}
                </div>
              </section>
              <section className="grp">
                <h3 className="t-label grp__label">States (no outlines), zoom 17</h3>
                <div className="box" style={{ display: "grid", gap: 16 }}>
                  {[typeStyle("fast_food"), typeStyle("restaurant"), hotspotKeyStyle("hot95", { pulse: false })].map((base, i) => (
                    <div key={i} style={{ display: "flex", gap: 32, flexWrap: "wrap", alignItems: "flex-end" }}>
                      <Specimen caption="Normal"><FlatSwatch style={base} zoom={17} cell={44} /></Specimen>
                      <Specimen caption="Hover · ×1.15, ring-1 0.38 · 120 ms"><FlatSwatch style={base} hover zoom={17} cell={44} /></Specimen>
                      <Specimen caption="Selected · ×1.25 (≥ 10 px), rings 0.38 / 0.16, raised"><FlatSwatch style={{ ...base, state: "selected" }} zoom={17} cell={44} /></Specimen>
                      <Specimen caption="Selected at zoom 11 (10 px minimum)"><FlatSwatch style={{ ...base, state: "selected" }} zoom={11} cell={44} /></Specimen>
                      <Specimen caption="Dimmed · 35 %, no rings"><FlatSwatch style={{ ...base, state: "dimmed" }} zoom={17} cell={44} /></Specimen>
                      {i === 2 && topDatum && <>
                        <Specimen caption="Marker label: WCO rank"><FlatSwatch style={{ ...base, label: "1" }} zoom={17} cell={44} /></Specimen>
                        <Specimen caption="Marker label: L/week"><FlatSwatch style={{ ...base, label: topDatum.avgLiters != null ? discNumber(topDatum.avgLiters) : "" }} zoom={17} cell={44} /></Specimen>
                        <Specimen caption="Hot 99% pulse (2.4 s, zoom ≥ 14)"><FlatSwatch style={hotspotKeyStyle("hot99")} zoom={17} cell={60} /></Specimen>
                        <Specimen caption="Not significant (if shown)"><FlatSwatch style={hotspotKeyStyle("ns")} zoom={17} cell={44} /></Specimen>
                      </>}
                    </div>
                  ))}
                </div>
              </section>
              <section className="grp">
                <h3 className="t-label grp__label">Map legends (always visible, bottom-left; title names the active layer)</h3>
                <div style={{ display: "flex", gap: 24, flexWrap: "wrap", alignItems: "flex-start" }}>
                  <div className="surface-panel" style={{ width: 236, padding: "10px 12px", borderRadius: "var(--atlas-r-panel)", display: "grid", gap: 6 }}>
                    <span className="t-label">Establishment type</span>
                    <TypeLegend counts={Object.fromEntries(TYPE_ORDER.map(t => [t, hsPoints.filter(p => p.type === t).length]))} />
                    <ColourBy value="class" onChange={() => {}} />
                  </div>
                  <div className="surface-panel" style={{ width: 236, padding: "10px 12px", borderRadius: "var(--atlas-r-panel)", display: "grid", gap: 6 }}>
                    <span className="t-label">Gi* hotspots</span>
                    <HotspotLegend rows={hsPoints} info={false} />
                    <ColourBy value="gi" onChange={() => {}} />
                  </div>
                </div>
              </section>
              {topDatum && (
                <section className="grp">
                  <h3 className="t-label grp__label">Info card · hover preview and pinned</h3>
                  <div style={{ display: "flex", gap: 24, flexWrap: "wrap", alignItems: "flex-start" }}>
                    <div style={{ position: "relative", width: 260, minHeight: 230 }}>
                      <HotspotCard d={topDatum} mode="preview" style={{ position: "relative", left: 0, top: 0 }} />
                    </div>
                    <div style={{ position: "relative", width: 260, minHeight: 280 }}>
                      <HotspotCard d={topDatum} mode="pinned" style={{ position: "relative", left: 0, top: 0 }}
                        onClose={() => toast("× closes the pinned card.", "info")}
                        onDetails={() => setInspect(top)} onRoute={() => toast("Route here opens route planning in the workspace.", "info")} />
                    </div>
                  </div>
                </section>
              )}
              <section className="grp">
                <h3 className="t-label grp__label">Live map</h3>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <span className="t-label">Zoom</span>
                  {[13, 15, 17].map(z => (
                    <button key={z} type="button" className="atlas-btn atlas-btn--sm" aria-pressed={hsZoom === z} onClick={() => setHsZoom(z)}>{z}</button>
                  ))}
                  <span className="t-label" style={{ marginLeft: 12 }}>Marker label</span>
                  {(["none", "rank", "week"] as const).map(m => (
                    <button key={m} type="button" className="atlas-btn atlas-btn--sm" aria-pressed={hsLabel === m} onClick={() => setHsLabel(m)}>
                      {m === "none" ? "None" : m === "rank" ? "WCO rank" : "L/week"}
                    </button>
                  ))}
                  <label className="t-meta" style={{ display: "inline-flex", alignItems: "center", gap: 6, marginLeft: 12 }}>
                    <input type="checkbox" checked={hsNs} onChange={e => setHsNs(e.target.checked)} /> Show not significant
                  </label>
                </div>
                <div className="hs-preview">
                  <HotspotPreviewMap points={hsPoints} zoom={hsZoom} labelMode={hsLabel} showNs={hsNs} />
                </div>
              </section>
            </div>
          )}
        </Section>
        <Section title="Resize handles" note="Drag the edges of floating and side panels (6–8 px hit areas); the emerald line shows on hover, drag or keyboard focus. Arrow keys resize by 16 px (Shift 64), Enter or double-click resets. Try the legend panel (Open legend panel, top right).">
          <div className="surface-panel" style={{ position: "relative", width: 360, height: 120, borderRadius: 10, padding: 12 }}>
            <span className="t-meta">Panel edge handles: left, right, bottom and both bottom corners.</span>
            <div className="rz rz--e" data-active="true" aria-hidden />
            <div className="rz rz--s" aria-hidden />
          </div>
        </Section>

        {/* ── Controls ───────────────────────────────────────────────────── */}
        <Section title="Buttons" note="One primary action per context. Icon-only buttons always carry a label (aria-label + tooltip).">
          <Row>
            <Button variant="primary" icon={Route} onClick={() => toast("Primary action pressed.", "success")}>Build trip</Button>
            <Button icon={Download} onClick={() => toast("Secondary action pressed.", "info")}>Export CSV</Button>
            <Button variant="ghost" onClick={() => toast("Ghost action pressed.", "info")}>Cancel</Button>
            <Button variant="danger" icon={Trash2} onClick={() => toast("Destructive action pressed.", "warning")}>Delete</Button>
            <Button variant="primary" loading={busy} onClick={() => { setBusy(true); window.setTimeout(() => setBusy(false), 1500); }}>
              {busy ? "Saving" : "Show loading"}
            </Button>
            <Button disabled>Disabled</Button>
            <Button size="sm" icon={Plus} onClick={() => toast("Small button pressed.", "info")}>Small</Button>
          </Row>
          <Row>
            <IconButton icon={Ruler} label="Measure (M)" variant="secondary" onClick={() => toast("Measure tool lives in the workspace tool dock (Phase 4).", "info")} />
            <IconButton icon={MapPin} label="Drop pin (P)" variant="secondary" pressed onClick={() => toast("Pressed state shows the active tool.", "info")} />
            <IconButton icon={Copy} label="Copy coordinates" onClick={() => {
              void navigator.clipboard?.writeText("13.756500, 121.058300").then(
                () => toast("Copied 13.756500, 121.058300", "success"),
                () => toast("Clipboard unavailable in this browser.", "warning"));
            }} />
            <span className="atlas-soft"><Kbd>Ctrl</Kbd> <Kbd>K</Kbd> command palette · <Kbd>Esc</Kbd> closes the top panel</span>
          </Row>
        </Section>

        <Section title="Chips and provenance" note="Provenance chips tell the reader where each number comes from; hover or focus one for its meaning.">
          <Row>
            {(Object.keys(PROVENANCE) as Provenance[]).map(k => <ProvenanceChip key={k} kind={k} />)}
          </Row>
          <Row>
            <span className="atlas-soft">Filter by class:</span>
            {Object.keys(classColor).map(k => (
              <Chip key={k} swatch={classColor[k]} selected={classFilter === k}
                onClick={() => setClassFilter(f => (f === k ? null : k))}>{classLabel[k]}</Chip>
            ))}
            {classFilter && <Chip onRemove={() => setClassFilter(null)} removeLabel="Clear class filter">{classLabel[classFilter]}</Chip>}
            <Tooltip content="Tooltips appear on hover after 300 ms and immediately on keyboard focus.">
              <button type="button" className="atlas-btn atlas-btn--sm atlas-btn--ghost">What is a tooltip?</button>
            </Tooltip>
          </Row>
        </Section>

        {/* ── Data ───────────────────────────────────────────────────────── */}
        <Section title="Data" note="Live data from /gis/summary and /gis/hotspots. Click a row to open it in a floating panel.">
          <Tabs idPrefix="ds" label="Data examples" value={tab} onChange={setTab}
            items={[{ id: "table", label: "Table", count: rows ? visible.length : undefined },
                    { id: "readouts", label: "Readouts" }, { id: "states", label: "States" }]} />
          <div style={{ marginTop: 12 }}>
            <TabPanel idPrefix="ds" id="table" value={tab}>
              {!signedIn ? <SignedOut /> : error ? <ErrorState message={error} onRetry={load} /> : (
                <DataTable caption="Establishments with weekly WCO records" columns={columns} rows={visible}
                  rowId={r => r.establishment_id} loading={loading} maxHeight={380}
                  selected={selected} onSelectedChange={setSelected} activeId={inspect?.establishment_id}
                  onRowClick={setInspect} initialSort={{ key: "avg", dir: "desc" }}
                  empty={<EmptyState title="No establishments match">Clear the class filter to see all rows.</EmptyState>} />
              )}
              {selected.size > 0 && (
                <div className="atlas-soft" style={{ marginTop: 6 }}>
                  {selected.size} selected · <button type="button" className="atlas-btn atlas-btn--sm atlas-btn--ghost" onClick={() => setSelected(new Set())}>Clear selection</button>
                </div>
              )}
            </TabPanel>
            <TabPanel idPrefix="ds" id="readouts" value={tab}>
              {!signedIn ? <SignedOut /> : error ? <ErrorState message={error} onRetry={load} /> : !summary ? (
                <div style={{ display: "grid", gap: 10, maxWidth: 420 }}><Skeleton height={28} /><Skeleton height={14} width="60%" /></div>
              ) : (
                <div style={{ display: "flex", gap: 40, flexWrap: "wrap", alignItems: "flex-start" }}>
                  <Figure label="Total estimated generation">
                    <Readout size="xl" value={summary.total_wco_per_week} digits={0} unit="L/week" />
                  </Figure>
                  <Figure label="Mean per establishment">
                    <Readout size="lg" value={summary.mean_wco_per_establishment} digits={1} unit="L/week" />
                  </Figure>
                  <Figure label="Establishments with records">
                    <Readout size="lg" value={summary.total_establishments} />
                  </Figure>
                  <Figure label="Share of generation by class">
                    {summary.by_type.map(t => (
                      <div key={t.type} style={{ display: "flex", gap: 8, alignItems: "center", minWidth: 260 }}>
                        <span className="atlas-chip__swatch" style={{ background: classColor[t.type] }} aria-hidden />
                        <span style={{ flex: 1 }}>{classLabel[t.type] ?? t.type}</span>
                        <span className="atlas-mono atlas-soft">{fmt(t.count / summary.total_establishments * 100, 0)}% of sites</span>
                        <span className="atlas-mono" style={{ width: 92, textAlign: "right" }}>
                          {fmt(t.total_liters_per_week / summary.total_wco_per_week * 100, 0)}% of L
                        </span>
                      </div>
                    ))}
                  </Figure>
                </div>
              )}
            </TabPanel>
            <TabPanel idPrefix="ds" id="states" value={tab}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>
                <div style={panelBox}><SectionLabel>Loading</SectionLabel><div style={{ display: "grid", gap: 8, marginTop: 10 }}>
                  <Skeleton height={14} width="80%" /><Skeleton height={14} width="55%" /><Skeleton height={60} /></div></div>
                <div style={panelBox}><EmptyState title="No establishments in this area"
                  action={<Button size="sm" onClick={() => setClassFilter(null)}>Clear filters</Button>}>
                  Draw a larger area or clear the class filter.</EmptyState></div>
                <div style={panelBox}><ErrorState message="Example of how a failed request is shown. Retry reloads this page's data."
                  onRetry={load} /></div>
              </div>
            </TabPanel>
          </div>
        </Section>
      </div>

      {inspect && (
        <FloatingPanel id="design-inspector" title={inspect.name} subtitle={classLabel[inspect.type]} icon={MapPin}
          onClose={() => setInspect(null)} anchor="right" initial={{ w: 340 }}>
          <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 14px", margin: 0, padding: 12 }}>
            <dt className="atlas-label">Barangay</dt><dd style={{ margin: 0 }}>{inspect.barangay ?? "—"}</dd>
            <dt className="atlas-label">Mean</dt><dd style={{ margin: 0 }}><Readout value={inspect.avg_liters} digits={1} unit="L/week" after={<ProvenanceChip kind="modeled" />} /></dd>
            <dt className="atlas-label">Gi* z</dt><dd style={{ margin: 0 }} className="atlas-mono">{fmt(inspect.gi_star_z, 3)}</dd>
            <dt className="atlas-label">Hotspot</dt><dd style={{ margin: 0 }}>
              <Chip swatch={giColor[inspect.category]}>{inspect.category}</Chip></dd>
            <dt className="atlas-label">Weeks</dt><dd style={{ margin: 0 }} className="atlas-mono">{inspect.record_count}</dd>
          </dl>
          <p className="atlas-soft" style={{ padding: "0 12px 12px", margin: 0, fontSize: fontSize.xs }}>
            Drag the header to move · arrow keys move it when the header is focused · Esc closes · drag the corner to resize.
          </p>
        </FloatingPanel>
      )}
      {legendOpen && (
        <FloatingPanel id="design-legend" title="Legend" icon={Layers} anchor="left" initial={{ w: 280 }}
          onClose={() => setLegendOpen(false)}>
          <div style={{ padding: 12, display: "grid", gap: 10 }}>
            <SectionLabel>Gi* hotspot class</SectionLabel>
            {[["high", "Hot spot, p < 0.01"], ["medium", "Hot spot, p < 0.05"], ["low", "Not significant"], ["coldspot", "Cold spot, p < 0.05"]].map(([k, l]) => (
              <div key={k} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ width: 12, height: 12, borderRadius: "50%", background: giColor[k] }} aria-hidden />
                <span style={{ flex: 1 }}>{l}</span>
                <span className="atlas-mono atlas-soft">{summary?.hotspot_counts?.[k] ?? "—"}</span>
              </div>
            ))}
            <span className="atlas-soft" style={{ fontSize: fontSize.xs }}>Counts from /gis/summary (unadjusted p-values).</span>
          </div>
        </FloatingPanel>
      )}
    </main>
  );
}

// ── Local layout helpers (page-only) ─────────────────────────────────────────

const panelBox: React.CSSProperties = {
  background: "#fff", border: "1px solid var(--atlas-line)", borderRadius: "var(--atlas-r-panel)", padding: 12,
};

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section>
      <div style={{ display: "flex", alignItems: "baseline", gap: 12, borderBottom: "1px solid var(--atlas-line)", paddingBottom: 6, marginBottom: 12, flexWrap: "wrap" }}>
        <h2 className="atlas-h2">{title}</h2>
        {note && <span className="atlas-soft" style={{ fontSize: fontSize.xs }}>{note}</span>}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>{children}</div>
    </section>
  );
}

/** One mini-visual specimen: a group (label above a box). */
function Viz({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="grp">
      <h3 className="t-label grp__label">{title}</h3>
      <div className="box" style={{ display: "grid", gap: 10, alignContent: "start", minHeight: 96 }}>
        {sub && <span className="t-meta">{sub}</span>}
        {children}
      </div>
    </section>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>{children}</div>;
}

function Figure({ label, children }: { label: string; children: React.ReactNode }) {
  return <div style={{ display: "flex", flexDirection: "column", gap: 4 }}><SectionLabel>{label}</SectionLabel>{children}</div>;
}

function Ramp({ title, items, compact }: { title: string; items: [string, string][]; compact?: boolean }) {
  return (
    <div>
      <SectionLabel>{title}</SectionLabel>
      <div style={{ display: "flex", gap: compact ? 0 : 10, marginTop: 6, flexWrap: "wrap" }}>
        {items.map(([l, c]) => compact
          ? <span key={l} title={c} style={{ width: 28, height: 14, background: c }} />
          : <span key={l} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 12, height: 12, borderRadius: "50%", background: c }} aria-hidden />{l}
            </span>)}
      </div>
    </div>
  );
}

function SignedOut() {
  return (
    <EmptyState title="Sign in to load real data"
      action={<Link href="/?signin=1" className="atlas-btn atlas-btn--sm atlas-btn--primary" style={{ textDecoration: "none" }}>Sign in</Link>}>
      This reference shows live establishments and readouts from the API, never sample data.
    </EmptyState>
  );
}

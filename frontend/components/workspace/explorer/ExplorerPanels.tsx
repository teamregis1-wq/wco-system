"use client";

/**
 * GIS Explorer panels (SSR-safe, no Leaflet imports):
 * Layers (toggles, opacity, legend with class filters, marker colour, saved views),
 * Measure, Pin, Area summary and Multi-selection. (Shortcuts are in Help & labels, components/workspace/HelpPanel.tsx.)
 */
import { Fragment, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bookmark, Copy, Crosshair, Eye, EyeOff, FileDown, Filter, GitCompareArrows, Layers, Link2, MapPin, PenTool, Route,
  Ruler, Trash2, X,
} from "lucide-react";
import { ATLAS_HEAT_LEGEND } from "@/lib/map/kde";
import { useAuth } from "@/lib/auth-context";
import { requestMapPdf } from "@/lib/map/map-pdf";
import { useKde } from "@/lib/data";
import { fmtDateTime } from "@/lib/format";
import { formatMeters, nearest, pathLengths } from "@/lib/map/geo-tools";
import { classColor, classLabel, color } from "@/lib/ui/tokens";
import { loadSavedViews, storeSavedViews, type SavedView } from "@/lib/map/view-state";
import { Button, IconButton } from "@/components/ui/Button";
import { ProvenanceChip } from "@/components/ui/Chip";
import { FloatingPanel } from "@/components/ui/FloatingPanel";
import { InfoTip } from "@/components/ui/InfoTip";
import { ListCard } from "@/components/ui/ListCard";
import { MiniHistogram, StackedBar, WcoBar, potentialFromGi } from "@/components/ui/MiniViz";
import { setPrefs, usePrefs, useVolumeUnit } from "@/lib/prefs";
import { ColourBy, HotspotLegend, TYPE_ORDER } from "@/components/map/HotspotLegend";
import { FlatSwatch } from "@/components/map/FlatSwatch";
import { GroupBox } from "@/components/ui/GroupBox";
import { typeStyle } from "@/lib/map/hotspot";
import { Kbd, Readout, SectionLabel, fmt } from "@/components/ui/Readout";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { toast } from "@/components/layout/Toast";
import { COMPARE_MAX, useWorkspace } from "@/components/workspace/WorkspaceContext";
import { useExplorer } from "@/components/workspace/explorer/ExplorerStore";
import { useExplorerData } from "@/components/workspace/explorer/useExplorerData";
import { useFilteredPoints } from "@/components/workspace/explorer/useFilteredPoints";
import { copyText } from "@/components/workspace/explorer/Inspector";
import { useRoutePlanningHref } from "@/components/workspace/explorer/ToolDock";

/** Flat type swatch (no outline); neutral when the type colour is not on the map. */
function Swatch({ type }: { type: string | null }) {
  return <FlatSwatch style={type ? typeStyle(type) : { fill: color.line, ink: "#FFFFFF", rings: false }} zoom={14} cell={24} />;
}

// ── Layers ───────────────────────────────────────────────────────────────────

export function LayerPanel({ currentQuery, applyQuery }: { currentQuery: () => string; applyQuery: (q: string) => void }) {
  const { layers, setLayerVisible, markerColor, setMarkerColor } = useWorkspace();
  const ex = useExplorer();
  const { points, loading, error, reload } = useExplorerData();
  const heatOn = layers.find(l => l.id === "heat")?.visible ?? false;
  const prefs = usePrefs();
  const kde = useKde(heatOn);
  const [views, setViews] = useState<SavedView[]>(() => (typeof window === "undefined" ? [] : loadSavedViews()));
  const [name, setName] = useState("");

  const counts = useMemo(() => {
    const byClass: Record<string, number> = {};
    const byGi: Record<string, number> = {};
    points.forEach(p => {
      byClass[p.type] = (byClass[p.type] ?? 0) + 1;
      const g = p.stats?.category ?? "none";
      byGi[g] = (byGi[g] ?? 0) + 1;
    });
    return { byClass, byGi };
  }, [points]);
  const legendRows = useMemo(() => points.map(p => ({ category: p.stats?.category ?? null, type: p.type })), [points]);

  function saveView() {
    const n = name.trim();
    if (!n) { toast("Name the view first.", "warning"); return; }
    const next = [{ id: String(Date.now()), name: n.slice(0, 60), query: currentQuery(), savedAt: new Date().toISOString() },
                  ...views.filter(v => v.name !== n)].slice(0, 20);
    if (storeSavedViews(next)) { setViews(next); setName(""); toast(`Saved view “${n}”.`, "success"); }
    else toast("This browser blocks local storage, so views cannot be saved.", "error");
  }
  function removeView(id: string) {
    const next = views.filter(v => v.id !== id);
    if (storeSavedViews(next)) setViews(next);
  }

  return (
    <FloatingPanel id="explorer-layers" title="Layers" icon={Layers} anchor="left" initial={{ w: 340 }}
      onClose={() => ex.setLayersPanel(false)}>
      <div className="grps" style={{ padding: 16 }}>
        {error && <ErrorState message={error} onRetry={reload} />}

        <GroupBox level={3} label="Layers">
          <div style={{ display: "grid", gap: 8 }}>
            {layers.map(l => {
              const key = l.id === "heat" ? "heat" : l.id === "establishments" ? "markers" : null;
              return (
                <div key={l.id} style={{ display: "grid", gap: 2 }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                    <input type="checkbox" checked={l.visible} onChange={e => setLayerVisible(l.id, e.target.checked)}
                      style={{ accentColor: "var(--atlas-emerald)" }} />
                    <span style={{ flex: 1 }}>{l.label}</span>
                    {l.source && <InfoTip label={`Source of ${l.label}`}><span className="atlas-mono">{l.source}</span></InfoTip>}
                  </label>
                  {key && l.visible && (
                    <label style={{ display: "flex", alignItems: "center", gap: 8, paddingLeft: 22 }}>
                      <span className="atlas-soft" style={{ fontSize: 12, width: 52, flexShrink: 0 }}>Opacity</span>
                      <input type="range" min={0.1} max={1} step={0.05} value={ex.opacity[key]}
                        onChange={e => ex.setOpacity(key, Number(e.target.value))} aria-label={`${l.label} opacity`}
                        style={{ flex: 1, minWidth: 0, accentColor: "var(--atlas-emerald)" }} />
                      <span className="atlas-mono" style={{ fontSize: 12, width: 38, flexShrink: 0, textAlign: "right" }}>{Math.round(ex.opacity[key] * 100)}%</span>
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        </GroupBox>

        <GroupBox level={3} label="Color by">
          <ColourBy value={markerColor} onChange={setMarkerColor} />
        </GroupBox>

        <GroupBox level={3} label="Filter by establishment type"
          actions={ex.hiddenClasses.size > 0 ? <button type="button" className="atlas-btn atlas-btn--sm atlas-btn--ghost" onClick={() => ex.setHiddenClasses([])}>Show all</button> : undefined}>
          {loading && !points.length ? <><Skeleton height={12} /><Skeleton height={12} width="70%" /></> : (
            TYPE_ORDER.map(k => {
              const hidden = ex.hiddenClasses.has(k);
              return (
                <button key={k} type="button" className="ws-legend-row" aria-pressed={!hidden}
                  title={hidden ? "Show this type on the map" : "Hide this type from the map"} onClick={() => ex.toggleClass(k)}>
                  {/* Type colours only while the map is coloured by type; in Hotspot mode the map uses the Gi* colours. */}
                  <Swatch type={markerColor === "class" && !hidden ? k : null} />
                  <span style={{ flex: 1, textDecoration: hidden ? "line-through" : undefined }}>{classLabel[k] ?? k}</span>
                  <span className="atlas-mono atlas-soft">{counts.byClass[k] ?? 0}</span>
                  {hidden ? <EyeOff size={13} aria-hidden /> : <Eye size={13} aria-hidden style={{ opacity: 0.45 }} />}
                </button>
              );
            })
          )}
        </GroupBox>

        {markerColor === "gi" && (
          <GroupBox level={3} label="Gi* hotspot class">
            <div style={{ display: "grid", gap: 8 }}>
              <HotspotLegend rows={legendRows} noRecords={counts.byGi.none ?? 0} />
              <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }} role="radiogroup" aria-label="Marker label">
                <span className="t-meta" style={{ marginRight: 4 }}>Marker label</span>
                {([["none", "None"], ["rank", "WCO rank"], ["week", "L/week"]] as const).map(([k, l]) => (
                  <button key={k} type="button" role="radio" aria-checked={prefs.hotspotLabel === k}
                    className="atlas-btn atlas-btn--sm" onClick={() => setPrefs({ hotspotLabel: k })}>{l}</button>
                ))}
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input type="checkbox" checked={prefs.hotspotShowNs} onChange={e => setPrefs({ hotspotShowNs: e.target.checked })}
                  style={{ accentColor: "var(--atlas-emerald)" }} />
                <span className="t-meta">Show not significant</span>
              </label>
            </div>
          </GroupBox>
        )}

        {heatOn && (
          <GroupBox level={3} label={<>WCO density (KDE)
            <InfoTip label="About the density surface">
              Volume-weighted kernel density of mean weekly WCO (relative 0–1, not L/km²){kde.data ? <>; kernel σ ≈ {fmt(kde.data.bandwidth_m, 0)} m</> : null}. Modeled from the synthetic records.
            </InfoTip></>}>
            <div style={{ display: "flex", borderRadius: 3, overflow: "hidden", border: "1px solid var(--atlas-line)" }}>
              {ATLAS_HEAT_LEGEND.map(c => <span key={c} style={{ flex: 1, height: 10, background: c }} />)}
            </div>
            <div className="atlas-soft atlas-mono" style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginTop: 2 }}>
              <span>low</span><span>relative density 0–1</span><span>high</span>
            </div>
          </GroupBox>
        )}

        <GroupBox level={3} label={<>Saved views <InfoTip label="About saved views">Save the map position, layers and filters to return to them later (this browser only).</InfoTip></>}>
          <div style={{ display: "grid", gap: 6 }}>
            <form style={{ display: "flex", gap: 6 }} onSubmit={e => { e.preventDefault(); saveView(); }}>
              <input value={name} onChange={e => setName(e.target.value)} placeholder="Name this view" aria-label="View name"
                maxLength={60} className="ws-input" style={{ flex: 1, minWidth: 0, background: "#FFFFFF" }} />
              <Button size="sm" icon={Bookmark} type="submit">Save</Button>
            </form>
            {views.length === 0 ? <span className="t-meta">No saved views yet</span> : views.map(v => (
              <div key={v.id} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <button type="button" className="ws-legend-row" style={{ flex: 1 }} onClick={() => applyQuery(v.query)}
                  title={`Saved ${fmtDateTime(v.savedAt)}`}>
                  <Bookmark size={13} aria-hidden /> <span style={{ flex: 1 }}>{v.name}</span>
                </button>
                <IconButton size="sm" icon={Trash2} label={`Delete view ${v.name}`} onClick={() => removeView(v.id)} />
              </div>
            ))}
          </div>
        </GroupBox>

        <GroupBox level={3} label="Share and export">
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <Button size="sm" icon={Link2} onClick={() => copyText(window.location.href)}>Copy link to this view</Button>
            <Button size="sm" icon={FileDown} onClick={requestMapPdf}>Export map (PDF)</Button>
          </div>
        </GroupBox>
      </div>
    </FloatingPanel>
  );
}
// ── Measure ──────────────────────────────────────────────────────────────────

export function MeasurePanel() {
  const ex = useExplorer();
  const { segments, total } = pathLengths(ex.measure);
  if (ex.tool !== "measure" && !ex.measure.length) return null;
  return (
    <FloatingPanel id="explorer-measure" title="Measure" icon={Ruler} anchor="left" initial={{ w: 260, y: 420 }}
      onClose={() => { ex.setMeasure([]); ex.setMeasureDone(false); if (ex.tool === "measure") ex.setTool("select"); }}>
      <div className="grps" style={{ padding: 16, gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Readout size="lg" value={total / 1000} digits={total < 10_000 ? 3 : 2} unit="km" />
          <ProvenanceChip kind="straight" />
          <InfoTip label="How to measure">
            Click the map to add points. Double-click or <Kbd>Enter</Kbd>/<Kbd>Esc</Kbd> finishes; <Kbd>⌫</Kbd> removes the last point.
            After finishing, a click starts a new measurement.
          </InfoTip>
        </div>
        {segments.length ? (
          <dl className="box kv">
            {segments.slice(0, 5).map((m, i) => <Fragment key={i}><dt>Segment {i + 1}</dt><dd className="atlas-mono">{formatMeters(m)}</dd></Fragment>)}
          </dl>
        ) : <span className="t-meta">Click the map to place the first point.</span>}
        {segments.length > 5 && (
          <details className="more"><summary>More details ({segments.length - 5} more segments)</summary>
            <dl className="box kv">
              {segments.slice(5).map((m, i) => <Fragment key={i}><dt>Segment {i + 6}</dt><dd className="atlas-mono">{formatMeters(m)}</dd></Fragment>)}
            </dl>
          </details>
        )}
        {ex.measure.length > 0 && <Button size="sm" icon={X} onClick={() => { ex.setMeasure([]); ex.setMeasureDone(false); }}>Clear</Button>}
      </div>
    </FloatingPanel>
  );
}

// ── Pin ──────────────────────────────────────────────────────────────────────

export function PinPanel() {
  const router = useRouter();
  const { can } = useAuth();
  const { select, flyTo } = useWorkspace();
  const ex = useExplorer();
  const { filtered } = useFilteredPoints();
  const [showNearest, setShowNearest] = useState(false);
  const pin = ex.pin;
  const near = useMemo(() => (pin ? nearest(pin, filtered, p => ({ lat: p.latitude, lng: p.longitude }), 5) : []), [pin, filtered]);
  if (!pin) return null;
  const coords = `${pin.lat.toFixed(6)}, ${pin.lng.toFixed(6)}`;

  return (
    <FloatingPanel id="explorer-pin" title="Dropped pin" icon={MapPin} anchor="right" initial={{ w: 300, y: 460 }}
      onClose={() => ex.setPin(null)}>
      <div style={{ padding: "10px 12px 12px", display: "grid", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span className="atlas-mono">{coords}</span>
          <IconButton size="sm" icon={Copy} label="Copy coordinates" onClick={() => copyText(coords)} />
          <InfoTip label="About the pin">The pin is also the start for Route here in the Inspector.</InfoTip>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {/* Collector Finder needs collector_ranking; other roles get the pin as the multi-stop depot. */}
          <Button size="sm" icon={Route} onClick={() => router.push(can("collector_ranking")
            ? `/routes?mode=finder&origin=${pin.lat.toFixed(6)},${pin.lng.toFixed(6)}`
            : `/routes?mode=tsp&depot=${pin.lat.toFixed(6)},${pin.lng.toFixed(6)}`)}>
            Use as route start
          </Button>
          <Button size="sm" icon={Crosshair} aria-pressed={showNearest} onClick={() => setShowNearest(s => !s)}>
            Find nearest establishments
          </Button>
        </div>
        {showNearest && (
          <div style={{ display: "grid", gap: 2 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <SectionLabel>Nearest {near.length}</SectionLabel><ProvenanceChip kind="straight" />
            </div>
            {near.length === 0 ? <span className="atlas-soft">No establishments pass the current filters.</span> : (
              <ul className="lc-list">
                {near.map(({ item, meters }) => (
                  <li key={item.id}>
                    <ListCard name={item.name} id={item.wco_code} type={item.type}
                      onClick={() => { select(item.id); flyTo(item.latitude, item.longitude, 17); }}
                      value={formatMeters(meters)} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </FloatingPanel>
  );
}

// ── Area summary ─────────────────────────────────────────────────────────────

export function AreaPanel() {
  const router = useRouter();
  const { select, flyTo, setCompare } = useWorkspace();
  const ex = useExplorer();
  const u = useVolumeUnit();
  const { inArea } = useFilteredPoints();
  const { points } = useExplorerData();
  const cityMax = useMemo(() => Math.max(0, ...points.map(p => p.stats?.avg_liters ?? 0)), [points]);
  if (!ex.area) return null;

  const withStats = inArea.filter(p => p.stats);
  const sum = withStats.reduce((s, p) => s + p.stats!.avg_liters, 0);
  const mean = withStats.length ? sum / withStats.length : null;
  const top = [...withStats].sort((a, b) => b.stats!.avg_liters - a.stats!.avg_liters).slice(0, 5);
  const mix = Object.keys(classColor).map(k => ({
    key: k, label: classLabel[k] ?? k, color: classColor[k],
    value: withStats.filter(p => p.type === k).reduce((s, p) => s + p.stats!.avg_liters * u.factor, 0),
  }));
  const noRecords = inArea.length - withStats.length;

  return (
    <FloatingPanel id="explorer-area" title="Area summary" icon={PenTool} anchor="right" initial={{ w: 340 }}
      onClose={() => { ex.setArea(null); ex.setAreaFilter(false); }}>
      <div className="grps cq" style={{ padding: 16 }}>
        {inArea.length === 0 ? (
          <EmptyState title="No establishments inside">Draw a larger area, or clear this one and try another part of the city.</EmptyState>
        ) : (
          <>
            <div className="stat-tiles">
              <div className="stat-tile"><span className="t-label">Sites</span><span className="t-stat">{inArea.length}</span>
                {noRecords > 0 && <span className="t-meta" title="Establishments without WCO records are not in the totals">{noRecords} no records</span>}</div>
              <div className="stat-tile"><span className="t-label">Total</span>
                <span className="t-stat">{fmt(sum * u.factor, 0)}<span className="t-unit">{u.short}</span></span><ProvenanceChip kind="modeled" /></div>
              <div className="stat-tile"><span className="t-label">Mean</span>
                <span className="t-stat">{mean != null ? fmt(mean * u.factor, 1) : "—"}<span className="t-unit">{u.short}</span></span></div>
            </div>
            {sum > 0 && (
              <section className="grp">
                <h3 className="t-label grp__label">Class mix <ProvenanceChip kind="modeled" /></h3>
                <div className="box"><StackedBar label="Estimated WCO by class in this area" unit={u.short} provenance="modeled" parts={mix} /></div>
              </section>
            )}
            {withStats.length >= 2 && (
              <section className="grp">
                <h3 className="t-label grp__label">Distribution</h3>
                <div className="box">
                  <MiniHistogram values={withStats.map(p => p.stats!.avg_liters * u.factor)} unit={u.short}
                    label={`Mean ${u.short} per establishment in this area`} bins={Math.min(8, Math.max(3, Math.ceil(Math.sqrt(withStats.length))))} />
                </div>
              </section>
            )}
            {top.length > 0 && (
              <section className="grp">
                <h3 className="t-label grp__label">Top {top.length}</h3>
                <ul className="lc-list">
                  {top.map(p => (
                    <li key={p.id}>
                      <ListCard name={p.name} id={p.wco_code} type={p.type}
                        onClick={() => { select(p.id); flyTo(p.latitude, p.longitude, 17); }}
                        value={fmt(p.stats!.avg_liters * u.factor, 1)} unit={u.short}
                        viz={<WcoBar value={p.stats!.avg_liters * u.factor} max={cityMax * u.factor}
                          potential={potentialFromGi(p.stats!.category)} unit={u.short} width={64} />} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <Button size="sm" icon={Filter} aria-pressed={ex.areaFilter} onClick={() => ex.setAreaFilter(!ex.areaFilter)}>
            {ex.areaFilter ? "Show all on map" : "Filter map to area"}
          </Button>
          <Button size="sm" disabled={!inArea.length} onClick={() => ex.setMulti(inArea.map(p => p.id))}>Select all inside</Button>
          <Button size="sm" icon={Route} disabled={!inArea.length}
            onClick={() => router.push(`/routes?mode=tsp&ids=${inArea.map(p => p.id).join(",")}`)}>Send to route planning</Button>
          <Button size="sm" icon={GitCompareArrows} disabled={top.length < 2}
            onClick={() => { setCompare(top.slice(0, COMPARE_MAX).map(p => p.id)); toast(`Comparing the top ${Math.min(COMPARE_MAX, top.length)}.`, "info"); }}>
            Compare top {Math.min(COMPARE_MAX, top.length)}
          </Button>
          <Button size="sm" variant="ghost" icon={Trash2} onClick={() => { ex.setArea(null); ex.setAreaFilter(false); }}>Clear area</Button>
        </div>
      </div>
    </FloatingPanel>
  );
}

// ── Multi-selection ──────────────────────────────────────────────────────────

export function MultiPanel() {
  const router = useRouter();
  const { setCompare } = useWorkspace();
  const ex = useExplorer();
  const { points } = useExplorerData();
  const routeHref = useRoutePlanningHref();
  if (ex.multi.size === 0) return null;
  const items = points.filter(p => ex.multi.has(p.id));
  const sum = items.reduce((s, p) => s + (p.stats?.avg_liters ?? 0), 0);

  return (
    <FloatingPanel id="explorer-multi" title={`${items.length} selected`} icon={Layers} anchor="right"
      initial={{ w: 300, y: 300 }} onClose={() => ex.setMulti([])}>
      <div style={{ padding: "10px 12px 12px", display: "grid", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Readout value={sum} digits={0} unit="L/week combined mean" /><ProvenanceChip kind="modeled" />
          <InfoTip label="About the selection">Shift-click markers to add or remove them.</InfoTip>
        </div>
        <div style={{ maxHeight: 180, overflow: "auto", display: "grid", gap: 1 }}>
          {items.map(p => (
            <div key={p.id} className="ws-legend-row" style={{ cursor: "default" }}>
              <Swatch type={p.type} />
              <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
              <IconButton size="sm" icon={X} label={`Remove ${p.name} from the selection`} onClick={() => ex.toggleMulti(p.id)} />
            </div>
          ))}
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <Button size="sm" icon={GitCompareArrows} disabled={items.length < 2}
            onClick={() => { setCompare(items.slice(0, COMPARE_MAX).map(p => p.id));
                             if (items.length > COMPARE_MAX) toast(`Compare holds ${COMPARE_MAX}; the first ${COMPARE_MAX} were added.`, "info"); }}>
            Compare
          </Button>
          <Button size="sm" icon={Route} onClick={() => router.push(routeHref())}>Route planning</Button>
          <Button size="sm" variant="ghost" onClick={() => ex.setMulti([])}>Clear</Button>
        </div>
      </div>
    </FloatingPanel>
  );
}

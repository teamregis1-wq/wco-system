"use client";

/**
 * /design sections for Design Update 5: the six surface tokens (with live WCAG contrast,
 * including floating panels over the light and satellite basemaps) and every shared page
 * component with its variants. All example data is real (/gis/hotspots rows passed in).
 */
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Download, FileDown, FileUp, Plus, RotateCcw, Search, Settings2, Trash2, Upload } from "lucide-react";
import { contrast, over } from "@/lib/ui/contrast";
import { classColor, classLabel, color, hotspotPalette, surfaces } from "@/lib/ui/tokens";
import { hotspotKey } from "@/lib/map/hotspot";
import { Button } from "@/components/ui/Button";
import { ActionGroup, OverflowMenu, PageHeader } from "@/components/ui/PageHeader";
import { AdvancedFilters, FilterContainer, FilterField, type ActiveFilter } from "@/components/ui/Filters";
import { GroupBox, StatTile } from "@/components/ui/GroupBox";
import { Drawer, Stepper, type Step } from "@/components/ui/Drawer";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { ConfirmDialog, Modal } from "@/components/ui/Dialog";
import { BarNumber, DataTable, MTh, NameCell, StatusDot, type Column } from "@/components/ui/DataTable";
import { fmtDelta, fmtEff, fmtKm, fmtLTotal, fmtLWeek, fmtMin, fmtPct, fmtScore } from "@/lib/format";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { InfoTip } from "@/components/ui/InfoTip";
import { toast } from "@/components/layout/Toast";

export interface GalleryRow {
  establishment_id: number; name: string; type: string; barangay: string | null;
  avg_liters: number; category: string; gi_star_z: number;
}

const f1 = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const ratio = (a: string, b: string) => contrast(a, b).toFixed(2);

/** Representative basemap backgrounds for the float-panel checks (sampled tile colours). */
const BACKDROPS = [
  { id: "light", label: "Light basemap (CARTO Positron)", bg: "#FAFAF8" },
  { id: "streets", label: "Streets basemap (OSM)", bg: "#F2EFE9" },
  { id: "sat-dark", label: "Satellite, dark vegetation", bg: "#1E2A1A" },
  { id: "sat-black", label: "Satellite, worst case (black)", bg: "#000000" },
];

function Cell({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <div style={{ display: "grid", gap: 8, alignContent: "start", ...style }}>{children}</div>;
}

export function SurfaceGallery() {
  const list: { cls: string; name: string; use: string; end: string; dark?: boolean }[] = [
    { cls: "s-raised", name: "surface-raised", use: "Important cards, key result groups, highlighted sections", end: surfaces.raisedEnd },
    { cls: "s-tint", name: "surface-tint", use: "Filter containers and form section groups", end: surfaces.tintEnd },
    { cls: "s-float", name: "surface-float", use: "Floating map panels and controls (blur ≤ 12 px; denser over satellite)", end: over(surfaces.floatDenseEnd, "#000000") },
    { cls: "s-dock", name: "surface-dock", use: "Nav dock and the selected nav item", end: surfaces.dockEnd, dark: true },
    { cls: "s-flat", name: "surface-flat", use: "Dense tables, form inputs, data-heavy content", end: "#FFFFFF" },
  ];
  // Float effective background: the most transparent stop (0.78) composited over each backdrop.
  const floatChecks = BACKDROPS.map(b => {
    // Satellite backdrops use the dense float (body[data-basemap="dark"]).
    const eff = over(b.id.startsWith("sat") ? surfaces.floatDenseEnd : surfaces.floatEnd, b.bg);
    return { ...b, eff, ink: contrast(color.ink, eff), soft: contrast(color.inkSoft, eff), emerald: contrast(color.emerald, eff) };
  });
  return (
    <div className="grps">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 }}>
        {list.map(s => (
          <div key={s.name} className={s.cls} style={{ borderRadius: "var(--atlas-r-panel)", padding: 16, display: "grid", gap: 6, minHeight: 120 }}>
            <span className="t-label" style={s.dark ? { color: "var(--atlas-mint)" } : undefined}>{s.name}</span>
            <span className="t-body" style={s.dark ? { color: "#FFFFFF" } : undefined}>{s.use}</span>
            <span className="t-mono-sm" style={{ color: s.dark ? "#CFE6D8" : "var(--atlas-ink-soft)" }}>
              {s.dark ? `white ${ratio("#FFFFFF", s.end)}:1` : `ink ${ratio(color.ink, s.end)} · soft ${ratio(color.inkSoft, s.end)} · emerald ${ratio(color.emerald, s.end)}`}
              {s.cls === "s-float" ? " (worst case, over black)" : " (darkest stop)"}
            </span>
          </div>
        ))}
        <div style={{ borderRadius: "var(--atlas-r-panel)", padding: 16, display: "grid", gap: 6, background: "var(--atlas-s-primary)", color: "#FFFFFF", minHeight: 120 }}>
          <span className="t-label" style={{ color: "#FFFFFF" }}>action-primary</span>
          <span className="t-body">Primary buttons only</span>
          <span className="t-mono-sm">white {ratio("#FFFFFF", "#1D8455")}–{ratio("#FFFFFF", "#18794E")}:1</span>
        </div>
      </div>
      <GroupBox label={<>surface-float over the basemaps (text AA ≥ 4.5:1) <InfoTip label="How this is checked">Effective background = the panel&apos;s most transparent stop composited over a representative basemap colour: rgba(241,248,243,0.78) on the light and street basemaps, the dense float rgba(241,248,243,0.96) while the satellite basemap is active; the blur only softens the imagery further. Without backdrop-filter support, with reduced transparency and in print the panel is solid white.</InfoTip></>} variant="flat">
        <table className="ws-metrics" style={{ width: "100%" }}>
          <thead><tr><th style={{ textAlign: "left" }}>Backdrop</th><th>Panel colour</th><th>Ink</th><th>Secondary text</th><th>Emerald</th></tr></thead>
          <tbody>
            {floatChecks.map(c => (
              <tr key={c.id}>
                <td style={{ textAlign: "left" }}><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: c.bg, border: "1px solid var(--atlas-line)", marginRight: 6 }} />{c.label}</td>
                <td className="atlas-mono">{c.eff}</td>
                {[c.ink, c.soft, c.emerald].map((r, i) => <td key={i} className="atlas-mono" style={{ color: r >= 4.5 ? undefined : "var(--atlas-danger)" }}>{r.toFixed(2)}{r >= 4.5 ? " ✓" : " ✗"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </GroupBox>
    </div>
  );
}

const STEPS: Step[] = [{ id: "details", label: "Details" }, { id: "type", label: "Type" }, { id: "location", label: "Location" }, { id: "review", label: "Review" }];

export function ComponentGallery({ rows }: { rows: GalleryRow[] | null }) {
  const [view, setView] = useState<"map" | "split" | "list">("split");
  const [q, setQ] = useState("");
  const [types, setTypes] = useState<Set<string>>(new Set());
  const [minL, setMinL] = useState("");
  const [drawer, setDrawer] = useState(false);
  const [step, setStep] = useState(1);
  const [modal, setModal] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const data = useMemo(() => rows ?? [], [rows]);
  const typeCounts = useMemo(() => Object.fromEntries(Object.keys(classLabel).map(t => [t, data.filter(r => r.type === t).length])), [data]);
  const max = useMemo(() => Math.max(1, ...data.map(r => r.avg_liters)), [data]);
  const filtered = useMemo(() => data.filter(r =>
    (!q || r.name.toLowerCase().includes(q.toLowerCase())) && (!types.size || types.has(r.type)) && (!minL || r.avg_liters >= Number(minL))),
  [data, q, types, minL]);
  const active: ActiveFilter[] = [
    ...(q ? [{ key: "q", label: `“${q}”`, onClear: () => setQ("") }] : []),
    ...Array.from(types).map(t => ({ key: t, label: classLabel[t], onClear: () => setTypes(s => { const n = new Set(s); n.delete(t); return n; }) })),
    ...(minL ? [{ key: "min", label: `≥ ${minL} L/week`, onClear: () => setMinL("") }] : []),
  ];
  const reset = () => { setQ(""); setTypes(new Set()); setMinL(""); };
  const first = data[0];

  const columns: Column<GalleryRow>[] = [
    { key: "name", header: "Establishment", locked: true, minWidth: 200, sortValue: r => r.name,
      render: r => <NameCell name={r.name} id={`ID ${r.establishment_id}`} dotColor={classColor[r.type]} /> },
    { key: "type", header: "Type", width: 128, sortValue: r => r.type, render: r => classLabel[r.type] ?? r.type },
    { key: "brgy", header: "Barangay", width: 132, sortValue: r => r.barangay ?? "", render: r => r.barangay ?? "—" },
    { key: "wco", header: "Est. WCO", info: <InfoTip label="About Est. WCO">Modeled synthetic estimate based on establishment type, not a measured or collected volume.</InfoTip>,
      label: "Est. WCO", unit: "L/week", numeric: true, emphasis: true, width: 136, sortValue: r => r.avg_liters,
      render: r => <BarNumber value={r.avg_liters} max={max} text={fmtLWeek(r.avg_liters)} /> },
    { key: "z", header: "Gi* z", numeric: true, width: 80, sortValue: r => r.gi_star_z, render: r => fmtScore(r.gi_star_z) },
    { key: "class", header: "Hotspot class", width: 152, sortValue: r => r.gi_star_z,
      render: r => { const k = hotspotKey(r.category); const p = k ? hotspotPalette[k] : null; return p ? <StatusDot color={p.color} label={p.label} showLabel /> : "—"; } },    { key: "act", header: <span className="sr-only">Actions</span>, label: "Actions", width: 64, align: "center",
      render: r => <OverflowMenu label={`Actions for ${r.name}`} items={[
        { id: "view", label: "View details", onClick: () => toast(`Gallery: ${r.name}`, "info") },
        { id: "deact", label: "Deactivate", icon: Trash2, danger: true, onClick: () => setConfirm(true) },
      ]} /> },
  ];

  return (
    <div className="grps" style={{ gap: 24 }}>
      <GroupBox label="PageHeader + ActionGroup (one primary per view)" variant="flat">
        <div style={{ display: "grid", gap: 20 }}>
          <PageHeader title="Establishments" context={rows ? `${data.length} · ${data.length} mapped` : "—"}
            secondary={<ActionGroup actions={[{ id: "imp", label: "Import CSV", icon: Upload, onClick: () => toast("Gallery only", "info") }, { id: "exp", label: "Export", icon: Download, onClick: () => toast("Gallery only", "info") }]}
              overflow={[{ id: "tpl", label: "Download template", icon: FileDown, onClick: () => toast("Gallery only", "info") }, { id: "cols", label: "Columns", icon: Settings2, onClick: () => toast("Gallery only", "info") }]} />}
            primary={<Button variant="primary" icon={Plus} onClick={() => { setStep(0); setDrawer(true); }}>Add establishment</Button>}>
            <SegmentedControl label="View" value={view} onChange={setView}
              options={[{ id: "map", label: "Map" }, { id: "split", label: "Split" }, { id: "list", label: "List", count: data.length }]} />
          </PageHeader>
          <PageHeader title="Forecasting" context="13-week forecast" primary={<Button variant="primary" onClick={() => toast("Gallery only", "info")}>Generate forecast</Button>} />
          <PageHeader title="Settings" />
        </div>
      </GroupBox>

      <GroupBox label="SegmentedControl" variant="flat">
        <div style={{ display: "flex", gap: 24, flexWrap: "wrap", alignItems: "center" }}>
          <SegmentedControl label="View (medium)" value={view} onChange={setView} options={[{ id: "map", label: "Map" }, { id: "split", label: "Split" }, { id: "list", label: "List" }]} />
          <SegmentedControl label="View (small)" size="sm" value={view} onChange={setView} options={[{ id: "map", label: "Map" }, { id: "split", label: "Split" }, { id: "list", label: "List" }]} />
        </div>
      </GroupBox>

      <div style={{ display: "grid", gap: 8 }}>
        <span className="t-label">FilterContainer · AdvancedFilters · active summary (live, filters the table below)</span>
        <FilterContainer active={active} onReset={reset}>
          <FilterField label="Search">
            <span className="ws-input-wrap" style={{ position: "relative", display: "inline-flex" }}>
              <Search size={14} aria-hidden style={{ position: "absolute", left: 8, top: 9, color: "var(--atlas-ink-soft)" }} />
              <input className="ws-input" style={{ paddingLeft: 28, width: 220 }} value={q} onChange={e => setQ(e.target.value)} placeholder="Name or ID" aria-label="Search" />
            </span>
          </FilterField>
          <FilterField label="Establishment type">
            <span style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
              {Object.keys(classLabel).map(t => (
                <button key={t} type="button" className="atlas-chip atlas-chip--filter" aria-pressed={types.has(t)}
                  onClick={() => setTypes(s => { const n = new Set(s); if (n.has(t)) n.delete(t); else n.add(t); return n; })}>
                  <span className="atlas-chip__swatch" style={{ background: classColor[t] }} aria-hidden />{classLabel[t]}
                  <span className="atlas-mono atlas-soft">{typeCounts[t]}</span>
                </button>
              ))}
            </span>
          </FilterField>
          <AdvancedFilters count={minL ? 1 : 0}>
            <FilterField label="Estimated WCO generation" info={<InfoTip label="About this filter">Mean of the weekly records (modeled synthetic estimate).</InfoTip>}>
              <span className="input-suffix"><input className="ws-input" inputMode="decimal" style={{ width: 110 }} value={minL} onChange={e => setMinL(e.target.value.replace(/[^\d.]/g, ""))} placeholder="min" aria-label="Minimum estimated WCO, L/week" /><span>L/week</span></span>
            </FilterField>
          </AdvancedFilters>
        </FilterContainer>
      </div>

      <div style={{ display: "grid", gap: 8 }}>
        <span className="t-label">DataTable · column spec {"{ key, label, unit, align, width | minWidth, format }"} · two-line headers · NameCell · StatusDot · BarNumber · fixed Actions column</span>
        <DataTable caption="Gallery table" columnsId="design-gallery" columns={columns} rows={filtered.slice(0, 8)} rowId={r => r.establishment_id}
          loading={!rows} initialSort={{ key: "wco", dir: "desc" }} activeId={first?.establishment_id ?? null}
          empty={<EmptyState title="No establishments match these filters" action={<Button size="sm" icon={RotateCcw} onClick={reset}>Reset filters</Button>}>Widen the WCO range or clear a filter.</EmptyState>} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16 }}>
        <GroupBox label="GroupBox · default"><span className="t-body">Quiet grouping inside panels.</span></GroupBox>
        <GroupBox label="GroupBox · raised" variant="raised" actions={<Button size="sm" variant="ghost">Edit</Button>}><span className="t-body">Key results and highlighted sections.</span></GroupBox>
        <GroupBox label="GroupBox · tint" variant="tint"><span className="t-body">Form section groups.</span></GroupBox>
        <GroupBox label="GroupBox · flat" variant="flat"><span className="t-body">Dense data.</span></GroupBox>
      </div>

      <div style={{ display: "grid", gap: 8 }}>
        <span className="t-label">StatTile · label → value + unit → at most one chip; secondary text in the (i); equal heights in a row</span>
        <div className="stat-grid stat-grid--4">
          <StatTile label="Establishments" value={rows ? data.length : "—"} context="With WCO records." />
          <StatTile label="Estimated WCO" value={rows ? fmtLTotal(data.reduce((s, r) => s + r.avg_liters, 0)) : "—"} unit="L/week"
            info="Modeled synthetic estimate based on establishment type, not a measured or collected volume." context="Sum of establishment means." />
          <StatTile label="Hot spots (p < 0.05)" value={rows ? data.filter(r => r.category === "high" || r.category === "medium").length : "—"} variant="flat" context="Getis-Ord Gi*." onClick={() => toast("Gallery: tile as a filter", "info")} />
          <StatTile label="Next 13 weeks" value="—" unit="L" chip={<span className="atlas-prov" data-kind="forecast">Forecast</span>} delta={{ text: fmtDelta(3.4), tone: "up" }}
            context="Gallery: the whole card links to the module; no value is shown here." variant="flat" href="/forecasting" />
        </div>
      </div>

      <GroupBox label="Buttons · equal width and 32 px height in a group; row actions in one fixed column" variant="flat">
        <div style={{ display: "flex", gap: 24, flexWrap: "wrap", alignItems: "flex-start" }}>
          <div className="btn-equal"><Button size="sm" variant="primary">Save</Button><Button size="sm" variant="ghost">Cancel</Button></div>
          <div className="btn-equal"><Button size="sm">Reset password</Button><Button size="sm" variant="ghost" icon={Trash2}>Delete</Button></div>
          <div className="btn-col"><Button size="sm">Open WCO records</Button><Button size="sm">Edit record</Button></div>
        </div>
      </GroupBox>

      <GroupBox label="Number formats (lib/format.ts) · Geist Mono, tabular figures, right-aligned" variant="flat">
        <table className="ws-metrics" style={{ maxWidth: 560 }}>
          <thead><tr><MTh label="Quantity" align="left" /><MTh label="Helper" align="left" /><MTh label="Example" /></tr></thead>
          <tbody>
            {([["L/week", "fmtLWeek", fmtLWeek(1204.46)], ["L total", "fmtLTotal", fmtLTotal(90868.4)], ["km", "fmtKm", fmtKm(3.2671)],
               ["min", "fmtMin", `${fmtMin(12.4)} · ${fmtMin(0.4)}`], ["L/week·km⁻¹", "fmtEff", fmtEff(40.23)], ["Score", "fmtScore", fmtScore(0.8712)],
               ["Percent", "fmtPct", fmtPct(36.42)], ["Change", "fmtDelta", `${fmtDelta(3.42)} · ${fmtDelta(-9.7)}`]] as [string, string, string][]).map(([q, h, ex]) => (
              <tr key={h}><td data-align="left">{q}</td><td data-align="left"><code className="atlas-mono">{h}</code></td><td data-align="right">{ex}</td></tr>
            ))}
          </tbody>
        </table>
      </GroupBox>

      <GroupBox label="Stepper · Drawer" variant="flat">
        <div style={{ display: "grid", gap: 16 }}>
          <Stepper steps={STEPS} current={2} reached={2} onSelect={setStep} />
          <Stepper steps={STEPS.map((s, i) => (i === 0 ? { ...s, error: true } : s))} current={3} reached={3} onSelect={setStep} />
          <div><Button icon={FileUp} onClick={() => { setStep(0); setDrawer(true); }}>Open the drawer</Button></div>
        </div>
      </GroupBox>

      <GroupBox label="Modal · ConfirmDialog · Toast" variant="flat">
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Button onClick={() => setModal(true)}>Open modal</Button>
          <Button variant="danger" icon={Trash2} disabled={!first} onClick={() => setConfirm(true)}>Deactivate (confirm)</Button>
          <Button onClick={() => toast(first ? `Added ${first.name}` : "Saved", "success")}>Success toast</Button>
          <Button onClick={() => toast("Information", "info")}>Info toast</Button>
          <Button onClick={() => toast("Check the coordinates.", "warning")}>Warning toast</Button>
          <Button onClick={() => toast("The server rejected the request.", "error")}>Error toast</Button>
        </div>
      </GroupBox>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16 }}>
        <GroupBox label="EmptyState" variant="flat"><EmptyState title="No establishments yet" action={<Button size="sm" variant="primary" icon={Plus}>Add establishment</Button>}>Add one, or import a CSV using the template.</EmptyState></GroupBox>
        <GroupBox label="LoadingState" variant="flat"><LoadingState label="Loading establishments" /></GroupBox>
        <GroupBox label="ErrorState" variant="flat"><ErrorState message="Network error: the API did not respond." onRetry={() => toast("Retry (gallery)", "info")} /></GroupBox>
      </div>

      {drawer && (
        <Drawer title="Add establishment" subtitle={`Step ${step + 1} of ${STEPS.length}`} onClose={() => setDrawer(false)}
          footer={<>
            <Button className="drawer__foot-start" variant="ghost" onClick={() => setDrawer(false)}>Cancel</Button>
            <Button disabled={step === 0} onClick={() => setStep(s => s - 1)}>Back</Button>
            {step < STEPS.length - 1
              ? <Button variant="primary" onClick={() => setStep(s => s + 1)}>Next</Button>
              : <Button variant="primary" onClick={() => { setDrawer(false); toast("Gallery only: nothing was saved.", "info"); }}>Save establishment</Button>}
          </>}>
          <Stepper steps={STEPS} current={step} reached={STEPS.length - 1} onSelect={setStep} />
          <GroupBox label={STEPS[step].label} variant="tint">
            <span className="t-body">The establishment workflow fills this step (Establishments module).</span>
          </GroupBox>
        </Drawer>
      )}
      {modal && (
        <Modal title="Modal" subtitle="Dimmed backdrop, focus trapped, Esc closes" onClose={() => setModal(false)}>
          <span className="t-body">Use for short, blocking decisions. Longer workflows use the drawer.</span>
          <div className="confirm__foot"><Button variant="primary" onClick={() => setModal(false)}>Done</Button></div>
        </Modal>
      )}
      {confirm && first && (
        <ConfirmDialog title={`Deactivate ${first.name}?`} confirmLabel="Deactivate" onCancel={() => setConfirm(false)}
          onConfirm={() => { setConfirm(false); toast("Gallery only: nothing was changed.", "info"); }}>
          The record is kept and can be reactivated.
        </ConfirmDialog>
      )}
    </div>
  );
}

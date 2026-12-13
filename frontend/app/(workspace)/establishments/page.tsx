"use client";

/**
 * Establishments module (Design Update 5).
 *
 *   [Establishments · N · M mapped] ........ [Import CSV · Export ▾ · ⋯ Download template] [Add establishment]
 *   Map | Split | List (Split by default on desktop)
 *   Filters (surface-tint): search · barangay · type chips · show inactive; Advanced: estimated WCO
 *     range (L/week) · data quality; active-filter summary with Reset filters
 *   Table (surface-flat): Name + code · Type · Barangay · Estimated WCO (L/week, emphasised) ·
 *     Hotspot class · ⋯ actions; more columns under Columns
 *
 * List and map stay in sync: selection (row ↔ marker, scrolled into view), hover and filters.
 * Add / Edit run in a right-side drawer (EstablishmentDrawer) so the map stays visible; after a
 * save the list and map refresh without a page reload and the record is selected. Deactivate /
 * Reactivate (soft delete, is_active) ask for confirmation. Detail, WCO records and quality tests
 * reuse the existing dialogs (components/establishments/dialogs.tsx) with their permission checks.
 * Import CSV, template and CSV / Excel / GeoJSON export behave as before.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  ClipboardList, Download, Eye, FileDown, FlaskConical, GitCompareArrows, MapPin, Pencil, Plus, Power, Route, Search, Upload,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { invalidate, useApiData, useHotspots } from "@/lib/data";
import { downloadEstablishmentTemplate, parseCSV, validateEstablishments, type RowError } from "@/lib/establishments/csv";
import { downloadGeoJSON, downloadRows, establishmentRow } from "@/lib/establishments/import-export";
import { STALE_DAYS } from "@/lib/establishments/data-health";
import { hotspotKey } from "@/lib/map/hotspot";
import { classColor, classLabel, hotspotPalette } from "@/lib/ui/tokens";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { BarNumber, DataTable, NameCell, StatusDot, type Column } from "@/components/ui/DataTable";
import { fmtDate, fmtLWeek, fmtPct } from "@/lib/format";
import { AdvancedFilters, FilterContainer, FilterField, type ActiveFilter } from "@/components/ui/Filters";
import { Highlight } from "@/components/ui/Highlight";
import { InfoTip } from "@/components/ui/InfoTip";
import { ActionGroup, OverflowMenu, PageHeader, type Action } from "@/components/ui/PageHeader";
import { fmt } from "@/components/ui/Readout";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { toast } from "@/components/layout/Toast";
import DocPanel from "@/components/workspace/DocPanel";
import { COMPARE_MAX, useWorkspace } from "@/components/workspace/WorkspaceContext";
import {
  EstablishmentDetailModal, ImportErrors, QualityTestsModal, WCORecordsModal, apiFetch, type Establishment,
} from "@/components/establishments/dialogs";

const EstablishmentMarkers = dynamic(() => import("@/components/workspace/EstablishmentMarkers"), { ssr: false });
const WorkspaceHotspots = dynamic(() => import("@/components/map/WorkspaceHotspots"), { ssr: false });
const EstablishmentDrawer = dynamic(() => import("@/components/establishments/EstablishmentDrawer"), { ssr: false });

type View = "map" | "list" | "split";
type Quality = "" | "records" | "address" | "stale" | "inactive";

const TYPE_ORDER = ["fast_food", "restaurant", "fried_food"];
const ESTIMATE_INFO = "Modeled synthetic estimate based on establishment type, not a measured or collected volume.";
const errText = (e: unknown) => String(e).replace(/^(Type)?Error:\s*/, "");
const mapped = (e: Establishment) => Number.isFinite(e.latitude) && Number.isFinite(e.longitude) && !(e.latitude === 0 && e.longitude === 0);

export default function EstablishmentsModule() {
  const router = useRouter();
  const { can } = useAuth();
  const ws = useWorkspace();
  const { registerLayers, select, selectedId, flyTo, setCompare } = ws;

  // ── Data ──────────────────────────────────────────────────────────────────
  const [all, setAll] = useState<Establishment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const hotspots = useHotspots();
  const last = useApiData<Record<string, string>>("/wco/last-collection");

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { setAll(await apiFetch<Establishment[]>("/establishments?active_only=false")); }
    catch (e) { setError(errText(e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  /** After any write: refresh this list and every shared cache that depends on it (no page reload). */
  const changed = useCallback(() => {
    invalidate("/establishments"); invalidate("/gis/"); invalidate("/wco/");
    void load(); hotspots.reload(); last.reload();
  }, [load, hotspots, last]);

  // ── View + filters ────────────────────────────────────────────────────────
  const [view, setView] = useState<View>("split");
  const [q, setQ] = useState("");
  const [types, setTypes] = useState<Set<string>>(new Set());
  const [brgy, setBrgy] = useState("");
  const [minL, setMinL] = useState("");
  const [maxL, setMaxL] = useState("");
  const [quality, setQuality] = useState<Quality>("");
  const [showInactive, setShowInactive] = useState(false);
  const [selected, setSelected] = useState<Set<string | number>>(new Set());
  const [hovered, setHovered] = useState<number | null>(null);

  // Dialogs and drawer
  const [drawer, setDrawer] = useState<null | "add" | Establishment>(null);
  const [detail, setDetail] = useState<Establishment | null>(null);
  const [records, setRecords] = useState<Establishment | null>(null);
  const [tests, setTests] = useState<Establishment | null>(null);
  const [confirm, setConfirm] = useState<null | { kind: "one"; e: Establishment } | { kind: "batch" }>(null);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [importErrors, setImportErrors] = useState<RowError[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const viewRead = useRef(false);
  useEffect(() => {
    // Once per visit (a second run would read back the view this page has just written to the URL).
    if (viewRead.current) return;
    viewRead.current = true;
    const p = new URLSearchParams(window.location.search);
    const v = p.get("view");
    if (v === "map" || v === "list" || v === "split") setView(v);
    // Split is the desktop default; a split panel is too narrow for the table on tablets and phones.
    else if (window.matchMedia("(max-width: 767px)").matches) setView("map");
    else if (window.matchMedia("(max-width: 1023px)").matches) setView("list");
  }, []);
  // Phones have no room for Split (a map beside a table): the choice is hidden and a split link opens the list.
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  useEffect(() => { if (phone && view === "split") setView("list"); }, [phone, view]);
  useEffect(() => {
    const u = new URL(window.location.href);
    u.searchParams.set("view", view);
    window.history.replaceState(window.history.state, "", u.toString());
  }, [view]);

  useEffect(() => {
    registerLayers([{ id: "establishments", label: "Establishments", visible: true, source: "/establishments" }]);
    return () => registerLayers([]);
  }, [registerLayers]);

  // Deep links: ?records=<id> opens that establishment's WCO records, ?open=<id> its detail,
  // ?edit=<id> its edit drawer (used by Data Management → Data Health).
  useEffect(() => {
    if (!all.length) return;
    const u = new URL(window.location.href);
    const pairs: [string, (e: Establishment) => void][] = [
      // Without edit permission, ?edit opens the read-only detail instead of a form that would be refused.
      ["records", e => setRecords(e)], ["open", e => setDetail(e)], ["edit", e => (can("edit") ? setDrawer(e) : setDetail(e))],
    ];
    let touched = false;
    for (const [key, open] of pairs) {
      const raw = u.searchParams.get(key);
      if (!raw) continue;
      touched = true;
      const est = all.find(e => e.id === Number(raw));
      if (est) {
        open(est); select(est.id);
        if (!est.is_active) setShowInactive(true);
      } else toast(`Establishment #${raw} was not found.`, "warning");
      u.searchParams.delete(key);
    }
    if (touched) window.history.replaceState(window.history.state, "", u.toString());
  }, [all, select, can]);

  const stats = useMemo(() => new Map((hotspots.data ?? []).map(h => [h.establishment_id, h])), [hotspots.data]);
  const cityMax = useMemo(() => Math.max(0, ...(hotspots.data ?? []).map(h => h.avg_liters)), [hotspots.data]);
  const barangays = useMemo(() => Array.from(new Set(all.map(e => e.barangay).filter((b): b is string => !!b))).sort(), [all]);
  /** Newest record date in the dataset: "stale" is measured against it (same rule as Data Health). */
  const newest = useMemo(() => Object.values(last.data ?? {}).filter(Boolean).sort().pop() ?? null, [last.data]);
  const activeCount = useMemo(() => all.filter(e => e.is_active).length, [all]);
  const mappedCount = useMemo(() => all.filter(e => e.is_active && mapped(e)).length, [all]);
  const inactiveCount = all.length - activeCount;

  /** Rows passing every filter except the type chips (for the chip counts). */
  const base = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const lo = parseFloat(minL), hi = parseFloat(maxL);
    return all.filter(e => {
      if (!showInactive && !e.is_active && quality !== "inactive") return false;
      if (brgy && e.barangay !== brgy) return false;
      const hay = `${e.name} ${e.wco_code} ${e.barangay ?? ""} ${e.address ?? ""}`.toLowerCase();
      if (words.length && !words.every(w => hay.includes(w))) return false;
      const s = stats.get(e.id);
      if (Number.isFinite(lo) && !(s && s.avg_liters >= lo)) return false;
      if (Number.isFinite(hi) && !(s && s.avg_liters <= hi)) return false;
      const lastDate = last.data?.[String(e.id)];
      if (quality === "records" && s) return false;
      if (quality === "address" && e.address) return false;
      if (quality === "stale" && !(lastDate && newest && (new Date(newest + "T00:00:00").getTime() - new Date(lastDate + "T00:00:00").getTime()) / 86_400_000 > STALE_DAYS)) return false;
      if (quality === "inactive" && e.is_active) return false;
      return true;
    });
  }, [all, q, brgy, minL, maxL, quality, showInactive, stats, last.data, newest]);
  const rows = useMemo(() => (types.size ? base.filter(e => types.has(e.type)) : base), [base, types]);
  const typeCounts = useMemo(() => Object.fromEntries(TYPE_ORDER.map(t => [t, base.filter(e => e.type === t).length])), [base]);

  const toggleType = (t: string) => setTypes(prev => { const n = new Set(prev); if (n.has(t)) n.delete(t); else n.add(t); return n; });
  const resetFilters = () => { setQ(""); setTypes(new Set()); setBrgy(""); setMinL(""); setMaxL(""); setQuality(""); setShowInactive(false); };
  const qualityLabel: Record<Exclude<Quality, "">, string> = {
    records: "No WCO records", address: "No address", stale: `No record in ${STALE_DAYS}+ days`, inactive: "Inactive only",
  };
  const active: ActiveFilter[] = [
    ...(q ? [{ key: "q", label: `“${q}”`, onClear: () => setQ("") }] : []),
    ...(brgy ? [{ key: "b", label: brgy, onClear: () => setBrgy("") }] : []),
    ...Array.from(types).map(t => ({ key: `t-${t}`, label: classLabel[t] ?? t, onClear: () => toggleType(t) })),
    ...(showInactive ? [{ key: "inact", label: "Showing inactive", onClear: () => setShowInactive(false) }] : []),
    ...(minL ? [{ key: "min", label: `≥ ${minL} L/week`, onClear: () => setMinL("") }] : []),
    ...(maxL ? [{ key: "max", label: `≤ ${maxL} L/week`, onClear: () => setMaxL("") }] : []),
    ...(quality ? [{ key: "qual", label: qualityLabel[quality], onClear: () => setQuality("") }] : []),
  ];
  const selectedRows = rows.filter(r => selected.has(r.id));

  // ── Actions ───────────────────────────────────────────────────────────────
  async function setActive(e: Establishment, value: boolean) {
    setBusy(true);
    try {
      const updated = await apiFetch<Establishment>(`/establishments/${e.id}`, { method: "PATCH", body: JSON.stringify({ is_active: value }) });
      setAll(prev => prev.map(x => (x.id === updated.id ? updated : x)));
      toast(value ? `Reactivated ${e.name}` : `Deactivated ${e.name}`, "info");
      if (!value && !showInactive) select(null);
      changed();
    } catch (err) { toast(errText(err), "error"); }
    finally { setBusy(false); setConfirm(null); }
  }

  /** Batch deactivate: the existing DELETE endpoint (a soft delete: is_active = false, records kept). */
  async function deactivateSelected() {
    const ids = selectedRows.filter(r => r.is_active).map(r => r.id);
    setBusy(true);
    let failed = 0;
    for (const id of ids) {
      try { await apiFetch(`/establishments/${id}`, { method: "DELETE" }); } catch { failed++; }
    }
    setBusy(false); setSelected(new Set()); setConfirm(null);
    toast(failed ? `${ids.length - failed} deactivated, ${failed} failed.` : `${ids.length} establishment${ids.length !== 1 ? "s" : ""} deactivated.`,
          failed ? "warning" : "info");
    changed();
  }

  async function importCSV(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0];
    if (!file) return;
    ev.target.value = "";
    setImporting(true); setImportStatus(null); setImportErrors([]);
    try {
      const parsed = parseCSV(await file.text());
      if (!parsed.rows.length) { setImportStatus("No data rows found. The file needs a header row plus at least one record."); return; }
      const { valid, errors } = validateEstablishments(parsed);
      setImportErrors(errors);
      if (!valid.length) { setImportStatus("No valid rows. Required columns: wco_code, name, type, latitude, longitude."); return; }
      const res = await apiFetch<{ imported: number; skipped: number }>("/establishments/bulk", { method: "POST", body: JSON.stringify(valid) });
      const parts = [`${res.imported} imported`];
      if (res.skipped) parts.push(`${res.skipped} already existed`);
      if (errors.length) parts.push(`${errors.length} rejected`);
      setImportStatus(parts.join(", ") + ".");
      toast(`${res.imported} establishment${res.imported !== 1 ? "s" : ""} imported.`);
      changed();
    } catch (err) { const m = errText(err); setImportStatus(m); toast(m, "error"); }
    finally { setImporting(false); }
  }

  const stat = (e: Establishment) => stats.get(e.id);
  const exportRows = selectedRows.length ? selectedRows : rows;
  const plain = (e: Establishment) => establishmentRow(e, stat(e)?.avg_liters, last.data?.[String(e.id)]);
  const exportCsv = () => void downloadRows(exportRows.map(plain), "csv", "establishments");
  const exportXlsx = () => void downloadRows(exportRows.map(plain), "xlsx", "establishments", "Establishments");
  const exportGeoJSON = () => downloadGeoJSON(exportRows.map(e => ({ latitude: e.latitude, longitude: e.longitude, props: plain(e) })), "establishments");

  const focusOnMap = useCallback((e: Establishment) => {
    select(e.id);
    flyTo(e.latitude, e.longitude, 17);
  }, [select, flyTo]);

  function openRow(e: Establishment) {
    select(e.id);
    if (view !== "list") flyTo(e.latitude, e.longitude, 17);
    setDetail(e);
  }

  function onSaved(saved: Establishment, isNew: boolean) {
    setAll(prev => (prev.some(x => x.id === saved.id) ? prev.map(x => (x.id === saved.id ? saved : x)) : [saved, ...prev]));
    setDrawer(null);
    // Make sure the record is visible: clear filters that would hide it.
    if (!rowsWouldInclude(saved)) resetFilters();
    select(saved.id);
    changed();
    toast(isNew ? `Added ${saved.name}` : `Saved ${saved.name}`, "success", {
      label: "View on map",
      onClick: () => { if (view === "list") setView("split"); focusOnMap(saved); },
    });
  }
  /** Rough check against the current filters (type, barangay, search); estimates are not known yet for a new record. */
  function rowsWouldInclude(e: Establishment) {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hay = `${e.name} ${e.wco_code} ${e.barangay ?? ""} ${e.address ?? ""}`.toLowerCase();
    return (!types.size || types.has(e.type)) && (!brgy || e.barangay === brgy) && words.every(w => hay.includes(w)) && !minL && !maxL && !quality;
  }

  const rowActions = (e: Establishment): Action[] => [
    { id: "view", label: "View details", icon: Eye, onClick: () => openRow(e) },
    { id: "map", label: "Show on map", icon: MapPin, onClick: () => { if (view === "list") setView("split"); focusOnMap(e); } },
    ...(can("edit") ? [{ id: "edit", label: "Edit", icon: Pencil, onClick: () => { select(e.id); setDrawer(e); } }] : []),
    { id: "records", label: "WCO records", icon: ClipboardList, onClick: () => setRecords(e) },
    { id: "tests", label: "Quality tests", icon: FlaskConical, onClick: () => setTests(e) },
    { id: "route", label: "Plan a route", icon: Route, onClick: () => router.push(`/routes?mode=tsp&ids=${e.id}`) },
    ...(can("edit") ? [e.is_active
      ? { id: "deact", label: "Deactivate", icon: Power, danger: true, onClick: () => setConfirm({ kind: "one", e }) }
      : { id: "react", label: "Reactivate", icon: Power, onClick: () => void setActive(e, true) }] : []),
  ];

  // ── Columns ───────────────────────────────────────────────────────────────
  const columns: Column<Establishment>[] = [
    { key: "name", header: "Name", locked: true, minWidth: 200, sortValue: e => e.name,
      render: e => <NameCell name={<span title={e.name}><Highlight text={e.name} query={q} /></span>} id={<Highlight text={e.wco_code} query={q} />}
        status={!e.is_active ? <StatusDot color="var(--atlas-muted)" label="Inactive: kept, can be reactivated" /> : undefined} /> },
    { key: "type", header: "Type", width: 128, sortValue: e => classLabel[e.type] ?? e.type,
      render: e => <span className="est-type"><span className="atlas-chip__swatch" style={{ background: classColor[e.type] ?? "var(--atlas-muted)" }} aria-hidden />{classLabel[e.type] ?? e.type}</span> },
    { key: "brgy", header: "Barangay", minWidth: 132, sortValue: e => e.barangay ?? "", render: e => <span className="est-brgy" title={e.barangay ?? undefined}>{e.barangay ?? "—"}</span> },
    { key: "wco", header: "Est. WCO", label: "Estimated WCO, L/week", unit: "L/week", numeric: true, emphasis: true, width: 136,
      info: <InfoTip label="About Estimated WCO">{ESTIMATE_INFO} Mean of the establishment&apos;s weekly records.</InfoTip>,
      sortValue: e => stat(e)?.avg_liters ?? null,
      render: e => { const s = stat(e); return s ? (
        <span title={`${fmtLWeek(s.avg_liters)} L/week · ${cityMax ? fmtPct((s.avg_liters / cityMax) * 100) : 0}% of the highest`}>
          <BarNumber value={s.avg_liters} max={cityMax} text={<strong>{fmtLWeek(s.avg_liters)}</strong>} />
        </span>) : <span className="atlas-soft" title="No WCO records">—</span>; } },
    { key: "class", header: "Hotspot class", minWidth: 140, sortValue: e => stat(e)?.gi_star_z ?? null,
      render: e => { const k = hotspotKey(stat(e)?.category); const p = k ? hotspotPalette[k] : null;
        return p ? <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><StatusDot color={p.color} label={p.label} />{p.label}</span>
          : <span className="atlas-soft" title="Not in the hotspot analysis (no WCO records)">—</span>; } },
    { key: "actions", header: "", label: "Actions", locked: true, width: 64, align: "center",
      render: e => <OverflowMenu label={`Actions for ${e.name}`} items={rowActions(e)} /> },
    { key: "code", header: "WCO code", defaultHidden: true, sortValue: e => e.wco_code, render: e => <span className="atlas-mono">{e.wco_code}</span> },
    { key: "weeks", header: "Weeks", numeric: true, defaultHidden: true, sortValue: e => stat(e)?.record_count ?? 0, render: e => stat(e)?.record_count ?? 0 },
    { key: "last", header: "Last record", defaultHidden: true, sortValue: e => last.data?.[String(e.id)] ?? null,
      render: e => fmtDate(last.data?.[String(e.id)]) },
    { key: "status", header: "Status", defaultHidden: true, sortValue: e => (e.is_active ? 1 : 0),
      render: e => <span className={e.is_active ? "" : "atlas-soft"}>{e.is_active ? "Active" : "Inactive"}</span> },
    { key: "address", header: "Address", defaultHidden: true, sortValue: e => e.address ?? "", render: e => e.address ?? "—" },
  ];

  // ── Map ───────────────────────────────────────────────────────────────────
  const markerPoints = useMemo(() => rows.map(e => ({
    id: e.id, name: e.name, type: e.type, latitude: e.latitude, longitude: e.longitude, barangay: e.barangay,
    dim: !e.is_active, detail: stats.get(e.id) ? `Estimated WCO ${fmt(stats.get(e.id)!.avg_liters, 1)} L/week` : "No WCO records",
  })), [rows, stats]);
  const rowIds = useMemo(() => new Set(rows.map(e => e.id)), [rows]);
  const highlighted = useMemo(() => new Set([...selectedRows.map(r => r.id), ...(hovered != null ? [hovered] : [])]), [selectedRows, hovered]);
  const fitKey = `${view}|${Array.from(types).join()}|${brgy}|${quality}|${minL}|${maxL}|${showInactive}`;
  const pointsOn = ws.layers.find(l => l.id === "establishments")?.visible ?? true;

  // ── Render ────────────────────────────────────────────────────────────────
  const views = (
    <SegmentedControl label="View" value={view} onChange={setView}
      options={[{ id: "map", label: "Map" }, ...(phone ? [] : [{ id: "split" as View, label: "Split" }]), { id: "list", label: "List", count: rows.length }]} />
  );

  const header = (
    <PageHeader title="Establishments"
      context={loading && !all.length ? "—" : `${activeCount} · ${mappedCount} mapped`}
      secondary={
        <ActionGroup label="Data actions"
          actions={can("edit") ? [{ id: "import", label: importing ? "Importing…" : "Import CSV", icon: Upload, disabled: importing,
            onClick: () => { setImportStatus(null); fileRef.current?.click(); } }] : []}
          overflow={[{ id: "template", label: "Download template", icon: FileDown, onClick: downloadEstablishmentTemplate }]}>
          <OverflowMenu label="Export" trigger={{ label: selectedRows.length ? `Export ${selectedRows.length}` : "Export", icon: Download }}
            items={[
              { id: "csv", label: `CSV (${exportRows.length} rows)`, onClick: exportCsv },
              { id: "xlsx", label: "Excel (.xlsx)", onClick: exportXlsx },
              { id: "geojson", label: "GeoJSON", onClick: exportGeoJSON },
            ]} />
        </ActionGroup>
      }
      primary={can("edit") ? <Button variant="primary" icon={Plus} onClick={() => setDrawer("add")}>Add establishment</Button> : undefined}>
      {views}
    </PageHeader>
  );

  const filters = (
    <FilterContainer active={active} onReset={resetFilters} foldOnPhone>
      <FilterField label="Search">
        <span className="search-input">
          <Search size={14} aria-hidden />
          <input className="ws-input" value={q} onChange={e => setQ(e.target.value)} placeholder="Name, code, barangay, address" aria-label="Search establishments" />
        </span>
      </FilterField>
      <FilterField label="Barangay">
        <select className="ws-select" value={brgy} onChange={e => setBrgy(e.target.value)} aria-label="Barangay">
          <option value="">All barangays</option>
          {barangays.map(b => <option key={b} value={b}>{b}</option>)}
        </select>
      </FilterField>
      <FilterField label="Establishment type">
        <span className="chip-row">
          {TYPE_ORDER.map(t => (
            <button key={t} type="button" className="atlas-chip atlas-chip--filter" aria-pressed={types.has(t)} onClick={() => toggleType(t)}>
              <span className="atlas-chip__swatch" style={{ background: classColor[t] }} aria-hidden />{classLabel[t]}
              <span className="atlas-mono atlas-soft">{typeCounts[t] ?? 0}</span>
            </button>
          ))}
        </span>
      </FilterField>
      <FilterField label="Status">
        <label className="check-inline">
          <input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} />
          Show inactive <span className="atlas-mono atlas-soft">{inactiveCount}</span>
        </label>
      </FilterField>
      <AdvancedFilters count={(minL ? 1 : 0) + (maxL ? 1 : 0) + (quality ? 1 : 0)}>
        <FilterField label="Estimated WCO generation" info={<InfoTip label="About this filter">{ESTIMATE_INFO} Mean of the weekly records.</InfoTip>}>
          <span className="range-inputs">
            <span className="input-suffix"><input className="ws-input" inputMode="decimal" value={minL} onChange={e => setMinL(e.target.value.replace(/[^\d.]/g, ""))} placeholder="min" aria-label="Minimum estimated WCO, L/week" style={{ width: 72 }} /></span>
            <span className="atlas-soft">–</span>
            <span className="input-suffix"><input className="ws-input" inputMode="decimal" value={maxL} onChange={e => setMaxL(e.target.value.replace(/[^\d.]/g, ""))} placeholder="max" aria-label="Maximum estimated WCO, L/week" style={{ width: 72 }} /><span>L/week</span></span>
          </span>
        </FilterField>
        <FilterField label="Data quality">
          <select className="ws-select" value={quality} onChange={e => setQuality(e.target.value as Quality)} aria-label="Data quality filter">
            <option value="">Any</option>
            {(Object.keys(qualityLabel) as Exclude<Quality, "">[]).map(k => <option key={k} value={k}>{qualityLabel[k]}</option>)}
          </select>
        </FilterField>
      </AdvancedFilters>
    </FilterContainer>
  );

  const batch = selectedRows.length > 0 && (
    <div className="ws-batchbar" role="region" aria-label="Selection actions">
      <strong>{selectedRows.length} selected</strong>
      <Button size="sm" icon={GitCompareArrows} disabled={selectedRows.length < 2}
        onClick={() => { setCompare(selectedRows.slice(0, COMPARE_MAX).map(r => r.id));
                         toast(selectedRows.length > COMPARE_MAX ? `Compare holds ${COMPARE_MAX}; the first ${COMPARE_MAX} were added.` : "Added to compare.", "info"); }}>
        Compare
      </Button>
      <Button size="sm" icon={Route} onClick={() => router.push(`/routes?mode=tsp&ids=${selectedRows.map(r => r.id).join(",")}`)}>Plan a route</Button>
      {can("delete") && selectedRows.some(r => r.is_active) && (
        <Button size="sm" variant="danger" icon={Power} onClick={() => setConfirm({ kind: "batch" })}>Deactivate</Button>
      )}
      <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear selection</Button>
    </div>
  );

  const importFeedback = (importStatus || importErrors.length > 0) && (
    <div className="import-feedback" role="status">
      {importStatus && <div>{importStatus}</div>}
      <ImportErrors errors={importErrors} />
    </div>
  );

  const table = error ? <ErrorState message={error} onRetry={load} /> : (
    <DataTable caption="Establishments" columnsId="establishments-v5" columns={columns} rows={rows} rowId={e => e.id}
      loading={loading && !all.length} selected={selected} onSelectedChange={setSelected}
      activeId={selectedId} scrollActive onRowClick={openRow} rowMuted={e => !e.is_active}
      hoverId={hovered} onRowHover={r => setHovered(r ? r.id : null)}
      initialSort={{ key: "name", dir: "asc" }}
      empty={<EmptyState title={all.length ? "No establishments match these filters" : "No establishments yet"}
        action={all.length ? <Button size="sm" onClick={resetFilters}>Reset filters</Button>
          : can("edit") ? <Button size="sm" variant="primary" icon={Plus} onClick={() => setDrawer("add")}>Add establishment</Button> : undefined}>
        {all.length ? "Widen the estimated WCO range or clear a filter." : "Add one, or import a CSV using the template."}
      </EmptyState>} />
  );

  return (
    <>
      <input ref={fileRef} type="file" accept=".csv" hidden onChange={importCSV} />
      {view !== "list" && pointsOn && ws.markerColor === "gi" && (
        <WorkspaceHotspots publishCounts onlyIds={rowIds}
          onDetails={id => { const e = all.find(x => x.id === id); if (e) { select(id); setDetail(e); } }}
          onRoute={id => router.push(`/routes?mode=tsp&ids=${id}`)} />
      )}
      {view !== "list" && pointsOn && ws.markerColor === "class" && (
        <EstablishmentMarkers points={markerPoints} total={all.length} highlighted={highlighted}
          activeId={selectedId} fitKey={fitKey} fitOnMount onHover={setHovered}
          onPick={id => { const e = all.find(x => x.id === id); if (e) { select(id); setDetail(e); } }} />
      )}

      {view === "map" ? (
        <div className="atlas ws-mapbar s-float" role="region" aria-label="Establishments view">
          {views}
          <span className="atlas-soft"><span className="atlas-mono">{rows.length}</span> shown of {activeCount}</span>
          {active.length > 0 && <Button size="sm" variant="ghost" onClick={resetFilters}>Reset filters</Button>}
          {can("edit") && <Button size="sm" variant="primary" icon={Plus} onClick={() => setDrawer("add")}>Add establishment</Button>}
        </div>
      ) : (
        <DocPanel mode={view === "list" ? "full" : "split"} label="Establishments">
          <div className="est-page">
            {header}
            {filters}
            {importFeedback}
            {batch}
            {table}
          </div>
        </DocPanel>
      )}

      {drawer !== null && (
        <EstablishmentDrawer initial={drawer === "add" ? null : drawer} all={all}
          onClose={() => setDrawer(null)} onSaved={onSaved} />
      )}
      {detail && (
        <EstablishmentDetailModal establishment={detail} onClose={() => setDetail(null)}
          onEdit={e => { setDetail(null); setDrawer(e); }} onViewWCO={e => setRecords(e)} onViewTests={e => setTests(e)}
          onToggleActive={e => { void setActive(e, !e.is_active); setDetail(prev => (prev ? { ...prev, is_active: !prev.is_active } : null)); }}
          onDelete={id => { const e = all.find(x => x.id === id); if (e) void setActive(e, false); setDetail(null); }} />
      )}
      {records && <WCORecordsModal establishment={records} onClose={() => setRecords(null)} onRecordChanged={changed} />}
      {tests && <QualityTestsModal establishment={tests} onClose={() => setTests(null)} />}
      {confirm?.kind === "one" && (
        <ConfirmDialog title={`Deactivate ${confirm.e.name}?`} confirmLabel="Deactivate" busy={busy}
          onCancel={() => setConfirm(null)} onConfirm={() => void setActive(confirm.e, false)}>
          The record is kept and can be reactivated.
        </ConfirmDialog>
      )}
      {confirm?.kind === "batch" && (
        <ConfirmDialog title={`Deactivate ${selectedRows.filter(r => r.is_active).length} establishments?`} confirmLabel="Deactivate" busy={busy}
          onCancel={() => setConfirm(null)} onConfirm={() => void deactivateSelected()}>
          The records are kept and can be reactivated.
        </ConfirmDialog>
      )}
    </>
  );
}

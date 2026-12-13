"use client";

/**
 * Data Management: a calm document view (the map stays dimmed behind).
 *
 *  Import         CSV or Excel → preview → validation (lib/establishments/csv rules) → import.
 *                 Establishments: POST /establishments/bulk. WCO weekly records
 *                 for many establishments (rows name their wco_code): POST /wco/records/bulk.
 *  Export         establishments (CSV / Excel / GeoJSON), all weekly records,
 *                 city weekly totals, all quality tests, data-health issues.
 *  Quality tests  every establishment's tests in one table (one GET per
 *                 establishment, since the API lists tests per establishment);
 *                 add / delete through the existing Quality Tests dialog.
 *  Data health    read-only checks computed here (lib/establishments/data-health.ts); every
 *                 issue links to the record in Establishments.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Download, FileDown, FileUp, FlaskConical, RefreshCw, Upload, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { invalidate, useApiData, useHotspots } from "@/lib/data";
import { downloadCSV, downloadEstablishmentTemplate, validateEstablishments, type ParsedCSV, type RowError } from "@/lib/establishments/csv";
import { checkHealth, ISSUE_LABEL, type IssueKind } from "@/lib/establishments/data-health";
import { downloadCityWcoTemplate, downloadGeoJSON, downloadRows, establishmentRow, readTable, validateCityWco } from "@/lib/establishments/import-export";
import { classColor, classLabel } from "@/lib/ui/tokens";
import { fmtDate, fmtPct } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { DataTable, NameCell, StatusDot, type Column } from "@/components/ui/DataTable";
import { GroupBox, StatTile } from "@/components/ui/GroupBox";
import { PageHeader } from "@/components/ui/PageHeader";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { SectionLabel, fmt } from "@/components/ui/Readout";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Tabs } from "@/components/ui/Tabs";
import { toast } from "@/components/layout/Toast";
import DocPanel from "@/components/workspace/DocPanel";
import { InfoTip } from "@/components/ui/InfoTip";
import { ColumnsMenu, useColumnVisibility, type ColumnChoice } from "@/components/ui/ColumnsMenu";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { QualityTestsModal, apiFetch, ffaGrade, type Establishment, type QualityTest } from "@/components/establishments/dialogs";

type Tab = "import" | "export" | "quality" | "health";
const errText = (e: unknown) => String(e).replace(/^(Type)?Error:\s*/, "");

/** Run one request per item, 4 at a time, reporting progress; stops when aborted. */
async function collect<T, R>(items: T[], run: (t: T) => Promise<R>, onProgress: (done: number) => void, signal: AbortSignal): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0, done = 0;
  async function worker() {
    while (next < items.length && !signal.aborted) {
      const i = next++;
      out[i] = await run(items[i]);
      onProgress(++done);
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker));
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
  return out;
}

export default function DataManagementModule() {
  const { can } = useAuth();
  const { registerLayers } = useWorkspace();
  const ests = useApiData<Establishment[]>("/establishments?active_only=false");
  const hotspots = useHotspots();
  const last = useApiData<Record<string, string>>("/wco/last-collection");
  const [tab, setTab] = useState<Tab>("import");
  // Read ?tab= exactly once: under React's double-invoked development effects a second read
  // came after the URL effect below had already rewritten it to the default tab.
  const tabRead = useRef(false);

  useEffect(() => { registerLayers([]); }, [registerLayers]);
  useEffect(() => {
    if (tabRead.current) return;
    tabRead.current = true;
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t === "import" || t === "export" || t === "quality" || t === "health") setTab(t);
  }, []);
  useEffect(() => {
    const u = new URL(window.location.href);
    u.searchParams.set("tab", tab);
    window.history.replaceState(window.history.state, "", u.toString());
  }, [tab]);

  const all = useMemo(() => ests.data ?? [], [ests.data]);
  const stats = useMemo(() => new Map((hotspots.data ?? []).map(h => [h.establishment_id, h])), [hotspots.data]);
  const health = useMemo(() => (ests.data && hotspots.data && last.data)
    ? checkHealth(all, new Set(stats.keys()), last.data) : null, [ests.data, hotspots.data, last.data, all, stats]);

  const refreshAll = useCallback(() => {
    invalidate("/establishments"); invalidate("/gis/"); invalidate("/wco/"); invalidate("/forecast/aggregate");
    ests.reload(); hotspots.reload(); last.reload();
  }, [ests, hotspots, last]);

  const tabs = [
    { id: "import", label: "Import" }, { id: "export", label: "Export" },
    { id: "quality", label: "Quality tests" }, { id: "health", label: "Data health", count: health?.issues.length },
  ];

  return (
    <DocPanel mode="full" label="Data Management">
      <div style={{ padding: "16px 16px 0" }}>
        <PageHeader title="Data Management"
          context={ests.data ? `${all.length} establishments · ${all.filter(e => e.is_active).length} active · ${stats.size} with weekly records` : "—"}>
          <Tabs idPrefix="dm" label="Data management sections" value={tab} items={tabs} onChange={v => setTab(v as Tab)} />
        </PageHeader>
      </div>
      {ests.error ? <div style={{ padding: 16 }}><ErrorState message={ests.error} onRetry={ests.reload} /></div>
        : tab === "import" ? <ImportTab ests={all} canEdit={can("edit")} onImported={refreshAll} />
        : tab === "export" ? <ExportTab ests={all} stats={stats} last={last.data} health={health} />
        : tab === "quality" ? <QualityTab ests={all} />
        : <HealthTab ests={all} health={health} loading={!health} onReload={refreshAll} />}
    </DocPanel>
  );
}

// ── Import ──────────────────────────────────────────────────────────────────

function ImportTab({ ests, canEdit, onImported }: { ests: Establishment[]; canEdit: boolean; onImported: () => void }) {
  const [kind, setKind] = useState<"establishments" | "wco">("establishments");
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedCSV | null>(null);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const check = useMemo(() => {
    if (!parsed) return null;
    if (kind === "establishments") { const r = validateEstablishments(parsed); return { valid: r.valid as unknown[], errors: r.errors, groups: null as number | null }; }
    const r = validateCityWco(parsed, ests);
    return { valid: r.valid as unknown[], errors: r.errors, groups: r.establishments };
  }, [parsed, kind, ests]);

  const [over, setOver] = useState(false);
  async function pick(ev: React.ChangeEvent<HTMLInputElement>) {
    const f = ev.target.files?.[0];
    ev.target.value = "";
    if (f) await load(f);
  }
  // A file dropped on the import box goes through the same reading and validation as one chosen in the dialog.
  function onDrop(ev: React.DragEvent<HTMLDivElement>) {
    ev.preventDefault(); setOver(false);
    const f = ev.dataTransfer.files?.[0];
    if (!f) return;
    if (!/\.(csv|tsv|txt|xlsx|xls)$/i.test(f.name)) { setFile(null); setParsed(null); setError(`${f.name} is not a CSV or Excel file. Use .csv, .tsv, .txt, .xlsx or .xls.`); return; }
    void load(f);
  }
  async function load(f: File) {
    setFile(f); setParsed(null); setResult(null); setError(null); setReading(true);
    try { setParsed(await readTable(f)); }
    catch (e) { setError(`Could not read ${f.name}: ${errText(e)}`); }
    finally { setReading(false); }
  }

  async function run() {
    if (!check?.valid.length) return;
    setBusy(true); setError(null); setResult(null);
    try {
      if (kind === "establishments") {
        const r = await apiFetch<{ imported: number; skipped: number }>("/establishments/bulk", { method: "POST", body: JSON.stringify(check.valid) });
        setResult(`${r.imported} establishment${r.imported !== 1 ? "s" : ""} imported${r.skipped ? `, ${r.skipped} already existed (same code)` : ""}${check.errors.length ? `, ${check.errors.length} rows rejected before upload` : ""}.`);
      } else {
        const r = await apiFetch<{ imported: number; skipped: number; duplicates_in_request: number; retraining_job_id: number | null }>(
          "/wco/records/bulk", { method: "POST", body: JSON.stringify(check.valid) });
        setResult(`${r.imported} weekly record${r.imported !== 1 ? "s" : ""} imported${r.skipped ? `, ${r.skipped} weeks already recorded` : ""}${r.duplicates_in_request ? `, ${r.duplicates_in_request} repeated in the file` : ""}${check.errors.length ? `, ${check.errors.length} rows rejected before upload` : ""}.${r.retraining_job_id ? " Model retraining has been scheduled." : ""}`);
      }
      toast("Import finished.", "success");
      onImported();
    } catch (e) { setError(errText(e)); toast(errText(e), "error"); }
    finally { setBusy(false); }
  }

  const previewCols = parsed?.headers.slice(0, 7) ?? [];
  // Bring the completion summary into view when an import finishes.
  useEffect(() => { if (result) document.getElementById("import-complete")?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [result]);
  const errByLine = useMemo(() => {
    const m = new Map<number, string[]>();
    (check?.errors ?? []).forEach(e => m.set(e.line, [...(m.get(e.line) ?? []), e.message]));
    return m;
  }, [check]);
  // Consequence of the import, stated before it runs. Existing rows are never overwritten, so "replaces" is always 0.
  // Establishments: codes already in the database are known here. Weekly records: the server skips weeks already recorded.
  const existingCodes = useMemo(() => new Set(ests.map(e => e.wco_code.toLowerCase())), [ests]);
  const consequence = useMemo(() => {
    if (!check) return null;
    if (kind === "establishments") {
      const rows = check.valid as { wco_code: string }[];
      const skip = rows.filter(r => existingCodes.has(r.wco_code.toLowerCase())).length;
      return { adds: rows.length - skip, skips: skip, exact: true };
    }
    return { adds: check.valid.length, skips: null as number | null, exact: false };
  }, [check, kind, existingCodes]);

  return (
    <div className="est-page" style={{ maxWidth: 1100 }}>
      <GroupBox label="1 · What to import" variant="tint">
        <div style={{ display: "grid", gap: 12 }}>
          <SegmentedControl label="Import type" value={kind} onChange={v => { setKind(v); setResult(null); }}
            options={[{ id: "establishments", label: "Establishments" }, { id: "wco", label: "Weekly WCO records" }]} />
          <span className="t-label" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Required columns
            <InfoTip label="Required columns">
            {kind === "establishments"
              ? "Required columns: wco_code, name, type (restaurant, fast_food, fried_food), latitude, longitude. Optional: address, barangay, business_hours, seating_capacity, contact_info."
              : "Required columns: wco_code, week_date (a Monday, YYYY-MM-DD or an Excel date), quantity_liters (L/week). Optional: week_end_date, notes, data_source."}
            </InfoTip>
          </span>
          <div className="dropzone" data-over={over || undefined}
            onDragOver={e => { if (!e.dataTransfer.types.includes("Files")) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; setOver(true); }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
            onDrop={onDrop}>
            <input ref={fileRef} type="file" accept=".csv,.tsv,.txt,.xlsx,.xls" hidden onChange={pick} />
            <Button icon={FileUp} loading={reading} onClick={() => fileRef.current?.click()}>Choose CSV or Excel file</Button>
            <span className="dropzone__hint">{over ? "Drop to read and check the file" : "or drop it here"}</span>
          </div>
        </div>
      </GroupBox>

      <GroupBox label="Templates" variant="flat">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <Button size="sm" icon={Download} onClick={downloadEstablishmentTemplate}>Establishments template</Button>
          <Button size="sm" icon={Download} onClick={downloadCityWcoTemplate}>Weekly WCO records template</Button>
          <InfoTip label="About the templates">CSV files with the required headers and one example row.</InfoTip>
        </div>
      </GroupBox>

      {error && <ErrorState message={error} />}

      {file && parsed && check && (
        <GroupBox label={<>2 · Validation · {file.name}</>} variant="flat"
          actions={<Button size="sm" variant="ghost" icon={X} onClick={() => { setFile(null); setParsed(null); setResult(null); }}>Discard</Button>}>
          <div style={{ display: "grid", gap: 10 }}>
            <div className="stat-grid stat-grid--3">
              <StatTile variant="flat" label="Data rows" value={parsed.rows.length} meta={<><b>{parsed.headers.length}</b> columns</>} />
              <StatTile variant="flat" label="Valid" value={check.valid.length} meta={check.groups != null ? <>for <b>{check.groups}</b> establishments</> : undefined} />
              <StatTile variant="flat" emph={check.errors.length > 0} label="Rejected" value={check.errors.length}
                meta={check.errors.length ? <>not sent · see each row below</> : <>none</>} />
            </div>
            {parsed.rows.length > 0 && (
              <div className="atlas-table-wrap" style={{ overflowX: "auto", maxHeight: 280 }}>
                <table className="ws-metrics" aria-label="Rows of the file with their validation result">
                  <thead><tr><th style={{ textAlign: "left" }}>Line</th><th style={{ textAlign: "left" }}>Result</th>
                    {previewCols.map(h => <th key={h} style={{ textAlign: "left" }}>{h}</th>)}</tr></thead>
                  <tbody>{parsed.rows.slice(0, 50).map((r, i) => {
                    const problems = errByLine.get(parsed.lineNumbers[i]);
                    return (
                      <tr key={i} className={problems ? "row-bad" : undefined}>
                        <td className="atlas-mono" style={{ textAlign: "left" }}>{parsed.lineNumbers[i]}</td>
                        <td style={{ textAlign: "left", maxWidth: 280, whiteSpace: "normal" }}>
                          {problems ? <span className="row-bad__msg">{problems.join("; ")}</span> : <span className="atlas-soft">OK</span>}
                        </td>
                        {previewCols.map(h => <td key={h} style={{ textAlign: "left", maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r[h]}</td>)}
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
            )}
            {parsed.rows.length > 50 && <span className="t-meta">First 50 of {parsed.rows.length} rows shown; every rejected row is listed below.</span>}
            <RejectedRows errors={check.errors} />
          </div>
        </GroupBox>
      )}

      {file && parsed && check && consequence && !result && (
        <GroupBox label="3 · Import" variant="raised">
          <div style={{ display: "grid", gap: 10 }}>
            <div className="consequence" role="status">
              {kind === "establishments" ? <>
                Replaces <strong className="atlas-mono">0</strong> · adds <strong className="atlas-mono">{consequence.adds}</strong> establishment{consequence.adds !== 1 ? "s" : ""}
                {consequence.skips ? <> · skips <strong className="atlas-mono">{consequence.skips}</strong> (code already exists)</> : null}
                {check.errors.length ? <> · <strong className="atlas-mono">{check.errors.length}</strong> rejected row{check.errors.length !== 1 ? "s" : ""} not sent</> : null}
              </> : <>
                Replaces <strong className="atlas-mono">0</strong> · adds up to <strong className="atlas-mono">{consequence.adds}</strong> weekly record{consequence.adds !== 1 ? "s" : ""}
                {check.groups != null && <> for <span className="atlas-mono">{check.groups}</span> establishments</>}
                {check.errors.length ? <> · <strong className="atlas-mono">{check.errors.length}</strong> rejected row{check.errors.length !== 1 ? "s" : ""} not sent</> : null}
                <InfoTip label="About weeks already recorded">The server skips any week already recorded for an establishment (existing records are never overwritten); the completion summary reports how many.</InfoTip>
              </>}
            </div>
            {canEdit ? (
              <div>
                <Button variant="primary" icon={Upload} loading={busy} disabled={!check.valid.length || (kind === "establishments" && consequence.adds === 0)} onClick={run}>
                  Import {kind === "establishments" ? consequence.adds : check.valid.length} row{(kind === "establishments" ? consequence.adds : check.valid.length) !== 1 ? "s" : ""}
                </Button>
              </div>
            ) : (
              <span className="t-meta">Importing needs the researcher or administrator role. You can still check a file here.</span>
            )}
          </div>
        </GroupBox>
      )}

      {result && (
        <GroupBox id="import-complete" label="Import complete" variant="raised"
          actions={<Button size="sm" onClick={() => { setFile(null); setParsed(null); setResult(null); }}>Import another file</Button>}>
          <div role="status" style={{ fontWeight: 600 }}>{result}</div>
        </GroupBox>
      )}
    </div>
  );
}

function RejectedRows({ errors }: { errors: RowError[] }) {
  if (!errors.length) return null;
  return (
    <details open={errors.length <= 20}>
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>{errors.length} rejected row{errors.length !== 1 ? "s" : ""}</summary>
      <ul style={{ margin: "6px 0 0", paddingLeft: 18, maxHeight: 200, overflowY: "auto", fontSize: 12, lineHeight: 1.6 }}>
        {errors.map((e, i) => <li key={i}><span className="atlas-mono">Line {e.line}</span>: {e.message}</li>)}
      </ul>
      <Button size="sm" variant="ghost" icon={FileDown} style={{ marginTop: 6 }}
        onClick={() => downloadCSV(errors.map(e => ({ line: e.line, problem: e.message })), "rejected-rows.csv")}>Download the list</Button>
    </details>
  );
}

// ── Export ──────────────────────────────────────────────────────────────────

interface WcoRec { week_date: string; week_end_date: string | null; quantity_liters: number; notes: string | null; data_source?: string }

function ExportTab({ ests, stats, last, health }: {
  ests: Establishment[]; stats: Map<number, { avg_liters: number }>; last?: Record<string, string>;
  health: ReturnType<typeof checkHealth> | null;
}) {
  const [job, setJob] = useState<{ label: string; done: number; total: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const rows = () => ests.map(e => establishmentRow(e, stats.get(e.id)?.avg_liters, last?.[String(e.id)]));

  async function allRecords(format: "csv" | "xlsx") {
    const ctrl = new AbortController(); abort.current = ctrl;
    setJob({ label: "Weekly WCO records", done: 0, total: ests.length });
    try {
      const lists = await collect(ests, e => apiFetch<WcoRec[]>(`/wco/records?establishment_id=${e.id}`),
        done => setJob(j => (j ? { ...j, done } : j)), ctrl.signal);
      const out = lists.flatMap((list, i) => list.map(r => ({
        wco_code: ests[i].wco_code, name: ests[i].name, week_date: r.week_date, week_end_date: r.week_end_date ?? "",
        quantity_liters: r.quantity_liters, notes: r.notes ?? "", data_source: r.data_source ?? "",
      }))).sort((a, b) => a.wco_code.localeCompare(b.wco_code) || a.week_date.localeCompare(b.week_date));
      if (!out.length) toast("There are no weekly records to export.", "info");
      else { await downloadRows(out, format, "wco-weekly-records", "WCO records"); toast(`${out.length} records exported.`, "success"); }
    } catch (e) { if ((e as Error).name !== "AbortError") toast(errText(e), "error"); }
    finally { setJob(null); }
  }

  async function weeklyTotals() {
    try {
      const t = await apiFetch<{ week_date: string; total_liters: number; count: number }[]>("/wco/weekly-totals?weeks=104");
      downloadCSV(t.map(w => ({ week_date: w.week_date, total_liters: w.total_liters, establishments_reporting: w.count })), "wco-weekly-totals.csv");
    } catch (e) { toast(errText(e), "error"); }
  }

  async function qualityTests() {
    const ctrl = new AbortController(); abort.current = ctrl;
    setJob({ label: "Quality tests", done: 0, total: ests.length });
    try {
      const lists = await collect(ests, e => apiFetch<QualityTest[]>(`/quality-tests?establishment_id=${e.id}`),
        done => setJob(j => (j ? { ...j, done } : j)), ctrl.signal);
      const out = lists.flatMap((list, i) => list.map(t => ({
        wco_code: ests[i].wco_code, name: ests[i].name, sample_date: t.sample_date, ffa_pct: t.ffa_pct,
        grade: ffaGrade(t.ffa_pct).label, viscosity_cp: t.viscosity_cp, density_gml: t.density_gml,
      })));
      if (!out.length) toast("No quality tests are recorded.", "info"); else downloadCSV(out, "quality-tests.csv");
    } catch (e) { if ((e as Error).name !== "AbortError") toast(errText(e), "error"); }
    finally { setJob(null); }
  }

  const Row = ({ title, detail, chips, children }: { title: string; detail: string; chips?: React.ReactNode; children: React.ReactNode }) => (
    <li style={{ display: "flex", gap: 12, alignItems: "center", padding: "10px 0", borderBottom: "1px solid var(--atlas-line)", flexWrap: "wrap" }}>
      <div style={{ flex: "1 1 320px", minWidth: 0 }}>
        <div style={{ fontWeight: 600, display: "flex", gap: 6, alignItems: "center" }}>{title} {chips}</div>
        <div className="atlas-soft" style={{ fontSize: 12 }}>{detail}</div>
      </div>
      {/* Three fixed format slots: CSV, Excel and GeoJSON sit in the same column on every row. */}
      <div className="export-slots">{children}</div>
    </li>
  );
  const busy = !!job;

  return (
    <div className="est-page" style={{ maxWidth: 1100 }}>
      {job && (
        <div role="status" className="s-raised" style={{ padding: "12px 16px", borderRadius: "var(--atlas-r-panel)", display: "flex", gap: 10, alignItems: "center" }}>
          <span style={{ flex: 1 }}>{job.label}: <span className="atlas-mono">{job.done}</span> of <span className="atlas-mono">{job.total}</span> establishments</span>
          <progress max={job.total} value={job.done} style={{ width: 160 }} />
          <Button size="sm" variant="ghost" onClick={() => abort.current?.abort()}>Cancel</Button>
        </div>
      )}
      <GroupBox label="Export" variant="flat"><ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        <Row title="Establishments" detail={`All ${ests.length}, including inactive, with estimated weekly WCO (L/week) and last record date. Columns match the establishment import.`}>
          <Button size="sm" disabled={!ests.length} onClick={() => void downloadRows(rows(), "csv", "establishments")}>CSV</Button>
          <Button size="sm" disabled={!ests.length} onClick={() => void downloadRows(rows(), "xlsx", "establishments", "Establishments")}>Excel</Button>
          <Button size="sm" disabled={!ests.length} onClick={() => downloadGeoJSON(ests.map(e => ({ latitude: e.latitude, longitude: e.longitude, props: establishmentRow(e, stats.get(e.id)?.avg_liters, last?.[String(e.id)]) })), "establishments")}>GeoJSON</Button>
        </Row>
        <Row title="Weekly WCO records" detail={`Every weekly record (L/week) of every establishment (${ests.length} requests, one per establishment).`}>
          <Button size="sm" disabled={busy || !ests.length} onClick={() => void allRecords("csv")}>CSV</Button>
          <Button size="sm" disabled={busy || !ests.length} onClick={() => void allRecords("xlsx")}>Excel</Button>
        </Row>
        <Row title="City weekly totals" detail="City total L/week and number of establishments reporting, per week, last 104 weeks.">
          <Button size="sm" onClick={() => void weeklyTotals()}>CSV</Button>
        </Row>
        <Row title="Quality tests" detail="All quality tests with FFA grade (< 3 % good, < 5 % acceptable).">
          <Button size="sm" disabled={busy || !ests.length} onClick={() => void qualityTests()}>CSV</Button>
        </Row>
        <Row title="Data-health issues" detail="The issues listed in the Data health tab.">
          <Button size="sm" disabled={!health?.issues.length} onClick={() => health && downloadCSV(healthRows(health, ests), "data-health.csv")}>CSV</Button>
        </Row>
      </ul></GroupBox>
    </div>
  );
}

const healthRows = (h: ReturnType<typeof checkHealth>, ests: Establishment[]) => {
  const byId = new Map(ests.map(e => [e.id, e]));
  return h.issues.map(i => ({ issue: ISSUE_LABEL[i.kind].title, wco_code: byId.get(i.id)?.wco_code ?? "", name: byId.get(i.id)?.name ?? "",
    detail: i.detail, related_code: i.otherId ? byId.get(i.otherId)?.wco_code ?? "" : "" }));
};

// ── Quality tests ───────────────────────────────────────────────────────────

/** Quality-test table: 6 columns by default (date, establishment, FFA, grade, viscosity, actions). */
const QT_COLS: ColumnChoice[] = [
  { key: "date", label: "Sample date", locked: true },
  { key: "est", label: "Establishment", locked: true },
  { key: "class", label: "Class", defaultHidden: true },
  { key: "ffa", label: "FFA %" },
  { key: "grade", label: "Grade" },
  { key: "visc", label: "Viscosity cP" },
  { key: "dens", label: "Density g/mL", defaultHidden: true },
];

function QualityTab({ ests }: { ests: Establishment[] }) {
  const [tests, setTests] = useState<(QualityTest & { est: Establishment })[] | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Establishment | null>(null);
  const [addFor, setAddFor] = useState("");
  const abort = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    if (!ests.length) return;
    abort.current?.abort();
    const ctrl = new AbortController(); abort.current = ctrl;
    setTests(null); setError(null); setProgress(0);
    try {
      const lists = await collect(ests, e => apiFetch<QualityTest[]>(`/quality-tests?establishment_id=${e.id}`), setProgress, ctrl.signal);
      setTests(lists.flatMap((l, i) => l.map(t => ({ ...t, est: ests[i] }))).sort((a, b) => b.sample_date.localeCompare(a.sample_date)));
    } catch (e) { if ((e as Error).name !== "AbortError") setError(errText(e)); }
  }, [ests]);
  useEffect(() => { void load(); return () => abort.current?.abort(); }, [load]);

  const shown = (tests ?? []).filter(t => !q || `${t.est.name} ${t.est.wco_code} ${t.est.barangay ?? ""}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="est-page" style={{ maxWidth: 1100 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input className="ws-input" style={{ flex: "0 1 280px", minWidth: 200 }} aria-label="Filter quality tests by establishment" placeholder="Filter by establishment or barangay"
          value={q} onChange={e => setQ(e.target.value)} />
        <Button size="sm" variant="ghost" icon={RefreshCw} onClick={() => void load()}>Reload</Button>
        <InfoTip label="About this table">The API lists quality tests per establishment, so this table makes one request per establishment ({ests.length}).</InfoTip>
        <span style={{ flex: 1 }} />
        <select className="ws-select" style={{ flex: "0 1 320px", minWidth: 180, maxWidth: "100%" }} aria-label="Establishment for a new quality test" value={addFor} onChange={e => setAddFor(e.target.value)}>
          <option value="">Choose an establishment</option>
          {ests.filter(e => e.is_active).map(e => <option key={e.id} value={e.id}>{e.wco_code} · {e.name}</option>)}
        </select>
        <Button size="sm" icon={FlaskConical} disabled={!addFor} onClick={() => setOpen(ests.find(e => e.id === Number(addFor)) ?? null)}>Open quality tests</Button>
      </div>
      {error ? <ErrorState message={error} onRetry={() => void load()} />
        : !tests ? (
          <div role="status" style={{ display: "grid", gap: 6 }}>
            <span className="atlas-soft">Loading tests: <span className="atlas-mono">{progress}</span> of <span className="atlas-mono">{ests.length}</span> establishments</span>
            <Skeleton height={140} />
          </div>
        ) : !tests.length ? (
          <EmptyState title="No quality tests recorded">Choose an establishment above and open its quality tests to add one.</EmptyState>
        ) : (
          <DataTable caption="Quality tests" columnsId="data-quality-v6" rows={shown} rowId={t => t.id}
            initialSort={{ key: "date", dir: "desc" }}
            columns={[
              { key: "date", header: "Sample date", width: 128, locked: true, sortValue: t => t.sample_date, render: t => fmtDate(t.sample_date) },
              { key: "est", header: "Establishment", minWidth: 220, locked: true, sortValue: t => t.est.name,
                render: t => <NameCell name={t.est.name} id={t.est.wco_code} dotColor={classColor[t.est.type]} /> },
              { key: "ffa", header: "FFA", unit: "%", numeric: true, width: 88, sortValue: t => t.ffa_pct, render: t => fmtPct(t.ffa_pct) },
              { key: "grade", header: "Grade", width: 112, sortValue: t => t.ffa_pct,
                render: t => { const g = ffaGrade(t.ffa_pct); return <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><StatusDot color={g.color} label={g.label} />{g.label}</span>; } },
              { key: "visc", header: "Viscosity", unit: "cP", numeric: true, width: 104, sortValue: t => t.viscosity_cp, render: t => fmt(t.viscosity_cp, 1) },
              { key: "actions", header: "Action", width: 188, align: "center", locked: true,
                render: t => <Button size="sm" className="row-action" onClick={() => setOpen(t.est)}>Manage tests</Button> },
              { key: "dens", header: "Density", unit: "g/mL", numeric: true, width: 104, defaultHidden: true, sortValue: t => t.density_gml, render: t => fmt(t.density_gml, 3) },
              { key: "class", header: "Type", width: 120, defaultHidden: true, render: t => classLabel[t.est.type] ?? t.est.type },
            ]} />        )}
      {open && <QualityTestsModal establishment={open} onClose={() => { setOpen(null); void load(); }} />}
    </div>
  );
}

// ── Data health ─────────────────────────────────────────────────────────────

function HealthTab({ ests, health, loading, onReload }: {
  ests: Establishment[]; health: ReturnType<typeof checkHealth> | null; loading: boolean; onReload: () => void;
}) {
  const [kind, setKind] = useState<IssueKind | "all">("all");
  const byId = useMemo(() => new Map(ests.map(e => [e.id, e])), [ests]);
  if (loading || !health) return <div style={{ padding: 16 }}><Skeleton height={200} /></div>;
  const kinds = Object.keys(ISSUE_LABEL) as IssueKind[];
  const count = (k: IssueKind) => health.issues.filter(i => i.kind === k).length;
  const shown = health.issues.filter(i => kind === "all" || i.kind === kind);
  const action = (k: IssueKind, id: number) =>
    k === "no_records" || k === "stale" ? { href: `/establishments?records=${id}`, label: "Open WCO records" }
    : k === "duplicate" ? { href: `/establishments?open=${id}`, label: "Open record" }
    : { href: `/establishments?edit=${id}`, label: "Edit record" };

  return (
    <div className="est-page" style={{ maxWidth: 1100 }}>
      <div className="t-meta" style={{ display: "flex", alignItems: "center", gap: 6 }}>
        {health.newest && <>Newest record {fmtDate(health.newest)}</>}
        <InfoTip label="About these checks">
          Read-only checks computed in the browser from the establishment list, the Gi* table and the last-record dates.
          Missing coordinates cannot occur (latitude and longitude are required by the database), so there is no check for them.
        </InfoTip>
      </div>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(176px, 1fr))", gap: 8 }}>
        {kinds.map(k => (
          <li key={k}>
            <button type="button" className="ws-fig dh-fig" data-alert={count(k) > 0 || undefined} aria-pressed={kind === k} onClick={() => setKind(cur => (cur === k ? "all" : k))}
              style={{ width: "100%" }} title={ISSUE_LABEL[k].explain}>
              <span className="atlas-label">{ISSUE_LABEL[k].title}</span>
              {/* The count against the whole registry says more than an unlabelled micro-bar did. */}
              <span className="ws-fig__value" style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                <span className="atlas-mono">{count(k)}</span>
                <span className="dh-fig__of">of {ests.length} sites</span>
              </span>
              <span className="sr-only">{ISSUE_LABEL[k].explain}</span>
            </button>
          </li>
        ))}
      </ul>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <SectionLabel as="h2" className="table-title">{kind === "all" ? "All issues" : ISSUE_LABEL[kind].title} ({shown.length}
          {new Set(shown.map(i => i.id)).size !== shown.length ? ` at ${new Set(shown.map(i => i.id)).size} sites` : ""})</SectionLabel>
        <span style={{ flex: 1 }} />
        {kind !== "all" && <Button size="sm" variant="ghost" icon={X} onClick={() => setKind("all")}>Show all</Button>}
        <Button size="sm" variant="ghost" icon={RefreshCw} onClick={onReload}>Re-check</Button>
        <Button size="sm" icon={FileDown} disabled={!health.issues.length} onClick={() => downloadCSV(healthRows(health, ests), "data-health.csv")}>CSV</Button>
      </div>
      {!shown.length ? <EmptyState title="No issues">Nothing to fix for this check.</EmptyState> : (() => {
        // If every listed row has the same issue, state it once above the table instead of per row.
        const kindsShown = new Set(shown.map(i => i.kind));
        const single = kindsShown.size === 1 ? [...kindsShown][0] : null;
        // One row per establishment: a site with two issues (e.g. no records and no Gi* result) is listed once,
        // with both issues and one link per distinct fix.
        type Row = { id: number; issues: typeof shown };
        const grouped = new Map<number, typeof shown>();
        shown.forEach(i => grouped.set(i.id, [...(grouped.get(i.id) ?? []), i]));
        const rows: Row[] = Array.from(grouped, ([id, issues]) => ({ id, issues }));
        const columns: Column<Row>[] = [
          { key: "est", header: "Establishment", minWidth: 220,
            render: r => { const e = byId.get(r.id); return <NameCell name={e?.name ?? "—"} id={e?.wco_code}
              status={e && !e.is_active ? <StatusDot color="var(--atlas-muted)" label="Inactive" /> : undefined} />; } },
          ...(single ? [] : [{ key: "issue", header: "Issues", width: 200,
            render: (r: Row) => <span className="dh-issues">{r.issues.map((i, n) => <span key={n}>{ISSUE_LABEL[i.kind].title}</span>)}</span> } as Column<Row>]),
          { key: "detail", header: "Detail", minWidth: 200,
            render: r => <span className="dh-issues">{r.issues.map((i, n) => <span key={n} title={i.detail}>{i.detail}</span>)}</span> },
          { key: "actions", header: "Action", width: 188, align: "center",
            render: r => {
              const fixes = Array.from(new Map(r.issues.map(i => { const a = action(i.kind, r.id); return [a.href, a] as const; })).values());
              return <span className="dh-issues">{fixes.map(a => <Link key={a.href} href={a.href} className="atlas-btn atlas-btn--sm row-action">{a.label}</Link>)}</span>;
            } },
        ];
        return (
          <div style={{ display: "grid", gap: 8 }}>
            {single && (
              <div className="table-notice" role="note">
                <span className="statusdot" style={{ background: "var(--atlas-amber)" }} aria-hidden />
                All rows: {ISSUE_LABEL[single].title}
                <InfoTip label={`About ${ISSUE_LABEL[single].title}`}>{ISSUE_LABEL[single].explain}</InfoTip>
              </div>
            )}
            <DataTable caption="Data health issues" columns={columns} rows={rows} rowId={r => r.id} columnsMenu={false} />
          </div>
        );
      })()}    </div>
  );
}

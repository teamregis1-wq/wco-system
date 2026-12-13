"use client";

/**
 * Establishment dialogs moved unchanged from the former app/establishments/page.tsx
 * (add/edit, WCO records incl. CSV import, quality tests, forecast, detail).
 * The workspace Establishments module (app/(workspace)/establishments) uses them.
 */

import { useEffect, useState, useCallback, useRef } from "react";
import dynamic from "next/dynamic";
import { RoleGuard } from "@/components/auth/ProtectedRoute";
import { useAuth } from "@/lib/auth-context";
import { X } from "lucide-react";
import { Button, IconButton } from "@/components/ui/Button";
import { MTh, StatusDot } from "@/components/ui/DataTable";
import { fmtDate, fmtLTotal, fmtLWeek } from "@/lib/format";
import { StatTile } from "@/components/ui/GroupBox";
import { Skeleton, SkeletonRows } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/States";
import { primaryBtn, ghostBtn, input, label } from "@/components/layout/PageShell";
import { API_BASE, getToken } from "@/lib/api";
import ForecastChart from "@/components/forecast/ForecastChart";
import type { ForecastPoint } from "@/lib/api";
import { toast } from "@/components/layout/Toast";
import { popup } from "@/lib/ui/theme";
import { chart as CH, color as C, palette as P } from "@/lib/ui/tokens";
import RetrainStatusBadge from "@/components/forecast/RetrainStatusBadge";
import {
  parseCSV, validateEstablishments, validateWcoRecords,
  downloadCSV, downloadEstablishmentTemplate, downloadWcoTemplate,
  type RowError,
} from "@/lib/establishments/csv";

// ── Rejected-row report ───────────────────────────────────────────────────────
// Import never fails silently: every row the validator rejected is listed with
// its source line number and the reason.

export function ImportErrors({ errors }: { errors: RowError[] }) {
  if (!errors.length) return null;
  const shown = errors.slice(0, 8);
  return (
    <div style={{
      marginBottom: 12, padding: "9px 12px", background: C.amberBg,
      border: `1px solid ${P.amber[200]}`, borderRadius: 8, fontSize: 12, color: C.amberInk,
    }}>
      <div style={{ fontWeight: 700, marginBottom: 5 }}>
        {errors.length} row{errors.length !== 1 ? "s" : ""} skipped — fix and re-import:
      </div>
      <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.65 }}>
        {shown.map((e, i) => <li key={i}>Line {e.line}: {e.message}</li>)}
      </ul>
      {errors.length > shown.length && (
        <div style={{ marginTop: 4, color: C.amberInk }}>…and {errors.length - shown.length} more.</div>
      )}
    </div>
  );
}
import {
  BarChart, Bar, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip as RCTooltip,
  ResponsiveContainer, ReferenceLine,
} from "recharts";
import { G, chartDefs } from "@/components/ui/chartDefs";

const LocationPicker = dynamic(() => import("@/components/map/LocationPicker"), { ssr: false });

// CSV parsing, validation, and export all live in lib/establishments/csv.ts so the two
// importers below share one RFC 4180 parser and one set of validation rules.

// ── Types ─────────────────────────────────────────────────────────────────────

/** Quality grade from free fatty acid content (% FFA): < 3 good, < 5 acceptable, otherwise poor. */
export function ffaGrade(v: number) {
  if (v < 3)  return { label: "Good",       color: P.grove[800], bg: P.grove[100] };
  if (v < 5)  return { label: "Acceptable", color: C.amberInk, bg: C.amberBg };
  return             { label: "Poor",        color: C.danger, bg: C.dangerBg };
}

export interface QualityTest {
  id: number;
  establishment_id: number;
  sample_date: string;
  ffa_pct: number;
  viscosity_cp: number;
  density_gml: number;
  created_at: string;
}

interface WCORecord {
  id: number;
  establishment_id: number;
  week_date: string;
  week_end_date: string | null;
  quantity_liters: number;
  notes: string | null;
  data_source?: string;
  created_at: string;
}

interface WCOCompleteness {
  weeks_with_data: number;
  expected_weeks: number;
  completeness_pct: number;
  first_record_date: string | null;
  last_record_date: string | null;
}

export interface Establishment {
  id: number;
  wco_code: string;
  name: string;
  type: string;
  address: string | null;
  barangay: string | null;
  latitude: number;
  longitude: number;
  business_hours: string | null;
  seating_capacity: number | null;
  contact_info: string | null;
  consent_given: boolean;
  is_active: boolean;
  created_at: string;
}

type FormData = {
  wco_code: string; name: string; type: string;
  latitude: string; longitude: string;
  barangay: string;
};

const EMPTY_FORM: FormData = {
  wco_code: "", name: "", type: "restaurant",
  latitude: "", longitude: "", barangay: "",
};

// ── Tokens ────────────────────────────────────────────────────────────────────

export const TYPE_STYLE: Record<string, { bg: string; color: string; label: string }> = {
  // Tints of each type's map colour (restaurant gold, fast food green, fried food blue).
  restaurant:         { bg: P.amber[100], color: C.amberInk, label: "Restaurant" },
  fast_food:          { bg: P.grove[100], color: P.grove[800], label: "Fast Food" },
  fried_food:         { bg: C.infoBg, color: C.info, label: "Fried Food" },
  // Former value of fried_food (until the rename migration has run on a database).
  food_manufacturer:  { bg: C.infoBg, color: C.info, label: "Fried Food" },
};

const BARANGAYS = [
  "Poblacion", "Kumintang Ibaba", "Kumintang Ilaya", "Sta. Clara",
  "Pallocan West", "Pallocan East", "Libjo", "Bolbok", "Cuta",
  "Calicanto", "Alangilan", "Gulod Labac", "Gulod Itaas", "Bagong Sikat",
];

// ── API ───────────────────────────────────────────────────────────────────────

const BASE = API_BASE;

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${getToken()}`,
      ...(options.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  if (res.status === 204) return undefined as T;
  return res.json();
}

/** Human-readable message from a FastAPI error ({detail: string | validation errors[]}). */
async function errorMessage(res: Response): Promise<string> {
  const body = await res.json().catch(() => null);
  const d = body?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d) && d.length) {
    return d.map((e: { loc?: (string | number)[]; msg?: string }) => {
      const field = (e.loc ?? []).filter(p => p !== "body" && typeof p === "string").join(".");
      const msg = (e.msg ?? "").replace(/^Value error, /, "");
      return field ? `${field}: ${msg}` : msg;
    }).join("; ");
  }
  return `Request failed (${res.status})`;
}

// ── Date-range helpers ────────────────────────────────────────────────────────

/** Local-calendar YYYY-MM-DD (toISOString() would convert to UTC and, in UTC+8,
 *  shift the date back a day). */
function localISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The Monday that starts the collection week containing `iso` (weeks run Mon–Sun). */
function mondayOf(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return localISO(d);
}

function addSixDays(startStr: string): string {
  const d = new Date(startStr + "T00:00:00");
  d.setDate(d.getDate() + 6);
  return localISO(d);
}

function weekRangeLabel(startStr: string, endStr?: string | null): string {
  const start = new Date(startStr + "T00:00:00");
  const end   = endStr
    ? new Date(endStr + "T00:00:00")
    : (() => { const d = new Date(startStr + "T00:00:00"); d.setDate(d.getDate() + 6); return d; })();
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-PH", { month: "short", day: "numeric" });
  return `${fmt(start)} – ${fmt(end)}, ${end.getFullYear()}`;
}

// ── Sub-components ────────────────────────────────────────────────────────────

export function TypeBadge({ type }: { type: string }) {
  const s = TYPE_STYLE[type] ?? { bg: C.line, color: C.inkSoft, label: type };
  return (
    <span style={{ fontSize: 12, fontWeight: 700, padding: "3px 9px", borderRadius: 99, background: s.bg, color: s.color, whiteSpace: "nowrap" }}>
      {s.label}
    </span>
  );
}

export function StatusBadge({ active }: { active: boolean }) {
  return (
    <span style={{
      fontSize: 12, fontWeight: 700, padding: "3px 9px", borderRadius: 99,
      background: active ? P.grove[100] : C.line,
      color: active ? P.grove[800] : C.inkSoft,
    }}>
      {active ? "Active" : "Inactive"}
    </span>
  );
}

function F({ children }: { children: React.ReactNode }) {
  return <div style={{ marginBottom: 12 }}>{children}</div>;
}

// ── Modal ─────────────────────────────────────────────────────────────────────

export function EstablishmentModal({
  initial, onClose, onSaved,
}: {
  initial?: Establishment | null;
  onClose: () => void;
  onSaved: (e: Establishment) => void;
}) {
  const editing = !!initial;
  const [form, setForm] = useState<FormData>(
    initial
      ? {
          wco_code: initial.wco_code, name: initial.name, type: initial.type,
          latitude: String(initial.latitude), longitude: String(initial.longitude),
          barangay: initial.barangay ?? "",
        }
      : EMPTY_FORM,
  );
  const [busy,       setBusy]       = useState(false);
  const [error,      setError]      = useState<string | null>(null);
  const [detecting,  setDetecting]  = useState(false);

  function set(k: keyof FormData, v: string | boolean) {
    setForm(prev => ({ ...prev, [k]: v }));
  }

  async function detectBarangay(lat: number, lng: number) {
    setDetecting(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`,
        { headers: { "Accept-Language": "en" } }
      );
      if (!res.ok) return;
      const data = await res.json();
      const addr = data.address ?? {};
      const candidate: string =
        addr.suburb ?? addr.neighbourhood ?? addr.village ?? addr.quarter ?? "";
      const norm = (s: string) => s.toLowerCase().trim();
      const match = BARANGAYS.find(b =>
        norm(b) === norm(candidate) ||
        norm(candidate).includes(norm(b)) ||
        norm(b).includes(norm(candidate))
      );
      if (match) set("barangay", match);
    } catch {
      // silent — user can pick manually
    } finally {
      setDetecting(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.latitude || !form.longitude) {
      setError("Please pin the location on the map.");
      return;
    }
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        name: form.name, type: form.type,
        latitude: parseFloat(form.latitude), longitude: parseFloat(form.longitude),
        // consent_given is deliberately not sent: the form does not collect it,
        // so it must not be asserted (new records default to "not recorded").
      };
      if (!editing) body.wco_code = form.wco_code;
      if (form.barangay) body.barangay = form.barangay;

      const saved = editing
        ? await apiFetch<Establishment>(`/establishments/${initial!.id}`, { method: "PATCH", body: JSON.stringify(body) })
        : await apiFetch<Establishment>("/establishments", { method: "POST", body: JSON.stringify(body) });

      toast(editing ? "Establishment updated." : "Establishment added.");
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(String(err).replace(/^(Type)?Error:\s*/, ""));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={MO.overlay} onClick={onClose}>
      <div className="wco-modal" style={MO.modal} onClick={e => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h2 style={{ fontSize: 18, fontWeight: 800, color: C.forest, margin: 0 }}>
            {editing ? "Edit establishment" : "Add establishment"}
          </h2>
          <IconButton size="sm" icon={X} label="Close" onClick={onClose} />
        </div>

        <form onSubmit={submit}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 14px" }}>
            {!editing && (
              <F>
                <label style={label}>WCO Code *</label>
                <input style={input} value={form.wco_code} onChange={e => set("wco_code", e.target.value)} required placeholder="e.g. FF001" />
              </F>
            )}
            <F>
              <label style={label}>Establishment name *</label>
              <input style={{ ...input, gridColumn: "1/-1" }} value={form.name} onChange={e => set("name", e.target.value)} required placeholder="e.g. Jollibee Batangas City" />
            </F>
            <F>
              <label style={label}>Type *</label>
              <select style={input} value={form.type} onChange={e => set("type", e.target.value)} required>
                <option value="restaurant">Restaurant</option>
                <option value="fast_food">Fast Food</option>
                <option value="fried_food">Fried Food Establishment</option>
              </select>
            </F>
            <F>
              <label style={{ ...label, display: "flex", alignItems: "center", gap: 6 }}>
                Barangay
                {detecting && (
                  <span style={{ fontSize: 12, color: C.emerald, fontWeight: 500 }}>detecting…</span>
                )}
              </label>
              <select
                style={{ ...input, opacity: detecting ? 0.6 : 1 }}
                value={form.barangay}
                onChange={e => set("barangay", e.target.value)}
                disabled={detecting}
              >
                <option value="">— select or pin map —</option>
                {BARANGAYS.map(b => <option key={b} value={b}>{b}</option>)}
              </select>
            </F>
          </div>

          {/* Map pin — full width */}
          <F>
            <label style={label}>Location * — click map to pin</label>
            <LocationPicker
              lat={form.latitude ? parseFloat(form.latitude) : null}
              lng={form.longitude ? parseFloat(form.longitude) : null}
              onChange={(lat, lng) => {
                set("latitude", String(lat.toFixed(6)));
                set("longitude", String(lng.toFixed(6)));
                detectBarangay(lat, lng);
              }}
            />
          </F>

          {error && (
            <div style={{ padding: "9px 12px", background: C.dangerBg, border: `1px solid ${P.clay[200]}`, borderRadius: 8, fontSize: 13, color: C.danger, marginBottom: 12 }}>
              {error}
            </div>
          )}

          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button type="button" onClick={onClose} style={ghostBtn}>Cancel</button>
            <button type="submit" disabled={busy} style={{ ...primaryBtn, opacity: busy ? 0.7 : 1 }}>
              {busy ? "Saving…" : editing ? "Save changes" : "Add establishment"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── WCO Records modal ─────────────────────────────────────────────────────────

export function WCORecordsModal({
  establishment,
  onClose,
  onRecordChanged,
}: {
  establishment: Establishment;
  onClose: () => void;
  onRecordChanged?: () => void;
}) {
  const [records,      setRecords]      = useState<WCORecord[]>([]);
  const [loading,      setLoading]      = useState(true);
  const [error,        setError]        = useState<string | null>(null);
  const [deleteConf,   setDeleteConf]   = useState<number | null>(null);
  const [editingId,    setEditingId]    = useState<number | null>(null);
  const [editQty,      setEditQty]      = useState("");
  const [editNotes,    setEditNotes]    = useState("");
  const [editBusy,     setEditBusy]     = useState(false);
  const [bulkStatus,   setBulkStatus]   = useState<string | null>(null);
  const [bulkImporting,setBulkImporting]= useState(false);
  const [bulkErrors,  setBulkErrors]  = useState<RowError[]>([]);
  const [completeness, setCompleteness] = useState<WCOCompleteness | null>(null);
  const wcoFileRef = useRef<HTMLInputElement>(null);
  // Bumped after every successful data change → the badge shows retraining progress.
  const [retrainKey, setRetrainKey] = useState(0);
  const dataChanged = () => setRetrainKey(k => k + 1);

  // Add-record form state
  const [weekDate,    setWeekDate]    = useState("");
  const [snapNote,    setSnapNote]    = useState<string | null>(null);
  const [weekEndDate, setWeekEndDate] = useState("");
  const [quantity,    setQuantity]    = useState("");
  const [notes,       setNotes]       = useState("");
  const [addBusy,     setAddBusy]     = useState(false);
  const [addError,    setAddError]    = useState<string | null>(null);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [data, comp] = await Promise.all([
        apiFetch<WCORecord[]>(`/wco/records?establishment_id=${establishment.id}`),
        apiFetch<WCOCompleteness>(`/wco/completeness/${establishment.id}`).catch(() => null),
      ]);
      setRecords(data);
      setCompleteness(comp);
    } catch (e) { setError(String(e)); }
    finally { setLoading(false); }
  }, [establishment.id]);

  useEffect(() => { loadRecords(); }, [loadRecords]);

  // Suggest the next week in this establishment's series (same weekday as its
  // existing records). A date that is not exactly 7 days after the previous one
  // breaks the weekly series used for forecasting.
  const latestWeek = records.reduce<string | null>((m, r) => (m === null || r.week_date > m ? r.week_date : m), null);
  const nextWeek = (() => {
    if (!latestWeek) return null;
    const d = new Date(latestWeek + "T00:00:00");
    d.setDate(d.getDate() + 7);
    const iso = localISO(d);
    return iso <= localISO(new Date()) ? iso : null;
  })();
  useEffect(() => {
    if (nextWeek && !weekDate) { setWeekDate(nextWeek); setWeekEndDate(addSixDays(nextWeek)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextWeek]);

  async function addRecord(e: React.FormEvent) {
    e.preventDefault();
    setAddError(null);
    setAddBusy(true);
    try {
      const rec = await apiFetch<WCORecord>("/wco/records", {
        method: "POST",
        body: JSON.stringify({
          establishment_id: establishment.id,
          week_date: weekDate,
          week_end_date: weekEndDate || null,
          quantity_liters: parseFloat(quantity),
          notes: notes.trim() || null,
        }),
      });
      setRecords(prev => [rec, ...prev]);
      setWeekDate(""); setWeekEndDate(""); setQuantity(""); setNotes(""); setSnapNote(null);
      toast("WCO record added.");
      dataChanged();
      onRecordChanged?.();
    } catch (err) {
      setAddError(String(err).replace(/^(Type)?Error:\s*/, ""));
    } finally {
      setAddBusy(false);
    }
  }

  async function deleteRecord(id: number) {
    try {
      await apiFetch(`/wco/records/${id}`, { method: "DELETE" });
      setRecords(prev => prev.filter(r => r.id !== id));
      setDeleteConf(null);
      toast("Record deleted.", "info");
      dataChanged();
      onRecordChanged?.();
    } catch (err) { toast(String(err).replace(/^(Type)?Error:\s*/, ""), "error"); }
  }

  async function saveEdit(id: number) {
    setEditBusy(true);
    try {
      const updated = await apiFetch<WCORecord>(`/wco/records/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity_liters: parseFloat(editQty), notes: editNotes.trim() || null }),
      });
      setRecords(prev => prev.map(r => r.id === id ? updated : r));
      setEditingId(null);
      toast("Record updated.");
      dataChanged();
    } catch (err) { toast(String(err).replace(/^(Type)?Error:\s*/, ""), "error"); }
    finally { setEditBusy(false); }
  }

  async function handleWCOCSV(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setBulkImporting(true); setBulkStatus(null); setBulkErrors([]);
    try {
      const parsed = parseCSV(await file.text());
      if (!parsed.rows.length) {
        setBulkStatus("No data rows found. The file needs a header row plus at least one record.");
        return;
      }
      const { valid, errors } = validateWcoRecords(parsed, establishment.id);
      setBulkErrors(errors);

      if (!valid.length) {
        setBulkStatus(`No valid rows. Required columns: week_date, quantity_liters (optional: week_end_date, notes).`);
        return;
      }
      const res = await apiFetch<{ imported: number; skipped: number; duplicates_in_request?: number }>("/wco/records/bulk", {
        method: "POST", body: JSON.stringify(valid),
      });
      const parts = [`${res.imported} imported`];
      if (res.skipped) parts.push(`${res.skipped} already existed (kept unchanged)`);
      if (res.duplicates_in_request) parts.push(`${res.duplicates_in_request} duplicated within the file`);
      if (res.imported) dataChanged();
      if (errors.length) parts.push(`${errors.length} rejected`);
      setBulkStatus(parts.join(", ") + ".");
      toast(`${res.imported} WCO record${res.imported !== 1 ? "s" : ""} imported.`);
      await loadRecords();
      onRecordChanged?.();
    } catch (err) {
      const msg = String(err).replace(/^(Type)?Error:\s*/, "");
      setBulkStatus(msg); toast(msg, "error");
    } finally { setBulkImporting(false); }
  }

  const totalLiters = records.reduce((sum, r) => sum + r.quantity_liters, 0);
  // Weekly totals (records are weekly; same-week rows are summed), last 26 recorded weeks.
  const weeklyTotals = (() => {
    const byWeek = new Map<string, number>();
    records.forEach(r => byWeek.set(r.week_date, (byWeek.get(r.week_date) ?? 0) + r.quantity_liters));
    return Array.from(byWeek.entries()).sort((a, b) => a[0].localeCompare(b[0])).slice(-26)
      .map(([week, total]) => ({ week, total: Math.round(total * 10) / 10,
        label: new Date(week + "T00:00:00").toLocaleDateString("en-PH", { month: "short", day: "numeric" }) }));
  })();

  return (
    <div style={MO.overlay} onClick={onClose}>
      <div className="wco-modal" style={{ ...MO.modal, maxWidth: 640 }} onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
          <div>
            <h2 style={{ fontSize: 17, fontWeight: 800, color: C.forest, margin: "0 0 2px" }}>WCO Records</h2>
            <div style={{ fontSize: 12, color: C.inkSoft }}>{establishment.name} · {establishment.wco_code}</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <RoleGuard action="edit">
              <input ref={wcoFileRef} type="file" accept=".csv" style={{ display: "none" }} onChange={handleWCOCSV} />
              <button
                onClick={() => wcoFileRef.current?.click()}
                disabled={bulkImporting}
                style={{ ...ghostBtn, fontSize: 12, padding: "5px 12px", color: C.info, borderColor: P.sea[300], opacity: bulkImporting ? 0.45 : 1 }}
              >
                {bulkImporting ? "Importing…" : "Import CSV"}
              </button>
              <button
                onClick={downloadWcoTemplate}
                title="Download a CSV with the correct headers and example rows"
                style={{ ...ghostBtn, fontSize: 12, padding: "5px 12px" }}
              >
                Template
              </button>
            </RoleGuard>
            <button
              onClick={() => downloadCSV(
                [...records]
                  .sort((a, b) => a.week_date.localeCompare(b.week_date))
                  .map(r => ({
                    week_date: r.week_date,
                    week_end_date: r.week_end_date ?? "",
                    quantity_liters: r.quantity_liters,
                    notes: r.notes ?? "",
                    data_source: r.data_source ?? "unspecified",
                  })),
                `${establishment.wco_code}_wco_records.csv`,
              )}
              disabled={!records.length}
              title="Export these records as CSV (same columns the importer accepts)"
              style={{ ...ghostBtn, fontSize: 12, padding: "5px 12px", opacity: records.length ? 1 : 0.45 }}
            >
              Export CSV
            </button>
            <IconButton size="sm" icon={X} label="Close" onClick={onClose} />
          </div>
        </div>
        <RetrainStatusBadge refreshKey={retrainKey} />
        {bulkStatus && (
          <div style={{ marginBottom: 12, padding: "7px 12px", background: bulkStatus.includes("imported") ? P.grove[50] : C.dangerBg, border: `1px solid ${bulkStatus.includes("imported") ? P.grove[200] : P.clay[200]}`, borderRadius: 8, fontSize: 12, color: bulkStatus.includes("imported") ? P.grove[800] : C.danger }}>
            {bulkStatus}
          </div>
        )}
        <ImportErrors errors={bulkErrors} />

        {/* Completeness badge */}
        {completeness && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, padding: "8px 14px", background: "rgba(255,255,255,0.6)", borderRadius: 10, border: "1px solid rgba(15,110,86,0.12)" }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: C.inkSoft, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 3 }}>Data completeness</div>
              <div style={{ height: 6, background: C.line, borderRadius: 99, overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${completeness.completeness_pct}%`, background: completeness.completeness_pct >= 75 ? C.emerald : completeness.completeness_pct >= 50 ? C.amber : C.danger, borderRadius: 99, transition: "width 0.4s ease" }} />
              </div>
            </div>
            <div style={{ fontSize: 18, fontWeight: 900, color: completeness.completeness_pct >= 75 ? C.emerald : completeness.completeness_pct >= 50 ? C.amber : C.danger, fontVariantNumeric: "tabular-nums", minWidth: 48, textAlign: "right" }}>
              {completeness.completeness_pct.toFixed(0)}%
            </div>
            <div style={{ fontSize: 12, color: C.inkSoft }}>
              {completeness.weeks_with_data}/{completeness.expected_weeks} wks
            </div>
          </div>
        )}

        {/* Summary strip */}
        <div className="stat-grid stat-grid--3" style={{ marginBottom: 20 }}>
          <StatTile variant="flat" label="Records" value={records.length} unit="weeks" />
          <StatTile variant="flat" emph label="Total" value={fmtLTotal(totalLiters)} unit="L" />
          <StatTile variant="flat" label="Mean" value={records.length ? fmtLWeek(totalLiters / records.length) : "—"} unit="L/week" />
        </div>

        {/* Weekly totals, last 26 recorded weeks (L/week; the only unit, no monthly views) */}
        {weeklyTotals.length > 1 && (
          <div style={{ marginBottom: 18 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: C.inkSoft, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 8 }}>
              Weekly WCO, last {weeklyTotals.length} weeks (L/week)
            </div>
            <ResponsiveContainer width="100%" height={110}>
              <BarChart data={weeklyTotals} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                {chartDefs()}
                <CartesianGrid stroke={CH.grid} strokeDasharray="3 4" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: C.inkSoft }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
                <YAxis tick={{ fontSize: 12, fill: C.inkSoft }} tickLine={false} axisLine={false} width={36} />
                <RCTooltip labelFormatter={(_, p) => (p?.[0]?.payload as { week?: string } | undefined)?.week ? `Week of ${(p[0].payload as { week: string }).week}` : ""}
                  formatter={(v: number) => [`${v.toLocaleString(undefined, { maximumFractionDigits: 1 })} L/week`, "WCO"]} contentStyle={{ fontSize: 12, borderRadius: 8, border: `1px solid ${CH.tooltipBorder}`, boxShadow: "0 8px 24px -10px rgba(18,61,50,0.3)" }} />
                <Bar dataKey="total" fill={G.grove} radius={[3, 3, 0, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Add record form (researcher+) */}
        <RoleGuard action="edit">
          <form onSubmit={addRecord} style={{ background: P.grove[50], border: `1px solid ${P.grove[200]}`, borderRadius: 12, padding: "14px 16px", marginBottom: 18 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: P.grove[800], textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 10 }}>Add record</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <div>
                <label style={{ ...label, color: P.grove[800] }}>Start date *</label>
                <input
                  style={input} type="date" value={weekDate} required
                  onChange={e => {
                    // Any day picked selects its Monday-to-Sunday collection week.
                    const picked = e.target.value;
                    const start = picked ? mondayOf(picked) : "";
                    setWeekDate(start);
                    setSnapNote(picked && start !== picked
                      ? `${new Date(picked + "T00:00:00").toLocaleDateString("en-PH", { weekday: "long", month: "short", day: "numeric" })} is inside the week that starts Monday ${new Date(start + "T00:00:00").toLocaleDateString("en-PH", { month: "short", day: "numeric" })}.`
                      : null);
                    if (start) setWeekEndDate(addSixDays(start));
                  }}
                />
                <div style={{ fontSize: 12, color: snapNote ? C.emerald : C.inkSoft, marginTop: 2 }}>
                  {snapNote ?? "Weeks run Monday to Sunday."}
                </div>
              </div>
              <div>
                <label style={{ ...label, color: P.grove[800] }}>End date *</label>
                <input
                  style={input} type="date" value={weekEndDate} required
                  min={weekDate || undefined}
                  onChange={e => setWeekEndDate(e.target.value)}
                />
                {weekDate && weekEndDate && (
                  <div style={{ fontSize: 12, color: P.grove[800], marginTop: 2 }}>
                    {weekRangeLabel(weekDate, weekEndDate)}
                  </div>
                )}
                {weekDate && latestWeek && weekDate > latestWeek && nextWeek && weekDate !== nextWeek && (
                  <div style={{ fontSize: 12, color: C.amberInk, marginTop: 2 }}>
                    Next week in this series is {nextWeek}; other dates leave a gap or an irregular interval.
                  </div>
                )}
              </div>
              <div>
                <label style={{ ...label, color: P.grove[800] }}>Liters *</label>
                <input style={input} type="number" step="0.1" min="0" value={quantity}
                  onChange={e => setQuantity(e.target.value)} required placeholder="e.g. 25.5" />
              </div>
              <div>
                <label style={{ ...label, color: P.grove[800] }}>Notes</label>
                <input style={input} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional" />
              </div>
            </div>
            {addError && (
              <div style={{ marginTop: 8, padding: "7px 10px", background: C.dangerBg, border: `1px solid ${P.clay[200]}`, borderRadius: 8, fontSize: 12, color: C.danger }}>
                {addError}
              </div>
            )}
            <div style={{ marginTop: 10, display: "flex", justifyContent: "flex-end" }}>
              <button type="submit" disabled={addBusy} style={{ ...primaryBtn, padding: "7px 18px", fontSize: 12, opacity: addBusy ? 0.7 : 1 }}>
                {addBusy ? "Saving…" : "+ Add record"}
              </button>
            </div>
          </form>
        </RoleGuard>

        {/* Records list */}
        {error && (
          <div style={{ padding: "9px 12px", background: C.dangerBg, border: `1px solid ${P.clay[200]}`, borderRadius: 8, fontSize: 13, color: C.danger, marginBottom: 12 }}>
            {error}
          </div>
        )}
        {loading ? (
          <SkeletonRows rows={5} columns={4} label="Loading records" />
        ) : records.length === 0 ? (
          <EmptyState title="No records yet">Weekly records appear here once one is added.</EmptyState>
        ) : (
          <div className="atlas-table-wrap" style={{ overflow: "auto", maxHeight: 280 }}>
            <table className="ws-metrics" aria-label="WCO records" style={{ tableLayout: "fixed", minWidth: 520 }}>
              <thead><tr>
                <MTh label="Week" align="left" width={168} /><MTh label="Quantity" unit="L/week" width={104} /><MTh label="Notes" align="left" />
                <MTh label="Actions" align="right" width={188} />
              </tr></thead>
              <tbody>
                {records.map(r => (
                  <tr key={r.id}>
                    <td data-align="left" style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{weekRangeLabel(r.week_date, r.week_end_date)}</td>
                    {editingId === r.id ? (
                      <>
                        <td data-align="right">
                          <input type="number" step="0.1" min="0" value={editQty} onChange={e => setEditQty(e.target.value)} aria-label="Quantity in litres"
                            style={{ ...input, padding: "4px 8px", fontSize: 12, width: 80, textAlign: "right" }} autoFocus />
                        </td>
                        <td data-align="left">
                          <input value={editNotes} onChange={e => setEditNotes(e.target.value)} placeholder="Notes" aria-label="Notes"
                            style={{ ...input, padding: "4px 8px", fontSize: 12, width: "100%" }} />
                        </td>
                        <td data-align="right">
                          <div className="btn-equal" style={{ marginLeft: "auto" }}>
                            <Button size="sm" variant="primary" loading={editBusy} onClick={() => saveEdit(r.id)}>Save</Button>
                            <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>Cancel</Button>
                          </div>
                        </td>
                      </>
                    ) : (
                      <>
                        <td data-align="right">{fmtLWeek(r.quantity_liters)}</td>
                        <td data-align="left" className="atlas-soft"><span className="dt-ellipsis" title={r.notes ?? undefined}>{r.notes ?? "—"}</span></td>
                        <td data-align="right">
                          <RoleGuard action="edit">
                            <div className="btn-equal" style={{ marginLeft: "auto" }}>
                              {deleteConf === r.id ? <>
                                <Button size="sm" variant="danger" onClick={() => deleteRecord(r.id)}>Confirm</Button>
                                <Button size="sm" variant="ghost" onClick={() => setDeleteConf(null)}>Cancel</Button>
                              </> : <>
                                <Button size="sm" onClick={() => { setEditingId(r.id); setEditQty(String(r.quantity_liters)); setEditNotes(r.notes ?? ""); }}>Edit</Button>
                                <Button size="sm" variant="ghost" onClick={() => setDeleteConf(r.id)}>Delete</Button>
                              </>}
                            </div>
                          </RoleGuard>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Quality Tests modal ───────────────────────────────────────────────────────

export function QualityTestsModal({ establishment, onClose }: { establishment: Establishment; onClose: () => void }) {
  const [tests,      setTests]      = useState<QualityTest[]>([]);
  const [loading,    setLoading]    = useState(true);
  const [deleteConf, setDeleteConf] = useState<number | null>(null);
  const [sampleDate, setSampleDate] = useState("");
  const [ffa,        setFfa]        = useState("");
  const [visc,       setVisc]       = useState("");
  const [dens,       setDens]       = useState("");
  const [addBusy,    setAddBusy]    = useState(false);
  const [addError,   setAddError]   = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<QualityTest[]>(`/quality-tests?establishment_id=${establishment.id}`);
      setTests(data);
    } catch { /* silent */ }
    finally { setLoading(false); }
  }, [establishment.id]);

  useEffect(() => { load(); }, [load]);

  async function addTest(e: React.FormEvent) {
    e.preventDefault();
    setAddError(null); setAddBusy(true);
    try {
      const t = await apiFetch<QualityTest>("/quality-tests", {
        method: "POST",
        body: JSON.stringify({
          establishment_id: establishment.id,
          sample_date: sampleDate,
          ffa_pct: parseFloat(ffa),
          viscosity_cp: parseFloat(visc),
          density_gml: parseFloat(dens),
        }),
      });
      setTests(prev => [t, ...prev]);
      setSampleDate(""); setFfa(""); setVisc(""); setDens("");
      toast("Quality test added.");
    } catch (err) { setAddError(String(err).replace(/^(Type)?Error:\s*/, "")); }
    finally { setAddBusy(false); }
  }

  async function del(id: number) {
    try {
      await apiFetch(`/quality-tests/${id}`, { method: "DELETE" });
      setTests(prev => prev.filter(t => t.id !== id)); setDeleteConf(null);
      toast("Test deleted.", "info");
    } catch (err) { toast(String(err).replace(/^(Type)?Error:\s*/, ""), "error"); }
  }

  return (
    <div style={MO.overlay} onClick={onClose}>
      <div className="wco-modal" style={{ ...MO.modal, maxWidth: 660 }} onClick={e => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
          <div>
            <h2 style={{ fontSize: 17, fontWeight: 800, color: C.forest, margin: "0 0 2px" }}>Quality Tests</h2>
            <div style={{ fontSize: 12, color: C.inkSoft }}>{establishment.name} · {establishment.wco_code}</div>
          </div>
          <IconButton size="sm" icon={X} label="Close" onClick={onClose} />
        </div>

        <RoleGuard action="edit">
          <form onSubmit={addTest} style={{ background: P.grove[50], border: `1px solid ${P.grove[200]}`, borderRadius: 12, padding: "14px 16px", marginBottom: 18 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: P.grove[800], textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 10 }}>Add sample</div>
            <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1fr 1fr", gap: 8 }}>
              <div>
                <label style={{ ...label, color: P.grove[800] }}>Sample date *</label>
                <input style={input} type="date" value={sampleDate} onChange={e => setSampleDate(e.target.value)} required />
              </div>
              <div>
                <label style={{ ...label, color: P.grove[800] }}>FFA % *</label>
                <input style={input} type="number" step="0.01" min="0" value={ffa} onChange={e => setFfa(e.target.value)} required placeholder="e.g. 2.5" />
              </div>
              <div>
                <label style={{ ...label, color: P.grove[800] }}>Viscosity (cP) *</label>
                <input style={input} type="number" step="0.1" min="0" value={visc} onChange={e => setVisc(e.target.value)} required placeholder="e.g. 45.0" />
              </div>
              <div>
                <label style={{ ...label, color: P.grove[800] }}>Density (g/mL) *</label>
                <input style={input} type="number" step="0.001" min="0" value={dens} onChange={e => setDens(e.target.value)} required placeholder="e.g. 0.915" />
              </div>
            </div>
            {addError && <div style={{ marginTop: 8, padding: "7px 10px", background: C.dangerBg, border: `1px solid ${P.clay[200]}`, borderRadius: 8, fontSize: 12, color: C.danger }}>{addError}</div>}
            <div style={{ marginTop: 10, display: "flex", justifyContent: "flex-end" }}>
              <button type="submit" disabled={addBusy} style={{ ...primaryBtn, padding: "7px 18px", fontSize: 12, opacity: addBusy ? 0.7 : 1 }}>
                {addBusy ? "Saving…" : "+ Add sample"}
              </button>
            </div>
          </form>
        </RoleGuard>

        {/* FFA trend chart */}
        {!loading && tests.length > 1 && (() => {
          const sorted = [...tests].sort((a, b) => a.sample_date.localeCompare(b.sample_date));
          const chartData = sorted.map(t => ({
            date: new Date(t.sample_date).toLocaleDateString("en-PH", { month: "short", day: "numeric" }),
            ffa: t.ffa_pct,
          }));
          return (
            <div style={{ marginBottom: 18 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: C.inkSoft, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 8 }}>FFA % Trend</div>
              <ResponsiveContainer width="100%" height={110}>
                <LineChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={CH.grid} strokeDasharray="3 4" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 12, fill: C.inkSoft }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 12, fill: C.inkSoft }} tickLine={false} axisLine={false} tickFormatter={v => `${v}%`} width={32} domain={[0, "auto"]} />
                  <RCTooltip formatter={(v: number) => [`${v.toFixed(2)}%`, "FFA"]} contentStyle={{ fontSize: 12, borderRadius: 8, border: `1px solid ${CH.tooltipBorder}`, boxShadow: "0 8px 24px -10px rgba(18,61,50,0.3)" }} />
                  <ReferenceLine y={3} stroke={C.amber} strokeDasharray="4 3" label={{ value: "Good", position: "right", fontSize: 12, fill: C.amber }} />
                  <ReferenceLine y={5} stroke={C.danger} strokeDasharray="4 3" label={{ value: "Poor", position: "right", fontSize: 12, fill: C.danger }} />
                  <Line type="monotone" dataKey="ffa" stroke={P.grove[800]} strokeWidth={2.2} dot={{ r: 3, fill: P.grove[800], stroke: C.white, strokeWidth: 1.5 }} activeDot={{ r: 5, fill: P.grove[800], stroke: C.white, strokeWidth: 2 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          );
        })()}

        {loading ? (
          <SkeletonRows rows={5} columns={5} label="Loading quality tests" />
        ) : tests.length === 0 ? (
          <EmptyState title="No quality tests recorded yet">Samples appear here once one is added.</EmptyState>
        ) : (
          <div className="atlas-table-wrap" style={{ overflow: "auto", maxHeight: 300 }}>
            <table className="ws-metrics" aria-label="Quality tests" style={{ tableLayout: "fixed", minWidth: 560 }}>
              <thead><tr>
                <MTh label="Sample date" align="left" width={128} /><MTh label="FFA" unit="%" width={80} /><MTh label="Viscosity" unit="cP" width={96} />
                <MTh label="Density" unit="g/mL" width={96} /><MTh label="Grade" align="left" /><MTh label="Actions" align="right" width={188} />
              </tr></thead>
              <tbody>
                {tests.map(t => {
                  const grade = ffaGrade(t.ffa_pct);
                  return (
                    <tr key={t.id}>
                      <td data-align="left" style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                        {fmtDate(t.sample_date)}
                      </td>
                      <td data-align="right">{t.ffa_pct.toFixed(2)}</td>
                      <td data-align="right">{t.viscosity_cp.toFixed(1)}</td>
                      <td data-align="right">{t.density_gml.toFixed(3)}</td>
                      <td data-align="left"><StatusDot color={grade.color} label={grade.label} showLabel /></td>
                      <td data-align="right">
                        <RoleGuard action="edit">
                          <div className="btn-equal" style={{ marginLeft: "auto" }}>
                            {deleteConf === t.id ? <>
                              <Button size="sm" variant="danger" onClick={() => del(t.id)}>Confirm</Button>
                              <Button size="sm" variant="ghost" onClick={() => setDeleteConf(null)}>Cancel</Button>
                            </> : <Button size="sm" variant="ghost" onClick={() => setDeleteConf(t.id)}>Delete</Button>}
                          </div>
                        </RoleGuard>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Establishment detail modal ────────────────────────────────────────────────

function printForecastChart(name: string, wcoCode: string) {
  const el = document.getElementById("detail-forecast-chart");
  if (!el) return;
  const win = window.open("", "_blank", "width=1000,height=700");
  if (!win) return;
  win.document.write(`<!DOCTYPE html><html><head><title>Forecast – ${name}</title>
<style>*{box-sizing:border-box}body{margin:24px;font-family:system-ui,sans-serif;background:white}svg{overflow:visible}.recharts-wrapper{width:100%!important}@media print{@page{margin:1in;size:A4 portrait}body{margin:0}*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}svg{max-width:100%!important;height:auto!important}}</style>
</head><body>
<h2 style="font-size:16px;font-weight:900;color:#202A25;margin:0 0 4px">${name} – 13-week LSTM forecast</h2>
<p style="font-size:12px;color:#4F5D55;margin:0 0 16px">${wcoCode} · WCO Predictive Mapping System</p>
${el.outerHTML}
</body></html>`);
  win.document.close();
  setTimeout(() => { win.focus(); win.print(); }, 400);
}

export function EstablishmentDetailModal({
  establishment: e,
  onClose,
  onEdit,
  onViewWCO,
  onViewTests,
  onToggleActive,
  onDelete,
}: {
  establishment: Establishment;
  onClose: () => void;
  onEdit: (e: Establishment) => void;
  onViewWCO: (e: Establishment) => void;
  onViewTests: (e: Establishment) => void;
  onToggleActive: (e: Establishment) => void;
  onDelete: (id: number) => void;
}) {
  const [deleteConf,   setDeleteConf]   = useState(false);
  const [deactivConf,  setDeactivConf]  = useState(false);
  const canEdit = useAuth().can("edit");
  const [fcPoints,     setFcPoints]     = useState<ForecastPoint[] | null>(null);
  const [historical,   setHistorical]   = useState<WCORecord[]>([]);
  const [fcLoading,    setFcLoading]    = useState(true);
  const [fcError,      setFcError]      = useState<string | null>(null);
  const [fcWarnings,   setFcWarnings]   = useState<string[]>([]);
  const [trainMeta,    setTrainMeta]    = useState<{ model_version: string | null; mae: number | null; rmse: number | null; r2: number | null } | null>(null);

  useEffect(() => {
    setFcLoading(true); setFcError(null); setFcWarnings([]);
    Promise.all([
      apiFetch<{ points: ForecastPoint[]; model_version?: string; warnings?: string[] }>(`/forecast/${e.id}?horizon_weeks=13`),
      apiFetch<WCORecord[]>(`/wco/records?establishment_id=${e.id}`),
      apiFetch<{ model_version: string | null; metrics: { mae: number; rmse: number; r2: number } | null }>("/forecast/training-status").catch(() => null),
    ])
      .then(([fc, recs, ts]) => {
        setFcPoints(fc.points);
        setFcWarnings(fc.warnings ?? []);
        setHistorical(recs);
        if (ts) setTrainMeta({ model_version: ts.model_version, mae: ts.metrics?.mae ?? null, rmse: ts.metrics?.rmse ?? null, r2: ts.metrics?.r2 ?? null });
      })
      .catch(err => setFcError(String(err).replace(/^(Type)?Error:\s*/, "")))
      .finally(() => setFcLoading(false));
  }, [e.id]);

  return (
    <div style={MO.overlay} onClick={onClose}>
      <div className="wco-modal" style={{ ...MO.modal, maxWidth: 680 }} onClick={ev => ev.stopPropagation()}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
              <TypeBadge type={e.type} />
              <StatusBadge active={e.is_active} />
            </div>
            <h2 style={{ fontSize: 18, fontWeight: 900, color: C.forest, margin: "0 0 2px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.name}</h2>
            <div style={{ fontSize: 12, color: C.inkSoft, display: "flex", gap: 12, flexWrap: "wrap" }}>
              <span style={{ fontFamily: "monospace", fontWeight: 700, color: C.emerald }}>{e.wco_code}</span>
              {e.barangay && <span>{e.barangay}</span>}
              <span style={{ color: C.inkSoft }}>{e.latitude.toFixed(4)}, {e.longitude.toFixed(4)}</span>
            </div>
          </div>
          <IconButton size="sm" icon={X} label="Close" onClick={onClose} />
        </div>

        {/* Action buttons */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, paddingBottom: 18, borderBottom: `1px solid ${C.line}`, marginBottom: 20 }}>
          <button onClick={() => onViewWCO(e)} style={{ ...ghostBtn, fontSize: 12, padding: "6px 14px", color: C.emerald, borderColor: P.grove[300] }}>
            WCO Records
          </button>
          <button onClick={() => onViewTests(e)} style={{ ...ghostBtn, fontSize: 12, padding: "6px 14px", color: P.sea[600], borderColor: P.sea[200] }}>
            Quality Tests
          </button>
          <div style={{ flex: 1 }} />
          <RoleGuard action="edit">
            <button onClick={() => onEdit(e)} style={{ ...ghostBtn, fontSize: 12, padding: "6px 14px" }}>Edit</button>
            {e.is_active ? (
              deactivConf ? (
                <>
                  <button onClick={() => { onToggleActive(e); setDeactivConf(false); onClose(); }} style={{ ...ghostBtn, fontSize: 12, padding: "6px 14px", color: C.danger, borderColor: P.clay[200] }}>Confirm deactivate</button>
                  <button onClick={() => setDeactivConf(false)} style={{ ...ghostBtn, fontSize: 12, padding: "6px 14px" }}>Cancel</button>
                </>
              ) : (
                <button onClick={() => setDeactivConf(true)} style={{ ...ghostBtn, fontSize: 12, padding: "6px 14px", color: C.danger, borderColor: P.clay[200] }}>Deactivate</button>
              )
            ) : (
              <button onClick={() => { onToggleActive(e); onClose(); }} style={{ ...ghostBtn, fontSize: 12, padding: "6px 14px", color: P.grove[800], borderColor: P.grove[300] }}>Reactivate</button>
            )}
          </RoleGuard>
          {/* "Delete" (DELETE /establishments/{id}) is a soft delete with the same effect as Deactivate above
              (is_active = false, records kept, training notified). Renamed to Deactivate (Update 5), it would
              duplicate that button for admins, so it is shown only to a role that can delete but not edit
              (none today). The endpoint stays in use for the batch "Deactivate selected" action. */}
          {!canEdit && (
            <RoleGuard action="delete">
              {deleteConf ? (
                <>
                  <button onClick={() => onDelete(e.id)} style={{ ...ghostBtn, fontSize: 12, padding: "6px 14px", color: C.danger, borderColor: P.clay[200] }}>Confirm deactivate</button>
                  <button onClick={() => setDeleteConf(false)} style={{ ...ghostBtn, fontSize: 12, padding: "6px 14px" }}>Cancel</button>
                </>
              ) : (
                <button onClick={() => setDeleteConf(true)} style={{ ...ghostBtn, fontSize: 12, padding: "6px 14px", color: C.danger, borderColor: P.clay[200] }}>Deactivate</button>
              )}
            </RoleGuard>
          )}
        </div>

        {/* 13-week LSTM forecast (inline), the model's full horizon */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: C.inkSoft, textTransform: "uppercase", letterSpacing: "0.06em" }}>
              13-week forecast
            </div>
            {trainMeta && (
              <div style={{ display: "flex", gap: 10, marginTop: 4, flexWrap: "wrap" }}>
                {trainMeta.model_version && (
                  <span style={{ fontSize: 12, color: C.inkSoft }}>v{trainMeta.model_version}</span>
                )}
                {trainMeta.mae != null && (
                  <span style={{ fontSize: 12, color: C.inkSoft }}>MAE {trainMeta.mae} L</span>
                )}
                {trainMeta.rmse != null && (
                  <span style={{ fontSize: 12, color: C.inkSoft }}>RMSE {trainMeta.rmse} L</span>
                )}
                {trainMeta.r2 != null && (
                  <span style={{ fontSize: 12, fontWeight: 700, color: trainMeta.r2 >= 0.8 ? C.emerald : trainMeta.r2 >= 0.6 ? C.amber : C.danger }}>
                    R² {trainMeta.r2.toFixed(3)}
                  </span>
                )}
              </div>
            )}
          </div>
          {fcPoints && fcPoints.length > 0 && (
            <button onClick={() => printForecastChart(e.name, e.wco_code)} style={{ ...ghostBtn, fontSize: 12, padding: "3px 10px", color: C.ink }}>
              Export PDF
            </button>
          )}
        </div>
        <div id="detail-forecast-chart">
          {fcLoading ? (
            <div role="status" aria-label="Loading forecast"><Skeleton height={160} radius={8} /></div>
          ) : fcError ? (
            <div style={{ padding: "10px 14px", background: C.dangerBg, border: `1px solid ${P.clay[200]}`, borderRadius: 10, fontSize: 13, color: C.danger }}>
              {fcError.includes("503") || fcError.includes("No trained") || fcError.includes("404")
                ? "No trained model yet — go to Admin → Forecasting and train the LSTM first."
                : fcError}
            </div>
          ) : fcPoints ? (
            <ForecastChart points={fcPoints} historical={historical} />
          ) : null}
          {!fcLoading && !fcError && fcWarnings.length > 0 && (
            <div style={{ marginTop: 10, padding: "8px 12px", background: C.amberBg, border: `1px solid ${P.amber[200]}`, borderRadius: 10, fontSize: 12, lineHeight: 1.5, color: C.amberInk }}>
              {fcWarnings.map(w => <div key={w}>{w}</div>)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────



// ── Styles ────────────────────────────────────────────────────────────────────

const TH: React.CSSProperties = {
  padding: "10px 16px", textAlign: "left", fontSize: 12,
  fontWeight: 700, color: C.inkSoft, letterSpacing: "0.05em",
  textTransform: "uppercase", borderBottom: "1px solid rgba(15,110,86,0.12)",
  whiteSpace: "nowrap",
};
const TD: React.CSSProperties = {
  padding: "10px 16px", borderBottom: `1px solid ${C.line}`,
  verticalAlign: "middle",
};
const MO: Record<string, React.CSSProperties> = {
  overlay: {
    position: "fixed", inset: 0, background: "rgba(32,42,37,0.38)", display: "flex",
    alignItems: "center", justifyContent: "center", zIndex: 9999,
    padding: 16,
  },
  modal: {
    ...popup, borderRadius: 10, padding: 24, fontFamily: "var(--atlas-font-sans), system-ui, sans-serif",
    width: "100%", maxWidth: 560, maxHeight: "90vh",
    overflowY: "auto",
  },
};

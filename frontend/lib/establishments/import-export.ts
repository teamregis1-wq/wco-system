/**
 * Import / export helpers shared by Establishments and Data Management.
 * Validation reuses lib/establishments/csv.ts (the same rules as the per-establishment importers).
 */
import { downloadCSV, downloadText, parseCSV, validateWcoRecords, type ParsedCSV, type RowError, type WcoImportRow } from "./csv";

/** Read a CSV or Excel (.xlsx / .xls, first sheet) file into the shared parsed form. */
export async function readTable(file: File): Promise<ParsedCSV> {
  if (/\.(xlsx|xls)$/i.test(file.name)) {
    const XLSX = await import("xlsx");
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    if (!sheet) return { headers: [], rows: [], lineNumbers: [] };
    // rawNumbers keeps Excel dates as serial numbers, which normalizeDate accepts
    // unambiguously (formatted text like 03/04/26 could be either order).
    return parseCSV(XLSX.utils.sheet_to_csv(sheet, { rawNumbers: true, blankrows: false }));
  }
  return parseCSV(await file.text());
}

export interface CodeRef { id: number; wco_code: string; is_active: boolean }

/**
 * WCO records for many establishments in one file: each row names its
 * establishment by `wco_code`. Rows are grouped per establishment and checked
 * with validateWcoRecords (Monday weeks, no future weeks, no duplicates in the
 * file, plausible litres). Inactive establishments are rejected here because
 * the API refuses the whole import if any row targets one.
 */
export function validateCityWco(parsed: ParsedCSV, ests: CodeRef[]): { valid: WcoImportRow[]; errors: RowError[]; establishments: number } {
  const byCode = new Map(ests.map(e => [e.wco_code.trim().toLowerCase(), e]));
  const groups = new Map<number, { rows: Record<string, string>[]; lines: number[] }>();
  const errors: RowError[] = [];
  parsed.rows.forEach((row, i) => {
    const line = parsed.lineNumbers[i];
    const code = (row.wco_code || row.code || row.establishment_code || "").trim();
    if (!code) { errors.push({ line, message: "wco_code is required" }); return; }
    const est = byCode.get(code.toLowerCase());
    if (!est) { errors.push({ line, message: `unknown wco_code "${code}"` }); return; }
    if (!est.is_active) { errors.push({ line, message: `${est.wco_code} is inactive; reactivate it before importing records` }); return; }
    const g = groups.get(est.id) ?? { rows: [], lines: [] };
    g.rows.push(row); g.lines.push(line);
    groups.set(est.id, g);
  });
  const valid: WcoImportRow[] = [];
  groups.forEach((g, id) => {
    const r = validateWcoRecords({ headers: parsed.headers, rows: g.rows, lineNumbers: g.lines }, id);
    valid.push(...r.valid);
    errors.push(...r.errors);
  });
  errors.sort((a, b) => a.line - b.line);
  return { valid, errors, establishments: groups.size };
}

/** Header-only template for the city-wide WCO import (no example values). */
export function downloadCityWcoTemplate() {
  downloadText("﻿wco_code,week_date,week_end_date,quantity_liters,notes,data_source\r\n", "wco_records_city_template.csv");
}

// ── Export ────────────────────────────────────────────────────────────────────

export interface ExportEstablishment {
  id: number; wco_code: string; name: string; type: string; latitude: number; longitude: number;
  address: string | null; barangay: string | null; is_active: boolean;
  business_hours?: string | null; seating_capacity?: number | null; contact_info?: string | null;
}

/** One flat row per establishment (columns compatible with the establishment import). */
export function establishmentRow(e: ExportEstablishment, meanPerWeek?: number | null, lastRecord?: string | null) {
  return {
    wco_code: e.wco_code, name: e.name, type: e.type, latitude: e.latitude, longitude: e.longitude,
    address: e.address ?? "", barangay: e.barangay ?? "", business_hours: e.business_hours ?? "",
    seating_capacity: e.seating_capacity ?? "", contact_info: e.contact_info ?? "",
    status: e.is_active ? "active" : "inactive", last_collection: lastRecord ?? "",
    mean_liters_per_week: meanPerWeek ?? "",
  };
}

export async function downloadRows(rows: Record<string, unknown>[], format: "csv" | "xlsx", base: string, sheet = "Data") {
  if (!rows.length) return;
  if (format === "csv") { downloadCSV(rows, `${base}.csv`); return; }
  const XLSX = await import("xlsx");
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), sheet.slice(0, 31));
  XLSX.writeFile(book, `${base}.xlsx`);
}

export function downloadGeoJSON(items: { latitude: number; longitude: number; props: Record<string, unknown> }[], base: string) {
  const fc = { type: "FeatureCollection", features: items.map(i => ({
    type: "Feature", geometry: { type: "Point", coordinates: [i.longitude, i.latitude] }, properties: i.props })) };
  downloadText(JSON.stringify(fc, null, 2), `${base}.geojson`, "application/geo+json");
}

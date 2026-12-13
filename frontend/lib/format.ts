/**
 * One number formatter per quantity, used everywhere (Design Update 6). Missing values → "—".
 *   L/week     1 decimal, thousands separators      131.3 · 1,204.5
 *   L total    0 decimals, thousands separators     90,868   (totals, sums)
 *   km         2 decimals                           3.27
 *   min        integer; "<1" under one minute       12 · <1
 *   efficiency 1 decimal (L/week per km)            40.2
 *   score      2 decimals                           0.87
 *   percent    1 decimal                            36.4
 */
type N = number | null | undefined;
const ok = (v: N): v is number => typeof v === "number" && Number.isFinite(v);
const nf = (d: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const F0 = nf(0), F1 = nf(1), F2 = nf(2);

export const fmtLWeek = (v: N) => (ok(v) ? F1.format(v) : "—");
export const fmtLTotal = (v: N) => (ok(v) ? F0.format(v) : "—");
export const fmtKm = (v: N) => (ok(v) ? F2.format(v) : "—");
export const fmtMin = (v: N) => (ok(v) ? (v < 1 ? "<1" : F0.format(Math.round(v))) : "—");
export const fmtEff = (v: N) => (ok(v) ? F1.format(v) : "—");
export const fmtScore = (v: N) => (ok(v) ? F2.format(v) : "—");
export const fmtPct = (v: N) => (ok(v) ? F1.format(v) : "—");
/** Signed percentage change, e.g. "▲ 3.4%" / "▼ 9.7%". */
export const fmtDelta = (v: N) => (ok(v) ? `${v >= 0 ? "▲" : "▼"} ${F1.format(Math.abs(v))}%` : "—");
/** Integer counts. */
export const fmtCount = (v: N) => (ok(v) ? F0.format(v) : "—");

/** Duration for prose (not table cells): "12 min", "1 h 5 min", "<1 min". */
export function fmtDuration(min: N): string {
  if (!ok(min)) return "—";
  if (min < 1) return "<1 min";
  if (min < 60) return `${Math.round(min)} min`;
  return `${Math.floor(min / 60)} h ${Math.round(min % 60)} min`;
}

/**
 * Dates: one display style on every screen (ISO stays in CSV/JSON exports only).
 *   fmtDate      Mar 4, 2026           a day (records, samples, cut-offs, "as of")
 *   fmtDay       Mar 4                 chart axes and tight labels where the year is plain from context
 *   fmtTime      2:05 PM               a time today
 *   fmtDateTime  Mar 4, 2026, 2:05 PM  an event (jobs, audit entries, training runs)
 * A date-only string ("2026-03-04") is read as local midnight, so it never shifts a day.
 */
type D = string | number | Date | null | undefined;
const toDate = (v: Exclude<D, null | undefined>) =>
  v instanceof Date ? v : new Date(typeof v === "string" && v.length <= 10 ? `${v}T00:00:00` : v);
const df = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-PH", o);
const DATE = df({ year: "numeric", month: "short", day: "numeric" });
const DAY = df({ month: "short", day: "numeric" });
const TIME = df({ hour: "numeric", minute: "2-digit" });
const dateWith = (f: Intl.DateTimeFormat) => (v: D): string => {
  if (v == null || v === "") return "—";
  const d = toDate(v);
  return Number.isNaN(d.getTime()) ? String(v) : f.format(d);
};
export const fmtDate = dateWith(DATE);
export const fmtDay = dateWith(DAY);
export const fmtTime = dateWith(TIME);
export const fmtDateTime = (v: D): string => (v == null || v === "" ? "—" : `${fmtDate(v)}, ${fmtTime(v)}`);

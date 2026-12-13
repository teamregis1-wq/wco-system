"use client";

/**
 * Compact visuals that replace words where a number has context (Design Update 2).
 * All are drawn from real data passed in by the caller; none is decorative.
 * Every visual has an aria-label and a tooltip with the exact value and its
 * provenance (MODELED / FORECAST / ROAD / STRAIGHT), and is keyboard-focusable.
 *
 *   WcoBar           4 px bar: value relative to the city maximum, tinted by potential
 *   PotentialMeter   3 segments Low / Medium / High (the word is in the tooltip)
 *   Sparkline        recorded weeks (solid) + forecast (dashed), 60×20
 *   PercentileMarker dot on a thin 0–100 track
 *   ClassMark        class colour dot + class icon (full name in the tooltip)
 *   StackedBar       100% bar for a mix (e.g. classes), with a direct legend
 *   MiniHistogram    distribution of values in equal-width bins
 *   StopTimeline     start → numbered stops → end, leg distances in mono
 */
import type { ReactNode } from "react";
import { Tooltip } from "@/components/ui/Tooltip";
import { iconFor } from "@/lib/establishments/class-meta";
import { chart as C, classColor, classLabel, color, hotspotPalette } from "@/lib/ui/tokens";

export type Provenance = "modeled" | "forecast" | "road" | "straight";
const PROV_WORD: Record<Provenance, string> = { modeled: "MODELED", forecast: "FORECAST", road: "ROAD", straight: "STRAIGHT" };

export type Potential = "high" | "medium" | "low";

/**
 * Collection potential from the Gi* category of /gis/hotspots (the same rule as the
 * "Hot spots" filter): hot spot p < 0.01 → High, hot spot p < 0.05 → Medium,
 * not significant or cold spot → Low. Null when there are no records.
 */
export function potentialFromGi(category: string | null | undefined): Potential | null {
  if (!category) return null;
  return category === "high" ? "high" : category === "medium" ? "medium" : "low";
}
export const POTENTIAL_LABEL: Record<Potential, string> = { high: "High potential", medium: "Medium potential", low: "Low potential" };
export const POTENTIAL_RULE: Record<Potential, string> = {
  high: "Gi* hot spot, p < 0.01 (unadjusted)", medium: "Gi* hot spot, p < 0.05 (unadjusted)", low: "Not a hot spot at p < 0.05",
};
/** Bar tint per potential: emerald / fresh green / grey. */
export const POTENTIAL_TINT: Record<Potential, string> = { high: color.emerald, medium: color.fresh, low: hotspotPalette.ns.color };

const nf = (v: number, d = 1) => v.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });

function Tip({ head, lines, prov }: { head: ReactNode; lines?: ReactNode[]; prov?: Provenance }) {
  return (
    <span style={{ display: "grid", gap: 2, fontSize: "var(--atlas-chart-tip)" }}>
      <strong>{head}</strong>
      {lines?.map((l, i) => <span key={i}>{l}</span>)}
      {prov && <span style={{ letterSpacing: "0.08em", fontWeight: 600, opacity: 0.85 }}>{PROV_WORD[prov]}</span>}
    </span>
  );
}

// ── WCO bar ──────────────────────────────────────────────────────────────────
export function WcoBar({ value, max, potential, unit, provenance = "modeled", width = "100%" }: {
  value: number; max: number; potential: Potential | null; unit: string; provenance?: Provenance; width?: number | string;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const tint = potential ? POTENTIAL_TINT[potential] : POTENTIAL_TINT.low;
  const label = `${nf(value)} ${unit}, ${nf(pct, 0)}% of the city maximum ${nf(max)} ${unit}`
    + (potential ? `; ${POTENTIAL_LABEL[potential]}` : "");
  return (
    <Tooltip content={<Tip head={`${nf(value)} ${unit}`} prov={provenance}
      lines={[`${nf(pct, 0)}% of the city max (${nf(max)} ${unit})`, ...(potential ? [`${POTENTIAL_LABEL[potential]} · ${POTENTIAL_RULE[potential]}`] : [])]} />}>
      <span className="mv-bar" role="img" aria-label={label} tabIndex={0} style={{ width }}>
        <span style={{ width: `${pct}%`, background: tint }} />
      </span>
    </Tooltip>
  );
}

// ── Potential meter ──────────────────────────────────────────────────────────
export function PotentialMeter({ potential, detail }: { potential: Potential | null; detail?: string }) {
  const n = potential === "high" ? 3 : potential === "medium" ? 2 : potential === "low" ? 1 : 0;
  const tint = potential ? POTENTIAL_TINT[potential] : undefined;
  const word = potential ? POTENTIAL_LABEL[potential] : "No records";
  return (
    <Tooltip content={<Tip head={word} lines={[potential ? POTENTIAL_RULE[potential] : "No weekly records", ...(detail ? [detail] : [])]} />}>
      <span className="mv mv-meter" role="img" aria-label={word} tabIndex={0}>
        {[1, 2, 3].map(i => <span key={i} style={i <= n ? { background: tint } : undefined} />)}
      </span>
    </Tooltip>
  );
}

// ── Sparkline ────────────────────────────────────────────────────────────────
export function Sparkline({ history, forecast = [], unit, width = 60, height = 20 }: {
  history: number[]; forecast?: number[]; unit: string; width?: number; height?: number;
}) {
  if (history.length < 2) return null;                  // only shown when the data exists
  const all = [...history, ...forecast];
  const lo = Math.min(...all), hi = Math.max(...all);
  const n = all.length;
  const x = (i: number) => (n === 1 ? width / 2 : (i / (n - 1)) * (width - 2) + 1);
  const y = (v: number) => (hi === lo ? height / 2 : height - 2 - ((v - lo) / (hi - lo)) * (height - 4));
  const path = (vals: number[], from: number) => vals.map((v, i) => `${i ? "L" : "M"}${x(from + i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const last = history[history.length - 1];
  const fSum = forecast.reduce((s, v) => s + v, 0);
  const label = `Last ${history.length} recorded weeks, latest ${nf(last)} ${unit}`
    + (forecast.length ? `; forecast ${forecast.length} weeks, next ${nf(forecast[0])} ${unit}` : "");
  return (
    <Tooltip content={<Tip head={`Latest ${nf(last)} ${unit}`}
      lines={[`${history.length} recorded weeks · range ${nf(Math.min(...history))}–${nf(Math.max(...history))}`,
              ...(forecast.length ? [`Next ${forecast.length} wk: ${nf(fSum, 0)} ${unit.replace(/\/.*/, "")} (dashed)`] : [])]}
      prov={forecast.length ? "forecast" : "modeled"} />}>
      <svg className="mv" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} tabIndex={0}>
        <path d={path(history, 0)} fill="none" stroke={C.recorded} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
        {forecast.length > 0 && (
          <path d={path([last, ...forecast], history.length - 1)} fill="none" stroke={C.forecast} strokeWidth={1.6} strokeDasharray="2.5 2" />
        )}
        <circle cx={x(history.length - 1)} cy={y(last)} r={2} fill={C.recorded} />
      </svg>
    </Tooltip>
  );
}

// ── Percentile marker ────────────────────────────────────────────────────────
export function PercentileMarker({ pct, rank, of }: { pct: number; rank?: number; of?: number }) {
  const p = Math.max(0, Math.min(100, pct));
  const label = `City percentile ${nf(p, 0)}` + (rank && of ? `, rank ${rank} of ${of}` : "");
  return (
    <Tooltip content={<Tip head={`P${nf(p, 0)}`} lines={[rank && of ? `Rank ${rank} of ${of} by mean weekly WCO` : "Share of establishments at or below"]} prov="modeled" />}>
      <span className="mv mv-pct" role="img" aria-label={label} tabIndex={0}>
        <span style={{ left: `${p}%` }} />
      </span>
    </Tooltip>
  );
}

// ── Class mark ───────────────────────────────────────────────────────────────
export function ClassMark({ type, size = 14 }: { type: string; size?: number }) {
  const Icon = iconFor(type);
  const name = classLabel[type] ?? type;
  return (
    <Tooltip content={name}>
      <span className="mv mv-class" role="img" aria-label={name} tabIndex={0}>
        <span className="mv-class__dot" style={{ background: classColor[type] ?? color.muted }} />
        {/* The dot carries the type colour; the icon stays ink (orange on white is under 3:1). */}
        <Icon size={size} strokeWidth={1.75} style={{ color: color.inkSoft }} aria-hidden />
      </span>
    </Tooltip>
  );
}

// ── Stacked 100% bar ─────────────────────────────────────────────────────────
export interface Part { key: string; label: string; value: number; color: string }
export function StackedBar({ parts, unit, provenance, legend = true, label: title, insideControl }: {
  parts: Part[]; unit: string; provenance?: Provenance; legend?: boolean; label: string;
  /** Inside a button or link: no own focus/tooltip (the control's label and title carry the values). */
  insideControl?: boolean;
}) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (total <= 0) return null;
  const share = (v: number) => (v / total) * 100;
  const aria = `${title}: ` + parts.map(p => `${p.label} ${nf(share(p.value), 0)}%`).join(", ");
  if (insideControl) {
    return (
      <span className="mv-stack" aria-hidden>
        {parts.map(p => <span key={p.key} style={{ width: `${share(p.value)}%`, background: p.color }} />)}
      </span>
    );
  }
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <Tooltip content={<Tip head={title} prov={provenance}
        lines={parts.map(p => `${p.label}: ${nf(p.value, unit === "sites" ? 0 : 1)} ${unit} (${nf(share(p.value), 0)}%)`)} />}>
        <span className="mv-stack" role="img" aria-label={aria} tabIndex={0}>
          {parts.map(p => <span key={p.key} style={{ width: `${share(p.value)}%`, background: p.color }} />)}
        </span>
      </Tooltip>
      {legend && (
        <div className="mv-legend" aria-hidden>
          {parts.map(p => (
            <span key={p.key}>
              <span className="mv-class__dot" style={{ background: p.color }} />{p.label}
              <span className="t-mono-sm" style={{ color: color.ink }}>{nf(share(p.value), 0)}%</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Mini histogram ───────────────────────────────────────────────────────────
export function MiniHistogram({ values, bins = 8, unit, width = "100%", height = 32, label: title, marker }: {
  values: number[]; bins?: number; unit: string;
  /** CSS width; the bars scale to it (default: the full box). */
  width?: number | string; height?: number; label: string;
  /** Optional value to mark (e.g. the selected establishment). */
  marker?: number;
}) {
  if (values.length < 2) return null;
  const lo = Math.min(...values), hi = Math.max(...values);
  const w = (hi - lo) / bins || 1;
  const counts = Array.from({ length: bins }, () => 0);
  values.forEach(v => { counts[Math.min(bins - 1, Math.floor((v - lo) / w))] += 1; });
  const cmax = Math.max(...counts);
  const VB = 100;                                         // viewBox width; bars stretch to the CSS width
  const bw = VB / bins;
  const aria = `${title}: ${values.length} values from ${nf(lo)} to ${nf(hi)} ${unit}, tallest bin ${cmax}`;
  return (
    <Tooltip block={width === "100%"} content={<Tip head={title} prov="modeled"
      lines={counts.map((c, i) => `${nf(lo + i * w, 0)}–${nf(lo + (i + 1) * w, 0)} ${unit}: ${c}`)} />}>
      <span role="img" aria-label={aria} tabIndex={0} style={{ display: "grid", gap: 2, width }}>
        <svg width="100%" height={height} viewBox={`0 0 ${VB} ${height}`} preserveAspectRatio="none" aria-hidden>
          {counts.map((c, i) => {
            const h = cmax ? (c / cmax) * (height - 2) : 0;
            return <rect key={i} x={i * bw + 0.6} y={height - h} width={bw - 1.2} height={h} fill={color.fresh} opacity={0.85} />;
          })}
          <line x1={0} x2={VB} y1={height - 0.5} y2={height - 0.5} stroke="rgba(32,42,37,0.15)" vectorEffect="non-scaling-stroke" />
          {marker != null && (
            <line x1={((marker - lo) / (hi - lo || 1)) * VB} x2={((marker - lo) / (hi - lo || 1)) * VB} y1={0} y2={height}
              stroke={color.ink} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          )}
        </svg>
        <span aria-hidden style={{ display: "flex", justifyContent: "space-between", font: "500 11px/1 var(--atlas-font-mono), monospace", color: color.inkSoft }}>
          <span>{nf(lo, 0)}</span><span>{nf(hi, 0)} {unit}</span>
        </span>
      </span>
    </Tooltip>
  );
}
// ── Stop timeline ────────────────────────────────────────────────────────────
export function StopTimeline({ stops, legsKm, provenance, startLabel = "Start", endLabel }: {
  /** Visiting order (names for the tooltip and the aria-label). */
  stops: string[];
  /** Distance of each leg in km: start→1, 1→2, … (one more when an end node exists). */
  legsKm: number[];
  provenance: Provenance;
  startLabel?: string;
  endLabel?: string;
}) {
  const nodes = [startLabel, ...stops, ...(endLabel ? [endLabel] : [])];
  const n = nodes.length;
  if (n < 2) return null;
  const at = (i: number) => `calc(7px + (100% - 14px) * ${i / (n - 1)})`;
  const mid = (i: number) => `calc(7px + (100% - 14px) * ${(i + 0.5) / (n - 1)})`;
  const total = legsKm.reduce((s, k) => s + k, 0);
  const aria = `${startLabel}, ${stops.length} stops${endLabel ? `, ${endLabel}` : ""}; legs `
    + legsKm.map(k => `${nf(k, 2)} km`).join(", ");
  const name = (i: number) => (i === 0 ? startLabel : endLabel && i === n - 1 ? endLabel : `${i}`);
  return (
    <Tooltip block content={<Tip head={`${stops.length} stops · ${nf(total, 2)} km${endLabel ? "" : " to the last stop"}`} prov={provenance}
      lines={legsKm.slice(0, n - 1).map((k, i) => `${name(i)} → ${name(i + 1)}: ${nf(k, 2)} km${i < stops.length ? ` · ${stops[i]}` : ""}`)} />}>
      <span className="mv-tl" role="img" aria-label={aria} tabIndex={0}>
        <span className="mv-tl__line" data-kind={provenance} />
        {nodes.map((_, i) => {
          const end = i === 0 || (!!endLabel && i === n - 1);
          return <span key={i} className={end ? "mv-tl__end" : "mv-tl__stop"} style={{ left: at(i) }}>{end ? "" : i}</span>;
        })}
        {legsKm.slice(0, n - 1).map((k, i) => (
          <span key={`l${i}`} className="mv-tl__leg" style={{ left: mid(i) }}>{nf(k, 2)}</span>
        ))}
      </span>
    </Tooltip>
  );
}
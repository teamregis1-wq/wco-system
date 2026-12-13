"use client";

/**
 * History (solid deep green over a soft green area) + LSTM forecast (dashed amber over a soft
 * amber band) on one litre axis, with a "Forecast begins" marker at the forecast origin. The
 * forecast line is anchored to the last observed week so the two read as one series.
 * Crosshair tooltip; values are also available as a table (caller renders).
 */
import {
  Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { chart as C, color } from "@/lib/ui/tokens";
import { useChartMotion } from "@/lib/ui/chart-motion";
import { G, chartDefs } from "@/components/ui/chartDefs";

export interface SeriesPoint { week: string; value: number }

const fmtWeek = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-PH", { month: "short", day: "numeric" });

export default function ForecastSeries({ history, forecast, origin, height = 240, unit = "L" }: {
  history: SeriesPoint[];
  forecast: SeriesPoint[];
  /** Last observed week the forecast starts from (draws the marker). */
  origin?: string | null;
  height?: number;
  unit?: string;
}) {
  const chartMotion = useChartMotion();
  const hist = new Map(history.map(p => [p.week, p.value]));
  const fc = new Map(forecast.map(p => [p.week, p.value]));
  const last = history[history.length - 1];
  if (last && forecast.length) fc.set(last.week, last.value);          // bridge
  const data = Array.from(new Set([...hist.keys(), ...fc.keys()])).sort().map(week => ({
    week, history: hist.get(week) ?? null, forecast: fc.get(week) ?? null,
    bridge: week === last?.week,
  }));
  const marker = origin ?? last?.week;

  return (
    <div>
      <div style={{ display: "flex", gap: 14, fontSize: 11, color: color.inkSoft, marginBottom: 6 }} aria-hidden>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <svg width="20" height="4"><line x1="0" y1="2" x2="20" y2="2" stroke={C.recorded} strokeWidth="2.5" strokeLinecap="round" /></svg>Recorded
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <svg width="20" height="4"><line x1="0" y1="2" x2="20" y2="2" stroke={C.forecast} strokeWidth="2.5" strokeDasharray="5 3" /></svg>LSTM forecast
        </span>
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={data} margin={{ top: 16, right: 12, left: 0, bottom: 0 }}>
          {chartDefs()}
          <CartesianGrid stroke={C.grid} strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="week" tickFormatter={fmtWeek} interval="preserveStartEnd" minTickGap={28}
            tick={{ fontSize: 11, fill: C.axis }} stroke={C.grid} tickLine={false} />
          <YAxis tick={{ fontSize: 11, fill: C.axis }} width={66} stroke={C.grid} tickLine={false} axisLine={false}
            tickFormatter={v => `${Number(v).toLocaleString("en-PH")} ${unit}`} />
          <Tooltip cursor={{ stroke: C.baseline, strokeWidth: 1 }}
            content={({ active, payload }) => {
              const row = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined;
              if (!row) return null;
              const n = (v: number) => `${v.toLocaleString("en-PH", { maximumFractionDigits: 1 })} ${unit}`;
              return (
                <div style={{ background: "#fff", border: `1px solid ${C.tooltipBorder}`, borderRadius: 8, padding: "6px 10px",
                              fontSize: 12, fontVariantNumeric: "tabular-nums", boxShadow: "0 8px 24px -10px rgba(18,61,50,0.3)" }}>
                  <div style={{ color: color.inkSoft, marginBottom: 2 }}>Week of {fmtWeek(row.week)}</div>
                  {row.history != null && <div>Recorded <strong style={{ color: C.recorded }}>{n(row.history)}</strong></div>}
                  {row.forecast != null && !row.bridge && <div>Forecast <strong style={{ color: color.amberInk }}>{n(row.forecast)}</strong></div>}
                </div>
              );
            }} />
          {marker && (
            <ReferenceLine x={marker} stroke={C.baseline} strokeDasharray="2 3"
              label={{ value: "Forecast begins", position: "insideTopLeft", fontSize: 11, fill: color.amberInk, dy: -14 }} />
          )}
          <Area type="monotone" dataKey="history" stroke={C.recorded} strokeWidth={2.2} fill={G.groveArea} dot={false}
            activeDot={{ r: 4, fill: C.recorded, stroke: "#fff", strokeWidth: 2 }} connectNulls={false} {...chartMotion} />
          <Area type="monotone" dataKey="forecast" stroke="none" fill={G.amberArea} dot={false} activeDot={false}
            connectNulls={false} {...chartMotion} legendType="none" tooltipType="none" />
          <Line type="monotone" dataKey="forecast" stroke={C.forecast} strokeWidth={2.5} strokeDasharray="6 4" dot={false}
            activeDot={{ r: 4, fill: C.forecast, stroke: "#fff", strokeWidth: 2 }} connectNulls={false} {...chartMotion} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

"use client";

import {
  LineChart, Line, XAxis, YAxis,
  CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine,
} from "recharts";
import type { ForecastPoint } from "@/lib/api";
import { chart as C, color } from "@/lib/ui/tokens";
import { useChartMotion } from "@/lib/ui/chart-motion";

interface HistoricalRecord {
  week_date: string;
  quantity_liters: number;
}

function fmtWeek(iso: string) {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-PH", { month: "short", day: "numeric" });
}

export default function ForecastChart({
  points,
  historical = [],
}: {
  points: ForecastPoint[];
  historical?: HistoricalRecord[];
}) {
  const chartMotion = useChartMotion();
  // Last 12 actual records sorted ascending
  const actual = [...historical]
    .sort((a, b) => a.week_date.localeCompare(b.week_date))
    .slice(-12);

  const actualMap   = new Map(actual.map(r => [r.week_date, r.quantity_liters]));
  const forecastMap = new Map(points.map(p => [p.week_date, p.predicted_liters]));

  // Bridge: last actual point anchors the start of the forecast line
  const lastActual = actual[actual.length - 1];
  if (lastActual) forecastMap.set(lastActual.week_date, lastActual.quantity_liters);

  const weekSet = new Set([...actualMap.keys(), ...forecastMap.keys()]);
  const data = [...weekSet].sort().map(week => ({
    week,
    actual:    actualMap.get(week)   ?? null,
    predicted: forecastMap.get(week) ?? null,
  }));

  const hasActual  = actual.length > 0;
  const bridgeWeek = lastActual?.week_date;

  // Direct series labels at each series' last point (no legend box).
  const lastActualIdx = data.reduce((k, d, i) => (d.actual != null ? i : k), -1);
  const lastPredIdx = data.reduce((k, d, i) => (d.predicted != null ? i : k), -1);
  // Recorded = deep green, forecast = amber (the same meaning on every chart); end labels use the readable ink tones.
  const INK = C.recorded, SOFT = C.axis, FORECAST = C.forecast;
  const endLabel = (idx: number, text: string, fill: string) =>
    function EndLabel(p: { index?: number; x?: number; y?: number }) {
      if (p.index !== idx || p.x == null || p.y == null) return <g />;
      return <text x={p.x - 4} y={p.y - 8} textAnchor="end" fontSize={11} fontWeight={600} fill={fill}>{text}</text>;
    };

  return (
    <div style={{ fontFamily: "var(--atlas-font-sans), system-ui, sans-serif" }}
      role="img" aria-label={`Weekly WCO: ${actual.length} recorded weeks (solid) and ${points.length} forecast weeks (dashed)`}>
      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={data} margin={{ top: 18, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={C.grid} strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="week" tick={{ fontSize: 11, fill: SOFT }} tickFormatter={fmtWeek} interval="preserveStartEnd"
            tickLine={false} axisLine={{ stroke: C.grid }} />
          <YAxis tick={{ fontSize: 11, fill: SOFT }} tickFormatter={v => `${v}L`} width={38} axisLine={false} tickLine={false} />
          <Tooltip
            formatter={(v: unknown, name: string) => [`${Number(v).toFixed(1)} L`, name === "actual" ? "Recorded (MODELED)" : "Forecast (FORECAST)"]}
            labelFormatter={fmtWeek}
            contentStyle={{ fontSize: 12, borderRadius: 8, border: `1px solid ${C.tooltipBorder}`, boxShadow: "0 8px 24px -10px rgba(18,61,50,0.3)" }}
          />
          {hasActual && (
            <Line type="monotone" dataKey="actual" name="actual" stroke={INK} strokeWidth={2.2}
              dot={false} activeDot={{ r: 4, fill: INK, stroke: "#fff", strokeWidth: 2 }} connectNulls={false} {...chartMotion}
              label={endLabel(lastActualIdx, "Recorded", INK)} />
          )}
          <Line type="monotone" dataKey="predicted" name="predicted" stroke={FORECAST} strokeWidth={2.5}
            strokeDasharray={hasActual ? "6 3" : undefined} dot={false} activeDot={{ r: 4, fill: FORECAST, stroke: "#fff", strokeWidth: 2 }} connectNulls={false} {...chartMotion}
            label={endLabel(lastPredIdx, "Forecast", color.amberInk)} />
          {bridgeWeek && (
            <ReferenceLine x={bridgeWeek} stroke={SOFT} strokeDasharray="2 3"
              label={{ value: "Forecast", fontSize: 11, fill: color.amberInk, position: "insideTopLeft", dy: -14 }} />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

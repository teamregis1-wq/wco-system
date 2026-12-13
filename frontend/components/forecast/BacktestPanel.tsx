"use client";

/**
 * "Backtest (training evaluation), forecast weeks 1–13" for the active LSTM model.
 *
 * Source: the active model's stored evaluation (/forecast/training-status → metrics.multi_step),
 * produced at training time by the rolling-origin backtest (backend services/training.py
 * _rolling_origin_backtest). Nothing is recomputed from data and the model is not touched.
 *
 *   per_horizon[h] = { h, mae, rmse, … } for forecast step h, on the SAME set of backtest
 *   forecasts for every h (each forecast covers every step), so the steps can be pooled:
 *     MAE₁₃  = mean of the per-week MAE, weeks 1–13
 *     RMSE₁₃ = √(mean of the per-week RMSE²), weeks 1–13
 *   Weeks 1–13 are shown (the model's forecast horizon); the pooled values equal the stored multi_step.model. R² is not stored per step, so it
 *   is not shown here. See docs/forecasting.md.
 */
import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { chart as C, chartText, palette } from "@/lib/ui/tokens";
import { GroupBox } from "@/components/ui/GroupBox";
import { InfoTip } from "@/components/ui/InfoTip";
import { StatTile } from "@/components/ui/GroupBox";
import { SHOWN_WEEKS, deriveBacktest, type MultiStep } from "@/lib/forecast/backtest";

export type { MultiStep, PerHorizon } from "@/lib/forecast/backtest";

const f2 = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function BacktestPanel({ multi }: { multi: MultiStep | null | undefined }) {
  const { steps, summary } = useMemo(() => deriveBacktest(multi), [multi]);
  if (!steps.length) {
    return <GroupBox level={3} label={`Backtest (training evaluation), forecast weeks 1–${SHOWN_WEEKS}`} variant="flat">
      <span className="t-meta">No per-week backtest is stored for this model.</span>
    </GroupBox>;
  }
  const hasNaive = steps.every(p => p.naive_mae != null);
  const data = steps.map(p => ({ week: `W${p.h}`, MAE: p.mae, RMSE: p.rmse, ...(hasNaive ? { "Naive MAE": p.naive_mae } : null) }));
  return (
    <GroupBox level={3} variant="flat" label={<>Backtest (training evaluation), forecast weeks 1–{SHOWN_WEEKS}
      <InfoTip label={`How the backtest and the ${SHOWN_WEEKS}-week summary are computed`}>
        Rolling-origin backtest stored when the model was trained: from each origin the model forecast the following weeks
        recursively, and every target week was held out of training. Each forecast covers all steps, so every week below is
        measured on the same {summary ? summary.n.toLocaleString("en-US") : ""} forecasts. The {SHOWN_WEEKS}-week summary pools the per-week values:
        MAE = mean of the weekly MAE; RMSE = √(mean of the weekly RMSE²). The naive baseline repeats the last recorded week.
        R² is not stored per week, so it is not shown.
        Litres per establishment-week. Details: docs/forecasting.md.
      </InfoTip></>}>
      <div style={{ display: "grid", gap: 12 }}>
        {summary ? (
          <div className="stat-grid">
            <StatTile variant="flat" label={`MAE, weeks 1–${SHOWN_WEEKS}`} value={f2(summary.mae)} unit="L/week"
              context={summary.naive != null ? `naive (last week) ${f2(summary.naive)} L/week` : "mean of the weekly MAE"} />
            <StatTile variant="flat" label={`RMSE, weeks 1–${SHOWN_WEEKS}`} value={f2(summary.rmse)} unit="L/week" context="√ mean of the weekly RMSE²" />
          </div>
        ) : <span className="t-meta">Per-week errors only: the stored evaluation does not confirm equal samples per week, so no summary is pooled.</span>}
        <div style={{ width: "100%", height: 200 }} role="img" aria-label={`Backtest error by forecast week, weeks 1 to ${SHOWN_WEEKS}: ${data.map(d => `${d.week} MAE ${d.MAE?.toFixed(2)}, RMSE ${d.RMSE?.toFixed(2)}`).join("; ")}`}>
          <ResponsiveContainer>
            <BarChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barGap={1}>
              <CartesianGrid stroke={C.grid} strokeDasharray="3 4" vertical={false} />
              <XAxis dataKey="week" tick={{ fontSize: chartText.axis, fill: C.axis }} tickLine={false} axisLine={false} />
              <YAxis tick={{ fontSize: chartText.axis, fill: C.axis }} tickLine={false} axisLine={false} width={32} />
              <Tooltip formatter={(v: number, n: string) => [`${v.toFixed(2)} L/week`, n]} labelFormatter={l => `Forecast week ${String(l).slice(1)}`}
                contentStyle={{ fontSize: chartText.tooltip, borderRadius: 8 }} />
              <Legend wrapperStyle={{ fontSize: chartText.axis }} iconSize={10} />
              <Bar dataKey="MAE" fill={palette.grove[600]} radius={[2, 2, 0, 0]} maxBarSize={14} />
              <Bar dataKey="RMSE" fill={palette.grove[300]} radius={[2, 2, 0, 0]} maxBarSize={14} />
              {hasNaive && <Bar dataKey="Naive MAE" fill={palette.amber[300]} radius={[2, 2, 0, 0]} maxBarSize={14} />}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </GroupBox>
  );
}

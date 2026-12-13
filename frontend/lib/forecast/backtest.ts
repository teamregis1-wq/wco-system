/**
 * The 13-week backtest summary (the model's full horizon), derived from the per-step values stored with the active model
 * (metrics.multi_step.per_horizon). Pure; tested in lib/__tests__/backtest.test.ts. See docs/forecasting.md.
 *
 *   MAE₁₃  = mean of the per-week MAE, weeks 1–13
 *   RMSE₁₃ = √(mean of the per-week RMSE²), weeks 1–13
 * (equal to the stored multi_step.model, which pools the same forecasts). Only pooled when all 13 steps are present and the forecast count is stored: every backtest
 * forecast covers every step, so each step is measured on the same `forecasts` samples.
 */
export const SHOWN_WEEKS = 13;

export interface PerHorizon { h: number; mae: number | null; rmse: number | null; naive_mae?: number | null }
export interface MultiStep { origins?: number; forecasts?: number; per_horizon?: PerHorizon[] }

export function deriveBacktest(ms: MultiStep | null | undefined) {
  const steps = (ms?.per_horizon ?? []).filter(p => p.h >= 1 && p.h <= SHOWN_WEEKS).sort((a, b) => a.h - b.h);
  const complete = steps.length === SHOWN_WEEKS && steps.every((p, i) => p.h === i + 1 && p.mae != null && p.rmse != null);
  const equalCounts = complete && (ms?.forecasts ?? 0) > 0;
  if (!equalCounts) return { steps, summary: null };
  const mae = steps.reduce((s, p) => s + p.mae!, 0) / SHOWN_WEEKS;
  const rmse = Math.sqrt(steps.reduce((s, p) => s + p.rmse! * p.rmse!, 0) / SHOWN_WEEKS);
  const naive = steps.every(p => p.naive_mae != null) ? steps.reduce((s, p) => s + p.naive_mae!, 0) / SHOWN_WEEKS : null;
  return { steps, summary: { mae, rmse, naive, n: ms!.forecasts!, origins: ms!.origins ?? null } };
}

# Forecasting: 12-week horizon and the per-week backtest

This note describes how the web app presents the LSTM forecast and its evaluation.
It changes nothing in the model: no retraining, and no change to the weights, the
scaler or the forecasting logic. For training details see `ML_TRAINING_AND_EVALUATION.md`.

## Forecast horizon: 12 weeks

- The model is trained with `FORECAST_HORIZON = 13` (`backend/app/services/training.py`)
  and forecasts **recursively**: step *k* is predicted from the previous 12 weeks, where
  weeks after the forecast origin are the model's own earlier predictions
  (`recursive_forecast`).
- The forecast endpoints take a `horizon_weeks` parameter (1–52):
  `GET /forecast/{establishment_id}?horizon_weeks=h` and `GET /forecast/aggregate?horizon_weeks=h`.
- Because the forecast is recursive, asking for `horizon_weeks=12` returns **exactly the
  first 12 steps** of the 13-step forecast. The app always asks for at most 12 weeks and
  never displays more ("12-week forecast"): Forecasting (period selector: next week,
  weeks 1–2 … weeks 1–12), Overview, Analytics and the establishment detail view.
- Route planning uses the existing "forecast next week" basis only (unchanged).

## Backtest (training evaluation), forecast weeks 1–12

### Where the numbers come from

When a model is trained, `_rolling_origin_backtest` (`backend/app/services/training.py`)
evaluates it on held-out weeks:

1. For every establishment series and every origin week *j* whose following *H* target
   weeks all lie in the held-out test period, the model forecasts *H* weeks recursively
   from the 12 weeks ending at *j*.
2. All forecasts are stacked into one array `actual[n, H]` / `pred[n, H]` (one row per
   origin × establishment, one column per forecast step).
3. For each step *h* (1…*H*), `regression_metrics(actual[:, h], pred[:, h])` gives the MAE
   and RMSE in litres per establishment-week, stored as `metrics.multi_step.per_horizon`
   with the active model (`model_versions.metrics`, returned by `GET /forecast/training-status`).
   The naive baseline (repeat the last recorded week) is stored per step as `naive_mae`.

The app shows `per_horizon` for **steps 1–12 only**.

### Equal number of samples per week (verified)

The per-step entries do not store their own sample count, so this was verified from the
code that produced them: every row of `actual` / `pred` is a complete *H*-step forecast
(origins are only used when all *H* target weeks exist), and `regression_metrics` drops
no values. Therefore **every forecast week is evaluated on the same n forecasts**,
n = `metrics.multi_step.forecasts`. For the model active on 29 November 2026
(`lstm-20261128T030807Z-j5`) n = **479** forecasts from 4 origins.

This is what allows the per-week values to be pooled into one 12-week summary.
The app pools only when all 12 steps are present and `forecasts` is stored; otherwise it
shows the per-week chart without a summary.

### The 12-week summary

With equal n per step, pooling the 12 × n errors gives:

- **MAE₁₂ = (1/12) · Σₕ₌₁¹² MAEₕ**: the mean absolute error over all 12 × n forecast errors
  equals the mean of the per-step MAEs because every step has the same n.
- **RMSE₁₂ = √[(1/12) · Σₕ₌₁¹² RMSEₕ²]**: each RMSEₕ² is the mean squared error of step *h*;
  with equal n their mean is the mean squared error over all 12 × n errors, and its square
  root is the pooled RMSE.
- **R² is not shown** for the 12-week backtest: it is not stored per step and cannot be
  derived from the per-step MAE/RMSE (it needs the variance of the actual values).

The per-step MAE/RMSE are stored rounded to 3 decimals, so the derived values are exact to
about ±0.001 L/week.

### Values for the active model (lstm-20261128T030807Z-j5)

| Week | MAE | RMSE | Naive MAE |
|---:|---:|---:|---:|
| 1 | 2.611 | 3.397 | 4.142 |
| 2 | 2.688 | 3.451 | 6.844 |
| 3 | 2.794 | 3.638 | 10.478 |
| 4 | 2.867 | 3.721 | 13.926 |
| 5 | 2.922 | 3.786 | 16.356 |
| 6 | 2.874 | 3.749 | 16.906 |
| 7 | 2.742 | 3.564 | 15.732 |
| 8 | 2.749 | 3.599 | 13.231 |
| 9 | 2.524 | 3.322 | 10.264 |
| 10 | 2.551 | 3.347 | 7.607 |
| 11 | 2.683 | 3.525 | 5.398 |
| 12 | 2.781 | 3.545 | 3.858 |

Derived 12-week summary (litres per establishment-week):

- **MAE₁₂ = 2.732**
- **RMSE₁₂ = 3.557**
- Naive (last week) MAE over weeks 1–12 = 10.395

These are evaluation figures on the project's synthetic dataset; they describe how well
the model reproduces that data, not real-world accuracy.

### Where it is shown

- **Forecasting → Model performance**: "Backtest (training evaluation), forecast weeks 1–12",
  a per-week MAE / RMSE / naive-MAE chart and the MAE₁₂ / RMSE₁₂ tiles, with this derivation
  in an (i) tooltip.
- **Admin → Forecast model**: the same panel next to the 1-week-ahead held-out table.
- Implementation: `frontend/components/forecast/BacktestPanel.tsx` (`derive12`).

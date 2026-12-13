# Load rehearsal and in-app training (sandbox, 2026-12-06)

## Real load (2026-12-06, after team approval)

Same steps on the project database (Supabase PostgreSQL) through the running API:
- 120 demo rows retired;
- 356 establishments and 55,536 records imported, none skipped.

A read-only check afterwards found:
- 356 official rows active, each with the right type;
- 120 `DEMO-…` rows inactive, with their 6,242 records kept;
- every official record equal to the CSV, all labelled `synthetic`.

The 2 existing non-demo rows were left untouched. The import queued retraining job 8.

Run on a SQLite copy of the QA sandbox, never on the real database. All WCO quantities are synthetic.
This file is written by hand and is not overwritten by `generate_wco.py`.

## Load

| Step | Result |
|---|---|
| `retire_demo_establishments.py --apply` | 120 demo rows renamed `DEMO-…` and set inactive |
| `POST /establishments/bulk` (01_establishments.csv) | 356 imported, 0 skipped |
| `POST /wco/records/bulk` × 3 parts | 19,968 + 19,968 + 15,600 = 55,536 imported, 0 skipped |
| Database check | 356 active official rows (290 CR, 63 FF, 3 CS); 156 weeks each, 2023-12-04 to 2026-11-23; no duplicate weeks; every value equals the CSV value; every record `data_source = synthetic` |
| Re-run checks | Full re-run refuses (codes taken); `--records-only` re-run skips all 55,536 rows |
| Pages | Map, establishments, dashboard and forecasting load with the data. City total about 4,900 L/week; fast food 43 % of WCO from 19 % of sites |

Code collision found in the sandbox: three hand-made test rows held FF041–FF043. `load_official.py --check-only`
reports such clashes; run it on the real database before loading.

The 19 placeholder pins lie within about 130 m of the city centre. Hot-spot (Gi*) and KDE results
are distorted until the team moves them (PLACEHOLDER_PINS_TO_FIX.csv).

## Automatic retraining triggered by the import

The records import queued one retraining job. The app's own pipeline trained and activated
model `lstm-20261205T164956Z-j1` (19 epochs, best epoch 11, about 7 minutes) on 55,536 records and
356 establishments: 43,432 training, 2,136 validation and 5,696 test samples. The test weeks are the last 16
(August–November 2026), which contain no seasonal-multiplier weeks.

MAE in litres per establishment-week (lower is better):

| Evaluation | LSTM | Naive (last week) | 12-week moving average | Seasonal naive (13) |
|---|---|---|---|---|
| 1-week ahead, held-out weeks | **1.12** | 1.28 | 1.12 | 1.55 |
| 13-week recursive backtest (4 origins) | 1.37 | 1.49 | **1.16** | 1.55 |
| City total per week, 13-week backtest (L/week) | 169.5 | **61.8** | — | — |

Per-horizon LSTM MAE rises from 1.11 (week 1) to 1.57 (week 13); by week 13 it is no better than naive (1.53).

### What this means

- One week ahead, the LSTM beats last-week naive and ties the 12-week moving average.
- Over 13 weeks, the 12-week moving average is more accurate than the LSTM.
- For the city total, the LSTM's errors add up in one direction (city-total R² −20; MAPE 3.5 % vs 1.3 % for naive). The forecast drifts upward when fed its own predictions, which is consistent with the +6.7 % rise shown on the forecasting page.
- This is expected for this dataset: each synthetic series is a flat level plus noise, with no trend. Its only seasonality is in December and Holy Week, and both fall outside the test window. Nothing in the data rewards a sequence model over an average.
- High R² values (≈0.97) mostly reflect the large differences in level between establishments, not forecasting skill.

No forecasting code or settings were changed. These figures come from the app's existing training and evaluation.

An earlier offline trial on the 337-establishment draft gave similar results: 1-week MAE 1.06 vs naive 1.25 and
moving average 1.09; 13-week MAE 1.19 vs moving average 1.13.

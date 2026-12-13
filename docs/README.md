# ATLAS documentation

Index of everything in `docs/`. Technical docs stay at this level because code comments link to them by path.

## Technical docs (this folder)

| File | What it covers |
|---|---|
| [SUPABASE_SETUP.md](SUPABASE_SETUP.md) | Database setup, PostGIS, backups |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Vercel (frontend) and Railway (backend) settings |
| [ML_TRAINING_AND_EVALUATION.md](ML_TRAINING_AND_EVALUATION.md) | LSTM training pipeline, evaluation, synthetic-data notes |
| [forecasting.md](forecasting.md) | How the app presents the 12-week LSTM forecast and the per-week backtest |
| [collector_ranking.md](collector_ranking.md) | Collector Finder ranking method |
| [routing_navigation.md](routing_navigation.md) | Route options and live navigation |
| [basemaps.md](basemaps.md) | Map basemaps and how to add one |
| [ATLAS_WORKSPACE_GUIDE.md](ATLAS_WORKSPACE_GUIDE.md) | Workspace user guide (linked from the in-app Help panel) |
| [ADVISER_DEMO_CHECKLIST.md](ADVISER_DEMO_CHECKLIST.md) | Step-by-step demo checklist |

## Folders

| Folder | Contents |
|---|---|
| [official-dataset/](official-dataset/) | Synthetic WCO dataset v1 (356 establishments from the ESTABS list, loaded 6 Dec 2026): roster, geocoding and generation scripts, import CSVs, validation. Stays at this path: the loaded records' notes cite `docs/official-dataset/PROPOSAL.md`. |
| [official-dataset/v2-osm/](official-dataset/v2-osm/) | Synthetic WCO dataset v2: 362 OpenStreetMap establishments (reference list of 9 Dec 2026), 156 weeks with a calendar seasonality model; method in `METHOD.md`. Not yet loaded into the database. |
| [guides/](guides/) | PDF guides: System, LSTM Forecasting, Route Optimization, Synthetic WCO Dataset. `routing-guide/` holds the scripts that build the routing guide. |
| [thesis/](thesis/) | Chapter 2 (RRL), Chapter 3 (Methodology) and Chapter 4 SOP 3 results: sources and build scripts in `chapter2/`–`chapter4/`, finished PDF/DOCX files at the folder root. |
| [logbook/](logbook/) | Concise logbook (`ATLAS_Logbook`) and the detailed development log. |
| [qa/](qa/) | Redesign QA notes and the wire-up audit. |

## Rebuilding generated documents

Run the scripts with the backend virtual environment (`backend/venv`). Each writes HTML into its own `report/` folder.

| Output | Command (from the repo root) |
|---|---|
| Chapter 2 HTML | `python docs/thesis/chapter2/build_chapter2.py` |
| Chapter 3 HTML | `python docs/thesis/chapter3/build_chapter3.py` |
| SOP 3 results data | `python docs/thesis/chapter4/analyze_sop3.py` |
| SOP 3 PDF + DOCX | `.\docs\thesis\chapter4\make_sop3.ps1 docs\thesis\chapter4\sop3_results.json <scratch-folder>` |
| Routing guide HTML | `python docs/guides/routing-guide/build_routing_report.py` |
| Dataset report HTML | `python docs/official-dataset/build_dataset_report.py` |

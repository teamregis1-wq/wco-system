# WCO Atlas

Waste Cooking Oil Predictive Mapping System for **Batangas City** — spatial hotspot
analysis, three-month generation forecasting, and road-accurate collection routing.

A private system: every page requires an account.

---

## Quick start

Two terminals. The backend must be running before the frontend can load data.

```bash
# Terminal 1 — backend  (http://localhost:8000)
cd backend
./venv/bin/uvicorn app.main:app --reload --port 8000

# Terminal 2 — frontend (http://localhost:3000)
cd frontend
npm run dev
```

Local two-terminal development needs `NEXT_PUBLIC_API_BASE=http://localhost:8000/api/v1` in
`frontend/.env.local` (copy `.env.local.example`). Production settings: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

Then open <http://localhost:3000> and sign in with an account created by
`python -m scripts.create_admin` (see below). No credentials are published in this repository.

API documentation is served at <http://localhost:8000/api/docs>; readiness (database, PostGIS,
migrations) at <http://localhost:8000/api/v1/health/db>.

**Documentation:** [Supabase setup & backups](docs/SUPABASE_SETUP.md) ·
[Deployment (Vercel + Railway)](docs/DEPLOYMENT.md) ·
[ML training & evaluation](docs/ML_TRAINING_AND_EVALUATION.md) ·
[Collector Finder method](docs/collector_ranking.md) ·
[Routing & live navigation](docs/routing_navigation.md) ·
[Self-hosted OSRM](osrm/README.md) ·
[Adviser demo checklist](docs/ADVISER_DEMO_CHECKLIST.md) ·
[All documents](docs/README.md)

---

## Repository layout

```
wco-system/
├── backend/                     FastAPI · SQLAlchemy · PostGIS — deployed on Railway
│   ├── app/                       application code only
│   │   ├── core/                  config, database engine, security, cache, audit
│   │   ├── models/                SQLAlchemy tables
│   │   ├── routers/               HTTP endpoints, one file per resource
│   │   ├── schemas/               Pydantic request/response shapes + validation
│   │   ├── services/              training.py (pipeline) · retraining.py (automatic jobs)
│   │   │   │                      model_store.py (versioned models) · forecasting.py (inference)
│   │   │   └── model_artifacts/   bundled pre-audit model + local cache of trained versions
│   │   └── main.py                app entry point, middleware, router registration
│   ├── alembic/versions/          database migrations, applied in order
│   ├── data/
│   │   ├── demo_establishment_catalog.csv   120 demo locations used by load_demo_data
│   │   ├── archive/               archived synthetic export used in the ML write-up
│   │   ├── legacy/                hand-compiled list kept for provenance only (not loaded)
│   │   └── exports/               your CSV exports (gitignored)
│   ├── scripts/                   operational scripts (check_db, load_demo_data, create_admin, …)
│   │   └── legacy/                old data-WIPING seeders, guarded; not part of normal use
│   ├── tests/                     pytest suite (SQLite; PostGIS tests opt-in)
│   ├── requirements.txt           runtime incl. CPU PyTorch (what Railway installs)
│   ├── requirements-dev.txt       + test tools
│   ├── Procfile · runtime.txt     Railway start command and Python version
│   └── worker.Dockerfile          optional stand-alone retraining worker
│
├── frontend/                    Next.js 14 (App Router) · TypeScript · Leaflet — deployed on Vercel
│   ├── app/                       routes only (one folder per page)
│   │   ├── page.tsx · layout.tsx  public landing page · root layout
│   │   ├── (workspace)/           signed-in workspace: dashboard, explorer (GIS map), analytics,
│   │   │                          generation, forecasting, routes, establishments, data, admin, settings
│   │   ├── design/                design-system showcase (development only)
│   │   └── map/                   redirect from the old map URL to /explorer
│   ├── components/
│   │   ├── atlas-landing/         public landing page sections
│   │   ├── auth/                  ProtectedRoute, sign-in popover, password dialogs
│   │   ├── establishments/        establishment drawer and dialogs
│   │   ├── forecast/              forecast chart, backtest panel, biodiesel estimator
│   │   ├── layout/                PageShell, Logo, Toast
│   │   ├── map/                   all Leaflet map pieces: hotspots, route map, markers, location picker
│   │   ├── routes/                route planner panels and live navigation
│   │   ├── ui/                    shared UI primitives (buttons, tables, dialogs, tabs, …)
│   │   └── workspace/             workspace shell, command bar, map, explorer tools
│   ├── lib/                       non-UI logic, grouped by feature
│   │   ├── api.ts · data.ts       API client and data hooks
│   │   ├── auth-context.tsx       sign-in state
│   │   ├── format.ts · prefs.ts   number/date formatting · saved user preferences
│   │   ├── establishments/        CSV parsing, import validation, data health, establishment form
│   │   ├── forecast/              backtest summary, biodiesel reference values
│   │   ├── map/                   basemaps, markers, hotspots, KDE, geocoding, view state, map PDF
│   │   ├── routing/               navigation geometry, live navigation, location sharing, collector types
│   │   ├── ui/                    design tokens, theme, fonts, print, layout helpers
│   │   └── __tests__/             vitest unit tests
│   ├── styles/                    global and workspace CSS (imported by app/layout.tsx and the workspace layout)
│   └── next.config.mjs            redirects + optional /api proxy to the backend
│
├── docs/                        see docs/README.md for the full index
│   ├── *.md                       technical docs: deployment, Supabase, ML, routing, basemaps, demo checklist
│   ├── official-dataset/          synthetic WCO dataset: build scripts, import CSVs, validation
│   ├── guides/                    PDF guides (system, LSTM, routing, dataset) + routing-guide builder
│   ├── thesis/                    Chapter 2–4 sources, build scripts and PDF/DOCX outputs
│   ├── logbook/                   development logbooks
│   └── qa/                        redesign QA and wire-up audit notes
├── osrm/                        self-hosted OSRM routing server (Docker, Railway)
├── notebooks/                   LSTM training exploration (mirrors the backend method)
└── archive/                     unused code kept for reference, outside the build
```

**Where to change things**

| To change… | Edit |
|---|---|
| An API endpoint | `backend/app/routers/<resource>.py` |
| A database table | `backend/app/models/` + a new Alembic migration |
| Request validation | `backend/app/schemas/schemas.py` |
| Hotspot / KDE maths | `backend/app/routers/gis.py` |
| Forecasting model / training | `backend/app/services/training.py` (+ `forecasting.py` for inference) |
| Automatic retraining | `backend/app/services/retraining.py` |
| Route optimisation | `backend/app/routers/analysis.py` |
| A page's UI | `frontend/app/(workspace)/<page>/page.tsx` |
| The workspace map | `frontend/components/workspace/WorkspaceMap.tsx` (map pieces in `frontend/components/map/`) |
| Styles | `frontend/styles/` (design tokens in `frontend/lib/ui/tokens.ts`) |
| CSV import rules | `frontend/lib/establishments/csv.ts` |

---

## Setup from scratch

### Backend

```bash
cd backend
python3.11 -m venv venv                        # 3.11 (Railway) or 3.12
./venv/bin/pip install -r requirements-dev.txt  # runtime (incl. PyTorch) + test tools
```

Create `backend/.env` from the template (never committed):

```bash
cp .env.example .env     # set DATABASE_URL, JWT_SECRET (required), CORS_ORIGINS
```

> Use Supabase's **Session pooler** connection string (port 5432), not the direct one (IPv6-only)
> and not the Transaction pooler. `postgresql://` URLs are accepted and rewritten to the
> Psycopg 3 driver. Percent-encode special characters in the password (e.g. `@` → `%40`).
> `JWT_SECRET` is mandatory: `python -c "import secrets; print(secrets.token_hex(32))"`.
> Full guide: [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md).

Then check the database, create the schema, an admin account, and demo data:

```bash
./venv/bin/python -m scripts.check_db          # read-only: connectivity, PostGIS, migrations
./venv/bin/alembic upgrade head                # back up first if the database has data
./venv/bin/python -m scripts.create_admin --email you@example.com --name "Your Name"
./venv/bin/python -m scripts.load_demo_data    # dry run; add --commit to insert
```

### Frontend

```bash
cd frontend
npm install
cp .env.local.example .env.local     # then set NEXT_PUBLIC_API_BASE
```

---

## Demo data (synthetic)

All WCO quantities shipped with this project are **synthetic** (generated), and are labelled
`data_source = synthetic` in the database and on the dashboard. Establishment coordinates are
approximate placements near public landmarks, not surveyed locations. Assumptions and seeds:
[docs/ML_TRAINING_AND_EVALUATION.md §8](docs/ML_TRAINING_AND_EVALUATION.md#synthetic-data).

| Script | What it does | Safe on real data? |
|---|---|---|
| `scripts/load_demo_data.py` | Inserts missing establishments and weeks only; never updates or deletes; dry run unless `--commit`; `--extend-existing` continues series to last week | **Yes** |
| `scripts/label_data_source.py` | Labels `unspecified` rows as `synthetic`/`observed` (dry run unless `--commit`) | Yes |
| `scripts/legacy/seed.py`, `scripts/legacy/import_real_establishments.py` | Legacy: **wipe** data tables and regenerate. Refuse to run without `--i-understand-this-deletes-data` plus typing the DB host | **No** |

---

## Common tasks

```bash
cd backend

# apply new migrations
./venv/bin/alembic upgrade head

# create a migration after changing a model
./venv/bin/alembic revision --autogenerate -m "describe the change"

# export all WCO records to data/exports/wco_export_<date>.csv
./venv/bin/python -m scripts.export_csv
```

```bash
# run the test suite (no database or network needed)
./venv/bin/pip install -r requirements-dev.txt
./venv/bin/python -m pytest
```

**Forecast model.** Adding, importing, editing or deleting WCO records schedules **automatic
batch retraining** after the change is committed. Bursts of edits are coalesced
(`RETRAIN_DEBOUNCE_SECONDS`, default 20 s). Each run retrains from scratch with a chronological split,
evaluates on held-out weeks against naive baselines, stores the version in the database, and activates it
only if training succeeds. The API trains in-process (locally and on Railway); a separate worker is
optional (`RETRAIN_EXECUTOR=worker` + `python -m scripts.retrain_worker`, see docs/DEPLOYMENT.md).
Manual retraining: **Admin → Retrain now**, or `POST /api/v1/forecast/train`.
Status: **Admin → LSTM Forecast Model** or `GET /api/v1/forecast/training-status`.
Details and limitations: [docs/ML_TRAINING_AND_EVALUATION.md](docs/ML_TRAINING_AND_EVALUATION.md).

---

## Deployment

- **Frontend → Vercel** (Root Directory `frontend`), **backend → Railway** (Root Directory `backend`),
  **database → Supabase**. Both platforms deploy automatically from `main`. Settings, environment
  variables and checks: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
- **`JWT_SECRET` is required** (the API won't start without it). Run `alembic upgrade head` yourself before
  deploying code that adds a migration; deployments never migrate automatically.

---

## Notes

- `backend/.env` and `frontend/.env.local` hold credentials and are gitignored. Never commit them.
- Row Level Security is enabled on all application tables via migration. The app connects
  as the table owner and bypasses it; RLS only blocks Supabase's auto-generated REST API.
- Roles are `admin` (full access), `researcher` (read and edit), `viewer` (read only), and
  `collector` (read only + Collector Finder; can save trips to the route history).
  Public self-registration always creates viewers; admins create other accounts.

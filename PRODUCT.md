# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary: the thesis adviser and panel.** ATLAS (WCO Atlas) is a capstone/thesis system. Its first job
  is to be demonstrated and defended convincingly: a panel watches the system run live (see
  `docs/ADVISER_DEMO_CHECKLIST.md`), probes the method, and judges whether the analysis, forecasting and
  routing are sound and honestly presented.
- **Intended future users it is demonstrated for**, each a role in the system:
  - `admin`: manages accounts and roles, the forecast model (retraining, versions, metrics) and the audit log.
  - `researcher`: maintains establishments and weekly WCO records, runs analysis.
  - `collector`: read-only plus the Collector Finder, trips, route planning and live navigation.
  - `viewer`: read-only.
- The setting is Batangas City: waste cooking oil (WCO) from restaurants, fast-food outlets and
  fried-food stalls, and the people who would plan and run its collection.

## Product Purpose

ATLAS maps, forecasts and routes the collection of waste cooking oil in Batangas City on one live map:
- where WCO is generated and where it concentrates (Getis-Ord Gi* hot spots, KDE density);
- how much each establishment is likely to produce over the next 13 weeks (LSTM forecast, retrained
  automatically in batch when records change);
- how to collect it (OSRM road routing, multi-stop and point-to-point routes, Collector Finder, live
  navigation).

Success now: a panel can follow every figure back to its method, sees the system work end to end (record
added, model retrained, forecast updated, route planned), and finds no overclaim. Success later: the same
workflows serve city staff and collectors on observed data.

## Positioning

One spatial workspace where hotspot statistics, per-establishment forecasting and road-accurate collection
routing for Batangas City work on the same establishment registry and the same map, with every number
carrying its provenance (modeled, forecast, road or straight-line, estimate).

## Operating Context

- A private system: every page requires an account; public registration can only create read-only viewers;
  administrators assign roles. Authorization is enforced by the API, not only hidden in the UI.
- The workspace keeps one map of the city on screen; modules (Overview, GIS Explorer, WCO Generation,
  Forecasting, Route Optimization, Analytics, Data Management, Settings, Administration) add layers and
  panels over it. Guide: `docs/ATLAS_WORKSPACE_GUIDE.md`.
- Weeks run Monday to Sunday; volumes are recorded in L/week (L/month is derived ×4.35 and labelled).
- Live demonstrations run on the deployed site (Vercel frontend, Railway backend, Supabase PostGIS) or
  locally; a routing outage falls back to straight-line distances and says so.

## Capabilities and Constraints

- Analysis: Gi* hot spots with a sensitivity-chosen distance band and FDR correction; KDE shows
  concentration, not significance. Forecast: recursive 13-week LSTM, evaluated on held-out chronological
  weeks and a rolling-origin backtest against naive baselines; a failed retrain never replaces the active
  model. Routing: nearest-neighbour ordering on OSRM road distances, stated as not guaranteed optimal.
- The analysis, forecasting, GIS and routing methods and the database structure are fixed for design work:
  interface changes never alter calculations, model behaviour, map logic or API contracts.
- No feature, field, control or piece of information is removed in design work.
- Terminology on screen: MODELED, FORECAST, ROAD, STRAIGHT, ESTIMATE; establishment types Restaurant,
  Fast food, Fried food; Gi* classes hot spot / cold spot / not significant (99 / 95 / 90 %).

## Brand Commitments

- Name: **WCO Atlas** (public landing) and **ATLAS** (the signed-in workspace); full name "Waste Cooking Oil
  Predictive Mapping System".
- Voice: plain, exact and modest about claims; states limits next to results (synthetic data, heuristic
  routing, relative z-scores).

## Evidence on Hand

- **All WCO quantities are synthetic** (generated for this study) and labelled `data_source = synthetic`;
  this stays true for the foreseeable future. Every figure must keep its MODELED / FORECAST / ROAD /
  STRAIGHT / ESTIMATE label and must never read as a measurement.
- Demo dataset: 120 establishments × 52 weeks (`backend/data/demo_establishment_catalog.csv`, loaded by
  `scripts/load_demo_data`); coordinates are approximate placements near public landmarks, not surveyed.
- Thesis dataset: 368 food establishments (266 restaurant, 59 fast food, 43 fried food) mapped from
  OpenStreetMap, with 156 weeks of synthetic WCO (Dec 2023 to Nov 2026), in `docs/official-dataset/v2-osm/`.
  The landing page shows its counts and places only; 55 addresses name no barangay.
- Method and results: `docs/ML_TRAINING_AND_EVALUATION.md`, `docs/collector_ranking.md`,
  `docs/routing_navigation.md`, `docs/forecasting.md`, `docs/guides/ATLAS_System_Guide.pdf`.
- Absent and never to be fabricated: real measurements, users or partner organisations, testimonials,
  adoption or impact figures, claims of real-world forecast accuracy, or an official city deployment.

## Product Principles

1. **Provenance on every number.** A figure without its label (modeled, forecast, road, estimate) is
   unfinished; the method sits one click away.
2. **Say the limit next to the result.** Synthetic data, heuristic routes and relative scores are stated
   where they are shown, not in a footnote.
3. **One map, one registry.** Every module works on the same establishments and the same view; nothing
   asks the user to re-find what they were looking at.
4. **Demonstrable end to end.** Each workflow can be shown live in minutes and recovers visibly from
   failure (routing fallback, retraining that keeps the working model).
5. **Design never changes the method.** Interface work may clarify, reorder and restyle; it never alters
   what is calculated or removes what is shown.

## Accessibility & Inclusion

- Target **WCAG 2.1 AA**: text and essential graphics contrast, full keyboard operation with visible focus,
  meaning never carried by colour alone (map classes also use size, labels and legends), and
  `prefers-reduced-motion` honoured with state still legible.
- Interface language: **English only**.

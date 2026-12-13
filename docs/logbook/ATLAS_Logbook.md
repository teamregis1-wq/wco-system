# ATLAS (WCO Atlas) Development Logbook

**System:** ATLAS, a web-based predictive mapping system for waste cooking oil (WCO) in Batangas City

**Period covered:** 26 May 2026 to 6 December 2026

**Basis of the dates:** the database migration files, the trained-model records, the documents in `docs/`, the file dates in the project folder, and the detailed request log in `docs/logbook/ATLAS_Development_Logbook.md` (27 November to 5 December).

---

## Phase 1. Foundation of the system (May to November 2026)

| Step | Date | Activity | Output |
|---|---|---|---|
| 1 | 26 May 2026 | Set up the project: a FastAPI backend and a PostgreSQL/PostGIS database on Supabase. The first schema stored users, establishments, weekly WCO generation records, WCO quality tests, hotspot scores, forecast runs and results, route results, candidate sites, and simulation runs. | Initial database schema |
| 2 | 6 June 2026 | Gave every WCO generation record a week-end date, so that each record clearly covers one full week. | Weekly WCO records |
| 3 | 7 June 2026 | Added an audit log that records which user created, changed, or deleted data, and when. | Audit log table |
| 4 | 3 July 2026 | Made collection routes savable, with the depot, total distance, and stops, so planned routes can be reopened later. | Saved routes table |
| 5 | 6 July and 11 August 2026 | Turned on row-level security, first for saved routes and then for all tables. The data can only be reached through the signed-in website, not through Supabase's public interface. | Database security |
| 6 | 19 November 2026 | Built the LSTM model lifecycle: training jobs, model versions, and automatic retraining by a background worker that retries failed jobs. Also labelled every establishment and record with its data source (synthetic or observed) and added data checks (no duplicate weeks, valid quantities and coordinates). Measured the LSTM against simple baseline forecasts. | Retraining system; ML training and evaluation notes |

## Phase 2. Feature upgrades and website redesign (27 November to 5 December 2026)

| Step | Date | Activity | Output |
|---|---|---|---|
| 7 | 28 November 2026 | Built the Collector Finder, which ranks nearby establishments by WCO amount and road distance. Trips can start from any point, with an optional truck capacity. Set up dedicated road-routing (OSRM) servers for the fastest and shortest routes, and added turn-by-turn navigation in the browser. | Collector Finder; routing and navigation guides |
| 8 | 28 November 2026 | Renamed the "food manufacturer" category to "Fried Food" in the code and the database (20 establishments). | Three study categories: Fast Food, Café and Restaurant, Fried Food |
| 9 | 28 November 2026 | Redesigned the website as a "Spatial Workspace" in eight phases: a design system, one shared map, a side menu, GIS Explorer tools (measure, drop pin, draw area, compare), and all modules moved onto the map. About 395 controls were checked, and each user role was tested at five screen sizes. | New workspace interface |
| 10 | 28 November 2026 | Added opt-in location sharing for collectors (asks first, keeps 30 days of history, visible to admins only) and made navigation a small pop-up card. | Collector location sharing |
| 11 | 29 November 2026 | Restyled the map. Hotspot markers are sized by Gi* score and coloured by establishment type, nearby markers group into clusters, and markers are flat. Set the final category colours. | Map marker and hotspot design |
| 12 | 29 to 30 November 2026 | Made liters per week (L/week) the only unit and replaced the monthly chart with a weekly chart. Redesigned every module (Establishments, Forecasting, Overview, Explorer, WCO Generation, Routes, Analytics, Data Management, Settings, Administration), then fixed alignment, tables, and number formats. | Consistent modules |
| 13 | 2 December 2026 | Made map panels collapsible and minimisable. Confirmed that the redesign left the LSTM, GIS, and WCO calculations unchanged. Wrote the system guide and restored the original landing page with updated text. | ATLAS System Guide (PDF, 30 pages) |
| 14 | 2 to 4 December 2026 | Made the website work on phones and tablets, tested at 12 screen sizes. Built an interactive landing page, applied one colour palette, moved the map controls to the right edge, and fixed the table layouts. | Mobile-ready website |
| 15 | 5 December 2026 | Carried out quality reviews (accessibility, clarity, error handling, layout, typography, onboarding, motion). Every figure now shows its data source, hotspot counts show the number that survives FDR correction, the forecast length is 13 weeks everywhere, and a Help panel was added. | Product brief (PRODUCT.md); improved usability |
| 16 | 5 December 2026 | Built a 3D landing page: a 3D Batangas City map, a biodiesel molecule, and the six-step WCO-to-biodiesel cycle, with 2D versions for devices without 3D support. | New landing page; design notes (DESIGN.md) |
| 17 | 5 December 2026 | Added the Biodiesel Production Estimator to the Forecasting page. It converts the forecast WCO volume to mass using the laboratory density, then to biodiesel using the CHEMCAD yields for each category, and shows the laboratory quality profile (density, FFA, viscosity). Ten automated tests check the values against the thesis. Wrote the LSTM forecasting guide. | Biodiesel estimator; LSTM Forecasting Guide (PDF) |

## Phase 3. Official dataset and documentation (6 December 2026)

| Step | Date | Activity | Output |
|---|---|---|---|
| 18 | 6 December 2026 | Transcribed the official list of food establishments in Batangas City (372 rows). Located each establishment on OpenStreetMap, removed duplicates, places outside the city, and drink-only shops, and classified the rest. Result: 356 establishments (63 Fast Food, 290 Café and Restaurant, 3 Fried Food). 19 establishments without exact locations were given placeholder pins and listed for correction. | Official establishment roster |
| 19 | 6 December 2026 | Generated the synthetic WCO dataset from published generation rates: 156 weeks (4 December 2023 to 23 November 2026), 55,536 weekly records, all labelled synthetic. After team approval, loaded it into the database, retired the 120 demo establishments, and retrained the LSTM on the new data. | Official dataset; model version j8 |
| 20 | 6 December 2026 | Wrote the guides for the dataset and for route planning. | Synthetic WCO Dataset guide (PDF); Route Optimization Guide (PDF) |
| 21 | 6 December 2026 | Revised Chapter 2 (Review of Related Literature and Studies) and wrote Chapter 3 (Methodology), based on what the system actually implements. | Chapter 2 PDF; Chapter 3 PDF and Word file |
| 22 | 6 December 2026 | The LSTM was retrained twice more on the official dataset. | Model versions j9 and j10 |

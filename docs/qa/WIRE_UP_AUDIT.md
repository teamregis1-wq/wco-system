# ATLAS frontend: wire-up audit (Phase 7)

Every interactive element in the redesigned frontend, what it does, and who can use it.
"Endpoint" lists the existing API call; "local" means a frontend-only effect.
Status: **OK** (verified in code), **Fixed** (did not do what it said; now does),
**Removed** (did nothing useful or duplicated something else).

Audited: 46 component and page files, about 395 handler sites. Method: every
`onClick`, `onChange`, `onSubmit`, `href`, map `eventHandlers` and keyboard
handler was traced to its effect; unused files and exports were removed.

## Fixed or removed in this phase

| Where | Element | Problem | Change |
|---|---|---|---|
| Command palette | "Open classic map (PDF export, forecast panel)" | `/map` redirects to the Explorer since Phase 6, so the action no longer did what it said | Removed; replaced by **Export map (PDF)** in the Explorer |
| GIS Explorer | Map PDF export | Lost when the classic map moved into the workspace (Phase 3) | **Export map (PDF)** in the Layers panel and palette: prints the filtered markers in the current colouring, plus the KDE layer when on, on an off-screen A4 map; legend uses the ATLAS ramp |
| Command bar | Layers menu → "Marker colour" and palette "Colour markers by …" | Shown on every map module, but only the Explorer colours by Gi* | Shown in the Explorer only |
| Establishments, Forecasting | Layers menu → "Establishments" toggle | Toggle changed state but the markers ignored it | Markers now hide and show with the toggle |
| Explorer pin panel | "Use as route start" | Opened the Collector Finder, which viewers cannot use, so viewers landed on the planner without the pin | Roles without `collector_ranking` get the pin as the multi-stop depot |
| Compare tray | "Show on the map" | On Data, Settings and Admin the map is covered, so nothing visible happened | Opens the GIS Explorer, then flies to the establishment |
| Data health → "Edit record" | `/establishments?edit=<id>` | Opened the edit form for viewers, whose save would be refused | Viewers get the read-only detail |
| Overview, Analytics, landing | Hot-spot labels said "FDR" | Gi* classes use unadjusted p-values (backend `_categorize(z)`); FDR is reported separately | Labels corrected; the FDR-significant count is shown next to the class count |
| `components/establishments/dialogs.tsx` | `ForecastModal` | Exported, never rendered (the detail dialog shows the forecast inline) | Removed |
| Files | `components/maps/WCOMap.tsx`, `components/layout/Navbar.tsx` | Not referenced by any page | Deleted (unused imports of Navbar, PageShell, ProtectedRoute and Toaster removed from the dialogs file) |
| Phase 6 (earlier) | Disabled "Skip recently collected" checkbox; "Turn-by-turn navigation is coming" note; landing "LIVE" ticker | Decorative or "coming soon" | Removed |

## Shell (every workspace module)

| Element | Does | Endpoint / effect | Who |
|---|---|---|---|
| Nav dock items | Open the module | route change | role filter (`can(requires)`) |
| Dock expand / collapse | Show labels; remembered | local (localStorage) | all |
| Dock "More" (phones) | Sheet with secondary modules, change password, sign out | local | all |
| Dock sign out | Sign out | auth context | all |
| ATLAS wordmark | Open GIS Explorer | route | all |
| Search box (`/`) | Establishments, barangays, modules, actions; ↑↓ Enter; Shift+Enter adds to compare | `/establishments` (cached) | all |
| Search result "+" | Add to compare tray | local | all |
| Command palette (Ctrl/⌘+K) | Every global and module action listed below | local | all |
| Palette "Show all establishments" | Fit map to all | local | all |
| Palette "Show/Hide <layer>" | Toggle a module layer | local (session) | all |
| Palette "Copy map centre coordinates" | Copy lat, lng | clipboard | all |
| Palette "Clear selection" | Deselect | local | all |
| Layers menu (map modules with layers) | Toggle the module's layers | local | all |
| User menu → Copy link to this view | Copy URL (Explorer, Establishments, Forecasting, Routes, Data and Admin keep their state in it) | clipboard | all |
| User menu → Change password | Dialog | `PATCH /auth/me/password` | all |
| User menu → Sign out | Sign out | auth context | all |
| Map zoom + / − | Zoom | Leaflet | all |
| Status bar | Read-only: cursor, zoom, scale, counts, freshness, API/OSRM health | `/health`, last routing response | all |
| Compare tray: show / remove / clear all | Fly to, remove, clear | local; next-week value from `/forecast/{id}` | all |
| Floating panels | Drag, snap, collapse, close (Esc closes the top one), position kept per session | local | all |
| Document panel "Show map" (phones) | Fold the panel to its header | local | all |

## Overview (`/dashboard`)

| Element | Does | Endpoint | Who |
|---|---|---|---|
| Figure "Estimated generation" | Map shows only establishments with records | `/gis/hotspots` | all |
| Figure "<class> % of generation" | Map shows only that class | `/establishments`, `/gis/hotspots` | all |
| Figure "Hot spots" | Map shows only Gi* hot spots | `/gis/hotspots` | all |
| Figure "Next 13 weeks" | Opens Forecasting | `/forecast/aggregate` | all |
| "Show all" | Clear the figure filter | local | all |
| Markers | Select and fly to | local | all |
| Panel: saved routes | Open the route in Routes (`?mode=history&load=<id>`) | `/routes/saved` | all |
| Panel: hot spots | Select and fly to | local | all |
| Panel "PDF" | Print the overview report | `printWhenReady` | all |
| Panel close / reopen | Hide or show the panel | local | all |

## GIS Explorer (`/explorer`)

| Element | Does | Who |
|---|---|---|
| Tools V H M P A | Select (Shift-click multi-select), pan, measure (STRAIGHT), drop pin, draw polygon or rectangle | all |
| L K R ? | Layers panel, KDE heat layer, route planning with the selection, shortcut sheet | all |
| Layers panel: layer toggles, opacity sliders, colour by class/Gi*, class legend filters, saved views (save, apply, delete), copy link, **export map (PDF)** | as labelled; saved views in localStorage | all |
| Inspector: copy coordinates, add to compare, route here (from pin, `POST /routes/compute`), zoom to, open record | as labelled | all |
| Route panel: fastest/shortest, start navigation, clear | `POST /routes/compute` (fastest and shortest); live navigation | all |
| Pin panel: copy, use as route start, nearest 5 (STRAIGHT) | Finder for roles with `collector_ranking`; planner depot for others | all |
| Area panel: filter to area, select inside, send to route planning, compare top N, clear | local; `/routes?mode=tsp&ids=` | all |
| Multi-selection panel: compare, route planning, remove, clear | local | all |
| Measure panel: clear | local | all |

## Establishments (`/establishments`)

| Element | Endpoint | Who |
|---|---|---|
| Map / Split / List tabs, filters (search, class chips, barangay, WCO range, data quality, inactive), reset | local | all |
| Row or marker click → detail dialog | `/establishments/{id}` data already loaded | all |
| Table sort, checkboxes, select all | local | all |
| Export CSV / Excel / GeoJSON (selected or filtered) | local | all |
| Import CSV, template | `POST /establishments/bulk` | edit |
| Add / edit establishment | `POST`, `PATCH /establishments` | edit |
| Activate / deactivate | `PATCH /establishments/{id}` | edit |
| Delete (detail, batch with confirm) | `DELETE /establishments/{id}` | delete (admin) |
| Compare, route planning (batch) | local; `/routes?mode=tsp&ids=` | all |
| WCO records dialog: add, edit, delete, CSV import, template, export | `/wco/records*` | edit for writes |
| Quality tests dialog: add, delete | `/quality-tests` | edit for writes |
| Detail forecast "Print" | print window | all |
| Deep links `?records=`, `?open=`, `?edit=` | local | `?edit` needs edit |

## WCO Generation, Forecasting, Analytics

| Element | Endpoint | Who |
|---|---|---|
| Generation: histogram bar, class row, dot, ranking row, "All N" / "Top 25", clear selection, layer toggles | `/gis/hotspots`, `/establishments`, `/gis/kde` | all |
| Forecasting: establishment search, markers, horizon 4/8/13, "City total", "Zoom to", values table toggle | `/forecast/{id}`, `/forecast/aggregate`, `/wco/records`, `/wco/weekly-totals` | all |
| Forecasting: "Retrain now" | `POST /forecast/train` | admin, researcher |
| Analytics: bars of class, barangay, Gi* and saved routes filter the map; "Expand" opens a resizable panel with a values table; "Clear filter" | `/gis/hotspots`, `/routes/saved`, `/wco/weekly-totals`, `/forecast/aggregate` | all |
| Analytics: trend and forecast charts | hover only; city totals, so no map filter (captions say so) | all |

## Route Optimization (`/routes`)

| Element | Endpoint | Who |
|---|---|---|
| Tabs: Collector Finder / Multi-stop / Point-to-point / History | local | Finder needs `collector_ranking` |
| Finder: map click, drag pin, place search, use my location, priority slider, basis, rank by, filters, CSV, row/pin select, add to trip, top 5, clear, capacity, build trip, save trip, trip CSV, start navigation | `/analysis/collector-ranking`, `POST /routes/compute`, `/routes/collection-route`, `POST /routes/saved`, Nominatim | save needs `route_save` |
| Multi-stop: depot name, place search, pick on map, drag depot, filter, hot spots only, select shown, clear, marker click toggles stop, compute | `POST /routes/collection-route`; auto-save `POST /routes/saved` | auto-save needs edit |
| Summary card: start navigation, export PDF, clear | live navigation; print | all |
| Point-to-point: from/to selects, marker clicks, get road distance, clear | `POST /routes/compute` | all |
| History: load, delete | `GET`, `DELETE /routes/saved` | delete needs edit |
| Live navigation: end, voice on/off, simulate drive, drift, speed, re-center, retry, record WCO collection (opens records in a new tab), next stop, finish | OSRM via `POST /routes/compute`; device GPS | all |

## Data Management (`/data`)

| Element | Endpoint | Who |
|---|---|---|
| Tabs | local (`?tab=`) | all |
| Import: type, choose file (CSV/Excel), template, discard, download rejected rows, import | `POST /establishments/bulk`, `POST /wco/records/bulk` | import needs edit; checking a file works for all |
| Export: establishments CSV/Excel/GeoJSON, weekly records CSV/Excel, city totals CSV, quality tests CSV, data-health CSV, cancel | `/establishments`, `/wco/records` (per establishment), `/wco/weekly-totals`, `/quality-tests` | all |
| Quality tests: filter, reload, choose establishment + open, manage | `/quality-tests` | writes need edit (inside the dialog) |
| Data health: issue-type filters, show all, re-check, CSV, open/edit links | local (lib/establishments/data-health) | all |

## Settings (`/settings`) and Administration (`/admin`)

| Element | Endpoint | Who |
|---|---|---|
| Units, marker colouring, start view (use current / back to city) | local (localStorage) | all |
| Change password | `PATCH /auth/me/password` | all |
| Delete saved views, reset session | local | all |
| Administration link | route | admin |
| Users: role filter, CSV, add user, role select, reset password (generate, copy), delete with confirm, change own password | `/auth/users*` | admin |
| Forecast model: retrain now | `POST /forecast/train`, polled `/forecast/training-status` | admin |
| Audit log: resource filters, CSV, details dialog | `/auth/audit-logs` | admin |

## Landing page (`/`)

| Element | Does |
|---|---|
| Sign in | Sign-in / create-account popover (`POST /auth/login`, `/auth/register`); opens by itself on `?signin=1` |
| Open the workspace | Goes to Overview when signed in |
| Catalog map | Static, read-only |

## Kept on purpose

- `/design` (component showcase) returns 404 in production builds.
- `/map` redirects to `/explorer` so old bookmarks work.
- `RouteMapView` is only used for the route PDF copy (print mode); its on-screen branch is unused but harmless.

## Design Update 2: new controls

Every control added in Update 2 does something real; none is decorative.

| Control | Where | What it does |
|---|---|---|
| **Columns** menu | Establishments table, Data → Quality tests, Collector Finder ranking | Shows or hides columns beyond the default six; the choice is stored per table in this browser (`atlas.cols.*`); *Default columns* restores it |
| **More details** / collapsed sections | Inspector (weekly chart, quality tests, hot-spot statistics), Measure panel, Forecasting (held-out evaluation) | Native `<details>`; collapsed by default, keyboard operable |
| **(i)** buttons | Beside group labels and figures | Open the method note that used to be a sentence on the page (hover or focus; click pins it; Esc closes) |
| Mini visuals | Inspector, list cards, compare tray, area summary, Overview, Generation, route summary | Focusable; the tooltip gives the exact value and provenance. Each is drawn from API data and is hidden when the data is missing (e.g. no sparkline without records) |
| ☆ on list cards | Overview hot spots, `/design` | Pins to or unpins from the compare tray |
| Location-sharing consent | Live-navigation pop-up | *Share location* / *Not now*; *Stop sharing* while active; only shown when the server enables sharing and the role may share |
| *Delete my location history* | Settings → Location sharing | `DELETE /analysis/collector-location/mine` after a confirmation |
| *Live collectors* layer | GIS Explorer → Layers (admins, sharing on) | Latest position per person from `GET /analysis/collector-locations/latest`, refreshed on the sharing interval |
| Minimise / ✕ | Live-navigation pop-up | Shrinks the pop-up to the next turn and the time left; ✕ ends navigation |

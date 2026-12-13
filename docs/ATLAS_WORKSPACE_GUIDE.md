# ATLAS workspace: a short guide

ATLAS is organised as one **spatial workspace**: a single map of Batangas City
stays on screen while you move between modules, and each module adds its own
layers and panels on top of it.

## The screen

| Area | Where | What it does |
|---|---|---|
| **Navigation dock** | left edge (bottom tab bar on phones) | Opens the modules your role may use. The arrow at the bottom shows the labels. On phones, *More* holds the remaining modules, change password and sign out. |
| **Command bar** | top | Shows the current module and selected establishment. **Search** (press `/`) finds establishments, barangays, modules and actions. **Ctrl+K** opens the command palette. The layers button lists the module's map layers; the round initials button is the account menu (copy a link to the current view, Help & labels, change password, sign out). Press **?** anywhere (or open **Help & labels** from the account menu or, on phones, *More*) for what the labels mean, every keyboard shortcut and this layout. |
| **Map** | behind everything | OpenStreetMap streets. North indicator and zoom buttons on the right, scale bar bottom left. The view is kept as you move between modules. |
| **Status bar** | bottom edge | Cursor latitude and longitude, zoom, scale, how many establishments are in view / filtered / total, active layers, date of the newest record, and API / routing health dots. |
| **Panels** | over the map | Appear when needed (for example the Inspector). Drag by the title bar, collapse, or close with × or **Esc**. On phones they slide up from the bottom. |
| **Compare tray** | bottom, when used | Up to four establishments side by side, one box each: mean weekly WCO with its bar, next-week forecast, potential meter and straight-line distance between them. Pin with the ☆ on any card or in the Inspector. |

## Labels you will see

| Label | Meaning |
|---|---|
| **MODELED** | Synthetic estimate generated for this study, not a measurement. |
| **FORECAST** | Output of the LSTM forecasting model. |
| **ROAD** | Distance or time along the road network (OSRM). |
| **STRAIGHT** | Straight-line (geodesic) distance. |
| **ESTIMATE** | Depends on an assumption, such as an average speed or vehicle capacity. |

Volumes are recorded per week (**L/week**). Settings can show them as L/month,
which is derived (× 4.35) and labelled as such.

## Map markers: Colour by establishment type or hotspot

Every establishment is a flat disc with two faint rings in the same colour (no
outline). The legend at the bottom left of the map names the active layer and holds
the **Colour by** switch (GIS Explorer, Overview, Establishments, Route
Optimization; in the GIS Explorer it is also in the Layers panel). The two layers
are never shown together.

- **Establishment type** (default): Fast food is green, Restaurant yellow,
  Fried food blue.
- **Hotspot**: the Gi* class colour, slightly larger for higher confidence
  (×1.1 / ×1.0 / ×0.9 for 99 / 95 / 90 %): red for hot spots, blue for cold spots
  and a small grey dot for "not significant" (hidden unless *Show not significant*
  is ticked). Hot spots at 99% pulse slowly from zoom 14; the pulse stops with
  reduced motion, in print, and when more than 60 are in view.

Markers shrink as you zoom out (14 px from zoom 16 down to 6 px at zoom 12 and
below, where the rings disappear); clusters stay at most 30 px. Numbers inside
single discs (*Marker label*) appear from zoom 16. The sizes are set in
`frontend/lib/map/markerScale.ts`.

Hovering a disc enlarges it slightly; the selected establishment is larger with
stronger rings and drawn on top; filtered-out establishments are faded.

## Gi* hotspot layer

- Zoomed out, nearby discs of the **same class** merge into a numbered cluster
  (hot and cold never merge). Click a cluster to zoom in.
- Hover a disc for its card (type, name, coordinates, WCO in L/month, Gi* score).
  Click, tap, or press Enter or Space to pin the card: copy the coordinates, open
  **Details** (the Inspector) or **Route here**. Esc, × or a click on the map closes it.
- From zoom 17, names appear beside the selected, hovered and largest establishments.
- *Marker label* can put the WCO rank or L/month inside each disc.

The analysis produces four classes (Hot spot 99% and 95%, Cold spot 95%, not
significant); the legend lists all seven styles with their counts, so the 90%
classes and Cold spot 99% always show 0.

Basemaps are listed in `docs/basemaps.md`.

## Small visuals

Numbers with context are drawn as small visuals. Hover one, or reach it with
**Tab**, to see the exact value and where it comes from.

| Visual | Shows |
|---|---|
| **WCO bar** (thin bar under a volume) | The value relative to the largest establishment in the city. Dark green = high potential, light green = medium, grey = low. |
| **Potential meter** (three segments) | Collection potential from the hot-spot analysis: 3 = hot spot at p < 0.01, 2 = hot spot at p < 0.05, 1 = not a significant hot spot. |
| **Sparkline** | The last 12 recorded weeks (solid) and the forecast (dashed). Shown only when the records exist. |
| **Percentile marker** | Where the establishment sits among all establishments with records (0–100). |
| **Class mark** | Class colour and icon; the class name is in the tooltip. |
| **Class-mix bar, histogram** | Share of WCO by class, and how mean volumes are distributed (Overview, Area summary, WCO Generation). |
| **Stop timeline** | A route from its start through numbered stops, with each leg's distance. |

Panels are built from labelled boxes. Extra rows sit behind **More details**,
and method notes behind the **(i)** buttons. Tables show up to six columns;
**Columns** switches the others on (remembered in this browser).

## Modules

| Module | Use it to |
|---|---|
| **Overview** | See the city at a glance: the heat map, four key figures (click one to filter the map), the latest records, the next forecast period, recent routes, the strongest hot spots, and a PDF report. |
| **GIS Explorer** | Work with the map: tools at the bottom for Select (V), Pan (H), Measure (M), Drop pin (P), Draw area (A), Layers (L), Heat map (K) and Route planning (R); from tablet width up each tool shows its name. Press **?** for all shortcuts (Help & labels). Click a marker to open its Inspector. The Layers panel also saves named views and exports the map as a PDF. Administrators also get a *Live collectors* layer while location sharing is switched on. |
| **Establishments** | Browse, filter and sort the register in Map, Split or List view; add, edit, import, export; open WCO records and quality tests. |
| **WCO Generation** | See how mean weekly generation is distributed: histogram, by class, ranking and proportional symbols on the map. Click a bar or class to highlight those establishments. |
| **Forecasting** | Pick an establishment (map, search or the command bar) or keep the city total; choose 4, 8 or 13 weeks; read the summary and the model's held-out accuracy. Administrators and researchers can retrain the model. |
| **Route Optimization** | *Collector Finder* ranks nearby establishments by WCO and distance; *Multi-stop* orders a collection tour from a depot; *Point-to-point* gives the road distance between two establishments; *History* reloads saved routes. Routes can start live turn-by-turn navigation in a pop-up (minimise it to the next turn and time left). If the server allows it, navigation asks whether to share your live location with administrators; positions are kept 30 days. |
| **Analytics** | Six charts (class distribution, generation by barangay, weekly trend, forecast vs history, hot spots, saved-route efficiency). Click a bar to filter the map; the expand button shows a larger chart with its values. |
| **Data Management** | Import CSV or Excel files with a preview and validation before anything is saved; export establishments, weekly records, totals and quality tests; review all quality tests; check data health (missing records, missing addresses, possible duplicates, stale records, positions outside the city). |
| **Settings** | Units, default map colouring, start view, account and password, location-sharing status and *Delete my location history*, and clearing locally saved views. |
| **Administration** | (administrators) Users and roles, forecast model training, audit log. |

## Roles

| Role | Can |
|---|---|
| Admin | Everything, including users, roles, the audit log and deleting establishments. |
| Researcher | Add and edit establishments, WCO records and quality tests; import data; save routes; retrain the model. |
| Collector | Collector Finder, saved collection trips and live navigation, plus read-only views. |
| Viewer | Read-only access; routes can be planned but not saved. |

## Sharing a view

The GIS Explorer keeps the map position, layers, filters, drawn area, pin,
selection and compare tray in the page address. **Copy link to this view**
(account menu or Layers panel) gives a link that reopens exactly that view.

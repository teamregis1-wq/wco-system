# Collector Finder: ranking establishments by WCO volume and road distance

Implementation:
- `backend/app/services/collector_ranking.py` holds the scoring, as pure functions.
- `backend/app/routers/analysis.py` holds the endpoint and routing: `POST /api/v1/analysis/collector-ranking`, `POST /api/v1/routes/compute`, `POST /api/v1/routes/collection-route`.
- `frontend/components/routes/CollectorFinderPanel.tsx` is the user interface, in the Routes page's *Collector Finder* tab.

Tests:
- `backend/tests/test_collector_ranking.py` (scoring)
- `test_collector_ranking_api.py` (endpoint, with OSRM mocked)
- `test_collector_trip.py` (point-to-point routing and trips)

All numbers in §5 were produced by running the implementation.

---

## 1. Problem statement

A WCO collector in the field wants a direct answer to one question: *"I am at this point. Which food
establishment should I go to: the one nearest to me, the one with the most oil, or a balance of
the two?"*

The two goals pull against each other. The nearest establishment may hold little oil, and the
largest producer may be far away. The Collector Finder makes the trade-off explicit and adjustable:

- the collector sets a single weight *w* on a "Nearest ◀▶ Most WCO" slider;
- the system ranks the establishments around the collector's position on a composite score that
  combines WCO volume and **road** travel cost;
- the collector can then build a collection trip through the chosen establishments, optionally
  limited by vehicle capacity, and save it.

This is a **decision-support ranking**. It does not optimise a fleet, and it does not claim to find
an optimal tour (see §9).

## 2. Inputs

| Input | Source |
|---|---|
| Collector position (origin) | Map click, place search (OpenStreetMap Nominatim), dragging the pin, or the browser's location service. It must lie inside the study area (Batangas). |
| Establishment locations | `establishments.geom` (PostGIS `POINT`, SRID 4326) and `latitude`/`longitude` |
| WCO quantity | Weekly records in `wco_generation_records` (L/week). In this project all records are **synthetic** (generated), not measured. |
| Forecast (optional) | The active LSTM model's one-week-ahead prediction (see `docs/ML_TRAINING_AND_EVALUATION.md`) |
| Road distance and time | OSRM table service on the OpenStreetMap road network |

## 3. Pipeline

```
origin + parameters
   │
   ▼  1. Spatial pre-filter (PostGIS)
   │     active establishments with ST_DWithin(geography, origin, radius);
   │     type / barangay filters in SQL; the 50 nearest (straight line) are kept
   ▼  2. WCO quantity per candidate (the chosen "WCO basis")
   │     latest week | 4-week average | LSTM forecast for next week
   │     flags: stale_data, forecast_fallback, no_wco_data; min_wco_liters filter
   ▼  3. ONE OSRM table request: origin → all candidates (sources=0, distance + duration)
   │     unreachable candidates (no route) are excluded;
   │     if OSRM fails: straight line × 1.3 and an assumed speed  →  routing_source = "estimated"
   ▼  4. Scoring (pure function): min–max normalisation, weighted sum, tie-break
   ▼  5. Top N returned; result cached 5 min; query written to the audit log
   │
   ▼  (optional) Build trip: origin + selected establishments → nearest-neighbour tour
                 (capacity-aware) → stop order, km, minutes, liters, GeoJSON → save
```

**Step 2, WCO basis.** The three options:
- *Latest week* is the most recent weekly record.
- *4-week average* is the mean of the records in the four Monday–Sunday weeks ending at the latest
  record. Weeks without a record are left out rather than counted as zero.
- *Forecast* is the LSTM's prediction for the week after the latest record. An establishment with
  too little history for the model (fewer than 12 weeks, or fewer than 8 of the last 12 recorded),
  or a request made while no model exists, falls back to the latest week and is flagged
  `forecast_fallback`.

A candidate is flagged `stale_data` when its latest record's week ended more than 14 days ago.

**Step 3, one request.** All candidates go in a single OSRM table request (`sources=0`), which
returns a 1 × N row of road distances and durations. When there are more than 99 candidates, the
request is split into batches so each stays within OSRM's 100-coordinate limit. If any batch
fails, the whole response uses estimates, so a ranking never mixes road and estimated distances.

## 4. Scoring

Let *R* be the set of reachable candidates, *V<sub>i</sub>* the WCO quantity (L/week) of candidate
*i*, and *C<sub>i</sub>* its travel cost. The travel cost is the road distance in km, or the road
travel time in minutes when ranking by time.

```
volume_score_i    = (V_i − V_min) / (V_max − V_min)        most oil       → 1, least → 0
proximity_score_i = (C_max − C_i) / (C_max − C_min)        lowest cost    → 1, highest → 0
composite_i       = w · volume_score_i + (1 − w) · proximity_score_i,     0 ≤ w ≤ 1
```

The minima and maxima are taken over *R*.

- **Degenerate component.** If V<sub>max</sub> = V<sub>min</sub> (or C<sub>max</sub> = C<sub>min</sub>),
  including the case of a single candidate, that component is 1 for every candidate. It cannot tell
  the candidates apart, so it favours none of them.
- **Tie-break.** Equal composite scores are ordered by **liters per road kilometre**,
  L/km = V / max(km, 0.1) (more oil per km driven first), then by lower cost, then by id. The
  ordering is therefore fully deterministic. Scores are compared at 9 decimal places, so that
  mathematically equal scores tie despite floating-point rounding. The 0.1 km floor keeps the ratio
  finite when the collector is at the establishment's door.
- **Extremes.**
  - At *w* = 0 the composite score is the proximity score, so the order is **ascending road
    distance** (or time).
  - At *w* = 1 it is the volume score, so the order is **descending WCO**. Equal volumes then go
    nearest first, through the L/km tie-break.

This is a simple additive weighting (weighted-sum) model on min–max-normalised criteria, a standard
multi-attribute decision-making method.

## 5. Worked example (3 establishments)

The collector stands at the origin. OSRM reports:

| Establishment | WCO *V* (L/week) | Road distance *C* (km) | Road time (min) |
|---|---:|---:|---:|
| A | 20 | 1.0 | 2.5 |
| B | 90 | 3.0 | 6.0 |
| C | 50 | 6.0 | 11.0 |

**Normalisation.** V<sub>min</sub> = 20, V<sub>max</sub> = 90 (range 70); C<sub>min</sub> = 1, C<sub>max</sub> = 6 (range 5).

| | volume_score | proximity_score | L/km |
|---|---|---|---:|
| A | (20 − 20)/70 = **0** | (6 − 1)/5 = **1** | 20 / 1 = 20.00 |
| B | (90 − 20)/70 = **1** | (6 − 3)/5 = **0.6** | 90 / 3 = 30.00 |
| C | (50 − 20)/70 = **0.4286** | (6 − 6)/5 = **0** | 50 / 6 = 8.33 |

**Balanced, *w* = 0.5.**

| Rank | | composite = 0.5·volume + 0.5·proximity |
|---|---|---|
| 1 | B | 0.5·1 + 0.5·0.6 = **0.8000** |
| 2 | A | 0.5·0 + 0.5·1 = **0.5000** |
| 3 | C | 0.5·0.4286 + 0.5·0 = **0.2143** |

B is suggested first: it is the largest producer and only 3 km away.

**Slider at "Nearest", *w* = 0.** The scores are A = 1, B = 0.6, C = 0, so the order is **A, B, C**:
ascending road km (1, 3, 6).

**Slider at "Most WCO", *w* = 1.** The scores are B = 1, C = 0.4286, A = 0, so the order is
**B, C, A**: descending WCO (90, 50, 20).

**A tie, *w* = 2/7 ≈ 0.2857.**
- composite<sub>A</sub> = 1 − w = 5/7
- composite<sub>B</sub> = w + 0.6·(1 − w) = 5/7

A and B tie at 0.7143. The tie-break puts **B (30 L/km) ahead of A (20 L/km)**. C scores 0.1224.

**Ranking by travel time instead of distance (*w* = 0.5).** Times range from 2.5 to 11 min, so B's
proximity is (11 − 6)/8.5 = 0.5882 and its composite is 0.7941. The order stays B, A, C here, but
in general a short but slow road can move a candidate down.

**OSRM unavailable.** A candidate 2.0 km away in a straight line is estimated at
2.0 × 1.3 = **2.6 km** and 2.6 km ÷ 30 km/h = **5.2 min**. It is flagged `estimated_distance`.

**Note on relativity.** The scores are relative to the candidates in the response. Adding a 4th
establishment with 200 L would change V<sub>max</sub>, and with it every volume score.

## 6. Building a trip

The collector ticks establishments in the ranked list and presses **Build trip**. The selection goes
to the existing nearest-neighbour route generator. The collector's position is the depot, and the
trip **returns to the depot**.

- **Without a capacity:** from the current point, go to the nearest unvisited selected
  establishment by road distance, and repeat until all are visited.
- **With a vehicle capacity *Q*:** from the current point, go to the nearest unvisited
  establishment **whose volume still fits** (load + V ≤ Q). Establishments that never fit are
  returned as *unassigned* ("larger than the vehicle capacity" or "does not fit in the remaining
  capacity").

**Example.** Stops are 1, 2 and 3 km north of the origin with 50, 40 and 30 L, and Q = 80 L.
1. Visit the 50 L stop (load 50).
2. The next nearest stop (40 L) would make 90 > 80, so skip it.
3. Visit the 30 L stop (load 80 = 100 % of capacity).
4. Return to the origin.

The 40 L stop is left for another trip. The total distance is 1 + 2 + 3 = 6 km.

The trip response gives:
- the stop order with per-leg and cumulative km and cumulative liters
- the total km, the estimated minutes (total km ÷ 30 km/h) and the total liters
- the % of capacity used and the unassigned stops
- the road geometry, both as `[[lat, lng]]` and as a GeoJSON `LineString`

A trip is saved to the shared route history with the existing `saved_routes` table: the origin is
stored as the depot, the stops in `stops_json`, and the capacity and basis in the route name. No
database migration was needed.

## 6a. Road routes: Fastest vs Shortest

*Full description, live navigation and limitations: [routing_navigation.md](routing_navigation.md).*

Routing uses our own OSRM servers (`osrm/README.md`), built from OpenStreetMap for Batangas City
plus a ~5 km buffer:

| Server | Profile | Optimises | Variable |
|---|---|---|---|
| fastest | stock `car.lua` (weight "routability" ≈ travel time) | time | `OSRM_FASTEST_URL` (default: `OSRM_BASE_URL`) |
| shortest | `car.lua` with `weight_name = 'distance'` | distance | `OSRM_SHORTEST_URL` (optional) |

When the collector selects a ranked establishment, the app calls
`POST /routes/compute?origin_lat=…&origin_lng=…&target_id=…&mode=both`:

1. **Snap.** The collector's position is snapped to the nearest routable road (OSRM `nearest`), and
   the snapped point is returned.
2. **Fastest.** The fastest server returns its route and up to 3 alternatives
   (`overview=full&geometries=geojson&steps=true&alternatives=3`). *Fastest* is the one with the
   lowest travel time.
3. **Shortest.**
   - If `OSRM_SHORTEST_URL` is set, its route is the **exact** shortest road path under the car
     rules (`shortest_method = "exact"`).
   - Otherwise, or if that server is down, *Shortest* is the alternative with the smallest
     distance (`shortest_method = "approximate"`). This is **not guaranteed** to be the shortest
     possible path, and the UI says so.
4. **Per route:** GeoJSON geometry, km, minutes, and turn-by-turn steps (maneuver type, modifier,
   street, distance, duration, location).
5. **Connectors.** If a pin is more than 30 m from where the road route starts or ends, a separate
   dashed **connector** is drawn. This is typically the last stretch from the road to a shop
   inside a compound.
6. **Identical routes.** If both options are the same path, a single route labelled
   **"Fastest & shortest"** is shown.
7. **Caching.** Results are cached for 2 minutes per (rounded origin, establishment, mode).

On the map, **Fastest is a solid blue line** and **Shortest a dashed magenta line**. The chosen one
is bold and the other dimmed. **Every route drawn is road geometry from OSRM.** If no road route
can be computed, nothing is drawn (no straight-line substitute), and the card offers *Retry*.

The ranking's "road km" and the trips use the **fastest** server: a candidate's road distance is the
length of its fastest route, not the shortest possible distance.

## 7. Parameters and defaults

**Request** (`POST /api/v1/analysis/collector-ranking`):

| Parameter | Default | Allowed | Meaning |
|---|---|---|---|
| `origin_lat`, `origin_lng` | — (required) | inside the study area | collector position |
| `top_n` | 10 | 1–50 | number of results returned |
| `search_radius_km` | 10 | > 0, ≤ 50 | straight-line pre-filter radius |
| `weight_volume` (*w*) | 0.5 | 0–1 | 0 = nearest only, 1 = most WCO only |
| `wco_basis` | `latest_week` | `latest_week`, `avg_4_weeks`, `forecast_next_week` | how *V* is chosen |
| `min_wco_liters` | 0 | ≥ 0 | drop candidates below this volume |
| `establishment_types` | all | `restaurant`, `fast_food`, `fried_food` (the former `food_manufacturer` is still accepted) | type filter |
| `barangays` | all | names (case-insensitive) | barangay filter |
| `cost_metric` | `distance` | `distance`, `duration` | proximity uses road km or road minutes |

Unknown fields are rejected (HTTP 422), not ignored.

**Server settings** (environment variables; all optional):

| Variable | Default | Meaning |
|---|---|---|
| `OSRM_BASE_URL` | `https://router.project-osrm.org` | fallback routing server (public demo server: fair use, no SLA) |
| `OSRM_FASTEST_URL` | — (uses `OSRM_BASE_URL`) | our fastest server (car profile); all routing |
| `OSRM_SHORTEST_URL` | — (approximate shortest) | our shortest server (car-shortest profile) |
| `ROUTE_CACHE_TTL_SECONDS` | 120 | cache for point-to-point route options |
| `ROUTE_CONNECTOR_MIN_M` | 30 | pin ↔ road gap that gets a dashed connector |
| `COLLECTOR_OSRM_TIMEOUT_SECONDS` | 4 | give up on OSRM after this long and use estimates |
| `COLLECTOR_CIRCUITY_FACTOR` | 1.3 | road ≈ straight line × this when OSRM is down |
| `ROUTE_AVG_SPEED_KMH` | 30 | speed for estimated times and for trip duration |
| `COLLECTOR_MAX_CANDIDATES` | 50 | pre-filter keeps at most this many nearest establishments |
| `COLLECTOR_DEFAULT_TOP_N` | 10 | default for `top_n` |
| `COLLECTOR_DEFAULT_RADIUS_KM` / `COLLECTOR_MAX_RADIUS_KM` | 10 / 50 | default and maximum radius |
| `COLLECTOR_DEFAULT_WEIGHT_VOLUME` | 0.5 | default *w* |
| `COLLECTOR_STALE_DAYS` | 14 | `stale_data` threshold |
| `COLLECTOR_CACHE_TTL_SECONDS` | 300 | cache lifetime for road-distance results |
| `COLLECTOR_ESTIMATED_CACHE_TTL_SECONDS` | 60 | cache lifetime for estimated results |
| `COLLECTOR_ORIGIN_DECIMALS` | 4 | origin rounding (≈ 11 m) for caching and computation |

## 8. Fallback behaviour

| Situation | What happens | How it is shown |
|---|---|---|
| OSRM times out, errors, rate-limits or returns a malformed answer | All candidates use straight line × 1.3 and 30 km/h | `routing_source = "estimated"`, `estimated_distance` flag on every row, orange "Estimated distances" banner, and a warning with the reason (e.g. "timeout", "HTTP 429"). Cached for only 60 s so road distances return soon. |
| OSRM finds no road to a candidate | The candidate is excluded before scoring | `excluded_unreachable` count and a warning |
| No forecast model, or too little history (forecast basis) | Latest week used | `forecast_fallback` flag and a warning |
| Latest record older than 14 days | Still ranked | `stale_data` flag ("Stale" badge) |
| Establishment has no records | V = 0 | `no_wco_data` flag |
| No establishment matches | Empty list, not an error | Message suggesting a larger radius or fewer filters |
| Route geometry unavailable (trip or point-to-point) | **Nothing is drawn** (no straight-line substitute); distances shown are estimates | "Road route unavailable" message with *Retry*; `routing_source = "unavailable"`, `geometry_geojson = null` |
| Shortest server unavailable | Shortest approximated from the fastest server's alternatives | `shortest_method = "approximate"`, a note on the card and a warning |
| OSRM `nearest` fails | The route's own snapped start is used | Route still drawn |
| Nothing fits the vehicle capacity | HTTP 422 with the smallest volume | Error message |

## 9. Limitations

1. **The nearest-neighbour trip is a heuristic and is not globally optimal.** Greedy nearest-neighbour
   construction can produce tours noticeably longer than the optimum, and no worst-case bound close
   to optimal is guaranteed. The capacity rule is also greedy:
   - It may leave capacity unused that a different selection would have filled.
   - It plans one vehicle and one trip only. It does not solve the capacitated vehicle-routing
     problem (CVRP).
   - The tour always returns to the starting point.
2. **The pre-filter uses straight-line distance.** Because road distance is never shorter than the
   straight line, no establishment within the radius *by road* is wrongly excluded. However:
   - Results can have a road distance larger than the radius.
   - Only the 50 straight-line-nearest establishments are scored. A large producer just beyond them
     cannot appear even when a high *w* would favour it. The response warns when this limit was
     reached.
3. **Scores are relative.** Min–max normalisation depends on the current candidate set. Changing the
   radius or filters can change every score, and can reverse the order of two establishments (rank
   reversal). The scores rank options; they are not absolute measures of value or cost.
4. **Data freshness and meaning of volumes.**
   - WCO quantities are weekly **generation** estimates, not the oil waiting at the door. What is
     available depends on when the establishment was last collected, and the system does not record
     collections. For the same reason, "skip recently collected" is not available.
   - All volumes in this project are **synthetic**, and forecasts come from a model trained on
     synthetic data. Rankings demonstrate the method, not real conditions in Batangas City.
   - Results are cached for up to 5 minutes. Data edits clear the cache immediately; activating a
     newly trained model does not.
5. **Travel times.**
   - Ranking times come from OSRM's routing profile, which assumes free-flowing traffic and no
     congestion or road closures.
   - Trip durations use a constant 30 km/h and exclude time spent at each stop, so the two can
     differ for the same leg.
   - OSRM snaps points to the nearest road, which may not be the actual entrance.
6. **Estimated distances are assumptions.** The 1.3 circuity factor and 30 km/h speed are not
   calibrated for Batangas City. They should be measured locally (for example, by comparing OSRM
   road distances with straight-line distances for the study's establishments) or justified from
   literature.
7. **External services and routing coverage.**
   - Our OSRM servers cover only the bounding box `120.92,13.50,121.22,13.90` (Batangas City + ~5 km).
     Points outside it get no route.
   - The map data is whatever OpenStreetMap had when the image was built. Missing roads or wrong
     one-way tags appear in the routes, so rebuild periodically.
   - "Shortest" is approximate unless the car-shortest server is deployed.
   - The fallback public OSRM and Nominatim servers have fair-use policies and no service guarantee.
   - "Use my location" requires HTTPS (or localhost) and the user's permission, and its accuracy
     depends on the device.
8. **Precision.** The origin is rounded to about 11 m. The audit log stores it at about 100 m,
   which is enough for oversight without recording precise positions.

## 10. Verification

The automated tests check, among other things:
- the hand-calculated scores
- that *w* = 0 gives ascending distance and *w* = 1 gives descending volume, on random data
- the tie-break, including the floating-point tie in §5
- that unreachable candidates do not affect the other candidates' scores
- the OSRM fallback on timeout, connection failure, HTTP 429 and malformed responses
- batching beyond the 100-point limit, the cache and audit log, and the role permissions
- the capacity example in §6, and saving and reloading a trip

Run them with `cd backend && ./venv/bin/python -m pytest` (Windows: `.\venv\Scripts\python -m pytest`).

## References (verify before citing)

- Rosenkrantz, D. J., Stearns, R. E., & Lewis, P. M. (1977). An analysis of several heuristics for
  the traveling salesman problem. *SIAM Journal on Computing*, 6(3), 563–581. Worst-case behaviour
  of nearest-neighbour tours.
- Hwang, C.-L., & Yoon, K. (1981). *Multiple Attribute Decision Making: Methods and Applications*.
  Springer. Simple additive weighting and normalisation.
- Ballou, R. H., Rahardja, H., & Sakai, N. (2002). Selected country circuity factors for road travel
  distance estimation. *Transportation Research Part A*, 36(9), 805–813. Road-to-straight-line
  distance ratios.
- Luxen, D., & Vetter, C. (2011). Real-time routing with OpenStreetMap data. *Proc. 19th ACM
  SIGSPATIAL GIS*, 513–516. OSRM.

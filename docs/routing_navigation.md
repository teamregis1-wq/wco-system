# Road routing (Fastest vs Shortest) and live navigation

Companion to [collector_ranking.md](collector_ranking.md). That document covers *which*
establishment to visit; this one covers *how to get there*.

| Part | Implementation |
|---|---|
| Routing servers | `osrm/` (Dockerfile, build scripts, Railway deploy, see `osrm/README.md`) |
| Route options (Fastest / Shortest) | `backend/app/routers/analysis.py` (`POST /routes/compute?mode=…`), `backend/app/services/route_options.py` |
| Choice card and map lines | `frontend/components/routes/RouteChoiceCard.tsx`, `frontend/components/map/RouteMapView.tsx` |
| Live navigation | `frontend/lib/routing/useLiveNavigation.ts` (logic), `frontend/lib/routing/nav-geo.ts` (geometry, instructions), `frontend/components/routes/LiveNavigation.tsx` (fullscreen UI) |
| Tests | `backend/tests/test_route_modes.py` (17, OSRM mocked), `frontend/lib/__tests__/nav-geo.test.ts` (11) |

---

## 1. Routing servers and profiles

All routing uses **OSRM** (Open Source Routing Machine) on **OpenStreetMap** data for Batangas City
plus a ~5 km buffer (bounding box `120.92,13.50,121.22,13.90`), preprocessed with the Multi-Level
Dijkstra (MLD) pipeline.

OSRM finds the path that minimises a profile's **weight**. Two profiles are built from the same
map:

| Server | Profile | Weight minimised | Meaning |
|---|---|---|---|
| **fastest** (`OSRM_FASTEST_URL`) | stock `car.lua` | `routability`: travel time from the profile's road speeds, plus penalties for roads a car should avoid (e.g. service roads, restricted access) | quickest drive |
| **shortest** (`OSRM_SHORTEST_URL`) | `car-shortest.lua` = `car.lua` with `weight_name = 'distance'` | metres | shortest drivable path |

Both profiles apply the **same car rules**: one-way streets, turn restrictions, and roads a car may
use. Only the objective differs. Both also report the route's real **duration** from the profile's
speeds, so a shortest route still shows a realistic travel time.

Because both profiles allow exactly the same paths, the exact shortest route can never be longer
than the fastest route (**Shortest km ≤ Fastest km**). The approximate method below has the same
property by construction.

### Approximate fallback
Without a shortest server (or while it is down), the fastest server is asked for up to 3
**alternative** routes (`alternatives=3`):

- **Fastest** = the alternative with the lowest duration.
- **Shortest** = the alternative with the smallest distance. It is reported as
  `shortest_method = "approximate"`, and the UI notes that it is not guaranteed to be the shortest
  possible path.

If OSRM returns no alternatives, both are the same route, labelled **"Fastest & shortest"**.

### One request, step by step (`POST /routes/compute?origin_lat&origin_lng&target_id&mode=both`)
1. **Snap the origin.** OSRM `nearest` moves the collector's position onto the nearest routable
   road; the snapped point is returned.
2. **Fastest server:** `route` with `overview=full&geometries=geojson&steps=true` (+ `alternatives=3`).
3. **Shortest server** (if configured): the same request, without alternatives.
4. **Each route returned has:**
   - its geometry as a GeoJSON LineString (every road vertex)
   - `distance_km` and `duration_min`
   - turn-by-turn `steps`: maneuver type, modifier, street name or ref, distance, duration and
     location
5. **Connectors.** If the collector's pin or the establishment's pin is more than 30 m from where
   the road route starts or ends, a separate **dashed connector** is returned. This is typically the
   walk from the road to a shop inside a compound.
6. **Identical routes.** Fastest and Shortest are compared by geometry (to ~1 m), or by distance and
   time within 5 m and 3 s. If they match, `identical = true`.
7. **Caching.** Results are cached for 2 minutes per (origin rounded to ~11 m, establishment,
   mode).

**No straight lines are drawn.** Every line on every map is OSRM road geometry, and this includes
built trips. If no road route can be computed, the response says `routing_source = "unavailable"`.
No line is drawn and the card offers *Retry*, so nothing is passed off as a route.

## 2. Live navigation pipeline

```
watchPosition (high accuracy, maximumAge 1 s, timeout 10 s)
   │  drop fixes with accuracy > 50 m ("Weak GPS" chip)
   ▼
snap the fix onto the route line  ──► offset from the route (m), distance travelled along it (m)
   │
   ├─► progress: traveled part (grey) / remaining part (route colour)
   │             remaining km = route length − distance travelled
   │             remaining time = unfinished share of the current step + later steps' OSRM durations
   │             arrival clock time = now + remaining time
   ├─► turn-by-turn: current step = last maneuver already passed;
   │             banner = next maneuver + distance to it ("In 200 m, turn left onto P. Burgos St.")
   │             voice (optional): ~400 m before and ~60 m before each maneuver
   ├─► off-route: offset > 40 m on 3 consecutive fixes → new route from the current position,
   │             same preference (fastest/shortest), at most once per 15 s ("Rerouting…")
   └─► arrival: within 30 m of the destination → "You've arrived at <name>"
                 → open that establishment's WCO records (new tab)
                 → trips: continue to the next stop ("Stop 2 of 4")
```

**Snapping.** Each fix is projected onto every segment of the route in a local flat
(equirectangular) frame, and the nearest projection is kept. At city scale this is accurate to well
under a metre.

**Heading.** The arrow uses the GPS heading while moving. Otherwise it uses the bearing between the
last two fixes that are more than 3 m apart.

**Device features:**
- The Screen Wake Lock keeps the display on, and is requested again whenever the page becomes
  visible.
- Location needs HTTPS; without it, a clear message is shown.
- Permission denied and GPS unavailable each have their own message.
- The location watch, wake lock and speech are all released when navigation ends.

**Simulate drive** (for testing and demonstrations) replaces GPS with a position that moves along the
route every second, at the route's average speed × 1, 3 or 10. **Drift off route** moves it 80 m to
the side to demonstrate rerouting.

**Thresholds** (constants in `useLiveNavigation.ts`): ignore fixes > 50 m; off-route > 40 m for
3 fixes; reroute ≤ once per 15 s; arrival ≤ 30 m.

## 3. Limitations

1. **No live traffic.** OSRM uses fixed speeds per road type from the profile. It does not know
   about congestion, accidents, road works, floods or closures. "Fastest" and every arrival time
   assume free-flowing traffic, so actual times in Batangas City at peak hours will be longer.
2. **The browser is not a native navigation app.**
   - When the screen turns off or the browser is in the background, the browser **pauses GPS
     updates**. This is especially true on iPhones. Navigation resumes when the page is visible
     again, then reroutes if needed.
   - The wake lock reduces screen-off events but is not supported everywhere, and battery-saver
     modes can refuse it. A "Screen may sleep" chip is shown in that case.
   - The map is north-up; Leaflet does not rotate the map with your heading.
   - There is no lane guidance, speed-limit display or offline mode.
3. **OpenStreetMap completeness in Batangas City.** Routes can only use roads that are mapped:
   - Missing alleys or barangay roads, wrong one-way tags, missing turn restrictions or wrong road
     classes all show up directly in the routes.
   - Rural barangays and new subdivisions are the most likely to be incomplete.
   - The servers only contain data up to their last build, so rebuild periodically (`osrm/README.md`).
   - Points outside the bounding box get no route.
4. **GPS accuracy.**
   - Phone GPS is typically 3–10 m in the open, and worse between tall buildings, under roofs or
     indoors. Fixes worse than ±50 m are ignored, which can make the dot pause.
   - With 30–40 m thresholds, a poor fix can briefly trigger "off-route" (3 consecutive fixes are
     required) or arrival slightly early or late.
   - Snapping to the route hides small errors but can put the dot on the wrong road at junctions
     of parallel roads.
5. **The car profile only.** Motorcycles and tricycles can use roads and shortcuts that cars cannot.
   Their routes and times would need a custom profile.
6. **The approximate shortest route** (without the shortest server) is only the shortest of at most
   3–4 candidate routes, not the shortest possible path.
7. **Rerouting needs the network.** Each reroute is a server request, so with no mobile data the
   old route stays on screen.

## 4. How it was tested
- **Backend** (`test_route_modes.py`, OSRM mocked at the HTTP layer):
  - both modes and the shortest-only mode
  - exact and approximate shortest, and the shortest server failing
  - identical routes, connectors above and below 30 m, and nearest failing
  - the fastest server down (nothing drawn), malformed responses, and the cache
  - the original request form staying unchanged
  - every request asks for `overview=full&geometries=geojson&steps=true`
- **Frontend** (`nav-geo.test.ts`): distance and bearing, snapping (beside, before and after the
  route), splitting, step lookup, remaining time, instruction wording, distance formatting, icons.
- **Not automated:** behaviour with real phone GPS, voice and wake lock. These are checked by hand
  (see the verification steps given with this feature).

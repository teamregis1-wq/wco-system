# Self-hosted OSRM for WCO Atlas (Batangas City)

The public demo server (`router.project-osrm.org`) is best-effort, forbids heavy use, and only
optimises for **time**. This folder builds our own routing servers from OpenStreetMap:

| Image | Profile | Optimises | Used for | Backend variable |
|---|---|---|---|---|
| `wco-osrm:car` | stock `car.lua` (weight `routability` ≈ travel time) | time | all routing: Collector Finder tables, trips, **Fastest** | `OSRM_FASTEST_URL` |
| `wco-osrm:car-shortest` | `car.lua` with `weight_name = 'distance'` | distance | **Shortest** | `OSRM_SHORTEST_URL` |

Both images use **OSRM v5.27.1** (`ghcr.io/project-osrm/osrm-backend`) and the **MLD** pipeline
(`osrm-extract → osrm-partition → osrm-customize`). The processed graph is baked into the image,
so a container starts in seconds and needs no volume.

## What the build does
1. **Downloads** the Philippines extract from Geofabrik
   (`https://download.geofabrik.de/asia/philippines-latest.osm.pbf`). The build scripts download
   it once into `data/` (gitignored); a fresh clone downloads it during the image build.
2. **Clips** it with `osmium extract --strategy smart` to the bounding box
   **`120.92,13.50,121.22,13.90`** (lng_min, lat_min, lng_max, lat_max). That is Batangas City,
   including Verde Island, plus a ~5 km buffer.
3. **Profiles:**
   - `car` is the image's stock `/opt/car.lua`.
   - `car-shortest` is generated at build time from that same file, with only the line
     `weight_name = 'routability'` changed to `weight_name = 'distance'`.
   - The build **fails** if that substitution did not happen, so a future OSRM version can't
     silently produce a "shortest" server that still optimises time.
4. **Preprocesses** with MLD and starts `osrm-routed --algorithm mld` on `$PORT` (default 5000),
   with `--max-table-size 1000 --max-viaroute-size 500 --max-alternatives 3`.

Change the area with `--build-arg BBOX=…`, or the `BBOX` environment variable / `-Bbox` parameter
of the scripts. Points outside the box get no route: the backend then reports
"Road route unavailable" and draws nothing.

## Build and run locally (needs Docker Desktop)
```bash
cd osrm
./build.sh --run          # macOS / Linux / Git Bash
```
```powershell
cd osrm
.\build.ps1 -Run          # Windows PowerShell
```
This starts **fastest on http://localhost:5001** and **shortest on http://localhost:5002**. The first
build downloads about 0.5 GB and takes a few minutes; later builds reuse `data/`.

Then point the backend at them in `backend/.env` and restart uvicorn:
```
OSRM_FASTEST_URL=http://localhost:5001
OSRM_SHORTEST_URL=http://localhost:5002
```

**Smoke test** (SM City Batangas → Batangas City Hall). Both should return `"code":"Ok"`, and the
shortest server's `distance` should be ≤ the fastest server's:
```bash
curl "http://localhost:5001/route/v1/driving/121.0688,13.7559;121.0583,13.7565?overview=false"
curl "http://localhost:5002/route/v1/driving/121.0688,13.7559;121.0583,13.7565?overview=false"
curl "http://localhost:5001/nearest/v1/driving/121.0583,13.7565"
```

## Deploy on Railway (two services)
Each profile runs as its own Railway service, built from this folder.

1. In your Railway project: **New → GitHub Repo →** this repository. Create the service twice and
   name them `wco-osrm-fastest` and `wco-osrm-shortest`.
2. For **each** service, in **Settings**:
   - **Root Directory:** `osrm`. `railway.json` selects the Dockerfile and sets a health check on
     `/nearest/v1/driving/121.0583,13.7565`.
   - **Variables:**
     - `wco-osrm-fastest`: `PROFILE=car`
     - `wco-osrm-shortest`: `PROFILE=car-shortest`

     Railway passes service variables to the Dockerfile's `ARG PROFILE`.
   - **Networking → Generate Domain** gives a public `https://…up.railway.app` URL. To keep OSRM
     off the public internet, the backend can instead use the private URL
     `http://wco-osrm-fastest.railway.internal:<PORT>`. Set `PORT=5000` on the OSRM service so the
     port is known.
   - **Resources:** the clipped Batangas graph is small (expect well under 512 MB of RAM at
     runtime). Building needs more while the Philippines extract is clipped.
3. On the **backend** service, add the two variables and redeploy:
   ```
   OSRM_FASTEST_URL=https://wco-osrm-fastest-production.up.railway.app
   OSRM_SHORTEST_URL=https://wco-osrm-shortest-production.up.railway.app
   ```
   Leaving `OSRM_SHORTEST_URL` empty is allowed. "Shortest" is then the shortest of the fastest
   server's alternative routes, and the API reports `"shortest_method": "approximate"`.
4. Verify: the backend's `POST /api/v1/routes/compute?origin_lat=13.7565&origin_lng=121.0583&target_id=<id>&mode=both`
   should return `"routing_source":"osrm"` and `"shortest_method":"exact"`.

**Alternative: prebuilt images.** If a Railway build is too slow, build locally and push to a
registry:
```bash
REGISTRY=ghcr.io/<you> ./build.sh --push
```
Then create the Railway services from **Docker Image** `ghcr.io/<you>/wco-osrm:car` and `…:car-shortest`.

## Updating the map data
OpenStreetMap changes daily. To refresh the road network, delete
`data/philippines-latest.osm.pbf` and rebuild, or redeploy on Railway, which always downloads
the latest extract. Routes are only as good as OSM's Batangas City data: wrong one-way tags or
missing roads appear in the routes too.

## Licences
- OSRM: BSD 2-Clause.
- Map data © OpenStreetMap contributors, ODbL. Keep the "© OpenStreetMap contributors"
  attribution that the map already shows.
- Geofabrik extracts are free. Please don't download them more often than needed.

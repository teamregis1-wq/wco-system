"""Produce the worked examples for the routing guide from the running system.

Usage:
    set ATLAS_EMAIL=... & set ATLAS_PASSWORD=...      (an admin/researcher/collector login)
    python -I run_examples.py <api base, e.g. http://127.0.0.1:8001/api/v1>

Writes examples.json next to this file. Everything comes from the real endpoints
(collector ranking, trip, fastest/shortest route) plus ONE OSRM distance-table
request used to measure how far nearest-neighbour tours are from the optimum.
The establishment coordinates come from docs/official-dataset/establishments_final.csv;
rows still on a temporary placeholder pin are kept out of the examples.
"""
import csv
import itertools
import json
import math
import os
import random
import statistics
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATASET = HERE.parents[1] / "official-dataset" / "establishments_final.csv"
OSRM = "https://router.project-osrm.org"   # the server the backend uses when OSRM_FASTEST_URL is unset
UA = "ATLAS-WCO-routing-doc/1.0 (academic research prototype)"
base = sys.argv[1].rstrip("/")


def call(method, path, body=None, form=False, token=None):
    data, headers = None, {}
    if body is not None:
        data = urllib.parse.urlencode(body).encode() if form else json.dumps(body).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded" if form else "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(base + path, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read())


def hav_km(a, b):
    dlat, dlng = math.radians(b[0] - a[0]), math.radians(b[1] - a[1])
    h = math.sin(dlat / 2) ** 2 + math.cos(math.radians(a[0])) * math.cos(math.radians(b[0])) * math.sin(dlng / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(min(1.0, h)))


tok = call("POST", "/auth/login", {"username": os.environ["ATLAS_EMAIL"], "password": os.environ["ATLAS_PASSWORD"]},
           form=True)["access_token"]
ests_api = call("GET", "/establishments", token=tok)
by_code = {e["wco_code"]: e for e in ests_api}
final = list(csv.DictReader(DATASET.open(encoding="utf-8")))
placeholder = {r["wco_code"] for r in final if r["coord_method"] == "placeholder"}
real = [r for r in final if r["wco_code"] not in placeholder and r["wco_code"] in by_code]

# Origin: centre of the pinned establishments in Alangilan (away from the placeholder ring).
alg = [r for r in real if (r["barangay"] or "").lower() == "alangilan"]
origin = (round(statistics.mean(float(r["latitude"]) for r in alg), 4),
          round(statistics.mean(float(r["longitude"]) for r in alg), 4))
ring = (13.7565, 121.0583)
RADIUS = 2.0
assert hav_km(origin, ring) > RADIUS + 0.3, "origin too close to the placeholder ring"
out = {"origin": {"lat": origin[0], "lng": origin[1], "label": f"centre of the {len(alg)} pinned Alangilan establishments"},
       "radius_km": RADIUS}

# 1. Collector ranking at three slider positions.
out["ranking"] = {}
for w in (0.0, 0.5, 1.0):
    r = call("POST", "/analysis/collector-ranking", {
        "origin_lat": origin[0], "origin_lng": origin[1], "search_radius_km": RADIUS, "top_n": 8,
        "weight_volume": w, "wco_basis": "latest_week", "cost_metric": "distance"}, token=tok)
    out["ranking"][str(w)] = r
    time.sleep(1.2)
rank = out["ranking"]["0.5"]
assert rank["routing_source"] == "osrm", rank["warnings"]
# Every scored candidate at w = 0.5 (top_n = 50), to show the min-max inputs of the scores.
out["ranking_all"] = call("POST", "/analysis/collector-ranking", {
    "origin_lat": origin[0], "origin_lng": origin[1], "search_radius_km": RADIUS, "top_n": 50,
    "weight_volume": 0.5, "wco_basis": "latest_week", "cost_metric": "distance"}, token=tok)
time.sleep(1.2)

# 2. Trip through the top 5 (w = 0.5): without and with a capacity.
top5 = [x["establishment_id"] for x in rank["results"][:5]]
trip_req = {"depot_lat": origin[0], "depot_lng": origin[1], "depot_name": "Collector position",
            "establishment_ids": top5, "wco_basis": "latest_week"}
out["trip"] = call("POST", "/routes/collection-route", trip_req, token=tok)
time.sleep(1.2)
cap = round(sum(s["wco_liters"] for s in out["trip"]["stops"]) * 0.7, -1)
out["trip_capacity"] = call("POST", "/routes/collection-route", {**trip_req, "vehicle_capacity_liters": cap}, token=tok)
time.sleep(1.2)

# 2b. A city-scale trip: the 8 highest-volume establishments within 6 km (w = 1).
wide = call("POST", "/analysis/collector-ranking", {
    "origin_lat": origin[0], "origin_lng": origin[1], "search_radius_km": 6.0, "top_n": 8,
    "weight_volume": 1.0, "wco_basis": "latest_week", "cost_metric": "distance"}, token=tok)
time.sleep(1.2)
out["ranking_wide"] = wide
out["trip_wide"] = call("POST", "/routes/collection-route", {
    "depot_lat": origin[0], "depot_lng": origin[1], "depot_name": "Collector position",
    "establishment_ids": [x["establishment_id"] for x in wide["results"]], "wco_basis": "latest_week"}, token=tok)
time.sleep(1.2)

# 3. Fastest vs shortest to the top-ranked establishment.
first = rank["results"][0]["establishment_id"]
q = urllib.parse.urlencode({"origin_lat": origin[0], "origin_lng": origin[1], "target_id": first, "mode": "both"})
p2p = call("POST", f"/routes/compute?{q}", token=tok)
for k in ("geometry", "geometry_geojson"):
    p2p.pop(k, None)
for opt in (p2p.get("routes") or {}).values():
    opt["n_vertices"] = len(opt["geometry"]["coordinates"])
    opt.pop("geometry")
out["p2p"] = p2p

# 4. Nearest-neighbour vs optimal tour on real road distances (one OSRM table request).
pool = sorted(real, key=lambda r: hav_km(origin, (float(r["latitude"]), float(r["longitude"]))))[:60]
pts = [origin] + [(float(r["latitude"]), float(r["longitude"])) for r in pool]
coords = ";".join(f"{lng},{lat}" for lat, lng in pts)
req = urllib.request.Request(f"{OSRM}/table/v1/driving/{coords}?annotations=distance", headers={"User-Agent": UA})
with urllib.request.urlopen(req, timeout=60) as r:
    table = json.loads(r.read())
assert table["code"] == "Ok"
D = table["distances"]


def cost(i, j):
    v = D[i][j]
    return v if v is not None else hav_km(pts[i], pts[j]) * 1000.0


def nn(nodes):
    """Same rule as app.routers.analysis._nn_order (no capacity): nearest next, ties to lower index."""
    cur, left, order = 0, set(nodes), []
    while left:
        nxt = min(left, key=lambda j: (cost(cur, j), j))
        order.append(nxt); left.remove(nxt); cur = nxt
    return order


def length(order):
    seq = [0] + list(order) + [0]
    return sum(cost(a, b) for a, b in zip(seq, seq[1:]))


rng = random.Random(20261206)
K, TRIALS = 7, 40
gaps, rows = [], []
for t in range(TRIALS):
    nodes = rng.sample(range(1, len(pts)), K)
    nn_len = length(nn(nodes))
    best = min(length(p) for p in itertools.permutations(nodes))
    gap = (nn_len - best) / best * 100
    gaps.append(gap)
    rows.append({"trial": t + 1, "nn_km": round(nn_len / 1000, 3), "optimal_km": round(best / 1000, 3), "gap_pct": round(gap, 2)})
out["nn_vs_optimal"] = {
    "stops_per_trial": K, "trials": TRIALS, "pool": len(pool), "seed": 20261206,
    "osrm_server": OSRM, "matrix_size": len(pts),
    "mean_gap_pct": round(statistics.mean(gaps), 2), "median_gap_pct": round(statistics.median(gaps), 2),
    "max_gap_pct": round(max(gaps), 2), "optimal_found_by_nn": sum(g < 1e-9 for g in gaps),
    "rows": rows,
}
# Cross-check: the replica gives the same visiting order as the API trip for the same stops.
api_ids = [s["establishment_id"] for s in out["trip"]["stops"]]
idx = {by_code[r["wco_code"]]["id"]: k + 1 for k, r in enumerate(pool)}
if all(i in idx for i in api_ids):
    replica = nn([idx[i] for i in api_ids])
    out["replica_matches_api_order"] = [idx[i] for i in api_ids] == replica
else:
    out["replica_matches_api_order"] = None  # a trip stop is outside the 60-establishment pool
out["generated_at"] = time.strftime("%Y-%m-%d %H:%M")
(HERE / "examples.json").write_text(json.dumps(out, indent=1, default=str), encoding="utf-8")
print("origin", origin, "| ranking", len(rank["results"]), "results, routing", rank["routing_source"],
      "| trip", len(api_ids), "stops", out["trip"]["total_distance_km"], "km, basis", out["trip"]["distance_basis"],
      "| capacity", cap, "L ->", len(out["trip_capacity"]["stops"]), "stops,", len(out["trip_capacity"]["unassigned"]), "unassigned",
      "| p2p", p2p.get("routing_source"), p2p.get("shortest_method"),
      "| NN gap mean", out["nn_vs_optimal"]["mean_gap_pct"], "% max", out["nn_vs_optimal"]["max_gap_pct"], "%")

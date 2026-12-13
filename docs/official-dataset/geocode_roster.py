"""Geocode roster_draft.csv with OpenStreetMap Nominatim (approved by the team).

Usage:  python -I geocode_roster.py
Input:  roster_draft.csv
Output: geocode_results.csv, geocode_cache.json (raw answers, for audit)

Policy: at most 1 request per second, generic User-Agent, every query cached so a
rerun sends nothing new. Only the address text from the official list is sent.

Cascade per row (first acceptable answer wins; `method` records which):
  plus_code   decoded offline from the Plus code in the address       (high)
  building    a named mall/terminal/campus found in OSM               (high)
  poi_name    an OSM place with the same name inside the expected
              barangay (or within 1.5 km of it)                       (high)
  street      the named street, kept only if within 1.5 km of the
              barangay centre                                         (medium)
  barangay    barangay centre                                         (low)
  none        nothing usable: needs a manual pin                      (-)
"""
from __future__ import annotations

import csv
import json
import math
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
CACHE_PATH = HERE / "geocode_cache.json"
UA = "ATLAS-WCO-geocoder/1.0 (academic research prototype)"
VIEWBOX = "120.90,13.90,121.20,13.60"  # same box as frontend/lib/map/geocode.ts
CITY_CENTER = (13.7565, 121.0583)

cache: dict[str, list] = json.loads(CACHE_PATH.read_text(encoding="utf-8")) if CACHE_PATH.exists() else {}
_last = [0.0]


def search(q: str) -> list[dict]:
    if q in cache:
        return cache[q]
    wait = 1.1 - (time.time() - _last[0])
    if wait > 0:
        time.sleep(wait)
    params = urllib.parse.urlencode({
        "q": q, "format": "jsonv2", "addressdetails": 1, "limit": 10,
        "countrycodes": "ph", "viewbox": VIEWBOX, "bounded": 1,
    })
    req = urllib.request.Request(f"https://nominatim.openstreetmap.org/search?{params}",
                                 headers={"User-Agent": UA, "Accept-Language": "en"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            break
        except Exception as exc:  # network hiccup: back off, then give up on this query
            print("  retry", attempt + 1, q, exc, file=sys.stderr)
            time.sleep(5 * (attempt + 1))
    else:
        data = []
    _last[0] = time.time()
    cache[q] = data
    CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")
    return data


def fold(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().upper()


def dist_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(h))


def in_batangas_city(hit: dict) -> bool:
    addr = hit.get("address", {})
    city = " ".join(str(addr.get(k, "")) for k in ("city", "town", "municipality"))
    return "Batangas" in city and "San Pascual" not in city


# ── barangay centres ──────────────────────────────────────────────────────────
PLACE_TYPES = {"administrative", "village", "neighbourhood", "suburb", "hamlet", "quarter",
               "residential", "isolated_dwelling", "locality"}


def barangay_point(brgy: str) -> tuple[tuple[float, float], str] | None:
    if not brgy or brgy.startswith("Poblacion (number"):
        return None
    names = [brgy]
    m = re.match(r"Poblacion (\d+)", brgy)
    if m:
        names = [f"Barangay {m.group(1)}", f"Poblacion {m.group(1)}", f"Barangay {int(m.group(1)):02d}"]
    for n in names:
        for hit in search(f"{n}, Batangas City, Batangas"):
            if hit.get("type") in PLACE_TYPES or hit.get("category") == "boundary":
                if not in_batangas_city(hit):
                    continue
                if fold(n.split()[0]) in fold(hit.get("display_name", "")):
                    return (float(hit["lat"]), float(hit["lon"])), hit["display_name"]
    return None


# ── named buildings ───────────────────────────────────────────────────────────
BUILDING_QUERIES = {
    "SM City Batangas": ["SM City Batangas"],
    "WalterMart Batangas": ["Waltermart Batangas City", "WalterMart Batangas"],
    "Bay City Mall": ["Bay City Mall, Batangas City"],
    "Citimart / Caedo": ["Citimart, Batangas City", "Caedo Commercial Complex, Batangas City"],
    "Nuciti Central": ["Nuciti Central, Batangas City"],
    "Xentro Mall": ["Xentro Mall Batangas"],
    "Batangas Grand Terminal": ["Batangas City Grand Terminal", "Grand Terminal, Batangas City"],
    "University of Batangas, Hilltop": ["University of Batangas Hilltop"],
    "Port of Batangas": ["Batangas Port Passenger Terminal", "Port of Batangas"],
    "Golden Country Homes": ["Golden Country Homes, Alangilan"],
    "GC Berberabe Subd.": ["Berberabe, Batangas City"],
}
EXTRA_BUILDINGS = [  # landmarks named in addresses but not in the roster's landmark list
    (r"BATANGAS COUNTRY CLUB", "Batangas Country Club"),
    (r"PLAZA MABINI", "Plaza Mabini, Batangas City"),
]


def building_point(landmark: str, address: str):
    queries = list(BUILDING_QUERIES.get(landmark, []))
    for pat, q in EXTRA_BUILDINGS:
        if re.search(pat, fold(address)):
            queries.append(q)
    for q in queries:
        for hit in search(q):
            if hit.get("type") in PLACE_TYPES and hit.get("category") == "boundary":
                continue
            key = fold(q.split(",")[0]).split()[0]
            if key in fold(hit.get("display_name", "")):
                return (float(hit["lat"]), float(hit["lon"])), hit["display_name"], q
    return None


# ── place-name search ─────────────────────────────────────────────────────────
GENERIC = set("RESTAURANT RESTAURANTS RESTO BAR CAFE COFFEE SHOP CO COMPANY HOUSE INC CORP "
              "CORPORATION THE AND BY BATANGAS CITY FOOD FOODS SERVICES TRADING".split())


def name_tokens(s: str) -> set[str]:
    return {t for t in re.sub(r"[^A-Z0-9 ]", " ", fold(s)).split() if t not in GENERIC and len(t) > 1}


def poi_point(name: str, anchor: tuple[float, float] | None, brgy: str, city_wide: bool = False):
    clean = re.sub(r"\s+[-–]\s+.*$", "", name)          # drop " - BRANCH II", " – BATANGAS CITY"
    clean = re.sub(r"\b(INC|CORP|CORPORATION|CO)\b\.?", "", clean, flags=re.I).strip(" ,.")
    want = name_tokens(clean)
    if not want:
        return None
    hits = []
    for hit in search(f"{clean}, Batangas City"):
        if hit.get("category") in ("boundary", "place", "highway"):
            continue
        got = name_tokens(hit.get("name") or hit.get("display_name", "").split(",")[0])
        if not got or len(want & got) / len(want) < 0.6:
            continue
        p = (float(hit["lat"]), float(hit["lon"]))
        hit_brgy = " ".join(str(v) for v in hit.get("address", {}).values())
        same_brgy = bool(brgy) and fold(brgy.split(" (")[0]) in fold(hit_brgy)
        near = anchor is not None and dist_m(p, anchor) <= 1500
        if city_wide and in_batangas_city(hit):
            hits.append((0, p, hit["display_name"]))
        elif same_brgy or near:
            hits.append((dist_m(p, anchor) if anchor else 0, p, hit["display_name"]))
    if not hits:
        return None
    if city_wide and len({(round(h[1][0], 3), round(h[1][1], 3)) for h in hits}) > 1:
        return None  # several branches city-wide and no barangay to choose between them
    hits.sort()
    return hits[0][1], hits[0][2]


# ── street ────────────────────────────────────────────────────────────────────
STREET_RE = re.compile(r"([A-Z0-9 .'-]*\b(ST\.?|STREET|RD\.?|ROAD|AVE\.?|AVENUE|HIGHWAY|HWY|DRIVE)\b[A-Z .]*)")
STREET_EXPAND = [(r"\bST\.?$", "Street"), (r"\bRD\.?$", "Road"), (r"\bAVE\.?$", "Avenue"),
                 (r"\bHWY\.?$", "Highway"), (r"\bGOV\.\s*", "Governor "), (r"^(P|M|D|C|B)\.\s*", r"\1. ")]


def street_of(address: str) -> str:
    for part in fold(address).split(","):
        part = part.strip()
        part = re.sub(r"^(NO\.\s*)?\d+[A-Z-]*\s+", "", part)  # house number
        if STREET_RE.search(part) and not re.search(r"BLDG|BUILDING|SUBD|VILLAGE|HOMES", part):
            s = STREET_RE.search(part).group(1).strip()
            for pat, rep in STREET_EXPAND:
                s = re.sub(pat, rep, s)
            return s.title()
    return ""


def street_point(street: str, brgy: str, anchor, radius: float = 1500):
    if not street or anchor is None:
        return None
    q = f"{street}, {brgy}, Batangas City" if brgy else f"{street}, Batangas City"
    best = None
    for hit in search(q):
        if hit.get("category") != "highway":
            continue
        p = (float(hit["lat"]), float(hit["lon"]))
        d = dist_m(p, anchor)
        if d <= radius and (best is None or d < best[0]):
            best = (d, p, hit["display_name"])
    return (best[1], best[2], q) if best else None


def main() -> None:
    rows = list(csv.DictReader((HERE / "roster_draft.csv").open(encoding="utf-8")))
    out = []
    for i, r in enumerate(rows, 1):
        code, name, addr, brgy = r["code_draft"], r["name"], r["address"], r["barangay"]
        res = {"code_draft": code, "name": name, "address": addr, "barangay": brgy,
               "lat": "", "lng": "", "method": "none", "confidence": "", "matched": "", "query": ""}
        if r["plus_lat"]:
            res.update(lat=r["plus_lat"], lng=r["plus_lng"], method="plus_code", confidence="high",
                       matched="Open Location Code in the address")
            out.append(res)
            continue
        if not addr.strip() or addr.strip().upper() == "N/A":
            out.append(res)
            continue
        bp = barangay_point(brgy)
        anchor = bp[0] if bp else None
        b = building_point(r["landmark"], addr)
        if b:
            res.update(lat=f"{b[0][0]:.6f}", lng=f"{b[0][1]:.6f}", method="building", confidence="high",
                       matched=b[1], query=b[2])
        else:
            p = poi_point(name, anchor, brgy)
            if p:
                res.update(lat=f"{p[0][0]:.6f}", lng=f"{p[0][1]:.6f}", method="poi_name", confidence="high",
                           matched=p[1])
            else:
                s = street_point(street_of(addr), brgy, anchor)
                if s:
                    res.update(lat=f"{s[0][0]:.6f}", lng=f"{s[0][1]:.6f}", method="street", confidence="medium",
                               matched=s[1], query=s[2])
                elif bp:
                    res.update(lat=f"{bp[0][0]:.6f}", lng=f"{bp[0][1]:.6f}", method="barangay", confidence="low",
                               matched=bp[1])
                else:
                    # No barangay in the address: a unique city-wide name match, else the
                    # named street within 4 km of the city centre (Poblacion streets).
                    p = poi_point(name, None, "", city_wide=True)
                    s = None if p else street_point(street_of(addr), "", CITY_CENTER, radius=4000)
                    if p:
                        res.update(lat=f"{p[0][0]:.6f}", lng=f"{p[0][1]:.6f}", method="poi_name_citywide",
                                   confidence="medium", matched=p[1])
                    elif s:
                        res.update(lat=f"{s[0][0]:.6f}", lng=f"{s[0][1]:.6f}", method="street_no_barangay",
                                   confidence="low", matched=s[1], query=s[2])
        out.append(res)
        if i % 20 == 0:
            print(f"{i}/{len(rows)} done, {len(cache)} cached queries", flush=True)

    cols = ["code_draft", "name", "address", "barangay", "lat", "lng", "method", "confidence", "matched", "query"]
    with (HERE / "geocode_results.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(out)
    from collections import Counter
    print("methods", dict(Counter(o["method"] for o in out)))
    stacked = Counter((o["lat"], o["lng"]) for o in out if o["lat"])
    print("points shared by >1 row", sum(1 for v in stacked.values() if v > 1),
          "rows on shared points", sum(v for v in stacked.values() if v > 1))


if __name__ == "__main__":
    main()

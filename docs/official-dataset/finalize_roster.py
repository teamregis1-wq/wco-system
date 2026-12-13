"""Apply the team's decisions (2026-12-06) to the draft roster.

Usage:  python -I finalize_roster.py
Input:  roster_draft.csv, geocode_results.csv, overrides.csv (team edits; created if absent)
Output: establishments_final.csv   one row per official establishment kept, with the
                                   official category, the research classification,
                                   the volume band and the coordinate source
        excluded_rows.csv          every source row left out, and why

Decisions applied (PROPOSAL.md §5):
  1 cafés use the lower S1 band; beverage-only cafés are excluded; CR stays one class
  2 five confirmed double entries merged
  3 OWWO / INASAL / THE CRUNCH kept; coordinates come from overrides.csv
  4 official category kept; separate research classification puts fast-food chains in FF
  5 San Pascual / Taysan rows excluded (study area = Batangas City)
  7 codes FF / CR / CS assigned on the research classification
"""
from __future__ import annotations

import csv
import re
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from build_roster import core_name, fold, same_brand  # noqa: E402

OUTSIDE_STUDY_AREA = {63: "San Pascual address", 276: "Taysan address", 292: "San Pascual address"}

# Pairs whose addresses name the same street/building (checked by hand: see PROPOSAL.md).
MERGES = {22: 20, 136: 135, 168: 167, 294: 291, 249: 198}

# Chains classified Fastfood nowhere in the list, but fast-food chains all the same.
KNOWN_FAST_FOOD_CHAINS = {"PIZZA HUT": "Pizza Hut (quick-service chain)",
                          "TURK'S SHAWARMA": "Turks shawarma (quick-service chain)"}

FOOD_TOKENS = r"RESTAURANT|BAKERY|GRILL|BAR\b|FOOD HUB|CATERING|EATERY|HOTEL|FUNCTION|PASTRIES"
TEA_TOKENS = r"\bMILK ?TEA\b|\bTEA\b|MILKSHAKE"


def research_class(r: dict, ff_cores: list[list[str]]) -> tuple[str, str]:
    """Return (research type, reason)."""
    if r["establishment_type"] == "Fastfood":
        return "fast_food", "official category"
    if r["establishment_type"] == "Fried Food":
        return "fried_food", "official category"
    d, n = fold(r["detailed_type"]), fold(r["name"])
    if re.search(r"FAST-FOOD|QUICK-SERVICE", d):
        return "fast_food", f"detailed type says {r['detailed_type']}"
    if re.search(r"FAST-?FOOD|FASTFOOD", n):
        return "fast_food", "name says fast food"
    for chain, why in KNOWN_FAST_FOOD_CHAINS.items():
        if chain in n:
            return "fast_food", why
    core = core_name(r["name"])
    for ff in ff_cores:
        if same_brand(core, ff):
            return "fast_food", f"same brand as an official Fastfood row ({' '.join(ff)})"
    return "restaurant", "official category"


def band_of(rtype: str, detailed: str) -> str:
    if rtype == "fast_food":
        return "FF_23.8-42.0"
    if rtype == "fried_food":
        return "FF_23.8-42.0"  # ASSUMPTION: no defensible fried-food source (PROPOSAL.md §2)
    d = fold(detailed)
    if not d or re.search(FOOD_TOKENS, d):
        return "CR_restaurant_mix"  # 80 % 3.8-11.4, 20 % 15.1-22.7
    return "CR_cafe_lower"  # 3.8-11.4


def beverage_only(r: dict) -> bool:
    d, n = fold(r["detailed_type"]), fold(r["name"])
    if re.search(FOOD_TOKENS, d):
        return False
    return bool(re.search(TEA_TOKENS, d) or re.search(TEA_TOKENS, n))


def load_overrides() -> dict[int, dict]:
    path = HERE / "overrides.csv"
    if not path.exists():
        return {}
    out = {}
    for o in csv.DictReader(path.open(encoding="utf-8-sig")):
        if o.get("src_row", "").strip():
            out[int(o["src_row"])] = o
    return out


def main() -> None:
    rows = list(csv.DictReader((HERE / "roster_draft.csv").open(encoding="utf-8")))
    geo = {g["code_draft"]: g for g in csv.DictReader((HERE / "geocode_results.csv").open(encoding="utf-8"))}
    overrides = load_overrides()
    by_row = {int(r["src_row"]): r for r in rows}

    excluded = []
    for src, why in OUTSIDE_STUDY_AREA.items():
        excluded.append((by_row[src], f"outside study area ({why})"))
    for dup, keep in MERGES.items():
        k, d = by_row[keep], by_row[dup]
        parts = [p.strip() for p in (k["detailed_type"] + ";" + d["detailed_type"]).split(";") if p.strip()]
        k["detailed_type"] = "; ".join(dict.fromkeys(parts))
        k["merged_from"] = d["src_row"]
        excluded.append((d, f"merged into source row {keep} (same address)"))
    gone = {int(r["src_row"]) for r, _ in excluded}

    ff_cores = [core_name(r["name"]) for r in rows if r["establishment_type"] == "Fastfood"]
    kept = []
    for r in rows:
        src = int(r["src_row"])
        if src in gone:
            continue
        o = overrides.get(src, {})
        if o.get("exclude", "").strip().lower() in ("yes", "y", "true", "1"):
            excluded.append((r, f"team override: {o.get('note', '').strip() or 'excluded'}"))
            continue
        rtype, reason = research_class(r, ff_cores)
        if rtype == "restaurant" and beverage_only(r) and o.get("exclude", "").strip().lower() != "no":
            excluded.append((r, f"beverage-only café ({r['detailed_type']})"))
            continue
        g = geo.get(r["code_draft"], {})
        lat, lng, method, conf = g.get("lat", ""), g.get("lng", ""), g.get("method", "none"), g.get("confidence", "")
        if o.get("latitude", "").strip() and o.get("longitude", "").strip():
            lat, lng, method, conf = o["latitude"].strip(), o["longitude"].strip(), "manual_pin", "high"
        r.update(research_type=rtype, research_reason=reason, volume_band=band_of(rtype, r["detailed_type"]),
                 latitude=lat, longitude=lng, coord_method=method, coord_confidence=conf)
        kept.append(r)

    # Team instruction (2026-12-06): rows without a usable location get a temporary
    # placeholder; the team moves each one to its true spot on the website map.
    # Placeholders sit on a small ring around Batangas City proper (~40 m apart) so
    # every marker stays clickable. coord_method = "placeholder" marks them.
    import math
    center, ring = (13.7565, 121.0583), [r for r in kept if not r["latitude"]]
    for k, r in enumerate(ring):
        ang = 2 * math.pi * k / max(1, len(ring))
        rad = 0.0012  # degrees, about 130 m
        r.update(latitude=f"{center[0] + rad * math.sin(ang):.6f}",
                 longitude=f"{center[1] + rad * math.cos(ang):.6f}",
                 coord_method="placeholder", coord_confidence="none")

    prefix = {"fast_food": "FF", "restaurant": "CR", "fried_food": "CS"}
    seq = Counter()
    for r in kept:
        p = prefix[r["research_type"]]
        seq[p] += 1
        r["wco_code"] = f"{p}{seq[p]:03d}"

    cols = ["wco_code", "src_row", "name", "address", "barangay", "establishment_type", "detailed_type",
            "research_type", "research_reason", "volume_band", "latitude", "longitude", "coord_method",
            "coord_confidence", "merged_from", "code_draft"]
    with (HERE / "establishments_final.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore")
        w.writeheader()
        for r in kept:
            r.setdefault("merged_from", "")
            w.writerow(r)
    with (HERE / "excluded_rows.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["src_row", "code_draft", "name", "address", "detailed_type", "reason"])
        for r, why in sorted(excluded, key=lambda x: int(x[0]["src_row"])):
            w.writerow([r["src_row"], r["code_draft"], r["name"], r["address"], r["detailed_type"], why])

    # Template for the team: rows still needing a pin, plus the exclude switch.
    path = HERE / "overrides.csv"
    if not path.exists():
        with path.open("w", encoding="utf-8", newline="") as f:
            w = csv.writer(f)
            w.writerow(["src_row", "name", "address", "latitude", "longitude", "exclude", "note"])
            for r in kept:
                if not r["latitude"]:
                    w.writerow([r["src_row"], r["name"], r["address"], "", "", "", "needs a manual pin"])

    print("kept", len(kept), "excluded", len(excluded))
    print("research types", dict(Counter(r["research_type"] for r in kept)))
    print("bands", dict(Counter(r["volume_band"] for r in kept)))
    print("reclassified to FF:")
    for r in kept:
        if r["research_type"] == "fast_food" and r["establishment_type"] != "Fastfood":
            print("  ", r["wco_code"], r["name"], "|", r["research_reason"])
    print("beverage-only excluded:")
    for r, why in excluded:
        if why.startswith("beverage"):
            print("  ", r["code_draft"], r["name"], "|", r["detailed_type"])
    print("coords", dict(Counter(r["coord_method"] for r in kept)), "no coords", sum(1 for r in kept if not r["latitude"]))


if __name__ == "__main__":
    main()

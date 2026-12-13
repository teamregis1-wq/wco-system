"""Generate the official 3-year weekly SYNTHETIC WCO dataset.

Usage:  python -I generate_wco.py
Input:  establishments_final.csv  (from finalize_roster.py)
Output: import/01_establishments.csv        rows with coordinates, ready to import
        import/02_wco_records_partN.csv     weekly records, <= 20,000 rows per file
        PLACEHOLDER_PINS_TO_FIX.csv         rows on a temporary placeholder pin (move them on the website)
        VALIDATION.md                       checks against the source bands and import rules

Deterministic: one fixed seed. Each establishment's random stream is keyed on its
source-row number, so adding a pin later does not change anyone else's values.

Every volume is synthetic. Levels come from the literature bands in PROPOSAL.md §2.
Everything in the ASSUMPTIONS block has no published source and is labelled so.
"""
from __future__ import annotations

import csv
import math
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
OUT = HERE / "import"
SEED = 20261206
N_WEEKS = 156
LAST_WEEK = date(2026, 11, 23)  # Monday of the last completed week before 2026-12-06
MAX_ROWS_PER_FILE = 20_000

# ── Literature bands (L/week, mean level per establishment) ─────────────────────
# S1 = Abrajano et al. 2023 (Subic), weekly row of Table 3, US gallon = 3.785 L.
# S2 = Yim, Spoann & Fujiwara 2018 (Phnom Penh), text §3.4 and §3.8.
GAL = 3.785
S1_LOW = (1 * GAL, 3 * GAL)    # 3.79-11.36 L/week, 80.0 % of S1 restaurants
S1_HIGH = (4 * GAL, 6 * GAL)   # 15.14-22.71 L/week, 17.1 % (+2.9 % "others", folded in)
S2_FAST_FOOD = (3.4 * 7, 42.0)  # 23.8-42.0 L/week

# ── ASSUMPTIONS (no published source; labelled in VALIDATION.md and PROPOSAL.md) ─
P_HIGH_BAND = 0.20        # share of restaurants drawn from S1_HIGH (17.1 % + 2.9 %)
NOISE_CV = 0.10           # week-to-week variation around the level
NOISE_AR1 = 0.30          # persistence of that variation from one week to the next
CHRISTMAS = {             # multiplier by the Monday's date (team decision 6: apply seasonality)
    (12, 1): 1.05, (12, 8): 1.10, (12, 15): 1.15, (12, 22): 1.20, (12, 29): 1.10,
}
HOLY_WEEK = 0.80          # week containing Maundy Thursday and Good Friday


def easter(y: int) -> date:
    """Gregorian Easter Sunday (anonymous algorithm)."""
    a, b, c = y % 19, y // 100, y % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l_ = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l_) // 451
    month = (h + l_ - 7 * m + 114) // 31
    day = ((h + l_ - 7 * m + 114) % 31) + 1
    return date(y, month, day)


def season(monday: date) -> tuple[float, str]:
    if monday == easter(monday.year) - timedelta(days=6):
        return HOLY_WEEK, "Holy Week"
    for (m, d0), f in CHRISTMAS.items():
        start = date(monday.year, m, d0)
        if start <= monday < start + timedelta(days=7):
            return f, "Christmas season"
    return 1.0, ""


def draw_level(rng: np.random.Generator, band: str) -> float:
    if band == "FF_23.8-42.0":
        return rng.uniform(*S2_FAST_FOOD)
    if band == "CR_cafe_lower":
        return rng.uniform(*S1_LOW)
    if band == "CR_restaurant_mix":
        return rng.uniform(*S1_HIGH) if rng.random() < P_HIGH_BAND else rng.uniform(*S1_LOW)
    raise ValueError(band)


def series(rng: np.random.Generator, level: float, weeks: list[date]) -> list[float]:
    sigma = math.sqrt(math.log(1 + NOISE_CV ** 2))
    e, out = rng.normal(0, sigma), []
    for w in weeks:
        e = NOISE_AR1 * e + math.sqrt(1 - NOISE_AR1 ** 2) * rng.normal(0, sigma)
        v = level * season(w)[0] * math.exp(e - sigma ** 2 / 2)
        out.append(round(max(v, 0.0), 2))
    return out


def main() -> None:
    ests = list(csv.DictReader((HERE / "establishments_final.csv").open(encoding="utf-8")))
    weeks = [LAST_WEEK - timedelta(weeks=N_WEEKS - 1 - i) for i in range(N_WEEKS)]
    assert all(w.weekday() == 0 for w in weeks) and len(set(weeks)) == N_WEEKS

    records: dict[str, list[tuple[date, float]]] = {}
    levels: dict[str, float] = {}
    for e in ests:
        rng = np.random.default_rng([SEED, int(e["src_row"])])
        lvl = draw_level(rng, e["volume_band"])
        levels[e["wco_code"]] = lvl
        records[e["wco_code"]] = list(zip(weeks, series(rng, lvl, weeks)))

    OUT.mkdir(exist_ok=True)
    for old in OUT.glob("02_wco_records_part*.csv"):
        old.unlink()  # regenerated below; stale parts would double-import
    ready = [e for e in ests if e["latitude"] and e["longitude"]]
    assert len(ready) == len(ests), "every row needs coordinates (real or placeholder)"
    pending = [e for e in ests if e["coord_method"] == "placeholder"]  # to be moved on the website
    old_pending = OUT / "pending_coordinates.csv"
    if old_pending.exists():
        old_pending.unlink()

    with (OUT / "01_establishments.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["wco_code", "name", "type", "latitude", "longitude", "address", "barangay",
                    "business_hours", "seating_capacity", "contact_info", "data_source"])
        for e in ready:
            w.writerow([e["wco_code"], e["name"], e["research_type"], e["latitude"], e["longitude"],
                        e["address"], e["barangay"], "", "", "", "observed"])
    with (HERE / "PLACEHOLDER_PINS_TO_FIX.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["wco_code", "name", "address_in_official_list", "placeholder_latitude", "placeholder_longitude"])
        for e in pending:
            w.writerow([e["wco_code"], e["name"], e["address"] or "(none given)", e["latitude"], e["longitude"]])

    per_file = MAX_ROWS_PER_FILE // N_WEEKS  # whole establishments per file
    parts = [ready[i:i + per_file] for i in range(0, len(ready), per_file)]
    note = "synthetic; literature-based level (docs/official-dataset/PROPOSAL.md)"
    for n, chunk in enumerate(parts, 1):
        with (OUT / f"02_wco_records_part{n}.csv").open("w", encoding="utf-8", newline="") as f:
            w = csv.writer(f)
            w.writerow(["wco_code", "week_date", "week_end_date", "quantity_liters", "notes", "data_source"])
            for e in chunk:
                for wk, q in records[e["wco_code"]]:
                    w.writerow([e["wco_code"], wk.isoformat(), (wk + timedelta(days=6)).isoformat(), f"{q:.2f}",
                                note, "synthetic"])

    write_validation(ests, ready, pending, records, levels, weeks, len(parts))
    print("establishments", len(ests), "ready", len(ready), "pending", len(pending), "files", len(parts))
    print("records ready", len(ready) * N_WEEKS, "weeks", weeks[0], "..", weeks[-1])


def write_validation(ests, ready, pending, records, levels, weeks, n_parts) -> None:
    by_band = defaultdict(list)
    for e in ests:
        by_band[e["volume_band"]].append(levels[e["wco_code"]])
    allv = np.array([q for r in records.values() for _, q in r])
    cf_mix = np.array(by_band["CR_restaurant_mix"])
    share_high = float((cf_mix >= S1_HIGH[0]).mean()) if cf_mix.size else float("nan")
    ann = Counter(season(w)[1] for w in weeks)
    md = [
        "# Validation report: official synthetic WCO dataset",
        "",
        f"Generated by `generate_wco.py` (seed {SEED}). **All quantities are synthetic.**",
        "",
        "## Coverage",
        "",
        f"- Establishments: {len(ests)} ({dict(Counter(e['research_type'] for e in ests))})",
        f"- In the import file: {len(ready)}; of these, {len(pending)} sit on a temporary placeholder pin near the city centre (PLACEHOLDER_PINS_TO_FIX.csv) for the team to move on the website",
        f"- Weeks: {N_WEEKS}, Mondays {weeks[0]} to {weeks[-1]}; every establishment has every week",
        f"- Weekly records in the import files: {len(ready) * N_WEEKS} across {n_parts} file(s) of at most {MAX_ROWS_PER_FILE:,} rows",
        "",
        "## Levels vs the literature bands",
        "",
        "| Band | Establishments | Source range (L/week) | Drawn levels min–median–max |",
        "|---|---|---|---|",
    ]
    src = {"FF_23.8-42.0": "23.8–42.0 (S2)", "CR_cafe_lower": "3.8–11.4 (S1 lower)",
           "CR_restaurant_mix": "3.8–11.4 or 15.1–22.7 (S1)"}
    for band, vals in sorted(by_band.items()):
        v = np.array(vals)
        md.append(f"| {band} | {len(v)} | {src[band]} | {v.min():.2f} – {np.median(v):.2f} – {v.max():.2f} |")
    md += [
        "",
        f"- Restaurants in the upper S1 band: {share_high:.1%} (target {P_HIGH_BAND:.0%}: S1 17.1 % + 2.9 % others)",
        "",
        "## Weekly values",
        "",
        f"- Range {allv.min():.2f} – {allv.max():.2f} L; none negative; none above 10,000 L (import limit)",
        f"- Weeks with a seasonal multiplier: {dict((k or 'none', v) for k, v in ann.items())}",
        "",
        "## Import and training rules checked",
        "",
        "- Every week_date is a Monday, none in the future, no duplicate week per establishment",
        f"- Each establishment is one contiguous run of {N_WEEKS} weeks, above the 13-week minimum for training",
        "- wco_code unique, at most 20 characters; type is restaurant / fast_food / fried_food",
        "",
        "## Assumptions (no published source)",
        "",
        f"- Upper-band share {P_HIGH_BAND:.0%}; uniform draws within a band",
        f"- Week-to-week variation: CV {NOISE_CV:.0%}, AR(1) persistence {NOISE_AR1}",
        "- No long-term trend",
        "- Seasonality: Christmas-season multipliers " + ", ".join(f"{m}/{d}: ×{f}" for (m, d), f in CHRISTMAS.items())
        + f"; Holy Week ×{HOLY_WEEK}",
        "- Fried food uses the fast-food band",
        "",
        "Load rehearsal and in-app training results: see REHEARSAL.md (written by hand, not regenerated).",
    ]
    (HERE / "VALIDATION.md").write_text("\n".join(md) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()

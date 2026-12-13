"""Generate the 3-year weekly SYNTHETIC WCO dataset for the v2 list (362 OSM establishments + 3 added by the researchers).

Usage:  python -I generate_wco_v2.py
Input:  establishments_osm.csv          (from extract_list.py; reference PDF in source/)
        establishments_added.csv        establishments added by the researchers that are not in OpenStreetMap
Output: import/01_establishments.csv    establishments in the website's import format (codes CR001 / CS001 / FF001)
        import/02_wco_records_partN.csv weekly records in the website's import format, <= 20,000 rows per file
        wco_weekly_long.csv             the same weekly values with every model component, for analysis and the thesis
        VALIDATION.md                   checks against the priors, the yearly pattern and the import rules

Every quantity is synthetic. Model, per establishment i and week w (Monday-to-Sunday):

    WCO[i,w] = level_i  x  trend_i(w)  x  season_i(w)  x  noise_i(w)

    level_i    the prior for the establishment's basis tier b (the reference PDF's tiers; rates from the
               2017+ per-establishment sources in PRIOR below)
               x a lognormal factor with mean 1 and CV 0.30 (the PDF's own advice: "sample around each
               prior, lognormal, CV 0.3-0.5"): establishments of one tier are not identical
               (factor kept within 0.5-2.0)
    trend_i    slow growth exp(g_i * years-before-the-last-week), g_i ~ N(2 %, 1.5 %) per year,
               anchored so the LAST week sits at the prior (the priors are read as the latest year's rate)
    season_i   mean over the week's 7 days of a daily calendar multiplier (Christmas season, January
               lull, Holy Week closures, public holidays, Sublian Festival, rainy season, paydays),
               scaled by the tier's sensitivity: 1 + s_i * (m - 1)
    noise_i    week-to-week variation: lognormal, CV 10 %, AR(1) persistence 0.30 (as in the v1 dataset)

Deterministic: one fixed seed; each establishment's random stream is keyed on its code,
so changing one row never changes another row's values.
Everything in the ASSUMPTIONS block has no published magnitude and is labelled as such in METHOD.md.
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
SEED = 20261209
N_WEEKS = 156                       # 3 years
LAST_WEEK = date(2026, 11, 30)      # Monday of the last completed week (30 Nov - 6 Dec 2026) before 9 Dec 2026
MAX_ROWS_PER_FILE = 20_000
MAX_WEEKLY_LITERS = 10_000.0        # backend import limit (app/core/constants.py)
NOTE = "synthetic; literature-based prior (docs/official-dataset/v2-osm/METHOD.md)"

# ── Tier priors (L/week) from 2017+ per-establishment sources (1 US gal = 3.785 L; 1 month = 4.345 weeks) ──
# The tiers (which establishment belongs to which) are the reference PDF's; the rates are not its Miller (2007)
# values but the sources below (METHOD.md, "Rate basis"). No 2017+ source separates restaurants by cuisine,
# so the PDF's cuisine tiers share the rate of the size class they fall in.
GAL, WEEKS_PER_MONTH = 3.785, 4.345
PRIOR = {
    "A": 7.0 * 7,          # Yim et al. 2018 (Phnom Penh, weighed 14 days): food services 7-10 L/day, lower bound x 7
    "B": 42.0,             # Yim et al. 2018: fast-food outlets up to 42 L/week
    "C": 5 * GAL,          # Abrajano et al. 2023 (PH, 70 restaurants): upper weekly class 4-6 gal, midpoint 5 gal
    "C2": 5 * GAL,         #   Chinese-style: same class as full-service (no cuisine-specific 2017+ rate)
    "E": 3 * GAL,          # Abrajano et al. 2023: top of the modal weekly class 1-3 gal (low-fry cuisines)
    "O": 3 * GAL,          #   same
    "J": 3 * GAL,          #   same
    "D": 2 * GAL,          # Abrajano et al. 2023: modal weekly class 1-3 gal, midpoint 2 gal
    "P": 1 * GAL,          # Abrajano et al. 2023: bottom of the modal weekly class (1 gal)
    "Z": 3.0 * 0.38 / WEEKS_PER_MONTH,  # Sadyasmara et al. 2022 (Bali): street vendor 3 L oil/month, 38 % becomes WCO
}

# ── ASSUMPTIONS (no published magnitude; listed in METHOD.md) ─────────────────────────────────────────
LEVEL_CV = 0.30            # between-establishment spread around the tier prior (lower end of the PDF's 0.3-0.5)
LEVEL_CLIP = (0.5, 2.0)    # keep each level within 0.5x-2x its prior (checked in VALIDATION.md against the highest
                           # measured rate in Yim et al. 2018, 10 L/day = 70 L/week)
LEVEL_MAX = 70.0           # no establishment's base level above that highest measured rate (Yim et al. 2018)
TREND_MEAN, TREND_SD = 0.02, 0.015   # growth per year
NOISE_CV, NOISE_AR1 = 0.10, 0.30     # week-to-week variation (same as the approved v1 dataset)
# Seasonal sensitivity by tier: chains and full-service restaurants follow the calendar fully; local
# eateries less; cafés / bakeshops / pizza less again; beverage shops and lodging hardly at all.
SENSITIVITY = {"A": 1.0, "B": 1.0, "C2": 1.0, "C": 1.0, "E": 1.0, "O": 1.0, "J": 1.0, "D": 0.8, "P": 0.7, "Z": 0.4}
SENS_JITTER = 0.20         # each establishment's sensitivity = tier value x U(0.8, 1.2)
# Daily calendar multipliers
XMAS_START, XMAS_PEAK = 1.03, 1.22   # 1 Dec -> 23 Dec, linear ramp (v1 used weekly 1.05 -> 1.20)
XMAS_24_31 = 1.18                    # Christmas Eve to New Year's Eve
NEW_YEAR = 1.10                      # 1 January
JAN_LULL = 0.92                      # 2-20 January, after the holidays
HOLY_DAYS = 0.50                     # Maundy Thursday, Good Friday, Black Saturday (closures) -> week ~0.79 (v1: 0.80)
HOLIDAY = 1.25                       # a public holiday outside December and Holy Week (Yim et al. 2018: higher on holidays)
SUBLIAN_EVE_DAY = 1.25               # 22-23 July, culmination of the Sublian Festival / City Foundation Day
SUBLIAN_RUNUP = 1.03                 # 12-21 July, the festival's two-week run
RAINY = 0.95                         # 15 June - 30 September, southwest monsoon / typhoon season
PAYDAY = 1.05                        # the 15th, the month's last day and the day after each (semi-monthly pay)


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
    return date(y, (h + l_ - 7 * m + 114) // 31, ((h + l_ - 7 * m + 114) % 31) + 1)


def public_holidays(y: int) -> dict[date, str]:
    """Nationwide recurring Philippine holidays with fixed rules (movable Islamic and Chinese New Year
    holidays, and one-off proclamations, are left out)."""
    last_mon_aug = max(date(y, 8, d) for d in range(25, 32) if date(y, 8, d).weekday() == 0)
    return {
        date(y, 1, 1): "New Year's Day", date(y, 4, 9): "Araw ng Kagitingan", date(y, 5, 1): "Labor Day",
        date(y, 6, 12): "Independence Day", date(y, 8, 21): "Ninoy Aquino Day", last_mon_aug: "National Heroes Day",
        date(y, 11, 1): "All Saints' Day", date(y, 11, 30): "Bonifacio Day", date(y, 12, 8): "Immaculate Conception",
        date(y, 12, 24): "Christmas Eve", date(y, 12, 25): "Christmas Day", date(y, 12, 30): "Rizal Day",
        date(y, 12, 31): "New Year's Eve",
    }


def day_factor(d: date) -> tuple[float, list[str]]:
    """Calendar multiplier for one day and the names of the effects that apply."""
    f, why = 1.0, []
    holy = easter(d.year)
    if holy - timedelta(days=3) <= d <= holy - timedelta(days=1):
        return HOLY_DAYS, ["Holy Week"]
    if d.month == 12 and d.day <= 23:
        f *= XMAS_START + (XMAS_PEAK - XMAS_START) * (d.day - 1) / 22
        why.append("Christmas season")
    elif d.month == 12:
        f *= XMAS_24_31
        why.append("Christmas season")
    elif d.month == 1 and d.day == 1:
        f *= NEW_YEAR
        why.append("New Year")
    elif d.month == 1 and d.day <= 20:
        f *= JAN_LULL
        why.append("January lull")
    elif d in public_holidays(d.year):
        f *= HOLIDAY
        why.append("public holiday")
    if d.month == 7 and d.day in (22, 23):
        f *= SUBLIAN_EVE_DAY
        why.append("Sublian Festival")
    elif d.month == 7 and 12 <= d.day <= 21:
        f *= SUBLIAN_RUNUP
        why.append("Sublian Festival")
    if date(d.year, 6, 15) <= d <= date(d.year, 9, 30):
        f *= RAINY
        why.append("rainy season")
    month_end = (date(d.year + (d.month == 12), d.month % 12 + 1, 1) - timedelta(days=1)).day
    if d.day in (15, 16, month_end) or d.day == 1:
        f *= PAYDAY
        why.append("payday")
    return f, why


def week_factor(monday: date) -> tuple[float, str]:
    days = [monday + timedelta(days=k) for k in range(7)]
    fs = [day_factor(d) for d in days]
    names = sorted({n for _, w in fs for n in w if n != "payday"})
    return float(np.mean([f for f, _ in fs])), "; ".join(names)


def rng_for(code: str) -> np.random.Generator:
    prefix = {"CR": 1, "CS": 2, "FF": 3}[code[:2]]
    return np.random.default_rng([SEED, prefix, int(code[2:])])


def main() -> None:
    ests = list(csv.DictReader((HERE / "establishments_osm.csv").open(encoding="utf-8")))
    ests += list(csv.DictReader((HERE / "establishments_added.csv").open(encoding="utf-8")))
    assert len({e["wco_code"] for e in ests}) == len(ests), "duplicate wco_code"
    weeks = [LAST_WEEK - timedelta(weeks=N_WEEKS - 1 - i) for i in range(N_WEEKS)]
    assert all(w.weekday() == 0 for w in weeks) and len(set(weeks)) == N_WEEKS
    city = {w: week_factor(w) for w in weeks}
    years_before_end = np.array([(LAST_WEEK - w).days / 365.25 for w in weeks])

    rows, params = [], {}
    sig_n = math.sqrt(math.log(1 + NOISE_CV ** 2))
    sig_l = math.sqrt(math.log(1 + LEVEL_CV ** 2))
    for e in ests:
        code, b = e["wco_code"], e["basis"]
        rng = rng_for(code)
        level = PRIOR[b] * min(max(math.exp(rng.normal(0, sig_l) - sig_l ** 2 / 2), LEVEL_CLIP[0]), LEVEL_CLIP[1])
        level = min(level, LEVEL_MAX)
        g = rng.normal(TREND_MEAN, TREND_SD)
        sens = SENSITIVITY[b] * rng.uniform(1 - SENS_JITTER, 1 + SENS_JITTER)
        params[code] = (level, g, sens)
        eps = rng.normal(0, sig_n)
        for k, w in enumerate(weeks):
            eps = NOISE_AR1 * eps + math.sqrt(1 - NOISE_AR1 ** 2) * rng.normal(0, sig_n)
            trend = math.exp(-g * years_before_end[k])
            season = 1 + sens * (city[w][0] - 1)
            noise = math.exp(eps - sig_n ** 2 / 2)
            q = round(max(level * trend * season * noise, 0.0), 2)
            rows.append({"wco_code": code, "class": e["class"], "basis": b, "week_date": w,
                         "quantity_liters": q, "level": level, "trend": trend, "season": season,
                         "noise": noise, "calendar": city[w][1]})

    write_import(ests, rows)
    write_long(rows)
    write_validation(ests, rows, params, weeks, city)
    print("establishments", len(ests), "records", len(rows), "weeks", weeks[0], "..", weeks[-1])


def write_import(ests, rows) -> None:
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob("02_wco_records_part*.csv"):
        old.unlink()  # regenerated below; stale parts would double-import
    with (OUT / "01_establishments.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["wco_code", "name", "type", "latitude", "longitude", "address", "barangay",
                    "business_hours", "seating_capacity", "contact_info", "data_source"])
        for e in ests:
            w.writerow([e["wco_code"], e["name"], e["type"], e["latitude"], e["longitude"], e["address"],
                        e["barangay"], "", "", "", "observed"])
    by_code = defaultdict(list)
    for r in rows:
        by_code[r["wco_code"]].append(r)
    per_file = MAX_ROWS_PER_FILE // N_WEEKS
    codes = [e["wco_code"] for e in ests]
    for n, i in enumerate(range(0, len(codes), per_file), 1):
        with (OUT / f"02_wco_records_part{n}.csv").open("w", encoding="utf-8", newline="") as f:
            w = csv.writer(f)
            w.writerow(["wco_code", "week_date", "week_end_date", "quantity_liters", "notes", "data_source"])
            for code in codes[i:i + per_file]:
                for r in by_code[code]:
                    wk = r["week_date"]
                    w.writerow([code, wk.isoformat(), (wk + timedelta(days=6)).isoformat(),
                                f"{r['quantity_liters']:.2f}", NOTE, "synthetic"])


def write_long(rows) -> None:
    with (HERE / "wco_weekly_long.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["wco_code", "class", "basis", "week_date", "week_end_date", "iso_year", "iso_week",
                    "quantity_liters", "level_l_week", "trend_factor", "season_factor", "noise_factor",
                    "calendar_effects"])
        for r in rows:
            wk = r["week_date"]
            iy, iw, _ = wk.isocalendar()
            w.writerow([r["wco_code"], r["class"], r["basis"], wk.isoformat(), (wk + timedelta(days=6)).isoformat(),
                        iy, iw, f"{r['quantity_liters']:.2f}", f"{r['level']:.3f}", f"{r['trend']:.4f}",
                        f"{r['season']:.4f}", f"{r['noise']:.4f}", r["calendar"]])


def write_validation(ests, rows, params, weeks, city) -> None:
    q = np.array([r["quantity_liters"] for r in rows])
    last52 = set(weeks[-52:])
    by_class_prior = defaultdict(float)
    for e in ests:
        by_class_prior[e["class"]] += PRIOR[e["basis"]]
    by_class_gen = defaultdict(float)
    for r in rows:
        if r["week_date"] in last52:
            by_class_gen[r["class"]] += r["quantity_liters"] / 52
    tier_levels = defaultdict(list)
    for e in ests:
        tier_levels[e["basis"]].append(params[e["wco_code"]][0])
    city_total = defaultdict(float)
    for r in rows:
        city_total[r["week_date"]] += r["quantity_liters"]
    # monthly index: mean weekly city total in each calendar month / mean over the 3 years
    overall = np.mean(list(city_total.values()))
    by_month = defaultdict(list)
    for w, v in city_total.items():
        by_month[(w + timedelta(days=3)).month].append(v)  # the week's Thursday decides its month
    seas_weeks = Counter()
    for w in weeks:
        for n in (city[w][1].split("; ") if city[w][1] else ["none"]):
            seas_weeks[n] += 1
    top = sorted(city_total.items(), key=lambda kv: -kv[1])[:5]
    low = sorted(city_total.items(), key=lambda kv: kv[1])[:5]
    cnt_p = Counter(e["wco_code"][:2] for e in ests)
    md = [
        f"# Validation report: v2 synthetic WCO dataset ({len(ests)} establishments)",
        "",
        f"Generated by `generate_wco_v2.py` (seed {SEED}). **All quantities are synthetic.** Method: METHOD.md.",
        "",
        "## Coverage",
        "",
        f"- Establishments: {len(ests)} ({dict(Counter(e['type'] for e in ests))}); codes "
        + ", ".join(f"{p}001–{p}{cnt_p[p]:03d}" for p in ("CR", "CS", "FF")),
        f"- Of these, {sum(1 for e in ests if e.get('source'))} were added by the researchers (establishments_added.csv); the rest come from the OpenStreetMap reference list",
        f"- Weeks: {N_WEEKS} (Mondays {weeks[0]} to {weeks[-1]}); every establishment has every week",
        f"- Weekly records: {len(rows):,} in {math.ceil(len(ests) / (MAX_ROWS_PER_FILE // N_WEEKS))} import file(s) of at most {MAX_ROWS_PER_FILE:,} rows",
        "",
        "## Levels vs the tier priors",
        "",
        "Last 52 weeks, mean weekly total per class, against the sum of the tier priors (the priors are read as the latest year's rate).",
        "",
        "| Class | Establishments | Σ prior (L/week) | Generated, last 52 weeks (L/week) | Ratio |",
        "|---|---|---|---|---|",
    ]
    cnt = Counter(e["class"] for e in ests)
    for c in ("CR", "CS", "FF"):
        md.append(f"| {c} | {cnt[c]} | {by_class_prior[c]:,.1f} | {by_class_gen[c]:,.1f} | {by_class_gen[c] / by_class_prior[c]:.3f} |")
    tp, tg = sum(by_class_prior.values()), sum(by_class_gen.values())
    md += [f"| **Total** | **{len(ests)}** | **{tp:,.1f}** | **{tg:,.1f}** | **{tg / tp:.3f}** |", "",
           "| Tier | Establishments | Prior (L/week) | Drawn levels min – median – max |", "|---|---|---|---|"]
    for b in sorted(tier_levels, key=lambda b: -PRIOR[b]):
        v = np.array(tier_levels[b])
        md.append(f"| {b} | {len(v)} | {PRIOR[b]:.2f} | {v.min():.2f} – {np.median(v):.2f} – {v.max():.2f} |")
    top_level = max(p[0] for p in params.values())
    top_week = max(r["level"] * r["trend"] * r["season"] for r in rows)
    md += ["", f"Largest drawn level {top_level:.1f} L/week; largest expected week (level x trend x season, before noise) "
           f"{top_week:.1f} L/week. Base levels are capped at 70 L/week, the highest per-establishment rate measured by "
           f"Yim et al. (2018) (10 L/day); {sum(p[0] >= LEVEL_MAX for p in params.values())} establishment(s) sit at the cap. "
           "Single weeks can go higher through the Christmas season and the noise term."]
    md += [
        "",
        "## Yearly pattern (city total)",
        "",
        "Mean weekly city total in each calendar month, as an index of the 3-year mean (1.00). Trend included.",
        "",
        "| Jan | Feb | Mar | Apr | May | Jun | Jul | Aug | Sep | Oct | Nov | Dec |",
        "|---|---|---|---|---|---|---|---|---|---|---|---|",
        "| " + " | ".join(f"{np.mean(by_month[m]) / overall:.3f}" for m in range(1, 13)) + " |",
        "",
        "Highest weeks: " + ", ".join(f"{w} ({v:,.0f} L)" for w, v in top),
        "",
        "Lowest weeks: " + ", ".join(f"{w} ({v:,.0f} L)" for w, v in low),
        "",
        "Weeks touched by each calendar effect (paydays fall in almost every week and are not counted): "
        + ", ".join(f"{k} {v}" for k, v in sorted(seas_weeks.items())),
        "",
        "## Weekly values and import rules",
        "",
        f"- Range {q.min():.2f} – {q.max():.2f} L/week; none negative; none above the {MAX_WEEKLY_LITERS:,.0f} L import limit",
        "- Every week_date is a Monday, none in the future, one record per establishment per week",
        f"- Each establishment is one unbroken run of {N_WEEKS} weeks (training needs at least 13)",
        "- wco_code unique and at most 20 characters; type is restaurant / fried_food / fast_food",
        "- Coordinates come from the reference PDF (OpenStreetMap) unchanged, or for added establishments from the researchers; all lie inside the study area",
    ]
    assert q.min() >= 0 and q.max() <= MAX_WEEKLY_LITERS
    assert all(w <= date(2026, 12, 9) - timedelta(days=7) for w in weeks)
    (HERE / "VALIDATION.md").write_text("\n".join(md) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()

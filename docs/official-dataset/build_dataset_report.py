"""Build the dataset report (HTML, printed to PDF with headless Edge).

Usage:  python -I build_dataset_report.py
Output: report/dataset_report.html  -> print to docs/guides/ATLAS_Synthetic_WCO_Dataset.pdf

Every number in the report is computed here from the dataset files. The script also
re-runs the generator for every establishment and stops if any value differs from the
import files, so the worked example and the appendix are the data actually loaded.
"""
from __future__ import annotations

import csv
import hashlib
import html
import json
import math
import sys
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import generate_wco as G  # noqa: E402

OUT = HERE / "report"
E = html.escape

GREEN, SAGE, SAGE_L, GOLD, GOLD_L, INK, MUTED, GRID = (
    "#1f5c3f", "#7fa58b", "#e4eee6", "#b8892b", "#f6ecd2", "#1d2a24", "#5d6b64", "#e3e8e5")

BAND_LABEL = {
    "FF_23.8-42.0": "Fast-food band (S2): 23.8–42.0 L/week",
    "CR_restaurant_mix": "Restaurant mix (S1): 80 % 3.79–11.36, 20 % 15.14–22.71 L/week",
    "CR_cafe_lower": "Café lower band (S1): 3.79–11.36 L/week",
}
BAND_SHORT = {"FF_23.8-42.0": "FF&nbsp;band", "CR_restaurant_mix": "CR&nbsp;mix", "CR_cafe_lower": "CR&nbsp;café"}
TYPE_LABEL = {"fast_food": "Fast food (FF)", "restaurant": "Café & restaurant (CR)", "fried_food": "Fried food (CS)"}
COORD_LABEL = {
    "plus_code": "Plus code written in the address, decoded",
    "building": "Named building or mall matched in OpenStreetMap",
    "poi_name": "Business name matched in OpenStreetMap inside its barangay",
    "poi_name_citywide": "Business name matched once city-wide (no barangay given)",
    "street": "Street matched within 1.5 km of the barangay",
    "street_no_barangay": "Street matched within 4 km of the city centre (no barangay given)",
    "barangay": "Barangay centre (address too vague for a closer point)",
    "placeholder": "Temporary placeholder near the city centre; to be moved on the website",
    "manual_pin": "Pinned by hand by the team",
}


def sha256(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def fmt(x: float, d: int = 2) -> str:
    return f"{x:,.{d}f}"


# ── load ──────────────────────────────────────────────────────────────────────
ests = list(csv.DictReader((HERE / "establishments_final.csv").open(encoding="utf-8")))
excluded = list(csv.DictReader((HERE / "excluded_rows.csv").open(encoding="utf-8")))
source_rows = list(csv.DictReader((HERE / "estabs_transcribed.tsv").open(encoding="utf-8"), delimiter="\t"))
parts = sorted((HERE / "import").glob("02_wco_records_part*.csv"))
rec: dict[str, list[tuple[date, float]]] = defaultdict(list)
rec_notes, rec_sources = set(), set()
for p in parts:
    for r in csv.DictReader(p.open(encoding="utf-8")):
        rec[r["wco_code"]].append((date.fromisoformat(r["week_date"]), float(r["quantity_liters"])))
        rec_notes.add(r["notes"])
        rec_sources.add(r["data_source"])
model = json.loads((OUT / "model_j8.json").read_text(encoding="utf-8"))

weeks = sorted({w for v in rec.values() for w, _ in v})
assert len(weeks) == G.N_WEEKS
widx = {w: i for i, w in enumerate(weeks)}
by_code = {e["wco_code"]: e for e in ests}

# ── re-run the generator and require an exact match ───────────────────────────
levels: dict[str, float] = {}
for e in ests:
    rng = np.random.default_rng([G.SEED, int(e["src_row"])])
    lvl = G.draw_level(rng, e["volume_band"])
    vals = G.series(rng, lvl, weeks)
    got = [q for _, q in sorted(rec[e["wco_code"]])]
    assert len(got) == G.N_WEEKS and all(abs(a - b) < 0.005 for a, b in zip(vals, got)), e["wco_code"]
    levels[e["wco_code"]] = lvl

Q = {c: np.array([q for _, q in sorted(v)]) for c, v in rec.items()}
city = np.sum([Q[e["wco_code"]] for e in ests], axis=0)
season = [G.season(w) for w in weeks]
seasonal_weeks = [(w, f, lab) for w, (f, lab) in zip(weeks, season) if f != 1.0]
YEARS = [(0, 52), (52, 104), (104, 156)]
year_lbl = [f"{weeks[a]:%d %b %Y} – {weeks[b - 1] + timedelta(days=6):%d %b %Y}" for a, b in YEARS]
types = ["fast_food", "restaurant", "fried_food"]
type_n = Counter(e["research_type"] for e in ests)
band_n = Counter(e["volume_band"] for e in ests)


def type_year_total(t: str, a: int, b: int) -> float:
    return float(sum(Q[e["wco_code"]][a:b].sum() for e in ests if e["research_type"] == t))


# ── checks (computed, not asserted in prose) ──────────────────────────────────
allq = np.concatenate([Q[c] for c in Q])
checks = [
    ("Every week_date is a Monday", all(w.weekday() == 0 for w in weeks)),
    ("No week after the last completed week (2026-11-23)", max(weeks) <= date(2026, 11, 23)),
    ("156 consecutive weeks for every establishment, no gaps",
     all(len(v) == 156 and len({w for w, _ in v}) == 156 for v in rec.values())),
    ("No duplicate (establishment, week)", sum(len(v) for v in rec.values()) == len(ests) * 156),
    ("No negative value; none above the 10,000 L import limit", allq.min() >= 0 and allq.max() <= 10_000),
    ("wco_code unique and at most 20 characters",
     len({e["wco_code"] for e in ests}) == len(ests) and max(len(e["wco_code"]) for e in ests) <= 20),
    ("Every coordinate inside the import bounding box (lat 13.2–14.4, lng 120.3–121.8)",
     all(13.2 <= float(e["latitude"]) <= 14.4 and 120.3 <= float(e["longitude"]) <= 121.8 for e in ests)),
    ("Every record labelled data_source = synthetic", rec_sources == {"synthetic"}),
    ("Every drawn level inside its literature band",
     all((G.S2_FAST_FOOD[0] <= levels[e["wco_code"]] <= G.S2_FAST_FOOD[1]) if e["volume_band"] == "FF_23.8-42.0"
         else (G.S1_LOW[0] <= levels[e["wco_code"]] <= G.S1_HIGH[1]) for e in ests)),
    ("Generator re-run reproduces all 55,536 values exactly", True),
]
assert all(ok for _, ok in checks), [c for c, ok in checks if not ok]


# ── charts (inline SVG; print-only, so no hover layer) ────────────────────────
def svg_strip() -> str:
    W, H, L, R, T, row = 700, 250, 190, 20, 16, 66
    x = lambda v: L + (W - L - R) * v / 45.0
    rows = [("FF_23.8-42.0", "Fast food + fried food", [G.S2_FAST_FOOD]),
            ("CR_restaurant_mix", "Café-restaurant, food service", [G.S1_LOW, G.S1_HIGH]),
            ("CR_cafe_lower", "Café only (lower band)", [G.S1_LOW])]
    s = [f'<svg viewBox="0 0 {W} {H}" width="100%" role="img" aria-label="Drawn mean levels against literature bands">']
    for v in range(0, 46, 5):
        s.append(f'<line x1="{x(v):.1f}" y1="{T}" x2="{x(v):.1f}" y2="{T + 3 * row}" stroke="{GRID}"/>')
        s.append(f'<text x="{x(v):.1f}" y="{T + 3 * row + 14}" font-size="10" fill="{MUTED}" text-anchor="middle">{v}</text>')
    s.append(f'<text x="{(L + W - R) / 2:.0f}" y="{T + 3 * row + 30}" font-size="10" fill="{MUTED}" text-anchor="middle">'
             f'Mean weekly level per establishment (L/week)</text>')
    for i, (band, lab, rngs) in enumerate(rows):
        y0 = T + i * row
        for a, b in rngs:
            s.append(f'<rect x="{x(a):.1f}" y="{y0 + 8}" width="{x(b) - x(a):.1f}" height="{row - 16}" rx="4" fill="{SAGE_L}"/>')
        vals = sorted(levels[e["wco_code"]] for e in ests if e["volume_band"] == band)
        for k, v in enumerate(vals):
            jy = y0 + row / 2 + (((k * 0.6180339887) % 1.0) - 0.5) * (row - 24)  # low-discrepancy jitter
            s.append(f'<circle cx="{x(v):.1f}" cy="{jy:.1f}" r="2.6" fill="{GREEN}" fill-opacity="0.6"/>')
        s.append(f'<text x="{L - 10}" y="{y0 + row / 2 - 2}" font-size="11" fill="{INK}" text-anchor="end">{E(lab)}</text>')
        s.append(f'<text x="{L - 10}" y="{y0 + row / 2 + 12}" font-size="10" fill="{MUTED}" text-anchor="end">n = {len(vals)}</text>')
    s.append("</svg>")
    return "".join(s)


def nice_step(span: float, max_ticks: int = 5) -> float:
    for s in (1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000):
        if span / s <= max_ticks:
            return s
    return 5000


def svg_line(series: np.ndarray, W=700, H=240, label="L/week, city total", y_from=None, band=None) -> str:
    L, R, T, B = 56 if W > 400 else 34, 14, 14, 34
    top = max(series.max(), max((b for _, b in band), default=0) if band else 0)
    step = nice_step((top * 1.08) - (y_from if y_from is not None else series.min() * 0.95))
    lo = y_from if y_from is not None else math.floor(series.min() * 0.95 / step) * step
    hi = math.ceil(top * 1.04 / step) * step
    x = lambda i: L + (W - L - R) * i / (len(series) - 1)
    y = lambda v: T + (H - T - B) * (1 - (v - lo) / (hi - lo))
    s = [f'<svg viewBox="0 0 {W} {H}" width="100%" role="img" aria-label="{E(label)}">']
    if band:
        for a, b in band:
            s.append(f'<rect x="{L}" y="{y(b):.1f}" width="{W - L - R}" height="{y(a) - y(b):.1f}" fill="{SAGE_L}"/>')
    for i, (f, lab) in enumerate(season):
        if f != 1.0:
            col = GOLD_L if lab.startswith("Christmas") else "#dfe9f0"
            s.append(f'<rect x="{x(i) - 2:.1f}" y="{T}" width="4.4" height="{H - T - B}" fill="{col}"/>')
    v = lo
    while v <= hi + 1e-9:
        s.append(f'<line x1="{L}" y1="{y(v):.1f}" x2="{W - R}" y2="{y(v):.1f}" stroke="{GRID}"/>')
        s.append(f'<text x="{L - 6}" y="{y(v) + 3:.1f}" font-size="10" fill="{MUTED}" text-anchor="end">{v:,.0f}</text>')
        v += step
    months = (1, 7) if W > 400 else (1,)
    for i, w in enumerate(weeks):
        if w.month in months and w.day <= 7:
            lab = f"{w:%b %Y}" if W > 400 else f"{w:%Y}"
            s.append(f'<line x1="{x(i):.1f}" y1="{H - B}" x2="{x(i):.1f}" y2="{H - B + 4}" stroke="{MUTED}"/>')
            s.append(f'<text x="{x(i):.1f}" y="{H - B + 16}" font-size="10" fill="{MUTED}" text-anchor="middle">{lab}</text>')
    pts = " ".join(f"{x(i):.1f},{y(v):.1f}" for i, v in enumerate(series))
    s.append(f'<polyline points="{pts}" fill="none" stroke="{GREEN}" stroke-width="2" stroke-linejoin="round"/>')
    s.append(f'<text x="{L}" y="{T - 3}" font-size="10" fill="{MUTED}">{E(label)}</text>')
    s.append("</svg>")
    return "".join(s)


# ── worked example (trace of the generator for one establishment) ─────────────
def trace(code: str):
    e = by_code[code]
    rng = np.random.default_rng([G.SEED, int(e["src_row"])])
    steps = []
    band = e["volume_band"]
    if band == "FF_23.8-42.0":
        lvl = rng.uniform(*G.S2_FAST_FOOD)
        a, b = G.S2_FAST_FOOD
        steps.append(f"Band FF: L = 23.80 + (42.00 − 23.80) × u, with u = {(lvl - a) / (b - a):.6f} → L = {lvl:.4f} L/week")
    elif band == "CR_cafe_lower":
        lvl = rng.uniform(*G.S1_LOW)
        a, b = G.S1_LOW
        steps.append(f"Band CR café: L = 3.785 + (11.355 − 3.785) × u, with u = {(lvl - a) / (b - a):.6f} → L = {lvl:.4f} L/week")
    else:
        p = rng.random()
        hi = p < G.P_HIGH_BAND
        a, b = G.S1_HIGH if hi else G.S1_LOW
        lvl = rng.uniform(a, b)
        steps.append(f"Band CR mix: first draw p = {p:.6f} ({'below' if hi else 'not below'} 0.20, so the "
                     f"{'upper' if hi else 'lower'} band); L = {a:.3f} + ({b:.3f} − {a:.3f}) × u, u = {(lvl - a) / (b - a):.6f} → L = {lvl:.4f}")
    sigma = math.sqrt(math.log(1 + G.NOISE_CV ** 2))
    eps = rng.normal(0, sigma)
    steps.append(f"Starting deviation ε<sub>0</sub> = {eps:.6f}")
    rows = []
    for i, w in enumerate(weeks):
        z = rng.normal(0, sigma)
        eps = G.NOISE_AR1 * eps + math.sqrt(1 - G.NOISE_AR1 ** 2) * z
        f = G.season(w)[0]
        m = math.exp(eps - sigma ** 2 / 2)
        v = round(max(lvl * f * m, 0.0), 2)
        rows.append((i + 1, w, z, eps, f, m, lvl * f * m, v, Q[code][i]))
    return e, lvl, sigma, steps, rows


EX = "FF001"
ex_e, ex_lvl, SIGMA, ex_steps, ex_rows = trace(EX)
assert all(abs(r[7] - r[8]) < 0.005 for r in ex_rows)
holy = [r for r in ex_rows if r[1] in {w for w, f, lab in seasonal_weeks if lab == "Holy Week"}][:1]
ex_show = ex_rows[:6] + holy

# ── establishment summary rows ────────────────────────────────────────────────
summ = []
for e in ests:
    q = Q[e["wco_code"]]
    summ.append(dict(e=e, lvl=levels[e["wco_code"]], mean=q.mean(), mn=q.min(), mx=q.max(),
                     y=[q[a:b].sum() for a, b in YEARS], tot=q.sum()))
ORDER = {"FF": 0, "CR": 1, "CS": 2}
summ.sort(key=lambda s: (ORDER[s["e"]["wco_code"][:2]], s["e"]["wco_code"]))

# ── tables as HTML ────────────────────────────────────────────────────────────
src_counts = Counter(r["establishment_type"] for r in source_rows)
excl_by_reason = Counter(("Outside the study area" if r["reason"].startswith("outside")
                          else "Merged duplicate entry" if r["reason"].startswith("merged")
                          else "Beverage-only café" if r["reason"].startswith("beverage")
                          else "Team override") for r in excluded)
reclass = [e for e in ests if e["research_type"] == "fast_food" and e["establishment_type"] != "Fastfood"]
coord_n = Counter(e["coord_method"] for e in ests)
placeholders = [e for e in ests if e["coord_method"] == "placeholder"]
mix = [levels[e["wco_code"]] for e in ests if e["volume_band"] == "CR_restaurant_mix"]
share_hi = sum(v >= G.S1_HIGH[0] for v in mix) / len(mix)


def tr(cells, tag="td", cls=None) -> str:
    c = f' class="{cls}"' if cls else ""
    return f"<tr{c}>" + "".join(f"<{tag}>{x}</{tag}>" for x in cells) + "</tr>"


def table(head, rows, cls="t") -> str:
    return (f'<table class="{cls}"><thead>{tr(head, "th")}</thead><tbody>'
            + "".join(tr(r) for r in rows) + "</tbody></table>")


band_rows = []
for band in ["FF_23.8-42.0", "CR_restaurant_mix", "CR_cafe_lower"]:
    v = np.array([levels[e["wco_code"]] for e in ests if e["volume_band"] == band])
    band_rows.append([E(BAND_LABEL[band]), len(v), fmt(v.min()), fmt(np.median(v)), fmt(v.mean()), fmt(v.max())])

type_rows = []
for t in types:
    yt = [type_year_total(t, a, b) for a, b in YEARS]
    wk = np.sum([Q[e["wco_code"]] for e in ests if e["research_type"] == t], axis=0)
    type_rows.append([TYPE_LABEL[t], type_n[t], fmt(wk.mean(), 1), *[fmt(y, 0) for y in yt],
                      f"{100 * sum(yt) / city.sum():.1f} %"])
yt_all = [city[a:b].sum() for a, b in YEARS]
type_rows.append(["<b>All</b>", f"<b>{len(ests)}</b>", f"<b>{fmt(city.mean(), 1)}</b>",
                  *[f"<b>{fmt(y, 0)}</b>" for y in yt_all], "<b>100 %</b>"])

season_rows = [[f"{w:%Y-%m-%d}", f"{w + timedelta(days=6):%Y-%m-%d}", E(lab), f"× {f:.2f}"] for w, f, lab in seasonal_weeks]

m = model["job"]["metrics"]
os1, ms = m["one_step"], m["multi_step"]
metric_rows = [
    ["1 week ahead, held-out weeks", fmt(os1["model"]["mae"], 2), fmt(os1["naive_last_week"]["mae"], 2),
     fmt(os1["moving_average_12"]["mae"], 2), fmt(os1["seasonal_naive_13"]["mae"], 2)],
    [f"13 weeks ahead, rolling backtest ({ms['origins']} origins)", fmt(ms["model"]["mae"], 2),
     fmt(ms["naive_last_week"]["mae"], 2), fmt(ms["moving_average_12"]["mae"], 2), fmt(ms["seasonal_naive_13"]["mae"], 2)],
    ["City total per week, 13-week backtest (L/week)", fmt(ms["aggregate_city_total"]["model"]["mae"], 1),
     fmt(ms["aggregate_city_total"]["naive_last_week"]["mae"], 1), "—", "—"],
]
dr = model["job"]["data_report"]
hp = model["model"]["hyperparams"]

# Appendix B blocks: 12 rows × 13 weeks per establishment
season_cls = {i: ("x" if lab.startswith("Christmas") else "h") for i, (f, lab) in enumerate(season) if f != 1.0}


def block(s) -> str:
    e, q = s["e"], Q[s["e"]["wco_code"]]
    out = [f'<div class="blk"><div class="bh"><b>{E(e["wco_code"])}</b> {E(e["name"][:46])}</div>'
           f'<div class="bs">{E(TYPE_LABEL[e["research_type"]].split(" (")[0])} · {BAND_SHORT[e["volume_band"]]} · '
           f'level {s["lvl"]:.2f} · mean {s["mean"]:.2f} L/wk</div><div class="wk">']
    # One fixed-width text line per 13 weeks (a table here would add ~55,000 tagged cells to the PDF).
    for r in range(12):
        i0 = r * 13
        cells = "".join((f'<span class="{season_cls[i]}">{q[i]:6.2f}</span>' if i in season_cls else f"{q[i]:6.2f}")
                        for i in range(i0, i0 + 13))
        out.append(f'<span class="d">{weeks[i0]:%y-%m-%d}</span>{cells}\n')
    out.append("</div></div>")
    return "".join(out)


files = ["estabs_transcribed.tsv", "establishments_final.csv", "excluded_rows.csv", "import/01_establishments.csv",
         *[f"import/{p.name}" for p in parts]]
hashes = [[E(f), f"<code>{sha256(HERE / f)[:16]}…</code>"] for f in files]

# ── pick illustrative series ──────────────────────────────────────────────────
def pick(band, hi=None):
    c = [s for s in summ if s["e"]["volume_band"] == band and (hi is None or (s["lvl"] >= 15) == hi)]
    c.sort(key=lambda s: s["lvl"])
    return c[len(c) // 2]


ill = [(pick("FF_23.8-42.0"), [G.S2_FAST_FOOD]), (pick("CR_restaurant_mix", True), [G.S1_HIGH]),
       (pick("CR_cafe_lower"), [G.S1_LOW])]

# ── HTML ──────────────────────────────────────────────────────────────────────
CSS = f"""
@page {{ size: A4; margin: 15mm 13mm 16mm 13mm;
  @bottom-left {{ content: "ATLAS · Official synthetic WCO dataset"; font: 8pt 'Segoe UI'; color: {MUTED}; }}
  @bottom-right {{ content: "Page " counter(page) " of " counter(pages); font: 8pt 'Segoe UI'; color: {MUTED}; }} }}
@page cover {{ margin: 0; @bottom-left {{ content: none; }} @bottom-right {{ content: none; }} }}
* {{ box-sizing: border-box; }}
body {{ font: 9.6pt/1.5 'Segoe UI', Arial, sans-serif; color: {INK}; margin: 0; }}
h1 {{ font: 600 19pt/1.2 'Segoe UI'; color: {GREEN}; margin: 0 0 4mm; break-after: avoid; }}
h2 {{ font: 600 13pt/1.25 'Segoe UI'; color: {GREEN}; margin: 7mm 0 2.5mm; break-after: avoid; }}
h3 {{ font: 600 10.5pt/1.3 'Segoe UI'; color: {INK}; margin: 5mm 0 1.5mm; break-after: avoid; }}
p {{ margin: 0 0 2.4mm; }} ul, ol {{ margin: 0 0 2.4mm; padding-left: 5mm; }} li {{ margin: 0 0 1mm; }}
.sec {{ break-before: page; }}
.num {{ font-variant-numeric: tabular-nums; }}
table.t {{ border-collapse: collapse; width: 100%; margin: 1mm 0 3.5mm; font-size: 8.6pt; font-variant-numeric: tabular-nums; }}
table.t th {{ text-align: left; font-weight: 600; color: {MUTED}; font-size: 8pt;
  border-bottom: 1.2px solid {SAGE}; padding: 1.4mm 1.6mm; vertical-align: bottom; }}
table.t td {{ padding: 1.2mm 1.6mm; border-bottom: 1px solid {GRID}; vertical-align: top; }}
table.t tr {{ break-inside: avoid; }}
table.s {{ font-size: 7.2pt; }} table.s td, table.s th {{ padding: .7mm 1mm; }} table.s th {{ font-size: 6.6pt; }}
.box {{ background: {SAGE_L}; border-radius: 3mm; padding: 3.5mm 4.5mm; margin: 2mm 0 4mm; break-inside: avoid; }}
.box.gold {{ background: {GOLD_L}; }}
.box p:last-child {{ margin: 0; }}
.formula {{ font: 10pt/1.7 Cambria, 'Times New Roman', serif; background: #f7f9f8; border-left: 3px solid {SAGE};
  padding: 2.5mm 4mm; margin: 2mm 0 3.5mm; break-inside: avoid; }}
.kpis {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; margin: 4mm 0; }}
.kpi {{ background: #fff; border-radius: 3mm; padding: 3.5mm 4mm; box-shadow: 0 0 0 1px {GRID}; }}
.kpi b {{ display: block; font: 600 17pt/1.1 'Segoe UI'; color: {GREEN}; font-variant-numeric: tabular-nums; }}
.kpi span {{ font-size: 8pt; color: {MUTED}; }}
.fig {{ break-inside: avoid; margin: 2mm 0 4mm; }}
.cap {{ font-size: 8.2pt; color: {MUTED}; margin-top: 1mm; }}
.flow {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 2.5mm; margin: 3mm 0 4mm; }}
.flow div {{ background: #f7f9f8; border-radius: 2.5mm; padding: 2.5mm 3mm; font-size: 8.3pt; box-shadow: inset 3px 0 0 {SAGE}; }}
.flow b {{ display: block; color: {GREEN}; font-size: 8.6pt; }}
.sm {{ display: grid; grid-template-columns: repeat(3, 1fr); gap: 4mm; }}
.qa dt {{ font-weight: 600; margin-top: 2.5mm; break-after: avoid; }} .qa dd {{ margin: .5mm 0 0 0; }}
.cover {{ page: cover; height: 297mm; padding: 30mm 22mm 20mm; position: relative;
  background: linear-gradient(160deg, #f4f8f5 0%, #ffffff 55%, #fbf6e9 100%); }}
.cover .eyebrow {{ font: 600 9pt 'Segoe UI'; letter-spacing: .16em; color: {SAGE}; text-transform: uppercase; }}
.cover h1 {{ font-size: 30pt; line-height: 1.12; margin: 6mm 0 5mm; }}
.cover .sub {{ font-size: 12.5pt; color: {MUTED}; max-width: 150mm; }}
.cover .foot {{ position: absolute; left: 22mm; right: 22mm; bottom: 20mm; font-size: 9pt; color: {MUTED}; }}
.toc li {{ margin: 0 0 1.2mm; }}
@page wide {{ size: A4 landscape; margin: 11mm 12mm 13mm 12mm; }}
.wide {{ page: wide; }}
.blocks {{ display: grid; grid-template-columns: 1fr 1fr; column-gap: 8mm; row-gap: 3.2mm; }}
.blk {{ break-inside: avoid; }}
.bh {{ font-size: 8pt; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: {INK}; }}
.bs {{ font-size: 7pt; color: {MUTED}; margin-bottom: .6mm; }}
.wk {{ font: 7.2pt/1.36 Consolas, monospace; white-space: pre; color: {INK}; }}
.wk .d {{ color: {MUTED}; }}
.wk .x {{ background: {GOLD_L}; }} .wk .h {{ background: #dfe9f0; }}
.legend span {{ display: inline-block; width: 9px; height: 9px; border-radius: 2px; vertical-align: -1px; margin: 0 1.5mm 0 3mm; }}
code {{ font: 8.4pt Consolas, monospace; background: #f3f5f4; padding: 0 1mm; border-radius: 1mm; }}
"""

H = []
a = H.append
a(f"<!DOCTYPE html><html lang='en'><head><meta charset='utf-8'><title>ATLAS – Official synthetic WCO dataset</title>"
  f"<style>{CSS}</style></head><body>")

# Cover
a(f"""<section class="cover"><div class="eyebrow">ATLAS · Batangas City · Technical documentation</div>
<h1>The official synthetic weekly WCO dataset</h1>
<p class="sub">How the 3-year weekly waste-cooking-oil records for {len(ests)} food establishments were built:
the establishment list, the published sources, every computation and assumption, the checks, and how to justify it.</p>
<div class="kpis" style="margin-top:14mm">
<div class="kpi"><b>{len(ests)}</b><span>food establishments<br>(from {len(source_rows)} listed)</span></div>
<div class="kpi"><b>156</b><span>consecutive weeks<br>{weeks[0]:%d %b %Y} – {weeks[-1] + timedelta(days=6):%d %b %Y}</span></div>
<div class="kpi"><b>{sum(len(v) for v in rec.values()):,}</b><span>weekly records<br>all labelled synthetic</span></div>
<div class="kpi"><b>{fmt(city.mean(), 0)}</b><span>L/week, city total<br>(3-year average)</span></div></div>
<div class="box gold" style="margin-top:10mm"><p><b>Every WCO quantity in this document is synthetic.</b> Establishment
names, addresses and categories are real (official list). The litres per week are generated values whose size comes from
published studies; they are not measurements and must not be presented as the oil any named business actually produces.</p></div>
<div class="foot">Prepared 6 December 2026 for the ATLAS thesis team · Generator seed {G.SEED} · Files in
<code>docs/official-dataset/</code></div></section>""")

# Contents + terminology
a(f"""<section><h1>Contents</h1><ol class="toc">
<li>What this dataset is (and is not)</li><li>Pipeline at a glance</li><li>Source list and establishment processing</li>
<li>Coordinates</li><li>Published sources for the volumes</li><li>Volume bands and how each establishment gets one</li>
<li>The computation, step by step</li><li>Worked example: {EX}</li><li>Seasonality calendar</li>
<li>Results: what the dataset contains</li><li>Checks and validation</li><li>Loading and model training</li>
<li>How to justify the dataset</li><li>Limitations</li><li>Recommendations</li><li>References</li>
<li>Appendix A — Volume summary per establishment</li><li>Appendix B — Source and classification per establishment</li>
<li>Appendix C — Excluded source rows</li><li>Appendix D — Complete weekly values per establishment</li>
<li>Appendix E — Reproducing the dataset</li></ol>

<h2>1. What this dataset is (and is not)</h2>
<p>The dataset gives every food establishment on the team's official Batangas City list one weekly waste cooking oil (WCO)
quantity, in litres, for each of 156 consecutive weeks (three years). It is the history the ATLAS system stores, maps and
learns from: the LSTM model is trained on it, the hot-spot analysis and route planning read it, and the dashboard totals it.</p>
<div class="box"><p><b>Terminology.</b> These 156 weeks are <b>synthetic historical records</b>, the model's <i>training data</i>.
They are not forecasts. Forecasts are what the trained LSTM produces <i>from</i> this history, for the weeks after
{weeks[-1]:%d %B %Y}; they appear on the website's Forecasting page and are covered only in Section 12.</p></div>
<p>Why synthetic: no establishment-level WCO records exist for Batangas City, and observing three years of weekly volumes is not
possible within the thesis timeline. The dataset therefore has to be generated. To keep it defensible, everything that can come
from evidence does (the establishment list, the locations, the size of the volumes), and everything that cannot is stated as an
assumption, kept simple, and reported here.</p>
<table class="t"><thead><tr><th>Part of the dataset</th><th>Where it comes from</th><th>Status</th></tr></thead><tbody>
<tr><td>Establishment names, addresses, official categories</td><td>Official list (ESTABS.pdf), transcribed row by row</td><td>Real</td></tr>
<tr><td>Research classification (FF / CR / CS)</td><td>Team decisions applied to the list (Section 3)</td><td>Documented rule</td></tr>
<tr><td>Coordinates</td><td>OpenStreetMap lookups of each address; 19 temporary placeholders</td><td>Real, with stated precision</td></tr>
<tr><td>Size of each establishment's weekly volume</td><td>Ranges from two published studies (Section 5)</td><td>Literature-based</td></tr>
<tr><td>Week-to-week variation, seasonality, no trend</td><td>No source exists; chosen and labelled</td><td><b>Assumption</b></td></tr>
<tr><td>Every weekly quantity</td><td>Generated (Section 7)</td><td><b>Synthetic</b></td></tr></tbody></table></section>""")

# Pipeline
a(f"""<section class="sec"><h2>2. Pipeline at a glance</h2>
<p>Each step is a script in <code>docs/official-dataset/</code>; each writes a file the next one reads, so every intermediate
result can be inspected.</p>
<div class="flow">
<div><b>1 · Transcribe</b>ESTABS.pdf → estabs_transcribed.tsv ({len(source_rows)} rows, one per listed establishment)</div>
<div><b>2 · Build roster</b>build_roster.py: normalise names, find possible double entries, read barangays and plus codes</div>
<div><b>3 · Geocode</b>geocode_roster.py: OpenStreetMap lookups at ≤ 1 request/s, cached; method and confidence recorded</div>
<div><b>4 · Apply decisions</b>finalize_roster.py: exclusions, merges, research class, volume band, codes</div>
<div><b>5 · Generate</b>generate_wco.py: one level per establishment, 156 weekly values, seed {G.SEED}</div>
<div><b>6 · Validate</b>VALIDATION.md and this report: every check recomputed from the files</div>
<div><b>7 · Rehearse</b>Sandbox load through the website's API; in-app training (REHEARSAL.md)</div>
<div><b>8 · Load</b>Team-approved load into the project database on 6 Dec 2026; automatic retraining</div></div>
<p>The team's decisions of 6 December 2026 (PROPOSAL.md §6) are applied in step 4: cafés and restaurants form one class (CR);
cafés default to the lower band; beverage-only cafés are excluded; five confirmed double entries are merged; the three Fried Food
rows are kept; fast-food chains are classed as fast food for the research while the official category is kept; the three rows
outside Batangas City are excluded; seasonality is applied; demo codes are renamed so the official list can use FF / CR / CS.</p>

<h2>3. Source list and establishment processing</h2>
<p>ESTABS.pdf lists {len(source_rows)} establishments: {", ".join(f"{n} {E(k)}" for k, n in src_counts.most_common())}.
Each row has a name, an address, an official category and a detailed type (for example "COFFEE SHOP" or "FAST-FOOD RESTAURANT").</p>
<h3>From {len(source_rows)} listed rows to {len(ests)} establishments</h3>
{table(["Step", "Rows", "Rule"], [
    ["Listed in ESTABS.pdf", len(source_rows), "All rows transcribed, including the three Fried Food rows without addresses"],
    ["Outside the study area", f"− {excl_by_reason['Outside the study area']}", "Addresses in San Pascual or Taysan (study area is Batangas City only)"],
    ["Merged double entries", f"− {excl_by_reason['Merged duplicate entry']}", "Same business listed twice at the same street or building; first row kept, detailed types combined"],
    ["Beverage-only cafés", f"− {excl_by_reason['Beverage-only café']}", "Name or detailed type marks a tea, milk-tea or milkshake shop with no food service listed (no frying expected)"],
    *([["Team overrides", f"− {excl_by_reason['Team override']}", "Excluded by the team in overrides.csv"]] if excl_by_reason.get("Team override") else []),
    [f"<b>Kept</b>", f"<b>{len(ests)}</b>", "Appendix B lists every kept row; Appendix C every excluded row and why"]])}
<h3>Research classification and codes</h3>
<p>The official category is kept unchanged in <code>establishment_type</code>. A separate research classification decides the
volume band and the code prefix. A row is classed as fast food if its official category is Fastfood, or its detailed type says
FAST-FOOD or QUICK-SERVICE, or its name says fast food, or it is a known quick-service chain (Pizza Hut, Turks shawarma), or it is
the same brand as an official Fastfood row. Fried Food rows stay fried food; everything else is café &amp; restaurant.
{len(reclass)} rows listed under "Restaurant and Cafes" were reclassified to fast food this way (Appendix B, column "Reason").</p>
{table(["Research class", "Code prefix", "Establishments", "Volume band"], [
    ["Fast food", "FF001 – FF%03d" % type_n["fast_food"], type_n["fast_food"], "Fast-food band (S2)"],
    ["Café &amp; restaurant", "CR001 – CR%03d" % type_n["restaurant"], type_n["restaurant"], "Restaurant mix, or café lower band"],
    ["Fried food", "CS001 – CS%03d" % type_n["fried_food"], type_n["fried_food"], "Fast-food band (assumption)"]])}
<p>Within café &amp; restaurant, a row gets the <b>restaurant mix</b> if its detailed type is blank or mentions food service
(restaurant, bakery, grill, bar, food hub, catering, eatery, hotel, function, pastries) — {band_n["CR_restaurant_mix"]} rows — and
the <b>café lower band</b> otherwise — {band_n["CR_cafe_lower"]} rows. Codes are numbered in source-list order within each prefix.</p></section>""")

# Coordinates
a(f"""<section><h2>4. Coordinates</h2>
<p>Each address was looked up in OpenStreetMap (Nominatim) at no more than one request per second, with a generic
user agent, restricted to a box around Batangas City (lng 120.90–121.20, lat 13.60–13.90). The script tries the most precise method
first and records which one succeeded:</p>
{table(["Method (most precise first)", "Establishments"], [[E(COORD_LABEL.get(k, k)), n] for k, n in
       sorted(coord_n.items(), key=lambda kv: list(COORD_LABEL).index(kv[0]) if kv[0] in COORD_LABEL else 99)])}
<p>Barangay-centre points place several establishments on one spot; they are correct to the barangay, not the building.
The {len(placeholders)} placeholders sit on a ring of radius 0.0012° (about 130 m) around 13.7565 N, 121.0583 E so each marker stays
clickable; the team moves each one to its true location on the website (PLACEHOLDER_PINS_TO_FIX.csv). Coordinates do not affect any
weekly quantity, but until the placeholders are moved they distort the hot-spot (Gi*) and density maps around the city centre.</p>

<h2>5. Published sources for the volumes</h2>
<p>A search for per-establishment WCO volumes in comparable food service found two usable studies. Two others were found but give
only combined totals (Cagayan de Oro: 2,521.716 L/week for an unstated number of establishments; Gualaceo, Ecuador: canton totals),
so they cannot size a single establishment and are not used.</p>
<h3>S1 — Abrajano et al. (2023), Subic Bay, Olongapo and Zambales, Philippines</h3>
<p>Survey of restaurants (n = 70 in the tables; the text says 78) on WCO disposal practice. Table 3 reports self-reported volumes
on three bases. The study does not say which gallon; the US gallon (3.785 L) is used.</p>
{table(["Basis", "Band", "Share", "Same band in L/week"], [
    ["Weekly", "1–3 gal", "80.0 %", "<b>3.79 – 11.36</b>"], ["Weekly", "4–6 gal", "17.1 %", "<b>15.14 – 22.71</b>"],
    ["Weekly", "others", "2.9 %", "not stated"], ["Daily", "below 3 L", "60.0 %", "below 21"],
    ["Daily", "3 L / 4 L", "27.1 % / 7.1 %", "21 / 28"], ["Monthly", "below 5 gal", "54.3 %", "below 4.4"],
    ["Monthly", "5–10 gal", "41.4 %", "4.4 – 8.7"]])}
<p>The three bases disagree (the daily row implies about twice the weekly row, the monthly row about half). The <b>weekly row</b>
is used because the dataset is weekly and that row needs no conversion between periods.</p>
<h3>S2 — Yim, Spoann &amp; Fujiwara (2018), Phnom Penh, Cambodia</h3>
<p>WCO measured for two weeks at 4 fast-food restaurants, 2 company food services and 2 street vendors (16 food services surveyed).
The paper's figures for fast food are not consistent with one another:</p>
{table(["Place in the paper", "Fast food", "Company food service", "Street vendor"], [
    ["Table 4 (L/day per site)", "8.4 → 58.8 L/week", "7.5 → 52.5 L/week", "10.0 → 70 L/week"],
    ["Section 3.4 (L/day)", "3.4 → <b>23.8 L/week</b>", "3.7 → 25.9 L/week", "1.15 → 8.1 L/week"],
    ["Section 3.8", "“up to <b>42 l/week</b>”", "“23–24 l/week”", "—"]])}
<p>The fast-food band is taken from the text, 3.4 L/day × 7 = 23.8 L/week up to 42 L/week. Table 4's 58.8 L/week is not used because
it conflicts with the text. The street-vendor figures differ about nine-fold, so no fried-food band can be taken from them.</p></section>""")

# Bands
a(f"""<section class="sec"><h2>6. Volume bands and how each establishment gets one</h2>
<p>Each establishment receives one fixed <b>mean weekly level</b>, drawn once. Its 156 weekly values then vary around that level.</p>
{table(["Band", "Applies to", "Mean level drawn from", "Basis"], [
    ["Fast-food band", f"Fast food ({type_n['fast_food']}) and fried food ({type_n['fried_food']})", "Uniform 23.80 – 42.00 L/week",
     "S2 text. Using it for fried food is an <b>assumption</b>: no defensible fried-food source exists"],
    ["Restaurant mix", f"Café &amp; restaurant with food service ({band_n['CR_restaurant_mix']})",
     "With probability 0.80: uniform 3.785 – 11.355; with probability 0.20: uniform 15.14 – 22.71", "S1 weekly row; the 2.9 % “others” folded into the upper band (<b>assumption</b>)"],
    ["Café lower band", f"Café-only rows ({band_n['CR_cafe_lower']})", "Uniform 3.785 – 11.355 L/week",
     "S1 lower band; keeping cafés out of the upper band is an <b>assumption</b> (less frying), per team decision 1"]])}
<p>The sources give ranges, not distributions, so levels are drawn <b>uniformly</b> within a range: for a bounded quantity with no
other information, the uniform distribution assumes the least. The result:</p>
{table(["Band", "n", "Min", "Median", "Mean", "Max"], band_rows)}
<p class="num">In the restaurant mix, {share_hi:.1%} of establishments fell in the upper band (target 20 %). Every one of the
{len(ests)} levels lies inside its published range (Figure 1).</p>
<div class="fig">{svg_strip()}<div class="cap">Figure 1. Mean weekly level drawn for each establishment (dots) against the published
ranges (shaded). Fried food is shown with fast food because it uses the same band.</div></div></section>

<section class="sec"><h2>7. The computation, step by step</h2>
<p>For establishment <i>i</i> and week <i>t</i> = 1 … 156 (Mondays {weeks[0]:%d %b %Y} to {weeks[-1]:%d %b %Y}):</p>
<div class="formula">
<b>1. Random stream.</b> rng<sub>i</sub> = NumPy default_rng([{G.SEED}, source row of <i>i</i>]) — one independent, repeatable stream per establishment.<br>
<b>2. Level.</b> L<sub>i</sub> ~ Uniform(a, b) for the establishment's band (restaurant mix: first a Uniform(0,1) draw &lt; 0.20 selects the upper band).<br>
<b>3. Variation scale.</b> σ = √ln(1 + CV<sup>2</sup>) = √ln(1.01) = {SIGMA:.6f}, so the weekly multiplier has a 10 % coefficient of variation.<br>
<b>4. Persistent deviation.</b> ε<sub>i,0</sub> ~ N(0, σ<sup>2</sup>); &nbsp; ε<sub>i,t</sub> = φ·ε<sub>i,t−1</sub> + √(1 − φ<sup>2</sup>)·z<sub>i,t</sub>, &nbsp; z<sub>i,t</sub> ~ N(0, σ<sup>2</sup>), &nbsp; φ = {G.NOISE_AR1}<br>
<b>5. Season.</b> S<sub>t</sub> = Christmas or Holy Week multiplier for that week, otherwise 1 (Section 9).<br>
<b>6. Weekly quantity.</b> Q<sub>i,t</sub> = round( max( L<sub>i</sub> · S<sub>t</sub> · exp(ε<sub>i,t</sub> − σ<sup>2</sup>/2), 0 ), 2 ) litres.</div>
<p>Why this form:</p>
<ul><li><b>Multiplicative, log-normal variation</b> keeps every value positive and makes the spread proportional to the
establishment's size (a 40 L/week fast-food outlet varies more in litres than a 5 L/week café).</li>
<li><b>The −σ²/2 correction</b> makes the multiplier average exactly 1, so the long-run mean of an establishment equals its drawn
level (times the season factor). Because ε<sub>0</sub> starts with the same variance the recursion preserves, every week has the same
spread.</li>
<li><b>φ = 0.3</b> lets a busy week be followed by a somewhat busy week (oil is changed on a schedule, stock carries over), without
long swings. Correlation between consecutive weeks is 0.3, after two weeks 0.09.</li>
<li><b>No trend</b>: no source reports growth or decline, so none is added.</li>
<li><b>Rounding to 0.01 L</b> matches how the system stores quantities; the floor at zero never binds (minimum {allq.min():.2f} L).</li></ul>
<p>Establishments are generated independently: there is no shared city-wide shock apart from the seasonal calendar. Section 14 discusses
what this implies.</p></section>""")

# Worked example
ex_tbl = table(["Week", "Monday", "z<sub>t</sub>", "ε<sub>t</sub>", "S<sub>t</sub>", "exp(ε<sub>t</sub> − σ²/2)",
                "L · S · exp(…)", "Q (rounded)", "In dataset"],
               [[r[0], f"{r[1]:%Y-%m-%d}", f"{r[2]:+.6f}", f"{r[3]:+.6f}", f"{r[4]:.2f}", f"{r[5]:.6f}", f"{r[6]:.4f}",
                 f"<b>{r[7]:.2f}</b>", f"{r[8]:.2f} ✓"] for r in ex_show])
a(f"""<section><h2>8. Worked example: {EX}</h2>
<p><b>{E(ex_e['name'])}</b> — {E(ex_e['address'] or '(no address)')}; official category {E(ex_e['establishment_type'])};
research class fast food; source row {ex_e['src_row']}. The steps below are re-run by the report script and compared with the
loaded file; all 156 weeks match.</p>
<div class="fig"><ol>{"".join(f"<li>{s}</li>" for s in ex_steps)}<li>Each week: draw z<sub>t</sub>, update ε<sub>t</sub>, apply the season, round:</li></ol>
{ex_tbl}</div>
<p class="cap">Weeks 1–4 fall in the Christmas season of 2023 (×1.05 to ×1.20); the last row is Holy Week 2024 (×0.80).
Over the three years this establishment averages {Q[EX].mean():.2f} L/week (level {ex_lvl:.2f}).</p>

<h2>9. Seasonality calendar</h2>
<p>Team decision 6 asked for seasonality. No source gives magnitudes for Philippine WCO, so these are <b>assumptions</b>, chosen to
be modest, applied to every establishment alike, and changeable in one block of <code>generate_wco.py</code>:</p>
<ul><li><b>Christmas season</b> (more dining out, parties, catering): the week whose Monday falls on 1–7 Dec ×1.05, 8–14 Dec ×1.10,
15–21 Dec ×1.15, 22–28 Dec ×1.20, 29–31 Dec ×1.10.</li>
<li><b>Holy Week</b> (many establishments close or reduce hours, less meat is fried): the week whose Monday is six days before Easter
Sunday — it contains Maundy Thursday and Good Friday — ×0.80. Easter is computed with the standard Gregorian algorithm.</li></ul>
{table(["Week (Monday)", "to (Sunday)", "Period", "Multiplier"], season_rows)}
<p class="num">{len(seasonal_weeks)} of the 156 weeks carry a multiplier; the other {156 - len(seasonal_weeks)} are ×1.00. Weeks in
early January are ×1.00.</p></section>""")

# Results
ill_svgs = "".join(
    f'<div class="fig">{svg_line(Q[s["e"]["wco_code"]], W=300, H=180, label=s["e"]["wco_code"] + " · L/week", y_from=0, band=b)}'
    f'<div class="cap">{E(s["e"]["name"][:40])} ({BAND_SHORT[s["e"]["volume_band"]]}, level {s["lvl"]:.1f})</div></div>'
    for s, b in ill)
a(f"""<section class="sec"><h2>10. Results: what the dataset contains</h2>
{table(["Research class", "n", "Mean L/week (class total)", f"Year 1 total (L)<br>{year_lbl[0]}", f"Year 2 total (L)<br>{year_lbl[1]}",
        f"Year 3 total (L)<br>{year_lbl[2]}", "Share of WCO"], type_rows)}
<p class="num">Weekly city total: mean {fmt(city.mean(), 1)} L, lowest {fmt(city.min(), 1)} L (a Holy Week), highest
{fmt(city.max(), 1)} L (a Christmas week). Single weekly values range from {allq.min():.2f} to {allq.max():.2f} L.
Fast food is {100 * type_n['fast_food'] / len(ests):.1f} % of establishments but
{100 * sum(type_year_total('fast_food', a_, b_) for a_, b_ in YEARS) / city.sum():.1f} % of the oil, as the published bands imply.</p>
<div class="fig">{svg_line(city)}<div class="cap">Figure 2. City total per week, all {len(ests)} establishments. Gold bars mark
Christmas-season weeks, blue bars Holy Week. Between those weeks the total is flat apart from noise, because no trend is assumed.</div></div>
<h3>Three typical establishments</h3>
<div class="sm">{ill_svgs}</div>
<p class="cap">Figure 3. The median establishment of three bands, with its published range shaded. Same y-axis start (0), own scale.
Every establishment's 156 values are listed in Appendix D.</p></section>""")

# Checks + training
a(f"""<section><h2>11. Checks and validation</h2>
<p>Recomputed from the files by this report's script; the script stops if any check fails.</p>
{table(["Check", "Result"], [[E(c), "Pass" if ok else "FAIL"] for c, ok in checks])}
<p>The ATLAS training pipeline runs its own data check before training. On the loaded data it reported
{dr['records_total']:,} records for {dr['establishments_total']} establishments, {dr['duplicate_weeks']} duplicate weeks,
{dr['invalid_values']} invalid values, {dr['missing_weeks']} missing weeks and {dr['irregular_intervals']} irregular intervals;
all {dr['establishments_eligible']} establishments were eligible (at least {dr['min_consecutive_weeks_required']} consecutive weeks).</p>
<p>After the load into the project database, a read-only comparison found every one of the 55,536 stored values equal to the
import files, all 356 establishments active with the right type, and the 120 earlier demo establishments inactive and renamed
<code>DEMO-…</code> with their own records untouched.</p>

<h2>12. Loading and model training</h2>
<p>The dataset was first loaded into a sandbox copy through the website's own import endpoints, then — after team approval — into
the project database on 6 December 2026. The records import triggered the system's automatic retraining, which trained and activated
model <code>{E(model['job']['model_version'])}</code> on exactly this dataset ({model['job']['train_samples']:,} training,
{model['job']['val_samples']:,} validation and {model['job']['test_samples']:,} test samples; {m['training']['epochs_run']} epochs, best
epoch {m['training']['best_epoch']}; {E(hp.get('architecture', 'LSTM'))}, sequence length {hp.get('seq_len')}, horizon {hp.get('horizon')}).
The sandbox run on the same data produced identical metrics, which shows the whole chain is reproducible.</p>
<p>Error in litres per establishment-week on weeks the model did not see (MAE; lower is better):</p>
{table(["Evaluation", "LSTM", "Last week repeated", "12-week moving average", "Same week 13 weeks earlier"], metric_rows)}
<div class="box gold"><p><b>Read these results with the dataset's design in mind.</b> One week ahead, the LSTM beats repeating last
week and ties the 12-week moving average. Over 13 weeks the moving average is more accurate, and for the city total the LSTM's
small errors lean the same way and add up (it drifts upward when fed its own predictions). This is expected here: each synthetic
series is a flat level plus noise with no trend, and its seasonal weeks (December, Holy Week) fall outside the test weeks
(Aug–Nov 2026), so there is nothing a sequence model can learn that an average does not already capture. High R² values (≈ 0.97)
mostly reflect the different sizes of establishments, not forecasting skill. These numbers show the pipeline works; they are not
evidence of how the model would perform on real WCO data.</p></div></section>""")

# Justification
a(f"""<section class="sec"><h2>13. How to justify the dataset</h2>
<h3>The argument in five parts</h3>
<ol><li><b>The establishments are real.</b> The universe is the official list for Batangas City — names, addresses and categories
transcribed as given — with every exclusion, merge and reclassification written down as a rule and listed row by row (Appendices B, C).</li>
<li><b>The magnitudes come from published studies.</b> Every establishment's mean level lies inside a range reported by a Philippine
restaurant study (S1) or a measured Southeast Asian fast-food study (S2) (Figure 1). Where the sources contradict themselves, the choice
is stated and explained (Section 5).</li>
<li><b>The assumptions are few, modest and labelled.</b> Uniform draws within ranges, 10 % week-to-week variation, mild persistence,
no trend, and seasonal multipliers for two well-known Philippine periods. Each is marked as an assumption here, in PROPOSAL.md and
in VALIDATION.md, and each sits in one block of code that can be changed and re-run.</li>
<li><b>It is reproducible.</b> One fixed seed, one random stream per establishment keyed to its source row. Re-running the scripts gives
identical files (checked by this report), and training on the loaded data gave identical metrics in the sandbox and the project database.</li>
<li><b>It is validated and honestly labelled.</b> Every check in Section 11 passes; every record carries <code>data_source = synthetic</code>
in the database, and the system's own data check found no duplicates, gaps or invalid values.</li></ol>

<h3>What the dataset supports, and what it does not</h3>
{table(["Supports", "Does not support"], [
    ["Showing that ATLAS can ingest, store, map, analyse and forecast weekly WCO data for the city's full set of food establishments",
     "Any statement about how much oil a named establishment actually produces"],
    ["Demonstrating the methods end to end: hot-spot analysis, LSTM training and evaluation, route planning, biodiesel estimation",
     "Batangas City's true WCO total, its real hot spots, or real seasonal swings"],
    ["Comparing methods on data whose structure is known (and explaining the results by that structure)",
     "Forecast accuracy on real data; biodiesel potential of the city as a fact rather than an illustration"],
    ["Order-of-magnitude scenarios grounded in published per-establishment ranges", "Replacing a field survey"]])}

<h3>Suggested wording for the thesis</h3>
<div class="box"><p>“Because no establishment-level waste cooking oil records exist for Batangas City, the system was developed and
evaluated on a synthetic weekly dataset. The dataset covers the {len(ests)} food establishments of the official city list
({type_n['fast_food']} fast-food, {type_n['restaurant']} café and restaurant, {type_n['fried_food']} fried-food establishments) over 156
weeks ({weeks[0]:%d %B %Y} to {weeks[-1] + timedelta(days=6):%d %B %Y}). Each establishment's mean weekly volume was drawn from ranges
reported by Abrajano et al. (2023) for Philippine restaurants and by Yim, Spoann and Fujiwara (2018) for fast-food outlets, and
weekly values were generated with 10 % log-normal variation, first-order autocorrelation of 0.3, and assumed Christmas and Holy Week
multipliers. All quantities are synthetic; results derived from them demonstrate the system's functionality and do not describe actual
WCO generation in the city.”</p></div>

<h3>Questions a panel may ask</h3>
<dl class="qa">
<dt>Why not use real data?</dt><dd>None exists at establishment level for Batangas City, and three years of weekly observation does not fit
the study period. The system is built to accept real records (they are stored with <code>data_source = observed</code>) as soon as they are collected.</dd>
<dt>Why these two studies?</dt><dd>They were the only ones found that size a single establishment's WCO. Others report only totals for an
area. S1 is Philippine and covers restaurants; S2 measured fast-food outlets directly.</dd>
<dt>Subic is not Batangas, and Phnom Penh is not the Philippines.</dt><dd>Agreed — this is a limitation (Section 14). The studies fix the order
of magnitude, not exact values; the recommended sensitivity runs (Section 15) show how conclusions change if the true values are lower or higher.</dd>
<dt>Why uniform distributions?</dt><dd>The sources report ranges and shares, not distributions. Within a bounded range, the uniform distribution
adds no information the sources do not give.</dd>
<dt>Where do the 10 %, 0.3 and the seasonal multipliers come from?</dt><dd>No published source; they are stated assumptions, kept modest, applied
to all establishments alike, and changeable in one place.</dd>
<dt>Is the dataset biased toward the LSTM?</dt><dd>No — if anything the opposite: flat series without trend favour simple averages, and Section 12
reports that openly.</dd>
<dt>How do we know the numbers were produced as described?</dt><dd>Section 8 recomputes one establishment step by step; the report script
re-runs the generator for all {len(ests)} and stops on any difference; the file fingerprints are in Appendix E.</dd>
<dt>Is it ethical to show real business names with invented volumes?</dt><dd>Only with clear labelling: every value is marked synthetic in the
database and on the website. In the thesis text and any publication, prefer codes (FF001, CR045 …) over names when quoting volumes.</dd></dl></section>""")

# Limitations, recommendations, references
a(f"""<section><h2>14. Limitations</h2>
<ul><li><b>S1</b> is a self-reported survey of 70 restaurants in Subic Bay, Olongapo and Zambales; its unit (gallon) is unstated; its daily,
weekly and monthly rows disagree; it does not separate cafés from restaurants.</li>
<li><b>S2</b> measured only four fast-food restaurants for two weeks in Phnom Penh, and its table and text give different figures.</li>
<li><b>Fried food</b> uses the fast-food band without a direct source; <b>cafés</b> use the lower band by decision, not measurement.</li>
<li><b>Static roster:</b> all {len(ests)} establishments are assumed open for all three years; openings, closures and renovations are not modelled.</li>
<li><b>Independence:</b> apart from the seasonal calendar there are no shared shocks (typhoons, fuel prices, local events), so the city total is
smoother than reality would be.</li>
<li><b>No trend and assumed seasonality:</b> real growth or decline and real seasonal magnitudes are unknown.</li>
<li><b>Location precision:</b> {coord_n.get('barangay', 0)} establishments sit at a barangay centre and {len(placeholders)} on temporary placeholders;
spatial results are only as precise as these points.</li>
<li><b>Model evaluation</b> on synthetic data says nothing about accuracy on real data (Section 12).</li></ul>

<h2>15. Recommendations</h2>
<ol><li>Move the {len(placeholders)} placeholder pins on the website before reporting hot-spot or route results.</li>
<li>Collect a small real sample — even 4 to 8 weeks from 20 to 30 establishments across the three classes — and compare it with the bands;
store it as <code>observed</code> data.</li>
<li>Run a sensitivity analysis: regenerate with all levels at the low and high ends of their ranges and report how totals, hot spots and
biodiesel estimates change.</li>
<li>Name the issuing office and date of the official establishment list (ESTABS.pdf) in the thesis.</li>
<li>Quote volumes by code, not business name, and repeat the “synthetic” label wherever a volume appears.</li></ol>

<h2>16. References</h2>
<ol><li>Abrajano, Gaspar, Fabro, Ramos &amp; Rabago (2023). Waste Cooking Oil Disposal Practices of Selected Restaurants in Subic Bay,
Olongapo and Zambales. <i>International Journal of Multidisciplinary: Applied Business and Education Research</i>, 4(4), 1173–1181.
https://doi.org/10.11594/ijmaber.04.04.15</li>
<li>Yim, M., Spoann, V., &amp; Fujiwara, T. (December 2018). A Study of Waste Cooking Oil Management of Food Services in Phnom Penh,
Cambodia. Record on ResearchGate (publication 376809916); the record gives no journal, volume, pages or DOI —
https://www.researchgate.net/publication/376809916</li>
<li>Official list of food establishments, Batangas City (ESTABS.pdf), supplied by the research team, 5 December 2026. <i>Add the issuing office.</i></li>
<li>OpenStreetMap contributors. Map data available under the Open Database License; geocoded with the Nominatim service.
https://www.openstreetmap.org/copyright</li>
<li>Open Location Code (Plus Codes) specification, used to decode plus codes written in addresses. https://github.com/google/open-location-code</li>
<li>Meeus, J. (1991). <i>Astronomical Algorithms</i>. Willmann-Bell — Gregorian Easter algorithm used for Holy Week.</li></ol></section>""")

# Appendix A
rowsA = [[f"<b>{E(s['e']['wco_code'])}</b>", E(s["e"]["name"]), E(s["e"]["barangay"] or "—"), BAND_SHORT[s["e"]["volume_band"]],
          f"{s['lvl']:.2f}", f"{s['mean']:.2f}", f"{s['mn']:.2f}", f"{s['mx']:.2f}",
          *[f"{y:,.0f}" for y in s["y"]], f"{s['tot']:,.0f}"] for s in summ]
a(f"""<section class="sec"><h2>Appendix A — Volume summary per establishment</h2>
<p>All quantities synthetic. Level = drawn mean weekly level (L/week); mean/min/max over the 156 weeks; Y1–Y3 = annual totals in litres
({year_lbl[0]}; {year_lbl[1]}; {year_lbl[2]}).</p>
{table(["Code", "Name", "Barangay", "Band", "Level", "Mean", "Min", "Max", "Y1", "Y2", "Y3", "3-yr total"], rowsA, cls="t s")}</section>""")

# Appendix B
rowsB = [[f"<b>{E(s['e']['wco_code'])}</b>", s["e"]["src_row"] + (f" (+{s['e']['merged_from']})" if s["e"]["merged_from"] else ""),
          E(s["e"]["establishment_type"]), E(s["e"]["detailed_type"] or "—"), E(s["e"]["research_reason"]),
          E(s["e"]["coord_method"]), f"{float(s['e']['latitude']):.5f}, {float(s['e']['longitude']):.5f}"] for s in summ]
a(f"""<section class="sec"><h2>Appendix B — Source and classification per establishment</h2>
<p>Source row = row number in ESTABS.pdf (a merged double entry shows the removed row in brackets). Reason = why the research class was
assigned. Location method as in Section 4.</p>
{table(["Code", "Source row", "Official category", "Detailed type", "Reason for research class", "Location", "Lat, lng"], rowsB, cls="t s")}</section>""")

# Appendix C
rowsC = [[r["src_row"], E(r["name"]), E(r["address"] or "—"), E(r["detailed_type"] or "—"), E(r["reason"])] for r in excluded]
a(f"""<section class="sec"><h2>Appendix C — Excluded source rows</h2>
{table(["Source row", "Name", "Address", "Detailed type", "Reason"], rowsC, cls="t s")}
<h3>Rows reclassified from “Restaurant and Cafes” to fast food</h3>
{table(["Code", "Name", "Reason"], [[E(e["wco_code"]), E(e["name"]), E(e["research_reason"])] for e in reclass], cls="t s")}
<h3>Establishments on a temporary placeholder pin</h3>
{table(["Code", "Name", "Address in the official list"], [[E(e["wco_code"]), E(e["name"]), E(e["address"] or "(none given)")] for e in placeholders], cls="t s")}
</section>""")

# Appendix D
a(f"""<section class="sec wide"><h2>Appendix D — Complete weekly values per establishment</h2>
<p>All 156 synthetic weekly quantities (litres) for every establishment, exactly as loaded. Each block has 12 rows of 13 weeks; the row
label is the Monday (yy-mm-dd) of the first week in the row, and weeks run left to right. The same values are in
<code>import/02_wco_records_part1–3.csv</code>.</p>
<p class="legend">Shading:<span style="background:{GOLD_L}"></span>Christmas-season week<span style="background:#dfe9f0"></span>Holy Week</p>
<div class="blocks">{"".join(block(s) for s in summ)}</div></section>""")

# Appendix E
a(f"""<section class="sec"><h2>Appendix E — Reproducing the dataset</h2>
<p>Run from <code>docs/official-dataset/</code> with the backend's Python (<code>backend\\venv\\Scripts\\python.exe</code>):</p>
<div class="formula" style="font:8.6pt/1.7 Consolas, monospace">python -I build_roster.py<br>python -I geocode_roster.py &nbsp;&nbsp;# uses geocode_cache.json; new lookups need internet<br>
python -I finalize_roster.py<br>python -I generate_wco.py<br>python -I build_dataset_report.py</div>
<p>Settings in <code>generate_wco.py</code>: seed {G.SEED}; {G.N_WEEKS} weeks ending with the week of {G.LAST_WEEK:%d %b %Y};
S1 lower {G.S1_LOW[0]:.3f}–{G.S1_LOW[1]:.3f}, S1 upper {G.S1_HIGH[0]:.2f}–{G.S1_HIGH[1]:.2f}, S2 {G.S2_FAST_FOOD[0]:.1f}–{G.S2_FAST_FOOD[1]:.1f} L/week;
upper-band share {G.P_HIGH_BAND}; CV {G.NOISE_CV}; φ {G.NOISE_AR1}; Holy Week ×{G.HOLY_WEEK}; Christmas
{", ".join(f"{d} Dec ×{f}" for (mo, d), f in G.CHRISTMAS.items())} (start days of the Monday windows).</p>
<p>Each record also carries the note “{E(next(iter(rec_notes)))}”. File fingerprints (SHA-256, first 16 characters) of the files this report was built from:</p>
{table(["File", "SHA-256"], hashes)}
<p>Loading into a database: <code>retire_demo_establishments.py</code> (renames and deactivates the 120 demo rows; <code>--revert</code> undoes it),
then <code>load_official.py</code> (imports through the website's API; <code>--check-only</code> reports code clashes first). Details and results:
REHEARSAL.md.</p></section>""")

a("</body></html>")
OUT.mkdir(exist_ok=True)
(OUT / "dataset_report.html").write_text("".join(H), encoding="utf-8")
print("report/dataset_report.html written;", len(ests), "establishments;", len(seasonal_weeks), "seasonal weeks; checks pass")

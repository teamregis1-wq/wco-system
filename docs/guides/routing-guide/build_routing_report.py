"""Build the route optimisation / path finding guide (HTML, printed to PDF with headless Edge).

Usage:  python -I build_routing_report.py
Input:  examples.json (from run_examples.py, i.e. real responses of the running system)
Output: report/routing_report.html  -> print to docs/guides/ATLAS_Route_Optimization_Guide.pdf

Every number in the worked examples is read from examples.json; the formulas are
re-applied here to the API's own outputs and the script stops if they disagree.
"""
from __future__ import annotations

import html
import json
import math
import statistics
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "report"
E = html.escape
X = json.loads((HERE / "examples.json").read_text(encoding="utf-8"))

GREEN, SAGE, SAGE_L, GOLD, GOLD_L, INK, MUTED, GRID = (
    "#1f5c3f", "#7fa58b", "#e4eee6", "#b8892b", "#f6ecd2", "#1d2a24", "#5d6b64", "#e3e8e5")


def fmt(x: float, d: int = 2) -> str:
    return f"{x:,.{d}f}"


def tr(cells, tag="td") -> str:
    return "<tr>" + "".join(f"<{tag}>{c}</{tag}>" for c in cells) + "</tr>"


def table(head, rows, cls="t") -> str:
    return (f'<table class="{cls}"><thead>{tr(head, "th")}</thead><tbody>'
            + "".join(tr(r) for r in rows) + "</tbody></table>")


TYPE = {"fast_food": "Fast food", "restaurant": "Café/restaurant", "fried_food": "Fried food"}

# ── checks: re-apply the documented formulas to the API's own outputs ─────────
allr = X["ranking_all"]["results"]
V = [r["wco_liters"] for r in allr]
C = [r["road_distance_km"] for r in allr]
vmin, vmax, cmin, cmax = min(V), max(V), min(C), max(C)
for r in allr:
    vs = (r["wco_liters"] - vmin) / (vmax - vmin)
    ps = (cmax - r["road_distance_km"]) / (cmax - cmin)
    assert abs(vs - r["volume_score"]) < 6e-4 and abs(ps - r["proximity_score"]) < 6e-4, r["wco_code"]
    assert abs(0.5 * vs + 0.5 * ps - r["composite_score"]) < 6e-4, r["wco_code"]
top8 = X["ranking"]["0.5"]["results"]
assert [r["wco_code"] for r in allr[:8]] == [r["wco_code"] for r in top8]
w0, w1 = X["ranking"]["0.0"]["results"], X["ranking"]["1.0"]["results"]
assert all(a["road_distance_km"] <= b["road_distance_km"] for a, b in zip(w0, w0[1:]))
assert all(a["wco_liters"] >= b["wco_liters"] for a, b in zip(w1, w1[1:]))
trip, tripw, tripc, p2p, nn = X["trip"], X["trip_wide"], X["trip_capacity"], X["p2p"], X["nn_vs_optimal"]
for t in (trip, tripw, tripc):
    assert t["is_heuristic"] and t["distance_basis"] == "road"
    assert t["estimated_duration_min"] == round(t["total_distance_km"] / 30 * 60, 0)
assert X["replica_matches_api_order"] is True
ex1 = allr[0]
ratios = [r["road_distance_km"] / r["straight_line_km"] for r in allr if r["straight_line_km"] > 0.05]
origin = X["origin"]

# ── charts (inline SVG, print only) ───────────────────────────────────────────
def svg_arch() -> str:
    W, H = 720, 330
    s = [f'<svg viewBox="0 0 {W} {H}" width="100%" role="img" aria-label="Architecture of the routing module">',
         f'<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">'
         f'<path d="M0,0 L10,5 L0,10 z" fill="{MUTED}"/></marker></defs>']

    def box(x, y, w, h, title, lines, fill="#fff", stroke=GRID, tcol=GREEN):
        s.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="9" fill="{fill}" stroke="{stroke}" stroke-width="1.3"/>')
        s.append(f'<text x="{x + 10}" y="{y + 19}" font-size="11.5" font-weight="600" fill="{tcol}">{E(title)}</text>')
        for i, ln in enumerate(lines):
            s.append(f'<text x="{x + 10}" y="{y + 36 + i * 14}" font-size="9.6" fill="{INK}">{E(ln)}</text>')

    def arrow(x1, y1, x2, y2, label="", dy=-4):
        s.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{MUTED}" stroke-width="1.2" marker-end="url(#ar)"/>')
        if label:
            s.append(f'<text x="{(x1 + x2) / 2}" y="{(y1 + y2) / 2 + dy}" font-size="8.6" fill="{MUTED}" text-anchor="middle">{E(label)}</text>')

    box(8, 20, 200, 200, "Browser (Next.js + Leaflet)",
        ["Routes page, four tabs:", " · Collector Finder", " · Multi-stop", " · Point-to-point", " · History",
         "Live navigation (GPS, voice,", "  wake lock, rerouting)", "Export PDF / CSV", "Place search"],
        fill="#f7f9f8")
    box(262, 20, 200, 200, "FastAPI backend",
        ["routers/analysis.py", " · /analysis/collector-ranking", " · /routes/collection-route",
         " · /routes/compute", " · /routes/saved", "routers/tracking.py (locations)",
         "services/collector_ranking.py", "services/route_options.py", "(pure functions, unit-tested)"],
        fill=SAGE_L, stroke=SAGE)
    box(516, 8, 196, 66, "OSRM fastest server", ["profile car (time-like weight)", "table · route · nearest"])
    box(516, 84, 196, 56, "OSRM shortest server", ["profile car-shortest (distance)", "optional"])
    box(516, 150, 196, 70, "PostgreSQL + PostGIS", ["establishments (geom)", "wco_generation_records",
                                                   "saved_routes · collector_locations"])
    box(262, 248, 200, 60, "In-process cache + audit log", ["rankings 300 s · routes 120 s", "dropped on any data write"])
    box(8, 248, 200, 60, "OpenStreetMap Nominatim", ["place search for the origin", "(called by the browser)"])
    arrow(208, 95, 262, 95, "request", dy=-5)
    arrow(262, 125, 208, 125, "result", dy=13)
    arrow(462, 45, 516, 45)
    arrow(462, 112, 516, 112)
    arrow(462, 185, 516, 185, "SQL", dy=-5)
    arrow(362, 220, 362, 248)
    arrow(108, 220, 108, 248)
    s.append("</svg>")
    return "".join(s)


def svg_score_bars(rows, w=0.5) -> str:
    W, L, R, T, rh = 720, 250, 70, 26, 24
    H = T + rh * len(rows) + 30
    x = lambda v: L + (W - L - R) * v
    s = [f'<svg viewBox="0 0 {W} {H}" width="100%" role="img" aria-label="Composite score split into volume and proximity parts">']
    for v in (0, .25, .5, .75, 1):
        s.append(f'<line x1="{x(v):.1f}" y1="{T - 4}" x2="{x(v):.1f}" y2="{T + rh * len(rows)}" stroke="{GRID}"/>')
        s.append(f'<text x="{x(v):.1f}" y="{T + rh * len(rows) + 14}" font-size="10" fill="{MUTED}" text-anchor="middle">{v:g}</text>')
    s.append(f'<rect x="{L}" y="4" width="10" height="10" rx="2" fill="{GREEN}"/>'
             f'<text x="{L + 15}" y="13" font-size="10" fill="{INK}">w · volume score</text>'
             f'<rect x="{L + 130}" y="4" width="10" height="10" rx="2" fill="{SAGE}"/>'
             f'<text x="{L + 145}" y="13" font-size="10" fill="{INK}">(1 − w) · proximity score</text>')
    for i, r in enumerate(rows):
        y0 = T + i * rh
        a, b = w * r["volume_score"], (1 - w) * r["proximity_score"]
        s.append(f'<text x="{L - 8}" y="{y0 + 15}" font-size="10" fill="{INK}" text-anchor="end">'
                 f'{r["rank"]}. {E(r["wco_code"])} {E(r["name"][:24])}</text>')
        s.append(f'<rect x="{x(0):.1f}" y="{y0 + 4}" width="{x(a) - x(0):.1f}" height="{rh - 8}" fill="{GREEN}"/>')
        s.append(f'<rect x="{x(a) + 1:.1f}" y="{y0 + 4}" width="{max(0, x(a + b) - x(a) - 1):.1f}" height="{rh - 8}" fill="{SAGE}"/>')
        s.append(f'<text x="{x(a + b) + 6:.1f}" y="{y0 + 15}" font-size="10" fill="{INK}">{r["composite_score"]:.4f}</text>')
    s.append(f'<text x="{(L + W - R) / 2}" y="{H - 2}" font-size="10" fill="{MUTED}" text-anchor="middle">Composite score (0–1)</text>')
    s.append("</svg>")
    return "".join(s)


def svg_scatter() -> str:
    W, H, L, R, T, B = 720, 330, 54, 20, 16, 40
    xmax, ymax = math.ceil(cmax), 45
    x = lambda v: L + (W - L - R) * v / xmax
    y = lambda v: T + (H - T - B) * (1 - v / ymax)
    s = [f'<svg viewBox="0 0 {W} {H}" width="100%" role="img" aria-label="Volume against road distance for every candidate">']
    for v in range(0, ymax + 1, 5):
        s.append(f'<line x1="{L}" y1="{y(v):.1f}" x2="{W - R}" y2="{y(v):.1f}" stroke="{GRID}"/>'
                 f'<text x="{L - 6}" y="{y(v) + 3:.1f}" font-size="10" fill="{MUTED}" text-anchor="end">{v}</text>')
    for v in range(0, xmax + 1):
        s.append(f'<text x="{x(v):.1f}" y="{H - B + 15}" font-size="10" fill="{MUTED}" text-anchor="middle">{v}</text>')
    s.append(f'<text x="{(L + W - R) / 2}" y="{H - 6}" font-size="10" fill="{MUTED}" text-anchor="middle">Road distance from the origin (km, OSRM)</text>')
    s.append(f'<text x="{L}" y="{T - 4}" font-size="10" fill="{MUTED}">WCO, L/week (latest week)</text>')
    # iso-score line through rank 8: composite = s8
    s8 = top8[-1]["composite_score"]
    seg = []
    for k in range(0, 201):
        c = xmax * k / 200
        vv = vmin + (vmax - vmin) * (2 * s8 - (cmax - c) / (cmax - cmin))
        if 0 <= vv <= ymax:
            seg.append(f"{x(c):.1f},{y(vv):.1f}")
    s.append(f'<polyline points="{" ".join(seg)}" fill="none" stroke="{GOLD}" stroke-width="1.4" stroke-dasharray="5 4"/>')
    lx = 3.0
    s.append(f'<text x="{x(lx) + 6:.1f}" y="{y(vmin + (vmax - vmin) * (2 * s8 - (cmax - lx) / (cmax - cmin))) + 14:.1f}" '
             f'font-size="9.5" fill="{GOLD}">composite = {s8:.4f} (score of rank 8)</text>')
    top_codes = {r["wco_code"]: r["rank"] for r in top8}
    for r in allr:
        if r["wco_code"] not in top_codes:
            s.append(f'<circle cx="{x(r["road_distance_km"]):.1f}" cy="{y(r["wco_liters"]):.1f}" r="3.2" '
                     f'fill="{SAGE}" fill-opacity="0.75"/>')
    labs = sorted(((x(r["road_distance_km"]), y(r["wco_liters"]), r) for r in top8), key=lambda t: t[1])
    # Labels of the points near the origin go in one column (stacked, with leader lines).
    col_x, last = x(0.6), -1e9
    for px, py, r in labs:
        txt = f'{r["rank"]} {E(r["wco_code"])}'
        if px < x(1.0):
            ly = max(py + 3, last + 12)
            last = ly
            s.append(f'<line x1="{px + 4:.1f}" y1="{py:.1f}" x2="{col_x - 3:.1f}" y2="{ly - 3:.1f}" stroke="{MUTED}" stroke-width=".6"/>')
            s.append(f'<text x="{col_x:.1f}" y="{ly:.1f}" font-size="9.4" fill="{INK}">{txt}</text>')
        else:
            s.append(f'<text x="{px - 8:.1f}" y="{py + 3:.1f}" font-size="9.4" fill="{INK}" text-anchor="end">{txt}</text>')
    for px, py, r in labs:
        s.append(f'<circle cx="{px:.1f}" cy="{py:.1f}" r="4" fill="{GREEN}" stroke="#fff" stroke-width="1"/>')
    s.append("</svg>")
    return "".join(s)


def svg_trip_map(t, W=720, H=470) -> str:
    geom = t["geometry"] or []
    stops = t["stops"]
    dep = (t["depot_lat"], t["depot_lng"])
    allp = geom + [list(dep)] + [[s_["lat"], s_["lng"]] for s_ in stops]
    lat0 = sum(p[0] for p in allp) / len(allp)
    kx = math.cos(math.radians(lat0))
    xs = [p[1] * kx for p in allp]
    ys = [p[0] for p in allp]
    pad = 34
    sc = min((W - 2 * pad) / (max(xs) - min(xs)), (H - 2 * pad - 20) / (max(ys) - min(ys)))
    ox = (W - sc * (max(xs) - min(xs))) / 2
    oy = (H - 20 - sc * (max(ys) - min(ys))) / 2
    P = lambda la, ln: (ox + sc * (ln * kx - min(xs)), oy + sc * (max(ys) - la))
    s = [f'<svg viewBox="0 0 {W} {H}" width="100%" role="img" aria-label="Road route of the city-scale trip">',
         f'<rect x="0" y="0" width="{W}" height="{H}" rx="10" fill="#f7f9f8"/>']
    pts = " ".join("{:.1f},{:.1f}".format(*P(la, ln)) for la, ln in geom)
    s.append(f'<polyline points="{pts}" fill="none" stroke="{GREEN}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>')
    groups: dict[tuple, list] = {}
    for st in stops:
        groups.setdefault((round(st["lat"], 5), round(st["lng"], 5)), []).append(st["stop_number"])
    for (la, ln), nums in groups.items():
        px, py = P(la, ln)
        lab = str(nums[0]) if len(nums) == 1 else f"{nums[0]}–{nums[-1]}"
        rr = 9 if len(lab) == 1 else 13
        s.append(f'<circle cx="{px:.1f}" cy="{py:.1f}" r="{rr}" fill="#fff" stroke="{GREEN}" stroke-width="2"/>'
                 f'<text x="{px:.1f}" y="{py + 3.5:.1f}" font-size="9.5" font-weight="600" fill="{GREEN}" text-anchor="middle">{lab}</text>')
    dx, dy = P(*dep)
    s.append(f'<rect x="{dx - 8:.1f}" y="{dy - 8:.1f}" width="16" height="16" rx="3" fill="{GOLD}"/>'
             f'<rect x="24" y="20" width="12" height="12" rx="2" fill="{GOLD}"/>'
             f'<text x="42" y="30" font-size="10" fill="{INK}">Start and end (collector position)</text>'
             f'<circle cx="30" cy="48" r="7" fill="#fff" stroke="{GREEN}" stroke-width="2"/>'
             f'<text x="42" y="52" font-size="10" fill="{INK}">Stop, numbered in visiting order</text>')
    km_px = sc / 110.574
    s.append(f'<line x1="{W - 30 - km_px:.1f}" y1="{H - 18}" x2="{W - 30}" y2="{H - 18}" stroke="{INK}" stroke-width="2"/>'
             f'<text x="{W - 30 - km_px / 2:.1f}" y="{H - 24}" font-size="9.5" fill="{INK}" text-anchor="middle">1 km</text>'
             f'<text x="24" y="{H - 14}" font-size="9.5" fill="{MUTED}">North is up. Line = OSRM road geometry of the whole tour '
             f'({len(geom)} vertices). No basemap is drawn.</text>')
    s.append("</svg>")
    return "".join(s)


def svg_capacity(t) -> str:
    W, L, R = 720, 20, 20
    cap = t["vehicle_capacity_liters"]
    full = sum(s_["wco_liters"] for s_ in t["stops"]) + max(u["wco_liters"] for u in t["unassigned"])
    scale = (W - L - R) / max(full, cap) * 0.98
    s = [f'<svg viewBox="0 0 {W} 130" width="100%" role="img" aria-label="Vehicle load against capacity">']
    x = L
    for st in t["stops"]:
        w_ = st["wco_liters"] * scale
        s.append(f'<rect x="{x:.1f}" y="30" width="{w_ - 2:.1f}" height="30" rx="3" fill="{GREEN}"/>'
                 f'<text x="{x + w_ / 2:.1f}" y="49" font-size="10" fill="#fff" text-anchor="middle">'
                 f'{st["stop_number"]}. {E(st["wco_code"])} {st["wco_liters"]:.2f} L</text>')
        x += w_
    cx = L + cap * scale
    s.append(f'<rect x="{x:.1f}" y="30" width="{cx - x:.1f}" height="30" rx="3" fill="{GRID}"/>'
             f'<text x="{(x + cx) / 2:.1f}" y="49" font-size="9.5" fill="{INK}" text-anchor="middle">free {cap - (x - L) / scale:.2f} L</text>')
    # The stop the uncapacitated trip would visit next (same rule, same distances).
    done = {s_["establishment_id"] for s_ in t["stops"]}
    nxt = next(s_ for s_ in trip["stops"] if s_["establishment_id"] not in done)
    s.append(f'<rect x="{x:.1f}" y="66" width="{nxt["wco_liters"] * scale:.1f}" height="22" rx="3" fill="none" '
             f'stroke="{GOLD}" stroke-dasharray="4 3" stroke-width="1.4"/>'
             f'<text x="{W - R}" y="103" font-size="9.5" fill="{INK}" text-anchor="end">Next nearest stop, {E(nxt["wco_code"])} '
             f'{E(nxt["name"][:24])} ({nxt["wco_liters"]:.2f} L): does not fit</text>')
    s.append(f'<line x1="{cx:.1f}" y1="18" x2="{cx:.1f}" y2="92" stroke="{INK}" stroke-width="1.6"/>'
             f'<text x="{cx:.1f}" y="13" font-size="10" fill="{INK}" text-anchor="middle">capacity {cap:g} L</text>'
             f'<text x="{L}" y="124" font-size="9.5" fill="{MUTED}">Load {t["total_wco_liters"]} L = {t["capacity_used_pct"]} % of capacity. '
             f'Bars are drawn to scale.</text>')
    s.append("</svg>")
    return "".join(s)


def svg_gap_hist() -> str:
    W, H, L, R, T, B = 720, 230, 46, 16, 18, 42
    gaps = [r["gap_pct"] for r in nn["rows"]]
    bins = [0] * 10
    for g in gaps:
        bins[min(9, int(g // 2))] += 1
    ymax = max(bins) + (2 - max(bins) % 2)
    bw = (W - L - R) / 10
    y = lambda v: T + (H - T - B) * (1 - v / ymax)
    s = [f'<svg viewBox="0 0 {W} {H}" width="100%" role="img" aria-label="Distribution of the nearest-neighbour gap">']
    for v in range(0, ymax + 1, 2):
        s.append(f'<line x1="{L}" y1="{y(v):.1f}" x2="{W - R}" y2="{y(v):.1f}" stroke="{GRID}"/>'
                 f'<text x="{L - 6}" y="{y(v) + 3:.1f}" font-size="10" fill="{MUTED}" text-anchor="end">{v}</text>')
    for i, c in enumerate(bins):
        x0 = L + i * bw
        if c:
            s.append(f'<rect x="{x0 + 3:.1f}" y="{y(c):.1f}" width="{bw - 6:.1f}" height="{y(0) - y(c):.1f}" rx="2" fill="{GREEN}"/>'
                     f'<text x="{x0 + bw / 2:.1f}" y="{y(c) - 4:.1f}" font-size="10" fill="{INK}" text-anchor="middle">{c}</text>')
        s.append(f'<text x="{x0 + bw / 2:.1f}" y="{H - B + 15}" font-size="10" fill="{MUTED}" text-anchor="middle">{2 * i}–{2 * i + 2}</text>')
    for val, lab in ((nn["median_gap_pct"], "median"), (nn["mean_gap_pct"], "mean")):
        xx = L + (W - L - R) * val / 20
        s.append(f'<line x1="{xx:.1f}" y1="{T}" x2="{xx:.1f}" y2="{H - B}" stroke="{GOLD}" stroke-dasharray="4 3" stroke-width="1.4"/>'
                 f'<text x="{xx + 4:.1f}" y="{T + 10 + (12 if lab == "mean" else 0)}" font-size="9.5" fill="{GOLD}">{lab} {val:.2f} %</text>')
    s.append(f'<text x="{(L + W - R) / 2}" y="{H - 6}" font-size="10" fill="{MUTED}" text-anchor="middle">'
             f'Extra length of the nearest-neighbour tour over the optimal tour (%)</text>'
             f'<text x="{L}" y="{T - 6}" font-size="10" fill="{MUTED}">Number of trials (of {nn["trials"]})</text>')
    s.append("</svg>")
    return "".join(s)


# ── tables from the examples ──────────────────────────────────────────────────
def rank_rows(rows, full=True):
    out = []
    for r in rows:
        base = [r["rank"], f'<b>{E(r["wco_code"])}</b> {E(r["name"][:30])}', TYPE.get(r["type"], r["type"]),
                fmt(r["wco_liters"]), fmt(r["road_distance_km"], 3), fmt(r["road_duration_min"], 1)]
        if full:
            base += [fmt(r["volume_score"], 4), fmt(r["proximity_score"], 4), f'<b>{r["composite_score"]:.4f}</b>',
                     fmt(r["liters_per_km"], 1)]
        out.append(base)
    return out


RANK_HEAD = ["#", "Establishment", "Type", "L/week", "Road km", "Min", "Volume score", "Proximity score",
             "Composite", "L/km"]

def stop_rows(t):
    rows = [[s_["stop_number"], f'<b>{E(s_["wco_code"])}</b> {E(s_["name"][:30])}', E(s_["barangay"] or "—"),
             fmt(s_["leg_distance_km"]), fmt(s_["cumulative_distance_km"]),
             fmt(s_["wco_liters"]) if s_["wco_liters"] is not None else "—",
             fmt(s_["cumulative_liters"]) if s_["cumulative_liters"] is not None else "—"] for s_ in t["stops"]]
    ret = round(t["total_distance_km"] - t["stops"][-1]["cumulative_distance_km"], 2)
    rows.append(["↩", "Return to the start", "", fmt(ret), fmt(t["total_distance_km"]), "", ""])
    return rows


STOP_HEAD = ["Stop", "Establishment", "Barangay", "Leg km", "Cumulative km", "L/week", "Cumulative L"]

steps = p2p["routes"]["fastest"]["steps"]
step_rows = [[i + 1, E(s_["type"]), E(s_["modifier"] or "—"), E(s_["name"] or "(unnamed road)"),
              fmt(s_["distance_m"], 1), fmt(s_["duration_s"], 1)] for i, s_ in enumerate(steps)]
fast = p2p["routes"]["fastest"]

shared = {}
for st in trip["stops"]:
    shared.setdefault((round(st["lat"], 5), round(st["lng"], 5)), []).append(st["wco_code"])
shared_codes = next((v for v in shared.values() if len(v) > 1), [])

# ── HTML ──────────────────────────────────────────────────────────────────────
CSS = """
@page { size: A4; margin: 15mm 13mm 16mm 13mm;
  @bottom-left { content: "ATLAS · Route optimisation and path finding"; font: 8pt 'Segoe UI'; color: MUTED; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt 'Segoe UI'; color: MUTED; } }
@page cover { margin: 0; @bottom-left { content: none; } @bottom-right { content: none; } }
* { box-sizing: border-box; }
body { font: 9.6pt/1.5 'Segoe UI', Arial, sans-serif; color: INK; margin: 0; }
h1 { font: 600 19pt/1.2 'Segoe UI'; color: GREEN; margin: 0 0 4mm; break-after: avoid; }
h2 { font: 600 13pt/1.25 'Segoe UI'; color: GREEN; margin: 7mm 0 2.5mm; break-after: avoid; }
h3 { font: 600 10.5pt/1.3 'Segoe UI'; color: INK; margin: 5mm 0 1.5mm; break-after: avoid; }
p { margin: 0 0 2.4mm; } ul, ol { margin: 0 0 2.4mm; padding-left: 5mm; } li { margin: 0 0 1mm; }
.sec { break-before: page; }
table.t { border-collapse: collapse; width: 100%; margin: 1mm 0 3.5mm; font-size: 8.6pt; font-variant-numeric: tabular-nums; }
table.t th { text-align: left; font-weight: 600; color: MUTED; font-size: 8pt;
  border-bottom: 1.2px solid SAGE; padding: 1.4mm 1.6mm; vertical-align: bottom; }
table.t td { padding: 1.2mm 1.6mm; border-bottom: 1px solid GRID; vertical-align: top; }
table.t tr { break-inside: avoid; }
table.s { font-size: 7.9pt; } table.s td, table.s th { padding: .9mm 1.2mm; } table.s th { font-size: 7.4pt; }
.box { background: SAGE_L; border-radius: 3mm; padding: 3.5mm 4.5mm; margin: 2mm 0 4mm; break-inside: avoid; }
.box.gold { background: GOLD_L; }
.box p:last-child, .box ul:last-child { margin: 0; }
.formula { font: 10pt/1.75 Cambria, 'Times New Roman', serif; background: #f7f9f8; border-left: 3px solid SAGE;
  padding: 2.5mm 4mm; margin: 2mm 0 3.5mm; break-inside: avoid; }
pre.code { font: 8.4pt/1.5 Consolas, monospace; background: #f7f9f8; border-left: 3px solid SAGE;
  padding: 2.5mm 4mm; margin: 2mm 0 3.5mm; white-space: pre-wrap; break-inside: avoid; }
.kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; margin: 4mm 0; }
.kpi { background: #fff; border-radius: 3mm; padding: 3.5mm 4mm; box-shadow: 0 0 0 1px GRID; }
.kpi b { display: block; font: 600 17pt/1.1 'Segoe UI'; color: GREEN; font-variant-numeric: tabular-nums; }
.kpi span { font-size: 8pt; color: MUTED; }
.fig { break-inside: avoid; margin: 2mm 0 4mm; }
.cap { font-size: 8.2pt; color: MUTED; margin-top: 1mm; }
.flow { display: grid; grid-template-columns: repeat(4, 1fr); gap: 2.5mm; margin: 3mm 0 4mm; }
.flow.f5 { grid-template-columns: repeat(5, 1fr); }
.flow div { background: #f7f9f8; border-radius: 2.5mm; padding: 2.5mm 3mm; font-size: 8.3pt; box-shadow: inset 3px 0 0 SAGE; }
.flow b { display: block; color: GREEN; font-size: 8.6pt; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; }
.qa dt { font-weight: 600; margin-top: 2.5mm; break-after: avoid; } .qa dd { margin: .5mm 0 0 0; }
.cover { page: cover; height: 297mm; padding: 30mm 22mm 20mm; position: relative;
  background: linear-gradient(160deg, #f4f8f5 0%, #ffffff 55%, #fbf6e9 100%); }
.cover .eyebrow { font: 600 9pt 'Segoe UI'; letter-spacing: .16em; color: SAGE; }
.cover h1 { font-size: 30pt; line-height: 1.12; margin: 6mm 0 5mm; }
.cover .sub { font-size: 12.5pt; color: MUTED; max-width: 150mm; }
.cover .foot { position: absolute; left: 22mm; right: 22mm; bottom: 20mm; font-size: 9pt; color: MUTED; }
.toc li { margin: 0 0 1.2mm; }
code { font: 8.4pt Consolas, monospace; background: #f3f5f4; padding: 0 1mm; border-radius: 1mm; }
.refs li { margin-bottom: 1.6mm; }
.gl dt { font-weight: 600; float: left; clear: left; width: 38mm; } .gl dd { margin: 0 0 1.4mm 40mm; }
"""
for k, v in dict(GREEN=GREEN, SAGE_L=SAGE_L, SAGE=SAGE, GOLD_L=GOLD_L, GOLD=GOLD, INK=INK, MUTED=MUTED, GRID=GRID).items():
    CSS = CSS.replace(k, v)

H: list[str] = []
a = H.append
a("<!DOCTYPE html><html lang='en'><head><meta charset='utf-8'>"
  f"<title>ATLAS – Route optimisation and path finding</title><style>{CSS}</style></head><body>")

# Cover
a(f"""<section class="cover"><div class="eyebrow">ATLAS · BATANGAS CITY · TECHNICAL DOCUMENTATION</div>
<h1>Route optimisation and path finding</h1>
<p class="sub">How ATLAS decides which food establishments a waste-cooking-oil collector should visit, in what order, and by
which roads: the requirements, the algorithms, every input and output, the fallbacks, worked examples from the running
system, and why the module matters.</p>
<div class="kpis" style="margin-top:14mm">
<div class="kpi"><b>3</b><span>services: rank,<br>sequence, navigate</span></div>
<div class="kpi"><b>OSRM</b><span>road routing on<br>OpenStreetMap</span></div>
<div class="kpi"><b>{nn['mean_gap_pct']:.2f} %</b><span>mean extra trip length<br>vs the optimal order</span></div>
<div class="kpi"><b>143</b><span>automated tests<br>passed</span></div></div>
<div class="box gold" style="margin-top:10mm"><p><b>What is real and what is not.</b> Road distances, travel times and route
lines come from the OpenStreetMap road network through the OSRM routing engine. The litres of waste cooking oil (WCO) attached to
each establishment come from the official <i>synthetic</i> dataset (see the companion guide <i>The official synthetic weekly WCO
dataset</i>); they are generated values, not measurements, so the volumes in every example here are synthetic.</p></div>
<div class="foot">Prepared 6 December 2026 for the ATLAS thesis team · Examples generated {E(X['generated_at'])} from the
running system · Files in <code>docs/guides/routing-guide/</code></div></section>""")

# Contents
a("""<section><h1>Contents</h1><ol class="toc">
<li>What the module does and why it matters</li><li>Where it sits in ATLAS (architecture)</li><li>Requirements</li>
<li>The road network and the routing engine (OSRM)</li><li>Collector Finder: ranking establishments</li>
<li>Multi-stop trips: ordering the stops</li><li>How good is the nearest-neighbour order? (experiment)</li>
<li>Point-to-point routes: fastest and shortest</li><li>Live navigation and location sharing</li>
<li>Saved routes, history and exports</li><li>Inputs and outputs (API reference)</li><li>Fallbacks and error handling</li>
<li>Validation and tests</li><li>How to justify the module</li><li>Limitations</li><li>Recommendations</li>
<li>References</li><li>Glossary</li><li>Appendix A — Configuration reference</li><li>Appendix B — Reproducing the examples</li></ol>""")

a(f"""<h2>1. What the module does and why it matters</h2>
<p>A WCO collection programme succeeds only if picking up the oil is practical: a collector with a vehicle and a working day
has to decide <b>where to go first</b>, <b>in what order to visit</b> several establishments, and <b>how to get</b> to each one on
the actual road network. The route optimisation and path finding module answers those three questions on the website, using
the establishment locations and WCO volumes that the rest of ATLAS maintains.</p>
{table(["Question", "Feature (Routes page)", "Method", "Result"], [
  ["Which establishments are worth visiting from where I am?", "Collector Finder", "Weighted score of WCO volume and road distance (or time), min–max normalised", "A ranked list with road km, minutes, litres and scores"],
  ["In what order should I visit the ones I picked?", "Multi-stop / Build trip", "Nearest-neighbour tour on OSRM road distances, optional vehicle capacity", "Ordered stops, leg and total km, litres, road line"],
  ["How do I drive there?", "Point-to-point and live navigation", "OSRM shortest-path search (fastest and shortest profiles)", "Road route, turn-by-turn steps, live guidance"],
  ["What did we plan before?", "History", "Stored routes", "Saved trips that can be redrawn or exported"]])}
<h3>Significance</h3>
<ul>
<li><b>It turns the data into action.</b> The dataset, the map and the LSTM forecast say where WCO is and how much there will be;
this module is the step that turns that into a pick-up plan. With <code>forecast_next_week</code> as the volume basis, the ranking
and the trip use the LSTM's prediction for the coming week, so the plan looks forward rather than only back.</li>
<li><b>It uses real roads.</b> Distances are along the mapped streets of Batangas City (OpenStreetMap), not straight lines. For the
{len(ratios)} candidates of the worked example (Section 5), the road distance was {min(ratios):.2f} to {max(ratios):.2f} times the
straight-line distance (median {statistics.median(ratios):.2f}), so a plan built on straight lines would misjudge both nearness and
order.</li>
<li><b>It reduces driving per litre.</b> The ranking puts large volumes close to the collector first (with a slider for the
trade-off), and the trip order avoids zig-zagging. In the experiment of Section 7 the heuristic order was on average
{nn['mean_gap_pct']:.2f} % longer than the best possible order for 7-stop trips.</li>
<li><b>It is transparent.</b> Every response states its method (for example "Nearest-neighbour heuristic (not guaranteed
optimal)"), which volume basis was used, whether distances are road or estimated, and any data problem (stale data, no
forecast). Nothing is shown as a road route unless it is one.</li>
<li><b>It is reproducible and tested.</b> The scoring and route-choice rules are pure functions with 143 automated tests, and the
examples in this guide can be regenerated with one script (Appendix B).</li></ul>
<div class="box"><p><b>Scope.</b> The module plans and guides single-vehicle trips for one collector at a time. It does not
schedule a fleet, assign collectors to areas, record actual pick-ups, or model traffic. Section 15 lists these limits.</p></div>
</section>""")

# 2 Architecture
a(f"""<section class="sec"><h2>2. Where it sits in ATLAS (architecture)</h2>
<div class="fig">{svg_arch()}<div class="cap">Figure 1. Components of the routing module and how they talk to each other.</div></div>
{table(["Component", "Files", "Role"], [
  ["Routes page", "<code>frontend/app/(workspace)/routes/page.tsx</code>", "Four tabs (Collector Finder, Multi-stop, Point-to-point, History), shared Leaflet map, summary card, Export PDF"],
  ["Collector Finder panel", "<code>frontend/components/routes/CollectorFinderPanel.tsx</code>", "Origin (map click, drag, place search, “use my location”), sliders and filters, ranked list, Build trip, CSV export"],
  ["Live navigation", "<code>frontend/lib/routing/useLiveNavigation.ts</code>, <code>nav-geo.ts</code>", "GPS tracking, snapping to the route, turn banner and voice, rerouting, arrival, wake lock, simulated drive"],
  ["API routers", "<code>backend/app/routers/analysis.py</code>, <code>tracking.py</code>", "Endpoints, OSRM requests, fallbacks, caching, audit log, permissions"],
  ["Scoring rules", "<code>backend/app/services/collector_ranking.py</code>", "Pure functions: min–max scores, composite, tie-breaks, WCO basis, fallback estimates"],
  ["Route choice rules", "<code>backend/app/services/route_options.py</code>", "Pure functions: parse OSRM routes, pick fastest/shortest, same-route test, connectors"],
  ["Routing engine", "<code>osrm/</code> (Dockerfile, README, build scripts)", "OSRM v5.27.1 built from OpenStreetMap for Batangas City; two profiles"],
  ["Database", "PostgreSQL + PostGIS", "Establishment points (indexed geometry), weekly WCO records, saved routes, shared locations"]])}
<p><b>Request path, in one sentence:</b> the browser sends a JSON request to the FastAPI backend; the backend reads establishments
and WCO records from PostgreSQL/PostGIS, asks OSRM for road distances or routes, applies the rules in the two service modules, and
returns JSON that the browser draws on the map. Rankings and routes are cached for a few minutes, and every write to the
establishment or WCO data clears the cached rankings so they never use outdated volumes.</p>
<h3>Who can use what</h3>
{table(["Feature", "Admin", "Researcher", "Collector", "Viewer"], [
  ["Collector Finder (ranking)", "✓", "✓", "✓", "—"],
  ["Multi-stop trip, point-to-point route", "✓", "✓", "✓", "✓"],
  ["Save a route to history", "✓", "✓", "✓", "—"],
  ["Delete a saved route", "✓", "✓", "—", "—"],
  ["Share own live position while navigating (opt-in)", "✓", "✓", "✓", "—"],
  ["See other users' live positions", "✓", "—", "—", "—"]])}
<p class="cap">Permissions are defined once in <code>backend/app/core/constants.py</code> (<code>PERMISSIONS</code>) and mirrored in the
frontend. Every endpoint requires a signed-in user.</p></section>""")

# 3 Requirements
a(f"""<section><h2>3. Requirements</h2>
<h3>3.1 Software</h3>
{table(["Part", "Requirement", "Notes"], [
  ["Routing engine", "OSRM (Open Source Routing Machine) v5.27.1, Docker image <code>ghcr.io/project-osrm/osrm-backend</code>", "Built with <code>osrm/Dockerfile</code>; deployable as two Railway services (fastest, shortest)"],
  ["Map data tools", "osmium-tool (inside the Docker build)", "Clips the Philippines extract to Batangas City"],
  ["Backend", "Python 3 + FastAPI, SQLAlchemy, GeoAlchemy2, Pydantic", "Uses only the Python standard library to call OSRM (no extra routing package)"],
  ["Database", "PostgreSQL with PostGIS", "<code>ST_DWithin</code> / <code>ST_Distance</code> on geography for the radius search"],
  ["Frontend", "Next.js (React) + Leaflet", "Browser Geolocation, Screen Wake Lock and Speech Synthesis APIs for navigation"]])}
<h3>3.2 Data</h3>
<ul>
<li><b>Road network:</b> OpenStreetMap, Geofabrik's Philippines extract, clipped to the box 120.92–121.22 °E,
13.50–13.90 °N (Batangas City incl. Verde Island, plus about 5 km).</li>
<li><b>Establishments:</b> active establishments with latitude/longitude (and the PostGIS point <code>geom</code>).</li>
<li><b>WCO volumes:</b> weekly records per establishment (<code>wco_generation_records</code>); for the forecast basis, a trained
LSTM model version.</li>
<li><b>Study area:</b> a collector origin must lie in 13.2–14.4 °N, 120.3–121.8 °E; swapped latitude/longitude are detected and
reported.</li></ul>
<h3>3.3 Hardware, network and device</h3>
<ul>
<li><b>OSRM server:</b> the Batangas-only graph is small, so a container starts in seconds and needs no volume (the processed graph
is baked into the image). Building requires downloading the Philippines extract once.</li>
<li><b>Network:</b> the backend must reach the OSRM server(s); the browser must reach the backend and, for place search, OpenStreetMap
Nominatim. Timeouts: 12 s for routes and trip tables, 4 s for the Collector Finder table (it re-runs while the pin is dragged).</li>
<li><b>Field device:</b> a phone browser with GPS. “Use my location” and live navigation require <b>HTTPS</b> (or localhost) and the
user's permission; mobile data is needed for rerouting.</li></ul>
<h3>3.4 Configuration</h3>
<p>All settings have defaults and are set through environment variables (full list in Appendix A). The important ones:</p>
{table(["Variable", "Default", "Meaning"], [
  ["<code>OSRM_FASTEST_URL</code>", "empty → <code>OSRM_BASE_URL</code>", "OSRM server with the car profile; used for all tables and fastest routes"],
  ["<code>OSRM_BASE_URL</code>", "<code>https://router.project-osrm.org</code>", "Fallback server: the public OSRM demo server (fair-use policy, no service guarantee)"],
  ["<code>OSRM_SHORTEST_URL</code>", "empty", "OSRM server with the distance profile; without it, “shortest” is approximate"],
  ["<code>ROUTE_AVG_SPEED_KMH</code>", "30", "Speed used for trip durations and for estimates when OSRM is down"],
  ["<code>COLLECTOR_CIRCUITY_FACTOR</code>", "1.3", "Road ≈ straight line × factor when OSRM is down"]])}
<div class="box gold"><p><b>Check before the defence.</b> The local <code>backend/.env</code> sets no <code>OSRM_*</code> variable, so a
locally run ATLAS uses the <b>public OSRM demo server</b>, and the examples in this guide were computed through it. The
project's own Batangas servers (<code>osrm/</code>) are used only where <code>OSRM_FASTEST_URL</code> (and
<code>OSRM_SHORTEST_URL</code>) are set in the deployed environment. State in the manuscript which one the presented system used.
<code>docs/collector_ranking.md</code> says “our own OSRM servers”; that is true only for a deployment with those variables set.</p></div>
</section>""")

# 4 OSRM
a(f"""<section><h2>4. The road network and the routing engine (OSRM)</h2>
<p>Finding a route on a road map is a <b>shortest-path problem</b> on a graph: road junctions are nodes, road segments are edges,
and each edge has a weight (its travel time or its length). ATLAS does not implement this search itself; it delegates it to
<b>OSRM</b>, an open-source engine designed for OpenStreetMap data (Luxen &amp; Vetter, 2011), and asks it three kinds of question.</p>
{table(["OSRM service", "Used for", "Request ATLAS sends"], [
  ["<b>table</b>", "Distances (and times) between many points at once", "Collector Finder: one row from the origin to every candidate (<code>sources=0</code>, ≤ 99 destinations per request). Trips: a full N×N matrix of depot + stops"],
  ["<b>route</b>", "The road path itself (line geometry, km, minutes, turn steps)", "Trips: depot → stops in order → depot (<code>overview=full&amp;geometries=geojson</code>). Point-to-point: start → target with <code>steps=true</code>, plus up to 3 alternatives when a shortest route is needed"],
  ["<b>nearest</b>", "Snapping a point to the closest routable road", "The collector's position before a point-to-point route"]])}
<h3>4.1 How OSRM finds the best path</h3>
<p>The classic method is <b>Dijkstra's algorithm</b> (Dijkstra, 1959): starting from the origin, repeatedly settle the unvisited
junction with the smallest known cost and relax its outgoing roads, until the destination is settled. It always returns the optimal
path for non-negative weights, but on a large network it explores many junctions. OSRM therefore pre-processes the network. The
ATLAS servers use <b>Multi-Level Dijkstra (MLD)</b>, OSRM's implementation of <b>Customizable Route Planning</b> (Delling et al.,
2011):</p>
<div class="flow f5">
<div><b>1 · Extract</b><code>osrm-extract</code> turns OSM ways into a routable graph using a Lua profile (which roads a car may use, speeds, turn rules)</div>
<div><b>2 · Partition</b><code>osrm-partition</code> splits the graph into nested cells (a multi-level partition)</div>
<div><b>3 · Customize</b><code>osrm-customize</code> pre-computes the costs of crossing each cell under the chosen weight</div>
<div><b>4 · Query</b>A bidirectional Dijkstra search that uses the cell shortcuts away from the origin and destination</div>
<div><b>Result</b>The same optimal path as plain Dijkstra on that weight, found in milliseconds</div></div>
<p>The speed-up does not change the answer: the path is optimal <i>with respect to the profile's weight</i>. What “optimal” means
therefore depends on the profile.</p>
<h3>4.2 Two profiles: fastest and shortest</h3>
{table(["Server", "Profile", "Weight minimised", "Used for"], [
  ["Fastest (<code>OSRM_FASTEST_URL</code>)", "<code>car</code> (stock <code>car.lua</code>)", "“routability”: travel time from per-road-class speeds, with penalties for poor or restricted roads", "Every distance table, every trip, fastest routes"],
  ["Shortest (<code>OSRM_SHORTEST_URL</code>, optional)", "<code>car-shortest</code>: the same <code>car.lua</code> with only <code>weight_name = 'distance'</code>", "Length in metres (same road access rules as a car)", "Exact shortest routes in point-to-point mode"]])}
<p>The build fails if the edit to <code>weight_name</code> did not apply, so the shortest server can never silently be a copy of the
fastest one. Server limits are set at start-up: up to 1,000 points per table, 500 waypoints per route and 3 alternatives.</p>
<h3>4.3 Straight-line distance (the fallback)</h3>
<p>When OSRM cannot answer, ATLAS uses the great-circle distance from the <b>haversine formula</b> (Sinnott, 1984), with Earth radius
R = 6,371 km:</p>
<div class="formula">h = sin²(Δφ/2) + cos φ₁ · cos φ₂ · sin²(Δλ/2) &nbsp;&nbsp;&nbsp; d = 2R · arcsin(√h)</div>
<p>Roads are never straighter than this, so it understates the real distance. The Collector Finder therefore multiplies it by a
<b>circuity factor</b> of 1.3 (road ≈ 1.3 × straight line). Road-to-straight-line ratios of roughly 1.2 to 1.4 are typical in
published country samples (Ballou et al., 2002); 1.3 is an assumption, and results that use it are labelled “estimated”.</p>
</section>""")

# 5 Collector Finder
r_all = X["ranking_all"]
a(f"""<section class="sec"><h2>5. Collector Finder: ranking establishments</h2>
<p>The collector stands at a point (the <b>origin</b>) and wants the establishments that are <i>near</i> and have <i>a lot of
WCO</i>. Those two goals conflict, so ATLAS combines them with a <b>weighted sum of normalised criteria</b> (Simple Additive
Weighting, a standard multi-attribute decision method; Hwang &amp; Yoon, 1981). A slider (“Nearest ◀▶ Most WCO”) sets the weight.</p>
<div class="flow f5">
<div><b>1 · Pre-filter</b>PostGIS: active establishments within the radius (straight line), nearest first, type/barangay filters; at most 50</div>
<div><b>2 · Volume</b>WCO per candidate on the chosen basis: latest week, 4-week average or LSTM next-week forecast</div>
<div><b>3 · Road cost</b>One OSRM table request: road km and minutes from the origin to each candidate</div>
<div><b>4 · Score</b>Min–max scores, weighted composite, deterministic tie-breaks</div>
<div><b>5 · Return</b>Top N with all inputs, scores, flags and warnings; cached 5 min; audit-logged</div></div>
<h3>5.1 The volume basis</h3>
{table(["Basis", "Value used (L/week)", "Notes"], [
  ["<code>latest_week</code> (default)", "Quantity of the most recent weekly record", "Flag <code>stale_data</code> if that week ended more than 14 days ago"],
  ["<code>avg_4_weeks</code>", "Mean of the records in the four weeks ending at the latest record", "Missing weeks are left out, not counted as zero"],
  ["<code>forecast_next_week</code>", "The LSTM's prediction for the week after the latest record", "If no forecast is possible, the latest week is used and flagged <code>forecast_fallback</code>"],
  ["(no records)", "0", "Flag <code>no_wco_data</code>"]])}
<h3>5.2 The score</h3>
<p>For the reachable candidates (those OSRM can route to), with V the volume and C the travel cost (road km, or road minutes if
<code>cost_metric = duration</code>):</p>
<div class="formula">volume score<sub>i</sub> = (V<sub>i</sub> − V<sub>min</sub>) / (V<sub>max</sub> − V<sub>min</sub>) &nbsp;&nbsp;(most WCO → 1)<br>
proximity score<sub>i</sub> = (C<sub>max</sub> − C<sub>i</sub>) / (C<sub>max</sub> − C<sub>min</sub>) &nbsp;&nbsp;(nearest → 1)<br>
composite<sub>i</sub> = w · volume score<sub>i</sub> + (1 − w) · proximity score<sub>i</sub>, &nbsp;&nbsp; 0 ≤ w ≤ 1</div>
<ul>
<li><b>w = 0</b> ranks purely by nearness; <b>w = 1</b> purely by volume; the default <b>w = 0.5</b> weighs both equally.</li>
<li>If all candidates have the same value of a criterion (max = min), that score is 1 for everyone, so it favours nobody.</li>
<li><b>Ties</b> (equal composite to 9 decimals) go to the higher <b>litres per road km</b>, V / max(km, 0.1); then to the lower cost;
then to the lower establishment id. The order is therefore fully deterministic.</li>
<li>Scores are <b>relative</b> to the candidates in this query: changing the radius or filters can change everyone's scores. They
rank options; they are not absolute measures of value.</li></ul>
<h3>5.3 Worked example (real response)</h3>
<p>Origin ({origin['lat']}, {origin['lng']}), the {E(origin['label'])}; radius {X['radius_km']:g} km; basis latest week; cost = road
distance. The pre-filter found more than 50 establishments, so the 50 nearest were scored (with the warning “only the 50 nearest
(straight-line) within the radius were considered”). Over those 50 candidates OSRM returned:</p>
<div class="formula">V<sub>min</sub> = {vmin:.2f} L, &nbsp; V<sub>max</sub> = {vmax:.2f} L, &nbsp; C<sub>min</sub> = {cmin:.3f} km, &nbsp; C<sub>max</sub> = {cmax:.3f} km<br>
Rank 1, {E(ex1['wco_code'])} {E(ex1['name'])}: V = {ex1['wco_liters']:.2f} L, C = {ex1['road_distance_km']:.3f} km<br>
volume score = ({ex1['wco_liters']:.2f} − {vmin:.2f}) / ({vmax:.2f} − {vmin:.2f}) = {ex1['volume_score']:.4f}<br>
proximity score = ({cmax:.3f} − {ex1['road_distance_km']:.3f}) / ({cmax:.3f} − {cmin:.3f}) = {ex1['proximity_score']:.4f}<br>
composite = 0.5 × {ex1['volume_score']:.4f} + 0.5 × {ex1['proximity_score']:.4f} = <b>{ex1['composite_score']:.4f}</b></div>
<p class="cap">The build script recomputes these scores for all 50 candidates from the returned V and C and checks them against
the API's scores.</p>
</section>""")

a(f"""<section><h3>The top 8 at w = 0.5</h3>
{table(RANK_HEAD, rank_rows(top8), cls="t s")}
<div class="fig">{svg_score_bars(top8)}<div class="cap">Figure 2. What each composite score is made of (w = 0.5): the dark part comes from
volume, the light part from nearness. {E(top8[0]['wco_code'])} scores high on both; {E(top8[5]['wco_code'])} ranks 6th almost entirely on
nearness and {E(top8[6]['wco_code'])} 7th almost entirely on volume.</div></div>
<div class="fig">{svg_scatter()}<div class="cap">Figure 3. All {len(allr)} scored candidates: volume against road distance. The dashed line
joins all points with the same composite score as rank 8; with w = 0.5 every establishment above or left of it scores higher. Dark
points are the top 8. Several establishments share one building pin, so their points sit on the same vertical.</div></div>
</section>""")

w0rows = [[r["rank"], f'<b>{E(r["wco_code"])}</b> {E(r["name"][:24])}', fmt(r["wco_liters"]), fmt(r["road_distance_km"], 3),
           f'{r["composite_score"]:.4f}'] for r in w0]
w1rows = [[r["rank"], f'<b>{E(r["wco_code"])}</b> {E(r["name"][:24])}', fmt(r["wco_liters"]), fmt(r["road_distance_km"], 3),
           f'{r["composite_score"]:.4f}'] for r in w1]
far = max(top8, key=lambda r: r["road_distance_km"] / max(r["straight_line_km"], 1e-9))
a(f"""<section><h3>The slider at its two ends</h3>
<div class="two"><div><p><b>w = 0 (nearest only)</b>: ascending road km.</p>{table(["#", "Establishment", "L/wk", "km", "Score"], w0rows, cls="t s")}</div>
<div><p><b>w = 1 (most WCO only)</b>: descending litres.</p>{table(["#", "Establishment", "L/wk", "km", "Score"], w1rows, cls="t s")}</div></div>
<div class="box"><p><b>Road distance is not straight-line distance.</b> The radius is applied to the straight line, but the score uses
the road. {E(far['wco_code'])} is {far['straight_line_km']:.3f} km away in a straight line but {far['road_distance_km']:.3f} km by road
(× {far['road_distance_km'] / far['straight_line_km']:.1f}), because the road network does not run directly between the two points.
This is why the module asks OSRM for road distances instead of ranking by the straight line.</p></div>
</section>""")

# 6 Trips
tw_first, tw_last = tripw["stops"][0], tripw["stops"][-1]
a(f"""<section class="sec"><h2>6. Multi-stop trips: ordering the stops</h2>
<p>Given a start point (the depot or the collector's position) and a set of establishments, the trip planner chooses the order of
visits and returns to the start. Finding the shortest such tour is the <b>travelling salesman problem (TSP)</b>, which has no known
fast exact algorithm: the number of possible orders grows as n! (8 stops already have 40,320). ATLAS therefore uses the
<b>nearest-neighbour heuristic</b>: from where you are, go to the nearest stop not yet visited (Rosenkrantz et al., 1977).</p>
<pre class="code">ORDER(depot, stops, cost, litres = None, capacity = None)
    current ← depot;  load ← 0;  order ← [ ];  left ← all stops
    while left is not empty:
        if capacity is given:  feasible ← {{ s in left : load + litres[s] ≤ capacity }}
        else:                  feasible ← left
        if feasible is empty:  stop                       # the rest are "unassigned"
        next ← the s in feasible with the smallest cost(current, s)   # tie → lower index
        append next to order;  remove it from left;  load ← load + litres[next];  current ← next
    return order, left                                    # then drive back to the depot</pre>
<ul>
<li><b>Cost</b> = OSRM road distance from one N×N table request (depot + up to 99 stops). A pair OSRM cannot route is compared
using its straight-line distance; if OSRM is down, or there are more than 99 stops, the whole trip uses straight-line distances.</li>
<li><b>Capacity (optional)</b>: the nearest stop <i>that still fits</i> is visited next; stops that cannot fit are returned as
<b>unassigned</b> with the reason “larger than the vehicle capacity” or “does not fit in the remaining capacity”. If nothing fits at
all, the request is rejected (422) with the smallest volume in the message.</li>
<li><b>Volume per stop</b>: the Collector Finder's basis (latest week, 4-week average or forecast) when given, otherwise the
all-time weekly average (the Multi-stop tab uses the all-time average).</li>
<li><b>Duration</b> = total km ÷ 30 km/h × 60. It excludes time spent at each stop.</li>
<li><b>Route line</b>: one OSRM route request through the stops in order and back. If it fails, no line is drawn (the order and
distances stay valid); ATLAS never draws a straight line as if it were a road.</li>
<li>Every response sets <code>is_heuristic = true</code> and names the method, e.g. “{E(tripw['algorithm'])}”.</li></ul>
<h3>6.1 Worked example: a city-scale trip</h3>
<p>From the same origin, the 8 establishments with the most WCO among the 50 nearest (Collector Finder with w = 1), sent to
<b>Build trip</b> with the latest-week basis. Computed in {tripw['computation_time_ms']:.0f} ms.</p>
{table(STOP_HEAD, stop_rows(tripw), cls="t s")}
<p><b>Total {tripw['total_distance_km']} km · {tripw['estimated_duration_min']:.0f} min at 30 km/h · {tripw['total_wco_liters']} L/week
of WCO (synthetic) · {tripw['total_distance_km'] / tripw['total_wco_liters'] * 100:.1f} km per 100 L.</b> Legs of 0.00 km are
establishments that share one map point (businesses in the same building or compound).</p>
</section>""")

a(f"""<section><div class="fig">{svg_trip_map(tripw)}<div class="cap">Figure 4. The trip of Section 6.1 drawn from the
API's own road geometry. Numbers are the visit order; “3–5” marks three establishments at one point.</div></div>
<h3>6.2 Worked example: the vehicle capacity rule</h3>
<p>The top 5 of the w = 0.5 ranking ({', '.join(E(s_['wco_code']) for s_ in trip['stops'])} in visiting order) hold
{trip['total_wco_liters']} L in total and make a {trip['total_distance_km']} km trip
({', '.join(shared_codes)} share one point). With a capacity of {tripc['vehicle_capacity_liters']:g} L (70 % of that total, rounded):</p>
{table(STOP_HEAD, stop_rows(tripc), cls="t s")}
<div class="fig">{svg_capacity(tripc)}<div class="cap">Figure 5. The load after each stop. The next nearest stop would overflow the vehicle,
so it and every other stop that no longer fits are left for another trip. The response also warns that stop
volumes are weekly generation estimates, not the oil actually waiting.</div></div>
{table(["Unassigned", "L/week", "Reason"], [[E(u['name']), fmt(u['wco_liters']), E(u['reason'])] for u in tripc['unassigned']], cls="t s")}
</section>""")

# 7 NN vs optimal
best_rows = sorted(nn["rows"], key=lambda r: -r["gap_pct"])[:5]
a(f"""<section class="sec"><h2>7. How good is the nearest-neighbour order? (experiment)</h2>
<p>A heuristic needs evidence that its answers are good. For small trips the optimal order can be found by trying every order
(brute force), so the two can be compared directly on the real road network.</p>
<ul>
<li><b>Distances:</b> one OSRM table request for the {nn['matrix_size']} points made of the origin and the {nn['pool']} nearest
establishments with a real (non-placeholder) pin; road metres, as used by ATLAS.</li>
<li><b>Trials:</b> {nn['trials']} random sets of {nn['stops_per_trial']} stops (random seed {nn['seed']}); each tour starts and ends at
the origin.</li>
<li><b>Nearest neighbour:</b> the same rule as the API (nearest next, ties to the lower index). As a check, the replica gives exactly the
same order as the API for the trip of Section 6.2.</li>
<li><b>Optimal:</b> all {math.factorial(nn['stops_per_trial']):,} orders of the {nn['stops_per_trial']} stops, keeping the shortest.</li></ul>
<div class="kpis">
<div class="kpi"><b>{nn['mean_gap_pct']:.2f} %</b><span>mean extra length</span></div>
<div class="kpi"><b>{nn['median_gap_pct']:.2f} %</b><span>median extra length</span></div>
<div class="kpi"><b>{nn['max_gap_pct']:.2f} %</b><span>worst trial</span></div>
<div class="kpi"><b>{nn['optimal_found_by_nn']} / {nn['trials']}</b><span>trials where it found the optimum</span></div></div>
<div class="fig">{svg_gap_hist()}<div class="cap">Figure 6. Distribution of the gap over the {nn['trials']} trials.</div></div>
{table(["Trial", "Nearest-neighbour km", "Optimal km", "Gap"], [[r['trial'], fmt(r['nn_km'], 3), fmt(r['optimal_km'], 3), f"{r['gap_pct']:.2f} %"] for r in best_rows], cls="t s")}
<p class="cap">The five worst trials. All {nn['trials']} rows are in <code>docs/guides/routing-guide/examples.json</code>.</p>
<div class="box"><p><b>How to read this.</b> For trips of the size a collector plans in a day, the simple rule is usually close to the
best order (half of the trials were within {nn['median_gap_pct']:.2f} %), but it is not guaranteed: in the worst trial the tour was
{nn['max_gap_pct']:.2f} % longer. In theory the gap can grow with the number of stops; its worst-case ratio grows logarithmically
with n (Rosenkrantz et al., 1977), and on large random instances nearest-neighbour tours are typically about 25 % above the Held–Karp
lower bound (Johnson &amp; McGeoch, 1997). The result applies to this area and this trip size; it is not a general accuracy claim.</p></div>
</section>""")

# 8 P2P
so, sd = p2p["snapped_origin"], p2p["snapped_destination"]
a(f"""<section><h2>8. Point-to-point routes: fastest and shortest</h2>
<p>For a single destination the module returns the road route itself, with turn-by-turn steps. The start is either an establishment
(<code>source_id</code>; the Point-to-point tab) or any coordinate in the study area (<code>origin_lat</code>/<code>origin_lng</code>;
the Collector Finder). With <code>mode</code> = fastest, shortest or both:</p>
<div class="flow f5">
<div><b>1 · Snap</b>OSRM <i>nearest</i> moves the origin onto the closest routable road</div>
<div><b>2 · Fastest</b>Fastest server route with steps; plus up to 3 alternatives if a shortest route is needed</div>
<div><b>3 · Shortest</b>Exact from the shortest server if configured; otherwise the shortest of the alternatives (“approximate”)</div>
<div><b>4 · Compare</b>Same route if the lines match to ~1 m, or km within 5 m and time within 3 s</div>
<div><b>5 · Connect</b>Dashed connector when a pin is more than 30 m from the road; cache 2 min</div></div>
<ul>
<li><b>Fastest</b> = among the returned routes, the lowest travel time (ties: shorter, then OSRM's order).</li>
<li><b>Shortest, exact</b> = the route of the distance-weighted server: the truly shortest legal car path.</li>
<li><b>Shortest, approximate</b> = the smallest distance among the fastest server's primary route and alternatives. It is not
guaranteed to be the shortest possible path, and the response says <code>shortest_method = "approximate"</code>.</li>
<li>The cache key uses the origin rounded to 4 decimals (about 11 m), the destination and the mode.</li>
<li>Without <code>mode</code> (the original form) the response is a single OSRM route, or a straight-line estimate with no line. The
old <code>algorithm</code> parameter (e.g. <code>dijkstra_shortest</code>) is still accepted but ignored.</li></ul>
<h3>Worked example: to the rank-1 establishment</h3>
<p>From the origin to {E(ex1['wco_code'])} {E(ex1['name'])}, <code>mode = both</code>:</p>
{table(["Item", "Value"], [
  ["Origin snapped to", f"{E(so['name'])}, {so['distance_m']:.1f} m from the input point"],
  ["Destination snapped to", f"{E(sd['name'])}, {sd['distance_m']:.1f} m from the pin"],
  ["Fastest route", f"{fast['distance_km']:.3f} km, {fast['duration_min']:.2f} min, {len(steps)} steps, {fast['n_vertices']} line vertices"],
  ["Shortest route", f"identical = {p2p['identical']}; method = {E(p2p['shortest_method'])}"],
  ["Connectors", "none (both pins are within 30 m of the road)"],
  ["Warning", E(' · '.join(p2p['warnings']))]], cls="t s")}
{table(["Step", "Maneuver", "Direction", "Road", "Metres", "Seconds"], step_rows, cls="t s")}
<p class="cap">Travel time here is OSRM's (profile speeds, free-flowing traffic), not the 30 km/h used for trips. Because no shortest
server is configured locally, the shortest route is the approximate one; with only one route returned, it equals the fastest.</p>
</section>""")

# 9 Live nav
a(f"""<section><h2>9. Live navigation and location sharing</h2>
<p>From a Collector Finder result or a built trip, <b>Navigate</b> turns the phone browser into a simple turn-by-turn guide. It runs
in the browser (<code>useLiveNavigation.ts</code>); the server is only asked for a new route when rerouting.</p>
{table(["Step", "What happens", "Threshold (constant)"], [
  ["Track", "Browser Geolocation <code>watchPosition</code>, high accuracy; poor fixes ignored and a “Weak GPS” chip shown", "accuracy &gt; 50 m ignored (<code>MAX_ACCURACY_M</code>)"],
  ["Snap", "Each fix is projected onto every segment of the route line in a local flat (equirectangular) frame; the nearest projection gives progress along the route", "—"],
  ["Guide", "Banner with the next maneuver and its distance; optional voice", "voice about 400 m and 60 m before a maneuver (<code>VOICE_FAR_M</code>, <code>VOICE_NEAR_M</code>)"],
  ["Remaining", "Remaining km from the rest of the line; remaining time from OSRM's step durations; arrival clock time", "—"],
  ["Reroute", "Off the route on consecutive fixes → new route from the current position with the same preference", "&gt; 40 m for 3 fixes, at most every 15 s (<code>OFF_ROUTE_M</code>, <code>OFF_ROUTE_FIXES</code>, <code>REROUTE_MIN_INTERVAL_MS</code>)"],
  ["Arrive", "“You've arrived”; trips continue with the next stop (“Stop 2 of 4”)", "within 30 m (<code>ARRIVE_M</code>)"],
  ["Keep awake", "Screen Wake Lock, re-requested when the page becomes visible", "—"],
  ["Simulate", "“Simulate drive” moves a fake position along the route (×1, ×3, ×10); “Drift” moves it 80 m aside to show rerouting", "80 m (<code>SIM_DRIFT_M</code>)"]], cls="t s")}
<h3>Location sharing (opt-in)</h3>
<ul>
<li>Enabled by <code>COLLECTOR_LOCATION_SHARING_ENABLED</code> (default off; the local <code>.env</code> turns it on).</li>
<li>While navigating, a user who opts in sends a fix about every 15 s (position, accuracy, heading, time, optional route id).</li>
<li>Only admins see other users' positions (the “Live collectors” map layer), and only fixes from the last 30 minutes.</li>
<li>Fixes older than 30 days are deleted automatically; users can delete all of their own fixes at any time.</li></ul>
<h2>10. Saved routes, history and exports</h2>
<ul>
<li><b>Saving:</b> Multi-stop results are saved to the shared history automatically for users who can edit; Collector Finder trips are
saved with <b>Save</b>. A saved route stores the name, start point, totals, the method text (max. 100 characters), the stops and the
road geometry (table <code>saved_routes</code>).</li>
<li><b>History tab:</b> lists saved routes (newest first); loading one redraws it; admins and researchers can delete (with Undo).</li>
<li><b>Exports:</b> the Routes page prints a PDF of the current result; the Collector Finder exports the ranking and the trip as CSV
(with the volume basis, capacity and flags).</li>
<li><b>Hand-off links:</b> other pages open a prepared trip with <code>/routes?mode=tsp&amp;ids=1,2&amp;depot=lat,lng</code> or the finder
with <code>?mode=finder&amp;origin=lat,lng</code>.</li></ul>
</section>""")

# 11 API reference
a("""<section class="sec"><h2>11. Inputs and outputs (API reference)</h2>
<p>All endpoints are under <code>/api/v1</code> and need a signed-in user (JWT). Requests and responses are JSON.</p>
<h3>11.1 POST /analysis/collector-ranking</h3>
<div class="two"><div>"""
  + table(["Input", "Type / default", "Rule"], [
      ["origin_lat, origin_lng", "number", "Inside the study area"],
      ["search_radius_km", "10", "&gt; 0, ≤ 50"],
      ["top_n", "10", "1–50"],
      ["weight_volume (w)", "0.5", "0–1"],
      ["wco_basis", "latest_week", "or avg_4_weeks, forecast_next_week"],
      ["cost_metric", "distance", "or duration"],
      ["min_wco_liters", "0", "Candidates below are left out"],
      ["establishment_types", "all", "restaurant, fast_food, fried_food"],
      ["barangays", "all", "Case-insensitive names"]], cls="t s")
  + "<p class='cap'>Unknown fields are rejected (422).</p></div><div>"
  + table(["Output", "Meaning"], [
      ["routing_source", "osrm, or estimated (fallback)"],
      ["candidates_considered", "Found by the pre-filter (≤ 50)"],
      ["excluded_below_min_wco / _unreachable", "Counts left out"],
      ["ranked_count", "Candidates the scores are relative to"],
      ["results[]", "rank, id, code, name, type, barangay, lat/lng, data_source, wco_liters, wco_basis_used, wco_data_date, road_distance_km, road_duration_min, straight_line_km, volume/proximity/composite score, liters_per_km, flags"],
      ["model_version", "LSTM version when the forecast basis was used"],
      ["warnings, units, cached, generated_at", "Explanations and metadata"]], cls="t s")
  + """</div></div>
<h3>11.2 POST /routes/collection-route</h3>
<div class="two"><div>"""
  + table(["Input", "Type / default", "Rule"], [
      ["depot_lat, depot_lng", "number", "Start and end of the tour"],
      ["depot_name", "“Collection Depot”", "≤ 255 characters"],
      ["establishment_ids", "list", "≤ 1,000; inactive/unknown ids are left out with a warning"],
      ["wco_basis", "none → all-time average", "As in the ranking"],
      ["vehicle_capacity_liters", "none", "&gt; 0, ≤ 100,000"]], cls="t s")
  + "</div><div>"
  + table(["Output", "Meaning"], [
      ["stops[]", "stop_number, id, name, code, barangay, avg_liters, lat/lng, leg and cumulative km, leg_distance_basis, wco_liters, wco_basis_used, cumulative_liters, flags"],
      ["total_distance_km, estimated_duration_min, total_wco_liters, total_establishments", "Totals (return leg included in km)"],
      ["algorithm, is_heuristic, distance_basis", "Method; road / straight_line / mixed"],
      ["geometry, geometry_geojson", "Road line of the tour, or null"],
      ["vehicle_capacity_liters, capacity_used_pct, unassigned[]", "Capacity result"],
      ["wco_basis, model_version, warnings, computation_time_ms", "Metadata"]], cls="t s")
  + """</div></div>
<h3>11.3 POST /routes/compute (query parameters)</h3>
<div class="two"><div>"""
  + table(["Input", "Rule"], [
      ["target_id", "Destination establishment (required)"],
      ["source_id", "Start establishment, or…"],
      ["origin_lat + origin_lng", "…a start coordinate in the study area (not both)"],
      ["mode", "fastest, shortest, both; omitted = original single route"],
      ["algorithm", "Accepted, ignored (backward compatibility)"]], cls="t s")
  + "</div><div>"
  + table(["Output", "Meaning"], [
      ["total_distance_m, estimated_travel_min, geometry(_geojson)", "Primary route (original fields)"],
      ["algorithm, distance_basis", "osrm_route / road, or haversine_straight_line / straight_line"],
      ["routing_source", "osrm, or unavailable (nothing drawn)"],
      ["routes.fastest / routes.shortest", "geometry, distance_km, duration_min, steps[], server"],
      ["primary, identical, shortest_method", "Which is shown; same path?; exact / approximate"],
      ["snapped_origin, snapped_destination, connectors", "Road points, metres off-road, dashed links"],
      ["warnings, cached", "Explanations"]], cls="t s")
  + """</div></div>
<h3>11.4 Saved routes and locations</h3>"""
  + table(["Endpoint", "Who", "Input → output"], [
      ["GET /routes/saved", "signed-in", "→ list of saved routes"],
      ["POST /routes/saved", "admin, researcher, collector", "name, depot, totals, algorithm (≤ 100 chars), stops_json, geometry_json → saved route (201)"],
      ["DELETE /routes/saved/{id}", "admin, researcher", "→ 204"],
      ["GET /analysis/collector-location/config", "signed-in", "→ enabled, interval_seconds, retention_days, live_minutes"],
      ["POST /analysis/collector-location", "admin, researcher, collector", "lat, lng, accuracy_m, heading_deg, recorded_at, route_id → 204"],
      ["DELETE /analysis/collector-location/mine", "signed-in", "→ 204 (all own fixes deleted)"],
      ["GET /analysis/collector-locations/latest", "admin", "→ latest fix per user within the live window"]], cls="t s")
  + "</section>")

# 12 Fallbacks
a(f"""<section><h2>12. Fallbacks and error handling</h2>
<p>Every OSRM call is wrapped so that a failure (timeout, HTTP error, “NoRoute”, malformed reply) never crashes a request. The rule is:
keep working with an honest estimate, say so in the response, and never draw a line that is not a road.</p>
{table(["Situation", "What ATLAS does", "How it is shown"], [
  ["OSRM down during a ranking", "Road km = straight line × 1.3; minutes at 30 km/h; cached only 60 s", "routing_source = estimated; flag estimated_distance; warning"],
  ["Some candidates unreachable by road", "Left out of the scores", "excluded_unreachable count; warning"],
  ["OSRM down during a trip, or &gt; 99 stops", "Order and distances on straight lines", "distance_basis = straight_line; algorithm says “straight-line fallback”; warning"],
  ["OSRM cannot route one pair in a trip", "That leg uses the straight line", "leg_distance_basis per stop; distance_basis = mixed"],
  ["Trip geometry unavailable", "No line drawn; order and km still returned", "Warning"],
  ["Point-to-point: fastest server down", "No route; straight-line distance only", "routing_source = unavailable; nothing drawn; Retry offered"],
  ["Shortest server down or not configured", "Shortest of the fastest server's alternatives", "shortest_method = approximate; warning if it failed"],
  ["Forecast unavailable", "Latest week used instead", "flag forecast_fallback; warning"],
  ["Latest record older than 14 days", "Value still used", "flag stale_data; warning"],
  ["No stop fits the vehicle", "Request rejected", "422 with the smallest volume"],
  ["Origin outside the study area / lat-lng swapped", "Request rejected", "422 with an explanation"],
  ["Synthetic volumes in the results", "Used as given", "Warning “WCO volumes … are SYNTHETIC”"]], cls="t s")}
<h2>13. Validation and tests</h2>
<p>The rules are tested with automated tests that mock OSRM at the HTTP layer, so they run without a network and also cover the
failure cases. All passed on 6 December 2026:</p>
{table(["Test file", "Test functions", "What it covers"], [
  ["<code>test_collector_ranking.py</code>", "27", "Min–max scores, equal values, weights 0/0.5/1, tie-breaks, L/km floor, unreachable, WCO basis selection, flags, fallback estimates"],
  ["<code>test_collector_ranking_api.py</code>", "21", "Endpoint: validation, study area, radius, filters, OSRM failure → estimated, caching and invalidation, permissions, audit"],
  ["<code>test_collector_trip.py</code>", "13", "Build trip: basis, capacity (nearest that fits, unassigned reasons, 422), road geometry, forecast fallback, saving; point-to-point from an establishment or a coordinate, with and without OSRM"],
  ["<code>test_gis_routes.py</code>", "13 (5 routing)", "Trips: straight-line fallback when OSRM is down, an unroutable leg not counted as zero, more stops than the table limit, inactive/unknown ids, validation (the other 8 test the hot-spot analysis)"],
  ["<code>test_route_modes.py</code>", "17", "Fastest/shortest, exact and approximate, identical routes, connectors, snapping, servers failing, cache"],
  ["<code>test_tracking.py</code>", "11", "Location sharing: feature flag, permissions, validation, minimum gap between fixes, admin-only live view, live window, retention purge, deleting own data"],
  ["<code>frontend/lib/__tests__/nav-geo.test.ts</code>", "11", "Distance and bearing, snapping, splitting the line, step lookup, remaining time, instruction text"]], cls="t s")}
<p>The 102 test functions in these six backend files run as <b>132 test cases</b> (some are parameterised): <b>132 passed</b>; the frontend suite:
<b>11 passed</b>. In addition, this guide's examples were produced by the running system against the official dataset, the scores were
recomputed independently (Section 5.3), and the nearest-neighbour order was reproduced independently (Section 7). Real phone GPS,
voice and wake-lock behaviour are checked by hand, not automatically.</p>
</section>""")

# 14 Justify
a(f"""<section class="sec"><h2>14. How to justify the module</h2>
<ol>
<li><b>Established, citable methods.</b> Shortest paths: Dijkstra (1959) and Customizable Route Planning (Delling et al., 2011), as
implemented in OSRM (Luxen &amp; Vetter, 2011). Ranking: Simple Additive Weighting with min–max normalisation (Hwang &amp; Yoon,
1981). Trip order: the nearest-neighbour heuristic for the TSP (Rosenkrantz et al., 1977). Fallback: haversine with a circuity factor
(Sinnott, 1984; Ballou et al., 2002).</li>
<li><b>Fit for purpose.</b> A collector plans a handful to a few dozen stops; a trip is computed in about 1.5 seconds including the
OSRM calls, and on real Batangas roads it was within {nn['mean_gap_pct']:.2f} % of optimal on average for 7-stop trips (Section 7).</li>
<li><b>Real road network.</b> Distances and routes follow mapped roads, and the examples show how far straight lines can mislead
(Section 5.3).</li>
<li><b>Honest output.</b> Heuristic, approximate and estimated results are labelled in the response and on screen; synthetic
volumes are flagged; nothing is drawn that is not a road.</li>
<li><b>Verified.</b> 143 automated tests, independent recomputation of the scores and the visiting order, and reproducible examples.</li></ol>
<h3>Suggested wording for the manuscript</h3>
<div class="box"><p>“The route module ranks establishments by a weighted sum of min–max-normalised WCO volume and road distance
(Simple Additive Weighting), orders the selected stops with the nearest-neighbour heuristic on road distances from the OSRM routing
engine (OpenStreetMap data, Multi-Level Dijkstra), and provides fastest and shortest point-to-point routes with turn-by-turn guidance.
The visiting order is not guaranteed to be optimal; on {nn['trials']} random 7-stop trips in the study area it was on average
{nn['mean_gap_pct']:.2f} % (median {nn['median_gap_pct']:.2f} %, maximum {nn['max_gap_pct']:.2f} %) longer than the optimal order found
by exhaustive search. WCO volumes used in the examples are synthetic.”</p></div>
<h3>Likely panel questions</h3>
<dl class="qa">
<dt>Why not an exact TSP solver?</dt><dd>The exact problem grows as n!; for the trip sizes used, the heuristic is fast, simple to
explain and measured to be close to optimal. An improvement step (2-opt) is listed in Section 16.</dd>
<dt>Why weighted sum and not another decision method?</dt><dd>Two criteria and one user-set weight: SAW is transparent (the score
can be recomputed by hand, Section 5.3) and the slider ends reduce to “nearest” and “most WCO”. Its scores are relative to the
candidate set, which the guide and the API state.</dd>
<dt>Is “fastest” really fastest?</dt><dd>Fastest under OSRM's car profile with free-flowing traffic. There is no live traffic data
(Section 15).</dd>
<dt>Why a circuity factor of 1.3?</dt><dd>It is only used when OSRM is unavailable, it is within the range reported for real road
networks, results using it are labelled “estimated”, and it is configurable.</dd>
<dt>Are the litres real?</dt><dd>No. They come from the synthetic dataset; the routing itself works the same with observed data.</dd>
<dt>What happens if the routing server is down?</dt><dd>Section 12: estimates with clear labels, never a fake road line.</dd></dl>
</section>""")

# 15-16
a("""<section><h2>15. Limitations</h2>
<ol>
<li><b>Heuristic order.</b> Trips are not guaranteed optimal (Section 7); the gap can be larger for longer trips.</li>
<li><b>Single vehicle, single trip.</b> No fleet, time windows, working hours, depot unloading or multi-day planning; capacity is
checked against weekly generation estimates, not the oil actually waiting (no pick-ups are recorded yet).</li>
<li><b>Trip duration is simplified.</b> Trips use total km at a constant 30 km/h and exclude stop time, while rankings and
point-to-point routes use OSRM's profile times, so the two kinds of minutes are not directly comparable.</li>
<li><b>No traffic.</b> OSRM uses fixed speeds per road type; congestion, closures, floods and road works are not known.</li>
<li><b>OpenStreetMap completeness.</b> Missing or wrongly tagged roads (one-ways, turn restrictions) affect routes; rural barangays
and new subdivisions are the most likely gaps; servers only know the map as of their last build.</li>
<li><b>Car profile only.</b> Motorcycles and tricycles, common for small collections, can use roads and shortcuts that cars cannot.</li>
<li><b>Approximate shortest route</b> when no shortest server is configured (only the shortest of up to 4 candidates).</li>
<li><b>Public demo server.</b> Without <code>OSRM_FASTEST_URL</code>, routing depends on a public server with a fair-use policy and no
service guarantee, limited here to 100 points per table.</li>
<li><b>Relative scores and the 50-candidate cap.</b> Scores depend on the candidate set; in dense areas only the 50 nearest (straight
line) are scored, so a high-volume establishment farther away may not be considered.</li>
<li><b>Coordinates.</b> Some establishments share a building pin, and placeholder pins near the city centre (see the dataset guide)
give wrong distances until they are moved.</li>
<li><b>Browser navigation.</b> GPS pauses when the screen is off or the browser is in the background (especially on iPhones); no lane
guidance, map rotation or offline mode.</li>
<li><b>Unused legacy tables.</b> <code>road_network</code> and <code>route_results</code> remain in the database schema from an earlier
NetworkX design; no current feature reads or writes them.</li></ol>
<h2>16. Recommendations</h2>
<ol>
<li>Set <code>OSRM_FASTEST_URL</code> and <code>OSRM_SHORTEST_URL</code> to the project's own Batangas servers in the deployed system,
rebuild them periodically, and state this in the manuscript.</li>
<li>Add a 2-opt improvement pass after the nearest-neighbour order and report the gain with the experiment of Section 7.</li>
<li>Use OSRM's table durations plus a configurable stop time for trip duration.</li>
<li>Record actual pick-ups, so capacity can use the oil accumulated since the last collection, and observed volumes can replace
synthetic ones.</li>
<li>Add a motorcycle/tricycle profile if collectors use them.</li>
<li>Move the remaining placeholder pins and review shared building pins.</li>
<li>For several vehicles or time windows, extend to a vehicle routing formulation (Dantzig &amp; Ramser, 1959) with an established
solver.</li>
<li>Correct <code>docs/collector_ranking.md</code> to describe which OSRM server a deployment uses.</li></ol>
</section>""")

# References + glossary
a("""<section class="sec"><h2>17. References</h2><ol class="refs">
<li>Ballou, R. H., Rahardja, H., &amp; Sakai, N. (2002). Selected country circuity factors for road travel distance estimation.
<i>Transportation Research Part A: Policy and Practice, 36</i>(9), 843–848. https://doi.org/10.1016/S0965-8564(01)00044-1</li>
<li>Dantzig, G. B., &amp; Ramser, J. H. (1959). The truck dispatching problem. <i>Management Science, 6</i>(1), 80–91.</li>
<li>Delling, D., Goldberg, A. V., Pajor, T., &amp; Werneck, R. F. (2011). Customizable route planning. In <i>Experimental Algorithms
(SEA 2011)</i>, Lecture Notes in Computer Science 6630 (pp. 376–387). Springer.</li>
<li>Dijkstra, E. W. (1959). A note on two problems in connexion with graphs. <i>Numerische Mathematik, 1</i>, 269–271.</li>
<li>Hwang, C.-L., &amp; Yoon, K. (1981). <i>Multiple Attribute Decision Making: Methods and Applications</i>. Springer.</li>
<li>Johnson, D. S., &amp; McGeoch, L. A. (1997). The traveling salesman problem: A case study in local optimization. In E. Aarts &amp;
J. K. Lenstra (Eds.), <i>Local Search in Combinatorial Optimization</i> (pp. 215–310). Wiley.</li>
<li>Luxen, D., &amp; Vetter, C. (2011). Real-time routing with OpenStreetMap data. In <i>Proceedings of the 19th ACM SIGSPATIAL
International Conference on Advances in Geographic Information Systems</i> (pp. 513–516). ACM.</li>
<li>Rosenkrantz, D. J., Stearns, R. E., &amp; Lewis, P. M. (1977). An analysis of several heuristics for the traveling salesman problem.
<i>SIAM Journal on Computing, 6</i>(3), 563–581.</li>
<li>Sinnott, R. W. (1984). Virtues of the haversine. <i>Sky and Telescope, 68</i>(2), 159.</li>
<li>OpenStreetMap contributors. OpenStreetMap (ODbL); Philippines extract by Geofabrik GmbH, download.geofabrik.de.</li>
<li>Project OSRM. osrm-backend v5.27.1 and API documentation, project-osrm.org; demo server usage policy (osrm-backend wiki).</li>
<li>OpenStreetMap Foundation. Nominatim usage policy, operations.osmfoundation.org/policies/nominatim.</li>
<li>W3C. Geolocation API; Screen Wake Lock API (Recommendations / Working Drafts).</li></ol>
<h2>18. Glossary</h2><dl class="gl">
<dt>Composite score</dt><dd>w × volume score + (1 − w) × proximity score; 0–1, higher is better.</dd>
<dt>Circuity factor</dt><dd>Ratio of road distance to straight-line distance (1.3 assumed when OSRM is down).</dd>
<dt>Connector</dt><dd>Dashed line from a map pin to the road where the route starts or ends (shown when more than 30 m).</dd>
<dt>Depot / origin</dt><dd>Where a trip starts and ends / where the collector stands for a ranking.</dd>
<dt>Haversine</dt><dd>Formula for the great-circle (straight-line) distance between two coordinates.</dd>
<dt>Heuristic</dt><dd>A fast rule that gives a good, but not guaranteed optimal, answer.</dd>
<dt>MLD / CRP</dt><dd>Multi-Level Dijkstra, OSRM's implementation of Customizable Route Planning.</dd>
<dt>Nearest neighbour</dt><dd>Trip rule: always go to the nearest unvisited stop next.</dd>
<dt>OSRM</dt><dd>Open Source Routing Machine, the routing engine that computes road routes and distance tables.</dd>
<dt>Profile</dt><dd>OSRM rules for a vehicle: which roads are allowed, speeds, and what is minimised (weight).</dd>
<dt>SAW</dt><dd>Simple Additive Weighting: weighted sum of normalised criteria.</dd>
<dt>Snapping</dt><dd>Moving a point to the nearest position on a road or route line.</dd>
<dt>TSP</dt><dd>Travelling salesman problem: shortest tour through all stops and back.</dd>
<dt>Unassigned</dt><dd>Stops left out of a trip because they did not fit in the vehicle capacity.</dd></dl>
</section>""")

# Appendices
a("""<section class="sec"><h2>Appendix A — Configuration reference</h2>"""
  + table(["Environment variable", "Default", "Used by"], [
      ["OSRM_BASE_URL", "https://router.project-osrm.org", "Fallback OSRM server"],
      ["OSRM_FASTEST_URL", "(empty → OSRM_BASE_URL)", "All tables, trips, fastest routes"],
      ["OSRM_SHORTEST_URL", "(empty → approximate shortest)", "Exact shortest routes"],
      ["OSRM_TIMEOUT_SECONDS", "12", "Trip tables, routes, nearest"],
      ["ROUTE_CACHE_TTL_SECONDS", "120", "Point-to-point cache"],
      ["ROUTE_CONNECTOR_MIN_M", "30", "Connector threshold"],
      ["ROUTE_AVG_SPEED_KMH", "30", "Trip duration; estimates"],
      ["COLLECTOR_OSRM_TIMEOUT_SECONDS", "4", "Ranking table request"],
      ["COLLECTOR_CIRCUITY_FACTOR", "1.3 (must be ≥ 1)", "Ranking fallback"],
      ["COLLECTOR_MAX_CANDIDATES", "50 (1–500)", "Pre-filter cap"],
      ["COLLECTOR_DEFAULT_TOP_N", "10", "Ranking"],
      ["COLLECTOR_DEFAULT_RADIUS_KM / MAX_RADIUS_KM", "10 / 50", "Ranking"],
      ["COLLECTOR_DEFAULT_WEIGHT_VOLUME", "0.5", "Ranking"],
      ["COLLECTOR_STALE_DAYS", "14", "stale_data flag"],
      ["COLLECTOR_CACHE_TTL_SECONDS / ESTIMATED_CACHE_TTL_SECONDS", "300 / 60", "Ranking cache"],
      ["COLLECTOR_ORIGIN_DECIMALS", "4 (≈ 11 m)", "Cache key rounding"],
      ["COLLECTOR_LOCATION_SHARING_ENABLED", "false", "Location sharing"],
      ["COLLECTOR_LOCATION_RETENTION_DAYS", "30", "Location purge"],
      ["COLLECTOR_LOCATION_INTERVAL_SECONDS", "15", "Fix interval"],
      ["COLLECTOR_LOCATION_LIVE_MINUTES", "30", "Live window"],
      ["STUDY_AREA_LAT_MIN/MAX, LNG_MIN/MAX", "13.2/14.4, 120.3/121.8", "Origin validation"]], cls="t s")
  + """<p class="cap">Fixed in code: 100 points per OSRM table request (<code>OSRM_MAX_TABLE_POINTS</code>, the public server's limit),
tie decimals 9, L/km distance floor 0.1 km. Navigation thresholds are constants in <code>useLiveNavigation.ts</code> (Section 9).</p>
<h3>Building the project's own OSRM servers</h3>
<pre class="code">cd osrm
docker build --build-arg PROFILE=car          -t wco-osrm:car .
docker build --build-arg PROFILE=car-shortest -t wco-osrm:car-shortest .
docker run -p 5000:5000 wco-osrm:car            # then OSRM_FASTEST_URL=http://host:5000
docker run -p 5001:5000 wco-osrm:car-shortest   # then OSRM_SHORTEST_URL=http://host:5001</pre>
<p class="cap">See <code>osrm/README.md</code> for the Railway deployment (one Dockerfile, two services) and the build scripts that download
the extract once.</p>
<h2>Appendix B — Reproducing the examples</h2>
<pre class="code">cd docs/guides/routing-guide
set ATLAS_EMAIL=...  &amp;  set ATLAS_PASSWORD=...     (an admin, researcher or collector account)
python -I run_examples.py http://127.0.0.1:8000/api/v1   → examples.json
python -I build_routing_report.py                        → report/routing_report.html
(print the HTML to PDF, e.g. Edge: --headless --print-to-pdf)</pre>
<p><code>run_examples.py</code> calls the real endpoints (three rankings, the full 50-candidate ranking, three trips, one fastest/shortest
route) and makes one OSRM table request for the experiment. Results depend on the WCO data in the database (the latest week moves as
records are added) and on the OpenStreetMap version of the OSRM server, so a later run can differ in detail. The experiment's random
choices are fixed by the seed. <code>build_routing_report.py</code> stops if any score, ordering or duration in
<code>examples.json</code> disagrees with the formulas in this guide.</p>
</section></body></html>""")

OUT.mkdir(exist_ok=True)
(OUT / "routing_report.html").write_text("".join(H), encoding="utf-8")
print("written", OUT / "routing_report.html")

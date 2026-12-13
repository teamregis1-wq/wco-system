"""Build the draft establishment roster from the transcribed ESTABS.pdf list.

Usage:  python -I build_roster.py
Input:  estabs_transcribed.tsv   (faithful transcription of ESTABS.pdf, 372 rows)
Output: roster_draft.csv         (one row per source row, with code, type, flags)
        roster_review.md         (duplicates / anomalies for the team to decide)

Nothing here invents data. Every output field is either copied from the list,
derived by a stated rule, or left blank and flagged for the team.
No WCO volumes are produced here.
"""
from __future__ import annotations

import csv
import difflib
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE / "estabs_transcribed.tsv"

# Official list category -> (system type, code prefix). Prefixes per the team's
# quality-sample convention: FF fast food, CR cafe & restaurant, CS fried food.
CATEGORY = {
    "Fastfood": ("fast_food", "FF"),
    "Restaurant and Cafes": ("restaurant", "CR"),
    "Fried Food": ("fried_food", "CS"),
}

# Barangay spellings found in the list -> official Batangas City barangay name.
BARANGAY_ALIASES = [
    (r"PALLOCAN (WEST|KANLURAN)|POLLOCAN WEST", "Pallocan Kanluran"),
    (r"PALLOCAN (EAST|SILANGAN)", "Pallocan Silangan"),
    (r"GULOD LABA[CK]", "Gulod Labak"),
    (r"GULOD (ITAAS|ILAAS)", "Gulod Itaas"),
    (r"TINGA LABA[CK]", "Tinga Labak"),
    (r"TINGA (ITAAS|ILAAS)", "Tinga Itaas"),
    (r"(STA\.?|SANTA) RITA KARSADA", "Santa Rita Karsada"),
    (r"(STA\.?|SANTA) CLARA", "Santa Clara"),
    (r"KUMINTANG IBABA", "Kumintang Ibaba"),
    (r"KUMINTANG ILAYA", "Kumintang Ilaya"),
    (r"SOROSORO IBABA", "Sorosoro Ibaba"),
    (r"SOROSORO ILAYA", "Sorosoro Ilaya"),
    (r"PAHARANG SILANGAN", "Paharang Silangan"),
    (r"SAN JOSE SICO", "San Jose Sico"),
    (r"SAN ISIDRO", "San Isidro"),
    (r"BANABA SOUTH", "Banaba South"),
    (r"BANABA EAST", "Banaba East"),
    (r"TABANGAO AMBULONG", "Tabangao Ambulong"),
    (r"\bI+L?I?JAN\b", "Ilijan"),
    (r"PAGKILATAN", "Pagkilatan"),
    (r"ALANGILAN", "Alangilan"),
    (r"BALAGTAS", "Balagtas"),
    (r"BOLBOK", "Bolbok"),
    (r"CALICANTO", "Calicanto"),
    (r"CUTA", "Cuta"),
    (r"DALIG", "Dalig"),
    (r"LIBJO", "Libjo"),
    (r"SAMPAGA", "Sampaga"),
    (r"\bTULO\b", "Tulo"),
]
# Addresses that name a municipality other than Batangas City.
OUTSIDE_CITY = [(r"SAN PASCUAL", "San Pascual"), (r"TAYSAN", "Taysan")]


def fold(s: str) -> str:
    """Uppercase, strip accents, unify dashes/quotes."""
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return s.upper().replace("–", "-")


def norm_name(s: str) -> str:
    s = fold(s).replace("&", " AND ")
    s = re.sub(r"\b(BATANGAS CITY BRANCH|BATANGAS CITY|BATANGAS)\b", " ", s)
    s = re.sub(r"\b(INC|INCORPORATED|CORP|CORPORATION|CO)\b\.?", " ", s)
    s = re.sub(r"[^A-Z0-9 ]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


GENERIC = set("""RESTAURANT RESTAURANTS RESTO BAR CAFE COFFEE SHOP CO COMPANY HOUSE HAUS FOODHOUSE
FOOD FOODS SERVICES TRADING BEVERAGE THE AND BY BRANCH SPECIALTY S ALANGILAN BOLBOK DIVERSION
CITIMART EST""".split())


def core_name(s: str) -> list[str]:
    """Name with generic words removed: 'EMERITA'S FOOD HAUS' -> ['EMERITA']."""
    return [t for t in norm_name(s).split() if t not in GENERIC]


def contains_run(big: list[str], small: list[str]) -> bool:
    n = len(small)
    return any(big[i:i + n] == small for i in range(len(big) - n + 1))


def same_brand(a: list[str], b: list[str]) -> bool:
    if not a or not b:
        return False
    if a == b:
        return True
    small, big = (a, b) if len(a) <= len(b) else (b, a)
    if len(small) >= 2 and contains_run(big, small):
        return True
    # A one-word name matches only as the leading word: OWWO / OWWO FOOD CORP,
    # but not ESPRESSO BATANGAS / LIBRO ESPRESSO.
    if len(small) == 1 and len(small[0]) >= 5 and big[0] == small[0]:
        return True
    # one-character spelling variants: HEB BREWS / HE BREWS
    return len(a) == len(b) and difflib.SequenceMatcher(None, " ".join(a), " ".join(b)).ratio() >= 0.92


# Named buildings/complexes: two rows naming the same one are at the same site.
LANDMARKS = [
    ("SM City Batangas", r"SM CITY|SM STORE"),
    ("WalterMart Batangas", r"WALTER ?MART"),
    ("Bay City Mall", r"BAY CITY MALL"),
    ("Citimart / Caedo", r"CITIMART|CAEDO"),
    ("Nuciti Central", r"NUCITI"),
    ("Xentro Mall", r"XENTRO"),
    ("Batangas Grand Terminal", r"GRAND TERMINAL|TRANSI(T )?POINT"),
    ("University of Batangas, Hilltop", r"\bUB\b|UNIVERSITY ARCADE"),
    ("Prospero Commercial", r"PROSPERO"),
    ("GC Berberabe Subd.", r"BERBERABE"),
    ("Golden Country Homes", r"GOLDEN COUNTRY"),
    ("JMK Bldg.", r"JMK BLDG"),
    ("Pioneer Laboratory", r"PIONEER LABORATORY"),
    ("Caltex, Kumintang Ilaya", r"CALTEX,? KUMINTANG"),
    ("Port of Batangas", r"PORT OF BATANGAS|PORT PASSENGER"),
    ("Jerason Commercial Plaza", r"JERASON"),
    ("Hinch Bldg.", r"HINCH"),
    ("AOMC Bldg.", r"AOMC"),
    ("Llana Bldg.", r"LLANA"),
]


def landmark_of(addr: str) -> str:
    a = fold(addr)
    for name, pat in LANDMARKS:
        if re.search(pat, a):
            return name
    return ""


ADDR_SYNONYMS = {"ST": "STREET", "RD": "ROAD", "AVE": "AVENUE", "SUBD": "SUBDIVISION",
                 "BLDG": "BUILDING", "BRGY": "", "BATANGAS": "", "CITY": "", "4200": ""}


def addr_tokens(s: str) -> set[str]:
    toks = re.sub(r"[^A-Z0-9 ]", " ", fold(s)).split()
    out = set()
    for t in toks:
        t = ADDR_SYNONYMS.get(t, t)
        if t:
            out.add(t)
    return out


def barangay_of(addr: str) -> str:
    a = fold(addr)
    m = re.search(r"(POBLACION|BRGY\.?|BARANGAY)\s*0*(\d{1,2})\b", a)
    if m:
        return f"Poblacion {int(m.group(2))}"
    for pat, name in BARANGAY_ALIASES:
        if re.search(pat, a):
            return name
    if re.search(r"\bPOBLACION\b", a):
        return "Poblacion (number not given)"
    return ""


def subtype_of(category: str, detailed: str) -> str:
    """Finer sub-type, used only to choose a literature volume band later."""
    if category == "Fastfood":
        return "fast_food"
    if category == "Fried Food":
        return "fried_food"
    d = fold(detailed)
    if not d:
        return "unspecified"
    if re.search(r"FAST-FOOD|QUICK-SERVICE", d):
        return "quick_service"
    has_rest = bool(re.search(r"RESTAURANT|GRILL|BAR|FOOD HUB|HOTEL|EATERY", d))
    has_cafe = bool(re.search(r"COFFEE|CAFE|TEA|BAKERY|MILKTEA", d))
    if has_rest and has_cafe:
        return "cafe_restaurant"
    if has_rest:
        return "restaurant"
    return "cafe"


# ── Open Location Code (Plus code) short-code recovery, no dependency ─────────
OLC = "23456789CFGHJMPQRVWX"
REF = (13.7565, 121.0583)  # Batangas City proper, reference for short codes


def _olc_encode(lat: float, lng: float, pairs: int) -> str:
    lat, lng = lat + 90, lng + 180
    out, res = "", 20.0
    for _ in range(pairs):
        out += OLC[int(lat // res)] + OLC[int(lng // res)]
        lat, lng, res = lat % res, lng % res, res / 20
    return out


def _olc_decode(code: str) -> tuple[float, float]:
    digits = code.replace("+", "")
    lat, lng, res = -90.0, -180.0, 20.0
    pair_digits = digits[:10]
    for i in range(0, len(pair_digits), 2):
        lat += OLC.index(pair_digits[i]) * res
        lng += OLC.index(pair_digits[i + 1]) * res
        last = res
        res /= 20
    lat_step, lng_step = last, last
    for ch in digits[10:]:
        lat_step, lng_step = lat_step / 5, lng_step / 4
        idx = OLC.index(ch)
        lat += (idx // 4) * lat_step
        lng += (idx % 4) * lng_step
    return lat + lat_step / 2, lng + lng_step / 2


def plus_code_latlng(addr: str) -> tuple[float, float] | None:
    m = re.search(r"\b([23456789CFGHJMPQRVWX]{4})\+([23456789CFGHJMPQRVWX]{2,3})\b", addr.upper())
    if not m:
        return None
    short = m.group(1) + "+" + m.group(2)
    prefix = _olc_encode(*REF, pairs=2)  # 4 digits dropped from an 8+ code
    lat, lng = _olc_decode(prefix + short)
    res = 0.05 * 20  # resolution of the recovered prefix: 1 degree
    if lat - REF[0] > res / 2:
        lat -= res
    elif REF[0] - lat > res / 2:
        lat += res
    if lng - REF[1] > res / 2:
        lng -= res
    elif REF[1] - lng > res / 2:
        lng += res
    return round(lat, 6), round(lng, 6)


def main() -> None:
    with SRC.open(encoding="utf-8") as f:
        rows = list(csv.DictReader(f, delimiter="\t"))
    assert len(rows) == 372, len(rows)
    counts = Counter(r["establishment_type"] for r in rows)
    assert counts == {"Restaurant and Cafes": 322, "Fastfood": 47, "Fried Food": 3}, counts

    seq = Counter()
    for r in rows:
        stype, prefix = CATEGORY[r["establishment_type"]]
        seq[prefix] += 1
        r["code_draft"] = f"{prefix}{seq[prefix]:03d}"
        r["type"] = stype
        r["sub_type"] = subtype_of(r["establishment_type"], r["detailed_type"])
        r["barangay"] = barangay_of(r["address"])
        r["norm_name"] = norm_name(r["name"])
        pc = plus_code_latlng(r["address"])
        r["plus_lat"], r["plus_lng"] = (pc if pc else ("", ""))
        flags = []
        if not r["address"].strip() or r["address"].strip().upper() == "N/A":
            flags.append("no_address")
        for pat, muni in OUTSIDE_CITY:
            if re.search(pat, fold(r["address"])):
                flags.append(f"address_in_{muni.replace(' ', '_')}")
        if r["establishment_type"] == "Restaurant and Cafes" and r["sub_type"] == "quick_service":
            flags.append("detailed_type_says_fast_food")
        if r["establishment_type"] == "Fastfood" and re.search(r"COFFEE|CAFE", fold(r["detailed_type"])):
            flags.append("detailed_type_says_cafe")
        r["flags"] = ";".join(flags)

    # Barangay of a named complex, taken from other rows of the same list that
    # give both (e.g. "GF SM CITY BATANGAS, PALLOCAN KANLURAN").
    LANDMARK_BARANGAY = {"SM City Batangas": "Pallocan Kanluran", "WalterMart Batangas": "Calicanto",
                         "Citimart / Caedo": "Calicanto", "Bay City Mall": "Poblacion 14",
                         "Nuciti Central": "Poblacion 13", "Jerason Commercial Plaza": "Poblacion 6",
                         "Hinch Bldg.": "Poblacion 10", "Llana Bldg.": "Poblacion 9"}
    for r in rows:
        r["landmark"] = landmark_of(r["address"])
        r["core"] = core_name(r["name"])
        if not r["barangay"] and r["landmark"] in LANDMARK_BARANGAY:
            r["barangay"] = LANDMARK_BARANGAY[r["landmark"]]
            r["barangay_from"] = "landmark"

    # Brand groups (union-find over same_brand pairs).
    parent = list(range(len(rows)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i in range(len(rows)):
        for j in range(i + 1, len(rows)):
            if same_brand(rows[i]["core"], rows[j]["core"]):
                parent[find(j)] = find(i)
    members = defaultdict(list)
    for i in range(len(rows)):
        members[find(i)].append(i)
    groups = [g for g in members.values() if len(g) > 1]
    groups.sort(key=lambda g: g[0])

    def same_site(a: dict, b: dict) -> tuple[str, float]:
        if not a["address"].strip() or not b["address"].strip():
            return "unknown_no_address", 0.0
        ta, tb = addr_tokens(a["address"]), addr_tokens(b["address"])
        jac = len(ta & tb) / max(1, len(ta | tb))
        if a["landmark"] and a["landmark"] == b["landmark"]:
            return "same_building", jac
        if jac >= 0.5:
            return "same_address", jac
        if a["barangay"] and a["barangay"] == b["barangay"] and jac >= 0.3:
            return "same_barangay_similar_address", jac
        return "different_address", jac

    dup_lines = []  # (group id, [rows], [(row_a, row_b, verdict, jac)])
    for gi, g in enumerate(groups, 1):
        gid = f"D{gi:02d}"
        pairs = []
        for x in range(len(g)):
            for y in range(x + 1, len(g)):
                a, b = rows[g[x]], rows[g[y]]
                v, jac = same_site(a, b)
                pairs.append((a, b, v, jac))
        site_pairs = [p for p in pairs if p[2] != "different_address"]
        group_verdict = "possible_duplicate" if site_pairs else "branches_or_related_operator"
        for k in g:
            rows[k]["dup_group"] = gid
            rows[k]["dup_verdict"] = group_verdict
        dup_lines.append((gid, group_verdict, [rows[k] for k in g], site_pairs))

    out = HERE / "roster_draft.csv"
    cols = ["code_draft", "src_row", "page", "name", "address", "barangay", "landmark", "establishment_type",
            "detailed_type", "type", "sub_type", "plus_lat", "plus_lng", "dup_group", "dup_verdict", "flags"]
    with out.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore")
        w.writeheader()
        for r in rows:
            r.setdefault("dup_group", "")
            r.setdefault("dup_verdict", "")
            w.writerow(r)

    # Review sheet.
    md = ["# ESTABS roster — items for the team to decide", ""]
    md.append(f"Source rows: {len(rows)}  ·  " + ", ".join(f"{k}: {v}" for k, v in counts.items()))
    md.append("")
    md.append("Sub-types (derived from the Detailed Type column): " +
              ", ".join(f"{k} {v}" for k, v in sorted(Counter(r['sub_type'] for r in rows).items())))
    md.append("")
    md.append("## A. Possible duplicates — same brand at the same site")
    md.append("")
    md.append("Each line is a pair of rows whose names match and whose addresses point to the same")
    md.append("building, address or street. Keep both (two outlets) or keep one (listed twice).")
    md.append("")
    md.append("| Group | Pair | Why | Row A | Row B |")
    md.append("|---|---|---|---|---|")
    for gid, verdict, g, site_pairs in dup_lines:
        for a, b, v, jac in site_pairs:
            md.append(f"| {gid} | {a['code_draft']} / {b['code_draft']} | {v} ({jac:.2f}) | "
                      f"{a['name']} — {a['address'] or '(blank)'} | {b['name']} — {b['address'] or '(blank)'} |")
    md.append("")
    md.append("## B. Same brand at different addresses (treated as separate branches unless told otherwise)")
    md.append("")
    md.append("| Group | Codes | Name(s) |")
    md.append("|---|---|---|")
    for gid, verdict, g, site_pairs in dup_lines:
        if verdict == "branches_or_related_operator":
            names = sorted({r["name"] for r in g})
            md.append(f"| {gid} | {', '.join(r['code_draft'] for r in g)} | {' / '.join(names)} |")
    md.append("")
    md.append("## Flags")
    md.append("")
    md.append("| Code | Row | Name | Address | Flags |")
    md.append("|---|---|---|---|---|")
    for r in rows:
        if r["flags"]:
            md.append(f"| {r['code_draft']} | {r['src_row']} | {r['name']} | {r['address']} | {r['flags']} |")
    md.append("")
    md.append("## Plus codes decoded (reference point Batangas City)")
    md.append("")
    for r in rows:
        if r["plus_lat"]:
            md.append(f"- {r['code_draft']} {r['name']}: {r['plus_lat']}, {r['plus_lng']}")
    md.append("")
    md.append("## Rows without a recognised barangay")
    md.append("")
    for r in rows:
        if not r["barangay"]:
            md.append(f"- {r['code_draft']} {r['name']} — {r['address'] or '(blank)'}")
    (HERE / "roster_review.md").write_text("\n".join(md) + "\n", encoding="utf-8")

    print("rows", len(rows), dict(counts))
    print("sub_types", dict(Counter(r["sub_type"] for r in rows)))
    print("dup groups", len(groups), Counter(v for _, v, _, _ in dup_lines),
          "site pairs", sum(len(p) for *_, p in dup_lines))
    print("landmarks", Counter(r["landmark"] for r in rows if r["landmark"]))
    print("flags", Counter(f for r in rows for f in r["flags"].split(";") if f))
    print("no barangay", sum(1 for r in rows if not r["barangay"]))
    print("plus codes", sum(1 for r in rows if r["plus_lat"]))


if __name__ == "__main__":
    main()

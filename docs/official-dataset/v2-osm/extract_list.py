"""Extract the establishment table from the reference PDF into establishments_osm.csv.

Usage:  python -I extract_list.py <path-to-pdfplumber-dir-or-omit>
Input:  source/ATLAS_BatangasCity_WCO_Establishments.pdf  (362 OSM establishments, compiled 9 Dec 2026)
Output: establishments_osm.csv

One-time step. Needs pdfplumber, which is NOT a project dependency
(install it anywhere, e.g. `pip install --target <dir> pdfplumber`, and pass <dir>).

The PDF's IDs (BC-CR-001 …) are not used on the website: they are mapped to the
website's own scheme, prefix + 3 digits (CR001, CS001, FF001), keeping the PDF's order.
"""
import csv
import re
import sys
from pathlib import Path

if len(sys.argv) > 1:
    sys.path.insert(0, sys.argv[1])
import pdfplumber  # noqa: E402

HERE = Path(__file__).resolve().parent
PDF = HERE / "source" / "ATLAS_BatangasCity_WCO_Establishments.pdf"
TYPE = {"CR": "restaurant", "CS": "fried_food", "FF": "fast_food"}
BASES = {"A", "B", "C2", "C", "E", "O", "J", "D", "P", "Z"}

rows = []
with pdfplumber.open(PDF) as pdf:
    for page in pdf.pages:
        for table in page.extract_tables():
            for r in table:
                cells = [re.sub(r"\s+", " ", (c or "")).strip() for c in r]
                if not re.fullmatch(r"BC-(CR|CS|FF)-\d{3}", cells[0]):
                    continue
                rows.append(cells)

out = []
for pdf_id, name, addr, cls, lat, lng, wk, basis, conf, osm in rows:
    prefix, num = re.fullmatch(r"BC-(CR|CS|FF)-(\d{3})", pdf_id).groups()
    assert prefix == cls, pdf_id
    assert basis in BASES, (pdf_id, basis)
    assert conf in {"High", "Medium", "Low"}, (pdf_id, conf)
    assert re.fullmatch(r"[nwr]\d+", osm), (pdf_id, osm)
    la, lo = float(lat), float(lng)
    assert 13.6 < la < 13.9 and 120.9 < lo < 121.2, (pdf_id, la, lo)
    m = re.search(r"Brgy\. ([^,]+)", addr)
    out.append({
        "wco_code": f"{prefix}{num}",          # website coding scheme
        "pdf_id": pdf_id,                      # kept only for traceability to the reference PDF
        "name": name, "address": addr,
        "barangay": m.group(1) if m else "",
        "type": TYPE[prefix], "class": prefix,
        "latitude": lat, "longitude": lng,
        "prior_l_week": wk, "basis": basis, "confidence": conf, "osm_ref": osm,
    })

codes = [o["wco_code"] for o in out]
assert len(codes) == len(set(codes)), "duplicate codes"
with (HERE / "establishments_osm.csv").open("w", encoding="utf-8", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(out[0]))
    w.writeheader()
    w.writerows(out)
print(len(out), "rows")

"""Load the official dataset through the website's own API (no direct database writes).

Usage (run AFTER retire_demo_establishments.py --apply):
    set ATLAS_EMAIL=<admin or researcher email>
    set ATLAS_PASSWORD=<password>
    python -I load_official.py http://127.0.0.1:8000/api/v1 --check-only   # report only
    python -I load_official.py http://127.0.0.1:8000/api/v1                # load
    python -I load_official.py http://127.0.0.1:8000/api/v1 --records-only # resume records only
    python -I load_official.py http://127.0.0.1:8000/api/v1 --import-dir v2-osm/import   # v2 (OSM) list;
        run v2-osm/retire_v1_establishments.py --apply first
    python -I load_official.py http://127.0.0.1:8000/api/v1 --import-dir v2-osm/import --add-new
        add only the establishments whose codes are not in the database yet (e.g. CS041-CS043), then their records

Steps: log in -> refuse if any official code is already taken -> POST /establishments/bulk
(356 rows; 362 for v2) -> map codes to ids -> POST /wco/records/bulk once per import/02_wco_records_partN.csv.
The records import queues one automatic retraining job, as any bulk import does.
Rehearsed on a sandbox copy on 2026-12-06 (see REHEARSAL.md).
"""
import csv
import glob
import json
import os
import sys
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
IMP = os.path.join(HERE, "import")
if "--import-dir" in sys.argv:
    IMP = os.path.join(HERE, sys.argv[sys.argv.index("--import-dir") + 1])
print("import folder:", IMP)
base = sys.argv[1].rstrip("/")
check_only = "--check-only" in sys.argv
records_only = "--records-only" in sys.argv  # resume after an interrupted records step
add_new = "--add-new" in sys.argv  # import only establishments whose codes are not taken yet


def call(method, path, body=None, form=False, token=None):
    data, headers = None, {}
    if body is not None:
        if form:
            data = urllib.parse.urlencode(body).encode()
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        else:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(base + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=600) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:800]


email, password = os.environ.get("ATLAS_EMAIL"), os.environ.get("ATLAS_PASSWORD")
token = os.environ.get("ATLAS_TOKEN")  # alternative: an access token for an admin/researcher
if not token:
    if not email or not password:
        sys.exit("Set ATLAS_EMAIL and ATLAS_PASSWORD (or ATLAS_TOKEN) first.")
    st, tok = call("POST", "/auth/login", {"username": email, "password": password}, form=True)
    if st != 200:
        sys.exit(f"Login failed ({st}).")
    token = tok["access_token"]

ests = list(csv.DictReader(open(os.path.join(IMP, "01_establishments.csv"), encoding="utf-8")))
st, existing = call("GET", "/establishments?active_only=false", token=token)
assert st == 200, (st, existing)
have = {e["wco_code"] for e in existing}
clash = [e["wco_code"] for e in ests if e["wco_code"] in have]
print(f"existing establishments: {len(existing)} (active {sum(e['is_active'] for e in existing)}); "
      f"official codes already taken: {len(clash)} {clash[:10]}")
if check_only:
    sys.exit(0)
if records_only:
    print("--records-only: establishments step skipped (they must already be loaded)")
elif add_new:
    new = [e for e in ests if e["wco_code"] not in have]
    print(f"--add-new: {len(new)} new establishment(s): {[e['wco_code'] for e in new]}")
    if new:
        payload = [{"wco_code": e["wco_code"], "name": e["name"], "type": e["type"],
                    "latitude": float(e["latitude"]), "longitude": float(e["longitude"]),
                    "address": e["address"] or None, "barangay": e["barangay"] or None,
                    "data_source": e["data_source"]} for e in new]
        st, res = call("POST", "/establishments/bulk", payload, token=token)
        print("establishments/bulk", st, res)
        if st not in (200, 201):
            sys.exit("Establishment import failed; nothing else was sent.")
elif clash:
    sys.exit("Refusing: some official codes already exist. Run retire_demo_establishments.py first, "
             "or resolve the rows listed above.")
else:
    payload = [{"wco_code": e["wco_code"], "name": e["name"], "type": e["type"],
                "latitude": float(e["latitude"]), "longitude": float(e["longitude"]),
                "address": e["address"] or None, "barangay": e["barangay"] or None,
                "data_source": e["data_source"]} for e in ests]
    st, res = call("POST", "/establishments/bulk", payload, token=token)
    print("establishments/bulk", st, res)
    if st not in (200, 201):
        sys.exit("Establishment import failed; nothing else was sent.")

st, existing = call("GET", "/establishments?active_only=false", token=token)
ids = {e["wco_code"]: e["id"] for e in existing}
missing = [e["wco_code"] for e in ests if e["wco_code"] not in ids]
if missing:
    sys.exit(f"Missing after import: {missing[:10]}")

total = imported = 0
for part in sorted(glob.glob(os.path.join(IMP, "02_wco_records_part*.csv"))):
    rows = list(csv.DictReader(open(part, encoding="utf-8")))
    body = [{"establishment_id": ids[r["wco_code"]], "week_date": r["week_date"],
             "week_end_date": r["week_end_date"], "quantity_liters": float(r["quantity_liters"]),
             "notes": r["notes"], "data_source": r["data_source"]} for r in rows]
    st, res = call("POST", "/wco/records/bulk", body, token=token)
    print(os.path.basename(part), len(body), st, res)
    if st not in (200, 201):
        sys.exit(f"Stopped at {os.path.basename(part)}; earlier parts are in. Resume with "
                 "--records-only (rows already imported are skipped by the API).")
    total += len(body)
    imported += res.get("imported", 0)
print(f"records sent {total}; newly imported {imported}; already present {total - imported}")

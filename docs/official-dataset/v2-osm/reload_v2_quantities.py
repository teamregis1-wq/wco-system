"""Replace the weekly quantities of the loaded v2 records with the regenerated values in import/.

The v2 list was loaded through the website's API on 9 Dec 2026. The bulk import never overwrites a week that already
exists, so after the rate basis changed (METHOD.md, "Rate basis") the new quantities are written here instead:

    for every v2 establishment (active, code in import/01_establishments.csv) and every week in import/02_*.csv:
        quantity_liters  old -> new          notes / data_source unchanged; updated_at = now
    one audit-log entry for the whole change, then one retraining job queued (as any data change does)

Nothing else changes: no rows are added or deleted, no other establishment is touched, no schema change.
The old quantities are saved to reload_v2_state.json before anything is written, so --revert can restore them.

Usage (from backend/, so the website's own settings supply the database connection):
    venv\\Scripts\\python.exe ..\\docs\\official-dataset\\v2-osm\\reload_v2_quantities.py            # dry run
    venv\\Scripts\\python.exe ..\\docs\\official-dataset\\v2-osm\\reload_v2_quantities.py --apply    # write
    venv\\Scripts\\python.exe ..\\docs\\official-dataset\\v2-osm\\reload_v2_quantities.py --revert --apply
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from datetime import date, datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
BACKEND = HERE.parents[2] / "backend"
sys.path.insert(0, str(BACKEND))

from sqlalchemy import text  # noqa: E402

from app.core.audit import log_action  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.services.retraining import upsert_pending_job  # noqa: E402

STATE = HERE / "reload_v2_state.json"
ACTOR = "script:reload_v2_quantities.py"
CHUNK = 5000


def load_new() -> dict[tuple[str, date], float]:
    codes = {r["wco_code"] for r in csv.DictReader((HERE / "import" / "01_establishments.csv").open(encoding="utf-8"))}
    assert len(codes) == 368, len(codes)  # 362 OSM + 6 added (establishments_added.csv)
    new = {}
    for p in sorted((HERE / "import").glob("02_wco_records_part*.csv")):
        for r in csv.DictReader(p.open(encoding="utf-8")):
            assert r["wco_code"] in codes
            new[(r["wco_code"], date.fromisoformat(r["week_date"]))] = float(r["quantity_liters"])
    assert len(new) == len(codes) * 156, len(new)
    return new


def write(db, pairs: list[tuple[int, float]]) -> None:
    now = datetime.now(timezone.utc)
    for i in range(0, len(pairs), CHUNK):
        part = pairs[i:i + CHUNK]
        db.execute(text(
            "UPDATE wco_generation_records AS r SET quantity_liters = v.q, updated_at = :now "
            "FROM unnest(CAST(:ids AS integer[]), CAST(:qs AS double precision[])) AS v(id, q) WHERE r.id = v.id"),
            {"ids": [p[0] for p in part], "qs": [p[1] for p in part], "now": now})


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--revert", action="store_true")
    a = ap.parse_args()

    with SessionLocal() as db:
        if a.revert:
            state = json.loads(STATE.read_text(encoding="utf-8"))
            pairs = [(int(k), v) for k, v in state["old"].items()]
            print(f"revert: {len(pairs):,} records back to the values saved {state['saved_at']}")
            if not a.apply:
                print("dry run: add --apply to write")
                return
            write(db, pairs)
            log_action(db, ACTOR, None, "update", "wco_record", None,
                       details=f"reverted {len(pairs)} v2 weekly quantities to the values saved {state['saved_at']}")
            db.commit()
            job = upsert_pending_job(db, trigger="automatic", reason="wco_record.bulk_update (revert v2 quantities)")
            print("done; retraining job", job)
            return

        new = load_new()
        rows = db.execute(text(
            "SELECT r.id, e.wco_code, r.week_date, r.quantity_liters FROM wco_generation_records r "
            "JOIN establishments e ON e.id = r.establishment_id "
            "WHERE e.is_active AND e.wco_code = ANY(CAST(:codes AS varchar[]))"),
            {"codes": sorted({c for c, _ in new})}).all()
        have = {(c, w): (rid, q) for rid, c, w, q in rows}
        missing = set(new) - set(have)
        extra = set(have) - set(new)
        changed = [(have[k][0], new[k]) for k in new if k in have and abs(have[k][1] - new[k]) > 1e-9]
        old_total = sum(q for _, q in have.values())
        new_total = sum(new[k] for k in have if k in new)
        print(f"v2 records in the database: {len(have):,}; in import/: {len(new):,}; "
              f"missing in database: {len(missing)}; database weeks not in import/: {len(extra)}")
        print(f"to change: {len(changed):,}; total litres {old_total:,.1f} -> {new_total:,.1f}")
        if missing or extra:
            sys.exit("refusing: the database and import/ do not cover the same establishment-weeks")
        if not a.apply:
            print("dry run: add --apply to write")
            return
        saved_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
        STATE.write_text(json.dumps({"saved_at": saved_at,
                                     "old": {str(rid): q for rid, q in have.values()}}), encoding="utf-8")
        write(db, changed)
        log_action(db, ACTOR, None, "update", "wco_record", None,
                   details=(f"replaced {len(changed)} v2 weekly quantities (synthetic) with the regenerated values: "
                            f"rate basis changed to 2017+ sources (docs/official-dataset/v2-osm/METHOD.md); "
                            f"total {old_total:.1f} L -> {new_total:.1f} L; old values in reload_v2_state.json"))
        db.commit()
        check = dict(db.execute(text(
            "SELECT r.id, r.quantity_liters FROM wco_generation_records r JOIN establishments e "
            "ON e.id = r.establishment_id WHERE e.is_active AND e.wco_code = ANY(CAST(:codes AS varchar[]))"),
            {"codes": sorted({c for c, _ in new})}).all())
        bad = sum(abs(check[have[k][0]] - new[k]) > 1e-9 for k in new)
        print(f"written; mismatches after write: {bad}")
        job = upsert_pending_job(db, trigger="automatic", reason="wco_record.bulk_update (v2 rate basis)")
        print("retraining job queued:", job)


if __name__ == "__main__":
    main()

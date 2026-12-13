"""Decision 7: free the FF/CR/CS codes for the official list by retiring the demo rows.

For each of the 120 demo establishments (codes in backend/data/demo_establishment_catalog.csv
AND data_source = 'synthetic'):
    wco_code  RS001 -> DEMO-RS001  (FF001 -> DEMO-FF001, FM001 -> DEMO-FM001)
    is_active True  -> False       (the app's soft delete; rows and history are kept)

Usage:
    python -I retire_demo_establishments.py --database-url <url>            # dry run: report only
    python -I retire_demo_establishments.py --database-url <url> --apply    # make the change
    python -I retire_demo_establishments.py --database-url <url> --revert --apply
        (undo; refuses if an official row has since taken one of the codes back)

Only these two columns of those 120 rows are touched. Weekly records link by
establishment id, so they stay attached to their demo establishment.
"""
from __future__ import annotations

import argparse
import csv
from pathlib import Path

from sqlalchemy import bindparam, create_engine, text

CATALOG = Path(__file__).resolve().parents[2] / "backend" / "data" / "demo_establishment_catalog.csv"
PREFIX = "DEMO-"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--database-url", required=True)
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--revert", action="store_true")
    a = ap.parse_args()

    codes = [r["wco_code"] for r in csv.DictReader(CATALOG.open(encoding="utf-8"))]
    assert len(codes) == 120, len(codes)
    url = a.database_url
    for prefix in ("postgres://", "postgresql://"):  # same rewrite as backend/app/core/config.py
        if url.startswith(prefix):
            url = "postgresql+psycopg://" + url[len(prefix):]
    eng = create_engine(url)
    with eng.begin() as conn:
        if not a.revert:
            src, dst = codes, [PREFIX + c for c in codes]
            rows = conn.execute(text("SELECT id, wco_code, is_active FROM establishments "
                                     "WHERE wco_code IN :c AND data_source = 'synthetic'")
                                .bindparams(bindparam("c", expanding=True)), {"c": src}).all()
        else:
            src, dst = [PREFIX + c for c in codes], codes
            rows = conn.execute(text("SELECT id, wco_code, is_active FROM establishments WHERE wco_code IN :c")
                                .bindparams(bindparam("c", expanding=True)), {"c": src}).all()
        taken = conn.execute(text("SELECT wco_code FROM establishments WHERE wco_code IN :c")
                             .bindparams(bindparam("c", expanding=True)), {"c": dst}).scalars().all()
        print(f"{'revert' if a.revert else 'retire'}: {len(rows)} matching rows "
              f"({sum(1 for r in rows if r.is_active)} active); target codes already in use: {len(taken)}")
        if taken:
            raise SystemExit(f"Refusing: target codes already exist, e.g. {taken[:5]}")
        if not a.apply:
            print("Dry run: nothing changed. Add --apply to make the change.")
            return
        for r in rows:
            new = r.wco_code[len(PREFIX):] if a.revert else PREFIX + r.wco_code
            conn.execute(text("UPDATE establishments SET wco_code = :n, is_active = :act WHERE id = :i"),
                         {"n": new, "act": bool(a.revert), "i": r.id})
        print(f"Updated {len(rows)} rows.")


if __name__ == "__main__":
    main()

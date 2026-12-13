"""Free the CR/FF/CS codes for the v2 (OSM) list by retiring the v1 official establishments.

For each of the 356 v1 establishments (docs/official-dataset/import/01_establishments.csv), matched on
code (names the team edited on the website are reported and kept):
    wco_code  CR001 -> V1-CR001
    is_active True  -> False       (the app's soft delete; rows and weekly records are kept)

Usage (backend venv):
    python -I retire_v1_establishments.py --database-url <url>                  # dry run: report only
    python -I retire_v1_establishments.py --database-url <url> --apply          # make the change
    python -I retire_v1_establishments.py --database-url <url> --revert --apply # undo (refuses if a v2
                                                                                  row holds a v1 code)
--revert reactivates the rows that were active before retiring (recorded in retired_v1_state.json).
Only these two columns of those rows are touched; nothing else in the database changes.
"""
from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

from sqlalchemy import bindparam, create_engine, text

HERE = Path(__file__).resolve().parent
V1 = HERE.parent / "import" / "01_establishments.csv"
STATE = HERE / "retired_v1_state.json"
PREFIX = "V1-"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--database-url", required=True)
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--revert", action="store_true")
    a = ap.parse_args()

    v1 = {r["wco_code"]: r["name"] for r in csv.DictReader(V1.open(encoding="utf-8-sig"))}
    assert len(v1) == 356, len(v1)
    url = a.database_url
    for prefix in ("postgres://", "postgresql://"):  # same rewrite as backend/app/core/config.py
        if url.startswith(prefix):
            url = "postgresql+psycopg://" + url[len(prefix):]
    eng = create_engine(url)
    with eng.begin() as conn:
        src = list(v1) if not a.revert else [PREFIX + c for c in v1]
        rows = conn.execute(text("SELECT id, wco_code, name, is_active FROM establishments WHERE wco_code IN :c")
                            .bindparams(bindparam("c", expanding=True)), {"c": src}).all()
        base = lambda code: code[len(PREFIX):] if a.revert else code
        renamed = [r.wco_code for r in rows if r.name != v1[base(r.wco_code)]]
        if renamed:   # names the team edited on the website; kept as they are
            print(f"note: {len(renamed)} row(s) were renamed on the website since the v1 import: {renamed[:10]}")
        dst = [PREFIX + r.wco_code if not a.revert else base(r.wco_code) for r in rows]
        taken = conn.execute(text("SELECT wco_code FROM establishments WHERE wco_code IN :c")
                             .bindparams(bindparam("c", expanding=True)), {"c": dst or [""]}).scalars().all()
        print(f"{'revert' if a.revert else 'retire'}: {len(rows)} matching rows "
              f"({sum(1 for r in rows if r.is_active)} active); target codes already in use: {len(taken)}")
        if taken:
            raise SystemExit(f"Refusing: target codes already exist, e.g. {taken[:5]}")
        if not a.apply:
            print("Dry run: nothing changed. Add --apply to make the change.")
            return
        if not a.revert:
            STATE.write_text(json.dumps({"was_active": [r.id for r in rows if r.is_active]}, indent=0), encoding="utf-8")
            for r in rows:
                conn.execute(text("UPDATE establishments SET wco_code = :n, is_active = false WHERE id = :i"),
                             {"n": PREFIX + r.wco_code, "i": r.id})
        else:
            was_active = set(json.loads(STATE.read_text(encoding="utf-8"))["was_active"])
            for r in rows:
                conn.execute(text("UPDATE establishments SET wco_code = :n, is_active = :act WHERE id = :i"),
                             {"n": base(r.wco_code), "act": r.id in was_active, "i": r.id})
        print(f"Updated {len(rows)} rows.")


if __name__ == "__main__":
    main()

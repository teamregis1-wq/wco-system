"""Rename the demo loader's generic "Food manufacturer …" names to "Fried food establishment …".

    cd backend
    ./venv/bin/python -m scripts.rename_generic_names            # dry run: list the changes
    ./venv/bin/python -m scripts.rename_generic_names --commit   # write
    ./venv/bin/python -m scripts.rename_generic_names --revert --commit   # undo

The establishment type food_manufacturer was renamed to fried_food (migration
a7b8c9d0e1f2), but the generic names that scripts/load_demo_data.py generated
before that still read e.g. "Food manufacturer FM012 — Pallocan West". Only
names that START with that generic prefix are changed, so a name a user typed
is never touched. Codes, coordinates and WCO records are unchanged. Writes one
audit-log entry.
"""
import argparse
import sys

from sqlalchemy import select

from app.core.audit import log_action
from app.core.database import SessionLocal, engine, safe_url
from app.models import Establishment

OLD = "Food manufacturer "
NEW = "Fried food establishment "


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--commit", action="store_true", help="write the changes (default: dry run)")
    ap.add_argument("--revert", action="store_true", help="rename back to the old generic prefix")
    args = ap.parse_args(argv)
    src, dst = (NEW, OLD) if args.revert else (OLD, NEW)

    db = SessionLocal()
    try:
        rows = [e for e in db.scalars(select(Establishment).where(Establishment.name.startswith(src))
                                      .order_by(Establishment.wco_code)).all()]
        print(f"Database: {safe_url(str(engine.url))}")
        print(f"{len(rows)} establishment name(s) start with {src.strip()!r}:")
        for e in rows:
            print(f"  {e.wco_code}: {e.name!r} -> {dst + e.name[len(src):]!r}")
        if not rows:
            print("Nothing to rename.")
            return 0
        if not args.commit:
            print("Dry run. Re-run with --commit to apply.")
            return 0
        for e in rows:
            e.name = dst + e.name[len(src):]
        log_action(db, "scripts/rename_generic_names", None, "update", "establishment",
                   details=f"renamed {len(rows)} generic names: {src.strip()!r} -> {dst.strip()!r}")
        db.commit()
        print(f"Renamed {len(rows)}. The running API shows the new names within 5 minutes "
              "(its map cache), or immediately after a restart.")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""
Seed script: populate start_date and target_date for ideas in ideas.db.

Matches ideas by title (not ID) so it is safe to run on a fresh database.
Running this script multiple times is safe — existing dates are overwritten.

Usage:
    python seed_timeline_dates.py
    python seed_timeline_dates.py --db /path/to/other.db
"""

import argparse
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

# ---------------------------------------------------------------------------
# Timeline seed data
# Each entry: (title_substring, start_date, target_date)
# title_substring is matched with LIKE so partial matches are fine.
# ---------------------------------------------------------------------------
TIMELINE_SEEDS = [
    # In-progress — started in the past, wrapping up Q2/Q3
    ("Embodied Carbon Tool",                            "2026-02-12", "2026-06-15"),
    ("Material Library Management",                     "2026-02-15", "2026-07-31"),
    ("Construction Type Comparison Tool",               "2026-02-16", "2026-06-30"),
    ("QA QC Bot",                                       "2026-02-21", "2026-06-15"),
    ("Revit Bot",                                       "2026-02-24", "2026-08-01"),
    ("Construction Administration Photo Library",       "2026-03-01", "2026-07-31"),
    ("Code Research Bot",                               "2026-03-02", "2026-07-01"),
    ("Bluebeam Markups Mover",                          "2026-03-11", "2026-05-01"),
    ("RFP Listener",                                    "2026-03-15", "2026-06-30"),
    # Planned / starting soon — Q2/Q3
    ("Data-Centric Specs + Automated Keynoting",        "2026-05-01", "2026-07-15"),
    ("Image Upscaler",                                  "2026-05-01", "2026-07-15"),
    ("Lessons Learned - Dashboard",                     "2026-05-15", "2026-08-15"),
    ("Product Research Bot",                            "2026-05-15", "2026-08-31"),
    ("3D Site Building Model Generation",               "2026-06-01", "2026-09-30"),
    # Ideation / later in year — Q3/Q4
    ("Specs Bot",                                       "2026-06-15", "2026-09-15"),
    ("Revit to Rhino Exporter",                         "2026-07-01", "2026-10-01"),
    ("Blender Headless Mode",                           "2026-08-01", "2026-10-15"),
]


def seed(db_path: Path) -> None:
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    with sqlite3.connect(db_path) as conn:
        updated = 0
        skipped = 0

        for title_substr, start_date, target_date in TIMELINE_SEEDS:
            cursor = conn.execute(
                """
                UPDATE ideas
                SET start_date = ?, target_date = ?, updated_at = ?
                WHERE title LIKE ?
                  AND title NOT LIKE '%dup%'
                """,
                (start_date, target_date, now, f"%{title_substr}%"),
            )
            if cursor.rowcount > 0:
                updated += cursor.rowcount
            else:
                skipped += 1
                print(f"  [skip] no match for: {title_substr!r}")

        conn.commit()
        print(f"\nDone — {updated} idea(s) updated, {skipped} title(s) not found.")


def main() -> None:
    default_db = Path(__file__).parent / "ideas.db"

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--db", type=Path, default=default_db, help="Path to ideas.db (default: ./ideas.db)")
    args = parser.parse_args()

    if not args.db.exists():
        raise SystemExit(f"Database not found: {args.db}")

    print(f"Seeding timeline dates into {args.db} ...")
    seed(args.db)


if __name__ == "__main__":
    main()

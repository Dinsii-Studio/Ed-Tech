"""Read-only health report for a Dinsii progress file (audit H5).

    python -m dinsii.check [path/to/dinsii_student_progress.json]

Never writes, locks or changes anything. It only reads the file and prints
which profiles are valid, which have warnings and which are quarantined.
Exit code: 0 = everything valid (warnings allowed), 1 = quarantined profiles,
2 = the whole file cannot be used (unreadable, duplicates, newer version).
"""

from __future__ import annotations

import sys
from pathlib import Path

from . import config
from .validation import DatabaseIntegrityError, check_database, parse_database, validate_profile


def run(path: Path) -> int:
    print(f"Dinsii progress check (read-only): {path}")
    if not path.exists():
        print("  The file does not exist. Dinsii would start with an empty database.")
        return 0
    try:
        data, duplicates = parse_database(path.read_bytes())
    except (OSError, UnicodeDecodeError, ValueError, RecursionError) as exc:
        print(f"  BLOCKED: the file cannot be read as JSON: {exc}")
        return 2
    if not isinstance(data, dict) or not isinstance(data.get("students"), dict):
        print("  BLOCKED: the file has no 'students' object; it is not Dinsii data.")
        return 2
    try:
        check_database(data, duplicates)
    except DatabaseIntegrityError as exc:
        print(f"  BLOCKED: {exc}")
        return 2

    quarantined = 0
    students = data["students"]
    print(f"  Schema version {data.get('version', 1)}, {len(students)} student profile(s).")
    for student_id, profile in students.items():
        report = validate_profile(student_id, profile)
        if report.quarantined:
            quarantined += 1
            print(f"  QUARANTINED {student_id!r} (kept unchanged, cannot be played):")
            for error in report.errors:
                print(f"      - {error}")
        else:
            print(f"  ok          {student_id!r}")
        for warning in report.warnings:
            print(f"      warning: {warning}")
    if quarantined:
        print(f"\n{quarantined} profile(s) quarantined. Other students can still play. "
              "Repair the listed values by hand or restore a copy from the backups folder.")
        return 1
    print("\nAll profiles are valid.")
    return 0


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    path = Path(argv[0]) if argv else config.progress_file()
    return run(path)


if __name__ == "__main__":
    raise SystemExit(main())

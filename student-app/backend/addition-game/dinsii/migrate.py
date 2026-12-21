"""JSON progress file <-> PostgreSQL, with verification (Phase 3a).

    python -m dinsii.migrate import --source FILE --database-url URL
    python -m dinsii.migrate export --database-url URL --target NEW_FILE
    python -m dinsii.migrate verify --source FILE --database-url URL

PHASE 3a RULES (enforced in code, not only documented):

* The real progress file, its attempt journal and everything in the backups
  folder are REFUSED as a source or target. Only synthetic files or
  sanitised copies may be imported. Importing real data needs Phase 3b
  approval: REAL_DATA_MIGRATION_APPROVED stays False until then.
* Only a database on this computer (127.0.0.1 / localhost).
* The source file is only read (once), never changed: its SHA-256 is checked
  before reading and again before COMMIT; a difference aborts the import.
* Import refuses (changes nothing) when the target database is not empty, the
  schema is not at head, the file fails whole-file checks (duplicate IDs,
  newer version), has top-level keys other than version/students, repeats an
  attempt_id, holds a value the database cannot represent, or its attempt
  journal still has rounds waiting to be saved.
* One transaction: either everything is imported or nothing.
* Export writes a NEW file only (never overwrites).
* Verify compares the database with the file exactly as the JSON backend
  reads it: key order, types (int/float/bool), floats bit-for-bit
  (float.hex, NaN-aware), and the bytes the JSON backend would write.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from . import config
from .journal import journal_path_for
from .pg.codec import CodecError, encode_active, history_attempt_id
from .storage import ProgressData, ProgressStore, StorageError, build_progress_data

REAL_DATA_MIGRATION_APPROVED = False  # Phase 3b decision; do not change in Phase 3a
PROJECT_ROOT = Path(__file__).resolve().parent.parent


class MigrationRefused(Exception):
    """Nothing was changed: the source, the target or the data is not acceptable."""


# --------------------------------------------------------------------- guards
def _protected_paths() -> tuple[set[Path], list[Path]]:
    files = set()
    for path in {config.DEFAULT_PROGRESS_FILE, config.progress_file()}:
        path = Path(path).resolve()
        files.add(path)
        files.add(journal_path_for(path).resolve())
    folders = {PROJECT_ROOT / "backups"} | {p.parent / "backups" for p in files}
    return files, sorted(f.resolve() for f in folders)


def refuse_protected(path: Path, what: str) -> Path:
    """Phase 3a: never touch real data. Raises MigrationRefused."""
    resolved = Path(path).resolve()
    if REAL_DATA_MIGRATION_APPROVED:
        return resolved
    files, folders = _protected_paths()
    if resolved in files:
        raise MigrationRefused(f"Refusing to use the real progress data ({resolved}) as {what}. "
                               "Phase 3a works on synthetic or sanitised copies only.")
    for folder in folders:
        if resolved == folder or folder in resolved.parents:
            raise MigrationRefused(f"Refusing to use a file in the backups folder ({resolved}) as {what}. "
                                   "Backups may contain real student data.")
    return resolved


def sha256_of(path: Path) -> str:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


# ------------------------------------------------------------------- reading
def read_source(source: Path) -> tuple[ProgressData, bytes, str]:
    """Read the file once, exactly as the JSON backend reads it."""
    source = refuse_protected(source, "the import source")
    if not source.is_file():
        raise MigrationRefused(f"Source file {source} does not exist.")
    raw = source.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    parsed = ProgressStore._parse(raw)
    if parsed is None:
        raise MigrationRefused(f"{source} is not a valid Dinsii progress file.")
    try:
        data = build_progress_data(parsed[0], parsed[1], str(source))
    except StorageError as exc:
        raise MigrationRefused(str(exc)) from exc
    return data, raw, digest


def check_journal(source: Path) -> dict[str, int]:
    """Refuse while rounds are still waiting to be saved into this file."""
    journal = journal_path_for(Path(source).resolve())
    if not journal.exists():
        return {}
    refuse_protected(journal, "the attempt journal")
    try:
        records = json.loads(journal.read_text(encoding="utf-8")).get("attempts", {})
    except (ValueError, AttributeError, OSError) as exc:
        raise MigrationRefused(f"The attempt journal {journal} cannot be read ({exc}); "
                               "start Dinsii once so it recovers, then retry.") from exc
    counts: dict[str, int] = {}
    for record in records.values() if isinstance(records, dict) else []:
        status = record.get("save_status") if isinstance(record, dict) else "invalid"
        counts[str(status)] = counts.get(str(status), 0) + 1
    if counts.get("pending_save"):
        raise MigrationRefused(f"{counts['pending_save']} finished round(s) are still waiting to be saved "
                               f"(journal {journal.name}). Start Dinsii so they are saved, then retry.")
    return counts


@dataclass
class ImportReport:
    source_sha256: str
    students: int = 0
    active: int = 0
    quarantined: int = 0
    history_entries: int = 0
    invalid_history_entries: int = 0
    journal: dict[str, int] = field(default_factory=dict)
    verify: "VerifyReport | None" = None


def _plan(data: ProgressData) -> None:
    """Refuse anything the database cannot hold exactly. Changes nothing."""
    extra_top = set(data) - {"version", "students"}
    if extra_top:
        raise MigrationRefused(f"Top-level keys other than version/students are not supported: {sorted(extra_top)}")
    seen: dict[str, str] = {}
    for sid, profile in data["students"].items():
        report = data.reports[sid]
        if not sid or "\x00" in sid or any(0xD800 <= ord(c) <= 0xDFFF for c in sid):
            raise MigrationRefused(f"Student ID {sid!r} cannot be stored in the database.")
        if not report.quarantined:
            try:
                encode_active(sid, profile)
            except CodecError as exc:
                raise MigrationRefused(f"Student {sid!r}: {exc}") from exc
            for entry in profile["attempt_history"]:
                aid = history_attempt_id(entry)
                if aid is not None:
                    if aid in seen:
                        raise MigrationRefused(f"attempt_id {aid!r} appears twice (students {seen[aid]!r} and "
                                               f"{sid!r}); the database allows one entry per attempt.")
                    seen[aid] = sid


def import_json(source: Path, database_url: str) -> ImportReport:
    from .pg.db import Database
    from .pg.repository import bulk_import
    from .pg.schema import HEAD, current_revision

    data, _raw, digest = read_source(source)
    journal_counts = check_journal(source)
    _plan(data)
    report = ImportReport(source_sha256=digest, journal=journal_counts)

    db = Database.from_url(database_url)
    try:
        with db.transaction(isolation="SERIALIZABLE") as conn:
            revision = current_revision(conn)
            if revision != HEAD:
                raise MigrationRefused(f"Database schema is {revision!r}, expected {HEAD!r}.")
            counts = conn.run("SELECT (SELECT count(*) FROM children), (SELECT count(*) FROM attempts), "
                              "(SELECT count(*) FROM attempt_history)")[0]
            if any(counts):
                raise MigrationRefused("The target database is not empty; import only into a new database.")
            conn.run("UPDATE storage_meta SET value = :v WHERE key = 'top_key_order'",
                     v=json.dumps(list(data.keys())))
            items = []
            for sid, profile in data["students"].items():
                rep = data.reports[sid]
                report.students += 1
                if rep.quarantined:
                    items.append((sid, "quarantined", profile, rep.errors))
                    report.quarantined += 1
                    continue
                rows = encode_active(sid, profile)
                items.append((sid, "active", rows, None))
                report.active += 1
                report.history_entries += len(rows.history)
                report.invalid_history_entries += sum(not h.valid for h in rows.history)
            bulk_import(conn, items)
            # The source must not have changed while we read it.
            if sha256_of(Path(source)) != digest:
                raise MigrationRefused("The source file changed during the import; nothing was imported.")
    finally:
        db.close()
    report.verify = verify(source, database_url)
    if not report.verify.ok:
        raise MigrationRefused("Imported data does not match the source: " + "; ".join(report.verify.problems[:5]))
    return report


# ------------------------------------------------------------------- export
def read_database(database_url: str) -> ProgressData:
    from .pg.repository import PostgresRepository

    repo = PostgresRepository.connect(database_url)
    try:
        return repo.load()
    finally:
        repo.close()


def render(data: dict[str, Any]) -> str:
    """The exact text the JSON backend writes (ProgressStore._write)."""
    return json.dumps(data, indent=2)


def export_json(database_url: str, target: Path) -> str:
    target = refuse_protected(target, "the export target")
    data = read_database(database_url)
    payload = render(data)
    try:
        with open(target, "x", encoding="utf-8") as handle:  # never overwrite
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
    except FileExistsError as exc:
        raise MigrationRefused(f"{target} already exists; export writes new files only.") from exc
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


# ------------------------------------------------------------------- verify
def _same(a: Any, b: Any, where: str, problems: list[str]) -> None:
    if len(problems) >= 50:
        return
    if type(a) is not type(b):
        problems.append(f"{where}: type {type(a).__name__} != {type(b).__name__}")
    elif isinstance(a, float):
        if not (a.hex() == b.hex() or (math.isnan(a) and math.isnan(b))):
            problems.append(f"{where}: {a!r} != {b!r}")
    elif isinstance(a, dict):
        if list(a) != list(b):
            problems.append(f"{where}: keys/order {list(a)} != {list(b)}")
        else:
            for k in a:
                _same(a[k], b[k], f"{where}.{k}", problems)
    elif isinstance(a, list):
        if len(a) != len(b):
            problems.append(f"{where}: length {len(a)} != {len(b)}")
        else:
            for i, (x, y) in enumerate(zip(a, b)):
                _same(x, y, f"{where}[{i}]", problems)
    elif a != b:
        problems.append(f"{where}: {a!r} != {b!r}")


@dataclass
class VerifyReport:
    ok: bool
    students: int
    source_sha256: str
    expected_render_sha256: str
    database_render_sha256: str
    problems: list[str]
    quarantine_match: bool


def verify(source: Path, database_url: str) -> VerifyReport:
    expected, _raw, digest = read_source(source)
    actual = read_database(database_url)
    problems: list[str] = []
    _same(dict(expected), dict(actual), "$", problems)
    quarantine_match = expected.quarantined.keys() == actual.quarantined.keys()
    if not quarantine_match:
        problems.append(f"quarantined profiles differ: {sorted(expected.quarantined)} vs {sorted(actual.quarantined)}")
    want, got = render(expected), render(actual)
    if want != got:
        problems.append("the JSON the backend would write differs")
    sha = lambda s: hashlib.sha256(s.encode("utf-8")).hexdigest()  # noqa: E731
    return VerifyReport(ok=not problems, students=len(actual["students"]), source_sha256=digest,
                        expected_render_sha256=sha(want), database_render_sha256=sha(got),
                        problems=problems, quarantine_match=quarantine_match)


# ---------------------------------------------------------------------- CLI
def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m dinsii.migrate", description=__doc__.split("\n\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("import", "export", "verify"):
        p = sub.add_parser(name)
        p.add_argument("--database-url", default=os.environ.get("DINSII_DATABASE_URL", ""))
        if name in ("import", "verify"):
            p.add_argument("--source", required=True, type=Path)
        else:
            p.add_argument("--target", required=True, type=Path)
    args = parser.parse_args(argv)
    if not args.database_url:
        print("Give --database-url or set DINSII_DATABASE_URL.", file=sys.stderr)
        return 2
    try:
        if args.command == "import":
            r = import_json(args.source, args.database_url)
            print(f"Imported {r.students} students ({r.active} active, {r.quarantined} quarantined), "
                  f"{r.history_entries} history entries ({r.invalid_history_entries} malformed, kept). "
                  f"Source SHA-256 {r.source_sha256} (unchanged). Verified: {r.verify.ok}")
        elif args.command == "export":
            print(f"Exported to {args.target} (SHA-256 {export_json(args.database_url, args.target)})")
        else:
            r = verify(args.source, args.database_url)
            print(f"Verify: {'OK' if r.ok else 'MISMATCH'} - {r.students} students; "
                  f"render SHA-256 file {r.expected_render_sha256} / database {r.database_render_sha256}")
            for problem in r.problems:
                print("  -", problem)
            return 0 if r.ok else 1
    except (MigrationRefused, ValueError, StorageError) as exc:
        print(f"Refused, nothing changed: {exc}", file=sys.stderr)
        return 3
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

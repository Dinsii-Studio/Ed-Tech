"""Phase 3a: JSON -> PostgreSQL -> JSON round trips, refusals and guards.

Synthetic data only (tests/synthetic_data.py). The real progress file,
journal and backups are only ever passed as PATHS to prove they are refused
before anything is read.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
from pathlib import Path

import pg8000.native
import pytest

from dinsii import config, migrate
from dinsii.journal import journal_path_for
from dinsii.migrate import MigrationRefused, export_json, import_json, read_source, verify
from dinsii.pg.db import parse_url
from dinsii.storage import ProgressStore
from tests.pg_support import pg_empty_url, pg_server, pg_url  # noqa: F401  (fixtures)
from tests.synthetic_data import ERAS, random_database, to_text

RANDOM_DATABASES = 500


def sha(path: Path) -> str:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def write_source(tmp_path: Path, name: str, text: str) -> Path:
    folder = tmp_path / "src"
    folder.mkdir(exist_ok=True)
    path = folder / f"{name}.json"
    path.write_text(text, encoding="utf-8")
    return path


def json_backend_render(source: Path, work: Path) -> bytes:
    """What the JSON backend writes for this file: run a no-op transaction
    on a COPY with the real ProgressStore and read the result."""
    work.mkdir(exist_ok=True)
    copy = work / "copy.json"
    shutil.copy(source, copy)
    with ProgressStore(copy).transaction():
        pass
    return copy.read_bytes()


def connect(url: str):
    p = parse_url(url)
    return pg8000.native.Connection(p.user, password=p.password, host=p.host, port=p.port, database=p.database)


def count(url: str, table: str) -> int:
    conn = connect(url)
    try:
        return conn.run(f"SELECT count(*) FROM {table}")[0][0]
    finally:
        conn.close()


# --------------------------------------------------------------- five eras
@pytest.mark.parametrize("era", ERAS, ids=[e.__name__ for e in ERAS])
def test_era_round_trip_is_exact(era, pg_server, tmp_path):
    name, data = era()
    src = write_source(tmp_path, name, to_text(data))
    before_sha, before_listing = sha(src), sorted(os.listdir(src.parent))

    url1 = pg_server.create_database("dinsii_template")
    report = import_json(src, url1)
    assert report.verify.ok, report.verify.problems
    expected, _, _ = read_source(src)
    assert report.students == len(expected["students"])
    assert report.quarantined == len(expected.quarantined)

    out1 = tmp_path / "export1.json"
    export_json(url1, out1)
    assert out1.read_bytes() == json_backend_render(src, tmp_path / "w1"), "export != JSON backend output"

    # Second hop: the export imports and exports to identical bytes.
    url2 = pg_server.create_database("dinsii_template")
    assert import_json(out1, url2).verify.ok
    out2 = tmp_path / "export2.json"
    export_json(url2, out2)
    assert out2.read_bytes() == out1.read_bytes()

    # The source was only read.
    assert sha(src) == before_sha and sorted(os.listdir(src.parent)) == before_listing


def test_era4_keeps_malformed_history_and_quarantine_verbatim(pg_server, tmp_path):
    name, text = ERAS[3]()
    src = write_source(tmp_path, name, text)
    url = pg_server.create_database("dinsii_template")
    report = import_json(src, url)
    assert report.quarantined == 9 and report.invalid_history_entries >= 6

    conn = connect(url)
    try:
        rows = conn.run("SELECT h.position, h.raw_json, h.valid FROM attempt_history h JOIN children c "
                        "ON c.id = h.child_id WHERE c.legacy_student_id = 'ok-1' ORDER BY h.position")
        source_history = json.loads(src.read_text(encoding="utf-8"))["students"]["ok-1"]["attempt_history"]
        assert [json.loads(r[1]) for r in rows] == source_history  # same content, same order
        assert [r[1] for r in rows][1:4] == ['"a plain string"', "null", "[1, 2, 3]"]
        assert [r[2] for r in rows] == [True, False, False, False, False, False, False, True, True]
        q = dict(conn.run("SELECT c.legacy_student_id, q.raw_json FROM quarantined_profiles q "
                          "JOIN children c ON c.id = q.child_id"))
        assert q["q-null"] == "null" and q["q-list"] == "[1, 2, 3]"
        assert json.loads(q["q-nan"].replace("NaN", '"NaN"'))["stage_progress"] == "NaN"
        assert "Infinity" in q["q-inf-history"] and "-Infinity" in q["q-inf-history"]
        # awkward text kept exactly, through `extra`
        extra = conn.run("SELECT extra FROM children WHERE legacy_student_id = 'ok-2'")[0][0]
        assert json.loads(extra) == {"student_name": "Name\u0000With NUL", "class_level": "class \ud800 lone surrogate"}
    finally:
        conn.close()
    exported = tmp_path / "out.json"
    export_json(url, exported)
    data = json.loads(exported.read_text(encoding="utf-8"))
    assert data["students"]["ok-1"]["big_number"] == 2 ** 80
    assert str(data["students"]["ok-1"]["negative_zero"]) == "-0.0"
    assert data["students"]["ok-3"]["stage_progress"] == 5e-324


def test_int_progress_stays_int_and_missing_version_stays_last(pg_server, tmp_path):
    name, data = ERAS[1]()
    src = write_source(tmp_path, name, to_text(data))
    url = pg_server.create_database("dinsii_template")
    import_json(src, url)
    out = tmp_path / "o.json"
    export_json(url, out)
    text = out.read_text(encoding="utf-8")
    assert list(json.loads(text)) == ["students", "version"]
    assert '"stage_progress": 50,' in text and '"stage_progress": 100,' in text


# ------------------------------------------------------ random databases
def test_random_databases_round_trip(pg_server, tmp_path):
    url = pg_server.create_database("dinsii_template")
    conn = connect(url)
    problems = []
    try:
        for seed in range(RANDOM_DATABASES):
            conn.run("TRUNCATE attempt_history, learning_progress, quarantined_profiles, children, attempts, "
                     "attempt_quarantine RESTART IDENTITY")
            conn.run("ALTER SEQUENCE student_order_seq RESTART")
            conn.run("UPDATE storage_meta SET value = '[\"version\", \"students\"]' WHERE key = 'top_key_order'")
            src = write_source(tmp_path, f"random{seed}", to_text(random_database(seed), seed))
            before = sha(src)
            report = import_json(src, url)
            out = tmp_path / f"random{seed}.out.json"
            export_json(url, out)
            if not report.verify.ok or out.read_bytes() != json_backend_render(src, tmp_path / "w"):
                problems.append(seed)
            assert sha(src) == before
            out.unlink()
            src.unlink()
    finally:
        conn.close()
    assert problems == []


# --------------------------------------------------------------- refusals
def _src(tmp_path: Path, data) -> Path:
    return write_source(tmp_path, "s", data if isinstance(data, str) else json.dumps(data))


GOOD = {"version": 1, "students": {"a": {"student_id": "a"}}}


@pytest.mark.parametrize("text, match", [
    ('{"version": 1, "students": {"a": {}, "a": {}}}', "duplicated"),
    ('{"version": 2, "students": {}}', "version"),
    ('{"version": 1, "students": {}, "teachers": {}}', "Top-level"),
    ('{"version": 1, "students": {', "not a valid"),
    ("not json at all", "not a valid"),
    ('{"version": 1, "students": {"": {"student_id": ""}}}', "cannot be stored"),
    ('{"version": 1, "students": {"a": {"total_attempts": 99999999999999999999}}}', "too large"),
    (json.dumps({"version": 1, "students": {
        "a": {"attempt_history": [{"attempt_id": "same"}]},
        "b": {"attempt_history": [{"attempt_id": "same"}]}}}), "appears twice"),
])
def test_import_refusals_change_nothing(pg_url, tmp_path, text, match):
    src = _src(tmp_path, text)
    before = sha(src)
    with pytest.raises(MigrationRefused, match=match):
        import_json(src, pg_url)
    assert count(pg_url, "children") == 0 and count(pg_url, "attempt_history") == 0
    assert sha(src) == before


def test_import_refuses_pending_saves_in_journal(pg_url, tmp_path):
    src = _src(tmp_path, GOOD)
    journal = journal_path_for(src)
    journal.write_text(json.dumps({"version": 1, "attempts": {"x": {"save_status": "pending_save"}}}))
    with pytest.raises(MigrationRefused, match="waiting to be saved"):
        import_json(src, pg_url)
    assert count(pg_url, "children") == 0
    journal.write_text(json.dumps({"version": 1, "attempts": {"x": {"save_status": "playing"}}}))
    assert import_json(src, pg_url).journal == {"playing": 1}


def test_import_refuses_non_empty_target_and_wrong_schema(pg_url, pg_empty_url, tmp_path):
    src = _src(tmp_path, GOOD)
    import_json(src, pg_url)
    with pytest.raises(MigrationRefused, match="not empty"):
        import_json(src, pg_url)
    assert count(pg_url, "children") == 1
    with pytest.raises(MigrationRefused, match="schema"):
        import_json(src, pg_empty_url)


def test_import_aborts_if_source_changes_during_import(pg_url, tmp_path, monkeypatch):
    src = _src(tmp_path, GOOD)
    monkeypatch.setattr(migrate, "sha256_of", lambda path: "0" * 64)
    with pytest.raises(MigrationRefused, match="changed during the import"):
        import_json(src, pg_url)
    assert count(pg_url, "children") == 0  # rolled back


def test_export_never_overwrites(pg_url, tmp_path):
    target = tmp_path / "exists.json"
    target.write_text("keep me")
    with pytest.raises(MigrationRefused, match="already exists"):
        export_json(pg_url, target)
    assert target.read_text() == "keep me"


# ------------------------------------------------- real-data guards (paths only)
def _no_reads(monkeypatch):
    def forbidden(self, *a, **k):
        raise AssertionError(f"read attempted: {self}")
    monkeypatch.setattr(Path, "read_bytes", forbidden)
    monkeypatch.setattr(Path, "read_text", forbidden)


def _protected_examples() -> list[Path]:
    root = migrate.PROJECT_ROOT
    return [config.DEFAULT_PROGRESS_FILE,
            journal_path_for(config.DEFAULT_PROGRESS_FILE),
            root / "backups" / "dinsii_student_progress.2026-12-15.pre-web.json",
            root / "backups" / "any-new-name.json",
            root / "backups" / "sub" / "deeper.json"]


@pytest.mark.parametrize("index", range(5))
def test_guard_refuses_real_data_before_reading(index, monkeypatch):
    path = _protected_examples()[index]
    _no_reads(monkeypatch)
    url = "postgresql://u:p@127.0.0.1:1/none"  # never contacted
    with pytest.raises(MigrationRefused, match="Refusing"):
        import_json(path, url)
    with pytest.raises(MigrationRefused, match="Refusing"):
        verify(path, url)


@pytest.mark.parametrize("index", range(5))
def test_guard_refuses_real_data_as_export_target(index, monkeypatch):
    path = _protected_examples()[index]
    existed = path.exists()
    with pytest.raises(MigrationRefused, match="Refusing"):
        export_json("postgresql://u:p@127.0.0.1:1/none", path)
    assert path.exists() == existed


def test_guard_covers_configured_progress_file(monkeypatch, tmp_path):
    live = tmp_path / "live.json"
    live.write_text(json.dumps(GOOD))
    monkeypatch.setenv("DINSII_PROGRESS_FILE", str(live))
    with pytest.raises(MigrationRefused, match="real progress data"):
        import_json(live, "postgresql://u:p@127.0.0.1:1/none")
    with pytest.raises(MigrationRefused, match="backups"):
        import_json(tmp_path / "backups" / "x.json", "postgresql://u:p@127.0.0.1:1/none")


def test_real_data_migration_flag_is_off():
    assert migrate.REAL_DATA_MIGRATION_APPROVED is False


def test_migrate_cli_refuses_network_database(tmp_path, capsys):
    src = _src(tmp_path, GOOD)
    code = migrate.main(["import", "--source", str(src), "--database-url", "postgresql://u:p@10.1.2.3:5432/x"])
    assert code == 3 and "this computer" in capsys.readouterr().err

"""Phase 3a: Alembic schema 0001_learning_core - upgrade, downgrade, constraints."""

from __future__ import annotations

import pg8000.native
import pytest

from dinsii.pg import schema
from dinsii.pg.db import Database, parse_url
from dinsii.storage import StorageIntegrityError
from tests.pg_support import pg_empty_url, pg_server, pg_url  # noqa: F401  (fixtures)

TABLES = {"storage_meta", "children", "learning_progress", "attempt_history",
          "quarantined_profiles", "attempts", "attempt_quarantine"}


def connect(url: str):
    p = parse_url(url)
    return pg8000.native.Connection(p.user, password=p.password, host=p.host, port=p.port, database=p.database)


def tables(conn) -> set[str]:
    return {r[0] for r in conn.run("SELECT table_name FROM information_schema.tables WHERE table_schema='public'")}


def test_upgrade_downgrade_upgrade_cycle(pg_empty_url):
    conn = connect(pg_empty_url)
    try:
        assert tables(conn) == set() and schema.current_revision(conn) is None
        schema.upgrade(pg_empty_url)
        assert tables(conn) == TABLES | {"alembic_version"}
        assert schema.current_revision(conn) == schema.HEAD
        meta = dict(conn.run("SELECT key, value FROM storage_meta"))
        assert meta == {"progress_schema_version": "1", "journal_version": "1",
                        "top_key_order": '["version", "students"]'}
        # no account / school / consent tables in Phase 3a
        assert not {t for t in tables(conn) if any(w in t for w in ("user", "school", "consent", "session"))}

        schema.downgrade(pg_empty_url, "base")
        assert tables(conn) == {"alembic_version"} and schema.current_revision(conn) is None
        assert conn.run("SELECT count(*) FROM pg_proc WHERE proname = 'dinsii_forbid_change'")[0][0] == 0
        assert conn.run("SELECT count(*) FROM pg_class WHERE relname = 'student_order_seq'")[0][0] == 0

        schema.upgrade(pg_empty_url)  # repeatable
        assert schema.current_revision(conn) == schema.HEAD and tables(conn) == TABLES | {"alembic_version"}
    finally:
        conn.close()


def test_mastery_column_is_double_precision(pg_url):
    conn = connect(pg_url)
    try:
        kinds = dict(conn.run("SELECT column_name, data_type FROM information_schema.columns "
                              "WHERE table_name = 'learning_progress'"))
        assert kinds["stage_progress"] == "double precision"
        raw = dict(conn.run("SELECT column_name, data_type FROM information_schema.columns "
                            "WHERE table_name IN ('attempt_history', 'quarantined_profiles', 'attempts') "
                            "AND column_name IN ('raw_json', 'record_json')"))
        assert set(raw.values()) == {"text"}  # never json/jsonb (condition 2)
    finally:
        conn.close()


def _child(conn, sid="s1") -> int:
    return conn.run("INSERT INTO children (legacy_student_id, status, key_order, extra) "
                    "VALUES (:s, 'active', '[]', '{}') RETURNING id", s=sid)[0][0]


def _progress(conn, cid, **over):
    values = dict(stage_index=0, stage_progress=0.0, is_int=False, a=0, t=0, c=0) | over
    conn.run("INSERT INTO learning_progress VALUES (:cid, :stage_index, CAST(:stage_progress AS double precision), "
             ":is_int, :a, :t, :c)", cid=cid, **values)


@pytest.mark.parametrize("over", [
    {"stage_progress": "NaN"}, {"stage_progress": "Infinity"}, {"stage_progress": "-Infinity"},
    {"stage_progress": "100.00000000000001"}, {"stage_progress": "-0.5"},
    {"stage_index": 61}, {"stage_index": -1}, {"a": -1}, {"t": -1}, {"c": 61},
    {"stage_progress": "37.5", "is_int": True},
], ids=lambda o: ",".join(f"{k}={v}" for k, v in o.items()))
def test_learning_progress_constraints(pg_url, over):
    conn = connect(pg_url)
    try:
        cid = _child(conn)
        with pytest.raises(pg8000.native.DatabaseError) as err:
            _progress(conn, cid, **over)
        assert err.value.args[0]["C"] == "23514"  # check_violation
    finally:
        conn.close()


@pytest.mark.parametrize("value", ["0", "100", "37.5", "0.30000000000000004", "5e-324", "-0"])
def test_learning_progress_accepts_and_keeps_exact_values(pg_url, value):
    conn = connect(pg_url)
    try:
        conn.run("SET extra_float_digits = 3")
        cid = _child(conn)
        _progress(conn, cid, stage_progress=value)
        stored = conn.run("SELECT stage_progress FROM learning_progress WHERE child_id = :c", c=cid)[0][0]
        assert stored.hex() == float(value).hex()
    finally:
        conn.close()


def test_history_is_append_only_and_attempt_id_unique(pg_url):
    conn = connect(pg_url)
    try:
        cid = _child(conn)
        ins = ("INSERT INTO attempt_history (child_id, position, raw_json, valid, attempt_id) "
               "VALUES (:c, :p, :r, false, :a)")
        conn.run(ins, c=cid, p=0, r='"odd entry"', a="att-1")
        with pytest.raises(pg8000.native.DatabaseError) as dup:
            conn.run(ins, c=cid, p=1, r="{}", a="att-1")
        assert dup.value.args[0]["C"] == "23505"
        with pytest.raises(pg8000.native.DatabaseError) as pos:
            conn.run(ins, c=cid, p=0, r="{}", a=None)
        assert pos.value.args[0]["C"] == "23505"
        for sql in ("UPDATE attempt_history SET raw_json = 'x'", "DELETE FROM attempt_history"):
            with pytest.raises(pg8000.native.DatabaseError) as err:
                conn.run(sql)
            assert err.value.args[0]["C"] == "P0001" and "append-only" in err.value.args[0]["M"]
        assert conn.run("SELECT raw_json FROM attempt_history")[0][0] == '"odd entry"'
    finally:
        conn.close()


def test_quarantined_profiles_are_never_changed(pg_url):
    conn = connect(pg_url)
    try:
        cid = conn.run("INSERT INTO children (legacy_student_id, status) VALUES ('q', 'quarantined') RETURNING id")[0][0]
        conn.run("INSERT INTO quarantined_profiles (child_id, raw_json, errors) VALUES (:c, 'NaN', '[]')", c=cid)
        for sql in ("UPDATE quarantined_profiles SET raw_json = '1'", "DELETE FROM quarantined_profiles"):
            with pytest.raises(pg8000.native.DatabaseError):
                conn.run(sql)
        assert conn.run("SELECT raw_json FROM quarantined_profiles")[0][0] == "NaN"
    finally:
        conn.close()


def test_children_constraints(pg_url):
    conn = connect(pg_url)
    try:
        for sql in ("INSERT INTO children (legacy_student_id, status, key_order, extra) VALUES ('', 'active', '[]', '{}')",
                    "INSERT INTO children (legacy_student_id, status) VALUES ('x', 'active')",
                    "INSERT INTO children (legacy_student_id, status, key_order, extra) VALUES ('y', 'gone', '[]', '{}')"):
            with pytest.raises(pg8000.native.DatabaseError) as err:
                conn.run(sql)
            assert err.value.args[0]["C"] == "23514"
        _child(conn, "same")
        with pytest.raises(pg8000.native.DatabaseError) as err:
            _child(conn, "same")
        assert err.value.args[0]["C"] == "23505"
    finally:
        conn.close()


def test_repository_refuses_database_not_at_head(pg_empty_url):
    from dinsii.pg.repository import PostgresRepository
    with pytest.raises(StorageIntegrityError, match="schema"):
        PostgresRepository.connect(pg_empty_url)


@pytest.mark.parametrize("host", ["10.0.0.5", "db.example.com", "0.0.0.0", "192.168.1.2"])
def test_phase3a_refuses_network_databases(host):
    url = f"postgresql://u:p@{host}:5432/dinsii"
    with pytest.raises(ValueError, match="this computer"):
        Database.from_url(url)
    with pytest.raises(ValueError, match="this computer"):
        schema.upgrade(url)

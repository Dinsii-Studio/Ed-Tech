"""PostgreSQL implementation of the repository interface (Phase 3a).

Same behaviour as the JSON backend, enforced per student instead of per file:

* student_transaction(sid): BEGIN; advisory lock on the student ID (also
  serialises creating a new ID) and SELECT ... FOR UPDATE; the caller gets a
  ProgressData holding that student, validated exactly like a JSON read; on
  exit the changes are written in the same transaction and committed. Any
  exception rolls everything back.
* Attempt history is append-only: earlier entries must be unchanged (their
  raw JSON is compared), and the database itself refuses UPDATE/DELETE on
  history rows and a second row with the same attempt_id.
* Quarantined profiles are returned verbatim, refused for play/changes
  (ProfileInvalidError) and never rewritten.
"""

from __future__ import annotations

import contextlib
import logging
from typing import Any, Iterator

from ..storage import (
    SCHEMA_VERSION, ProgressData, StorageIntegrityError, register_student,
)
from ..validation import validate_profile
from .codec import (
    ActiveRows, CodecError, decode_active, dump_json, encode_active, load_json, text_storable,
)
from .db import Database
from .schema import HEAD, current_revision

log = logging.getLogger("dinsii.pg")

_CHILD_SELECT = """
SELECT c.id, c.legacy_student_id, c.status, c.student_name, c.class_level, c.created_at, c.updated_at,
       c.key_order, c.extra, lp.stage_index, lp.stage_progress, lp.stage_progress_is_int,
       lp.attempts_in_stage, lp.total_attempts, lp.completed_stages, q.raw_json AS q_raw
FROM children c
LEFT JOIN learning_progress lp ON lp.child_id = c.id
LEFT JOIN quarantined_profiles q ON q.child_id = c.id
"""
_CHILD_COLUMNS = ("id", "legacy_student_id", "status", "student_name", "class_level", "created_at",
                  "updated_at", "key_order", "extra", "stage_index", "stage_progress",
                  "stage_progress_is_int", "attempts_in_stage", "total_attempts", "completed_stages", "q_raw")


class _Stored:
    """One student as read from the database."""

    def __init__(self, row: dict[str, Any], history_raw: list[str]) -> None:
        self.row = row
        self.child_id: int = row["id"]
        self.student_id: str = row["legacy_student_id"]
        self.quarantined = row["status"] == "quarantined"
        self.history_raw = history_raw
        if self.quarantined:
            self.value: Any = load_json(row["q_raw"])
        else:
            try:
                self.value = decode_active(self.student_id, row, history_raw)
            except (CodecError, ValueError, TypeError, KeyError) as exc:
                raise StorageIntegrityError(f"Stored profile {self.student_id!r} cannot be read: {exc}") from exc

    def report(self):
        report = validate_profile(self.student_id, self.value)
        if self.quarantined and not report.errors:
            report.errors.append("kept in quarantine by the database (re-check with the migration verifier)")
        return report


def _rows(result: list[list[Any]], columns: tuple[str, ...]) -> list[dict[str, Any]]:
    return [dict(zip(columns, r)) for r in result]


class PostgresRepository:
    kind = "postgres"

    def __init__(self, db: Database) -> None:
        self.db = db

    @classmethod
    def connect(cls, url: str, check_schema: bool = True, **kwargs: Any) -> "PostgresRepository":
        repo = cls(Database.from_url(url, **kwargs))
        if check_schema:
            repo.require_schema()
        return repo

    def require_schema(self) -> None:
        with self.db.transaction(read_only=True) as conn:
            revision = current_revision(conn)
        if revision != HEAD:
            raise StorageIntegrityError(
                f"The database schema is at {revision!r}, but this Dinsii needs {HEAD!r}. "
                "Nothing was changed. Run the migrations first (alembic upgrade head).")

    def describe(self) -> str:
        return f"PostgreSQL {self.db.params.redacted()}"

    # -- reading ------------------------------------------------------------
    def _fetch(self, conn: Any, student_id: str, lock: bool) -> _Stored | None:
        result = conn.run(_CHILD_SELECT + " WHERE c.legacy_student_id = :sid" + (" FOR UPDATE OF c" if lock else ""),
                          sid=student_id)
        if not result:
            return None
        row = _rows(result, _CHILD_COLUMNS)[0]
        history = [r[0] for r in conn.run(
            "SELECT raw_json FROM attempt_history WHERE child_id = :cid ORDER BY position", cid=row["id"])]
        return _Stored(row, history)

    @staticmethod
    def _top_order(conn: Any) -> list[str]:
        rows = conn.run("SELECT key, value FROM storage_meta")
        meta = {k: v for k, v in rows}
        version = int(meta.get("progress_schema_version", "0"))
        if version != SCHEMA_VERSION:
            raise StorageIntegrityError(
                f"The database holds progress schema version {version}; this Dinsii supports "
                f"{SCHEMA_VERSION}. Nothing was changed.")
        order = load_json(meta["top_key_order"])
        if sorted(order) != ["students", "version"]:
            raise StorageIntegrityError("storage_meta.top_key_order is invalid.")
        return order

    @staticmethod
    def _new_data(order: list[str]) -> ProgressData:
        data = ProgressData()
        for key in order:
            data[key] = SCHEMA_VERSION if key == "version" else {}
        return data

    def load(self) -> ProgressData:
        """Every student, in the original order, with validation reports."""
        with self.db.transaction(isolation="REPEATABLE READ", read_only=True) as conn:
            data = self._new_data(self._top_order(conn))
            rows = _rows(conn.run(_CHILD_SELECT + " ORDER BY c.seq"), _CHILD_COLUMNS)
            history: dict[int, list[str]] = {}
            for child_id, raw in conn.run(
                    "SELECT child_id, raw_json FROM attempt_history ORDER BY child_id, position"):
                history.setdefault(child_id, []).append(raw)
        for row in rows:
            stored = _Stored(row, history.get(row["id"], []))
            data["students"][stored.student_id] = stored.value
            data.reports[stored.student_id] = stored.report()
        return data

    def _single(self, order: list[str], stored: _Stored | None, student_id: str) -> ProgressData:
        data = self._new_data(order)
        if stored is not None:
            data["students"][student_id] = stored.value
            data.reports[student_id] = stored.report()
        return data

    def get_student(self, student_id: str) -> dict[str, Any] | None:
        if not text_storable(student_id):
            return None  # such an ID can never have been stored
        with self.db.transaction(isolation="REPEATABLE READ", read_only=True) as conn:
            order = self._top_order(conn)
            stored = self._fetch(conn, student_id, lock=False)
        data = self._single(order, stored, student_id)
        data.require_valid(student_id)
        return data["students"].get(student_id)

    def integrity_report(self) -> dict[str, Any]:
        data = self.load()
        return {"quarantined": data.quarantined,
                "warnings": {sid: list(r.warnings) for sid, r in data.reports.items() if r.warnings}}

    # -- writing ------------------------------------------------------------
    @contextlib.contextmanager
    def student_transaction(self, student_id: str) -> Iterator[ProgressData]:
        if not text_storable(student_id):
            raise StorageIntegrityError(f"Student ID {student_id!r} contains characters the database cannot store.")
        with self.db.transaction() as conn:
            conn.run("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))", k="dinsii.student:" + student_id)
            order = self._top_order(conn)
            stored = self._fetch(conn, student_id, lock=True)
            data = self._single(order, stored, student_id)
            yield data
            self._save(conn, student_id, stored, data)

    def get_or_create_student(self, student_id: str, student_name: str = "",
                              class_level: str = "") -> tuple[dict[str, Any], bool]:
        with self.student_transaction(student_id) as data:
            return register_student(data, student_id, student_name, class_level)

    def _save(self, conn: Any, student_id: str, stored: _Stored | None, data: ProgressData) -> None:
        if set(data) != {"version", "students"} or data["version"] != SCHEMA_VERSION:
            raise StorageIntegrityError("Only student data can be changed in a student transaction.")
        students = data["students"]
        if set(students) - {student_id}:
            raise StorageIntegrityError("A student transaction may change only its own student.")
        if student_id not in students:
            if stored is None:
                return
            raise StorageIntegrityError("Deleting a student is not supported; nothing was changed.")
        new = students[student_id]
        if stored is not None and stored.quarantined:
            if dump_json(new) != stored.row["q_raw"]:
                raise StorageIntegrityError(f"Quarantined profile {student_id!r} is never changed.")
            return
        report = validate_profile(student_id, new)
        if report.errors:
            raise StorageIntegrityError(
                f"Refusing to save an invalid profile for {student_id!r}: " + "; ".join(report.errors))
        try:
            rows = encode_active(student_id, new)
        except CodecError as exc:
            raise StorageIntegrityError(f"Profile {student_id!r} cannot be stored: {exc}") from exc

        if stored is None:
            child_id = insert_active(conn, student_id, rows)
            return
        child_id = stored.child_id
        old = stored.history_raw
        new_raw = [h.raw_json for h in rows.history]
        if new_raw[:len(old)] != old:
            raise StorageIntegrityError(
                f"Attempt history of {student_id!r} is append-only; an earlier entry would change. "
                "Nothing was saved.")
        conn.run("UPDATE children SET student_name = :student_name, class_level = :class_level, "
                 "created_at = :created_at, updated_at = :updated_at, key_order = :key_order, extra = :extra "
                 "WHERE id = :cid", cid=child_id, **rows.child_columns())
        conn.run("UPDATE learning_progress SET stage_index = :stage_index, stage_progress = :stage_progress, "
                 "stage_progress_is_int = :stage_progress_is_int, attempts_in_stage = :attempts_in_stage, "
                 "total_attempts = :total_attempts, completed_stages = :completed_stages WHERE child_id = :cid",
                 cid=child_id, **rows.progress_columns())
        insert_history(conn, child_id, rows, start=len(old))

    # -- other ---------------------------------------------------------------
    def backup(self, tag: str = "auto") -> None:
        # Database backups are the managed service's job (decision D7); a JSON
        # copy can be written with `python -m dinsii.migrate export`.
        return None

    def attempt_journal(self):
        from .journal import PostgresAttemptJournal
        return PostgresAttemptJournal(self.db)

    def close(self) -> None:
        self.db.close()


# -- shared with the importer -----------------------------------------------------
def insert_active(conn: Any, student_id: str, rows: ActiveRows) -> int:
    child_id = conn.run(
        "INSERT INTO children (legacy_student_id, status, student_name, class_level, created_at, updated_at, "
        "key_order, extra) VALUES (:sid, 'active', :student_name, :class_level, :created_at, :updated_at, "
        ":key_order, :extra) RETURNING id", sid=student_id, **rows.child_columns())[0][0]
    conn.run("INSERT INTO learning_progress (child_id, stage_index, stage_progress, stage_progress_is_int, "
             "attempts_in_stage, total_attempts, completed_stages) VALUES (:cid, :stage_index, :stage_progress, "
             ":stage_progress_is_int, :attempts_in_stage, :total_attempts, :completed_stages)",
             cid=child_id, **rows.progress_columns())
    insert_history(conn, child_id, rows, start=0)
    return child_id


def insert_history(conn: Any, child_id: int, rows: ActiveRows, start: int) -> None:
    for position in range(start, len(rows.history)):
        h = rows.history[position]
        conn.run("INSERT INTO attempt_history (child_id, position, raw_json, valid, attempt_id, stage_number, "
                 "score, total_questions, accuracy_percent, mastery_gained, completed_at) VALUES (:cid, :pos, "
                 ":raw, :valid, :aid, :stage_number, :score, :total_questions, :accuracy_percent, "
                 ":mastery_gained, :completed_at)",
                 cid=child_id, pos=position, raw=h.raw_json, valid=h.valid, aid=h.attempt_id,
                 stage_number=h.stage_number, score=h.score, total_questions=h.total_questions,
                 accuracy_percent=h.accuracy_percent, mastery_gained=h.mastery_gained,
                 completed_at=h.completed_at)


# -- bulk path for the importer (multi-row statements; same rows as above) --------
_HISTORY_COLUMNS = ("child_id", "position", "raw_json", "valid", "attempt_id", "stage_number", "score",
                    "total_questions", "accuracy_percent", "mastery_gained", "completed_at")


def _multi_insert(conn: Any, table: str, columns: tuple[str, ...], rows: list[tuple[Any, ...]],
                  returning: str = "", max_params: int = 1_500) -> list[list[Any]]:
    # pg8000 maps named parameters with a list search (quadratic per statement),
    # so batches stay small.
    out: list[list[Any]] = []
    per = max(1, max_params // len(columns))
    for start in range(0, len(rows), per):
        part = rows[start:start + per]
        params: dict[str, Any] = {}
        values = []
        for i, row in enumerate(part):
            names = [f"c{i}_{j}" for j in range(len(columns))]
            params.update(zip(names, row))
            values.append("(" + ", ".join(":" + n for n in names) + ")")
        sql = f"INSERT INTO {table} ({', '.join(columns)}) VALUES {', '.join(values)}"
        result = conn.run(sql + (f" RETURNING {returning}" if returning else ""), **params)
        out.extend(result or [])
    return out


def bulk_import(conn: Any, students: list[tuple[str, str, Any, list[str] | None]]) -> None:
    """Insert students in file order. Each item: (student_id, 'active',
    ActiveRows, None) or (student_id, 'quarantined', value, errors).
    `seq` is assigned explicitly (1..n) so the order is exact."""
    child_rows = []
    for seq, (sid, status, payload, _errors) in enumerate(students, start=1):
        if status == "active":
            c = payload.child_columns()
            child_rows.append((sid, seq, "active", c["student_name"], c["class_level"], c["created_at"],
                               c["updated_at"], c["key_order"], c["extra"]))
        else:
            child_rows.append((sid, seq, "quarantined", None, None, None, None, None, None))
    returned = _multi_insert(conn, "children", ("legacy_student_id", "seq", "status", "student_name", "class_level",
                                                "created_at", "updated_at", "key_order", "extra"),
                             child_rows, returning="legacy_student_id, id")
    ids = {sid: cid for sid, cid in returned}
    if len(ids) != len(students):
        raise StorageIntegrityError("bulk import: student rows were not all inserted")
    conn.run("SELECT setval('student_order_seq', :n, :called)", n=max(len(students), 1), called=bool(students))

    progress, quarantined, history = [], [], []
    for sid, status, payload, errors in students:
        cid = ids[sid]
        if status == "quarantined":
            quarantined.append((cid, dump_json(payload), dump_json(errors)))
            continue
        p = payload.progress_columns()
        progress.append((cid, p["stage_index"], p["stage_progress"], p["stage_progress_is_int"],
                         p["attempts_in_stage"], p["total_attempts"], p["completed_stages"]))
        for pos, h in enumerate(payload.history):
            history.append((cid, pos, h.raw_json, h.valid, h.attempt_id, h.stage_number, h.score,
                            h.total_questions, h.accuracy_percent, h.mastery_gained, h.completed_at))
    _multi_insert(conn, "learning_progress", ("child_id", "stage_index", "stage_progress", "stage_progress_is_int",
                                              "attempts_in_stage", "total_attempts", "completed_stages"), progress)
    _multi_insert(conn, "quarantined_profiles", ("child_id", "raw_json", "errors"), quarantined)
    _multi_insert(conn, "attempt_history", _HISTORY_COLUMNS, history)

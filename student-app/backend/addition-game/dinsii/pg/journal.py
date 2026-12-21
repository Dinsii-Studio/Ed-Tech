"""Attempt journal in PostgreSQL (audit H3 semantics, Phase 3a).

Same interface and rules as dinsii.journal.AttemptJournal:

* update(put, remove) is one transaction: durable when it returns (COMMIT),
  nothing changed when it raises StorageUnavailableError.
* load() returns the valid records; invalid ones are moved to
  attempt_quarantine (kept, never silently dropped) and logged.
* A journal version newer than this Dinsii stops startup.
* Records come back in first-written order, like the JSON journal's dict.
"""

from __future__ import annotations

import logging
from typing import Any, Iterable

from ..journal import JOURNAL_VERSION, validate_record
from ..storage import StorageIntegrityError
from .codec import dump_json, load_json
from .db import Database

log = logging.getLogger("dinsii.pg.journal")


class PostgresAttemptJournal:
    path = None  # no file

    def __init__(self, db: Database) -> None:
        self.db = db

    @staticmethod
    def _check_version(conn: Any) -> None:
        rows = conn.run("SELECT value FROM storage_meta WHERE key = 'journal_version'")
        version = int(rows[0][0]) if rows else 0
        if version < 1 or version > JOURNAL_VERSION:
            raise StorageIntegrityError(
                f"The attempt journal in the database has version {version}; this Dinsii supports "
                f"version {JOURNAL_VERSION}. Nothing has been changed.")

    def load(self) -> dict[str, dict[str, Any]]:
        with self.db.transaction() as conn:
            self._check_version(conn)
            rows = conn.run("SELECT attempt_id, record_json FROM attempts ORDER BY journal_seq FOR UPDATE")
            records: dict[str, dict[str, Any]] = {}
            for attempt_id, raw in rows:
                try:
                    record: Any = load_json(raw)
                    problems = validate_record(attempt_id, record)
                except ValueError:
                    problems = ["record is not valid JSON"]
                if problems:
                    log.error("Attempt journal record %r is invalid: %s", attempt_id, "; ".join(problems))
                    conn.run("INSERT INTO attempt_quarantine (attempt_id, record_json, reason) "
                             "VALUES (:aid, :raw, :reason)", aid=attempt_id, raw=raw, reason="; ".join(problems))
                    conn.run("DELETE FROM attempts WHERE attempt_id = :aid", aid=attempt_id)
                    continue
                records[attempt_id] = record
            return records

    def update(self, put: Iterable[dict[str, Any]] = (), remove: Iterable[str] = ()) -> None:
        put, remove = list(put), list(remove)
        if not put and not remove:
            return
        with self.db.transaction() as conn:
            self._check_version(conn)
            for record in put:
                conn.run("INSERT INTO attempts (attempt_id, student_id, save_status, record_json, updated_at) "
                         "VALUES (:aid, :sid, :status, :raw, now()) ON CONFLICT (attempt_id) DO UPDATE SET "
                         "student_id = EXCLUDED.student_id, save_status = EXCLUDED.save_status, "
                         "record_json = EXCLUDED.record_json, updated_at = now()",
                         aid=record["attempt_id"], sid=record["student_id"], status=record["save_status"],
                         raw=dump_json(record))
            for attempt_id in remove:
                conn.run("DELETE FROM attempts WHERE attempt_id = :aid", aid=attempt_id)

    def read_all(self) -> dict[str, Any]:
        with self.db.transaction(read_only=True) as conn:
            self._check_version(conn)
            rows = conn.run("SELECT attempt_id, record_json FROM attempts ORDER BY journal_seq")
        return {aid: load_json(raw) for aid, raw in rows}

    def quarantine(self, payload: Any, reason: str) -> None:
        with self.db.transaction() as conn:
            conn.run("INSERT INTO attempt_quarantine (attempt_id, record_json, reason) VALUES (NULL, :raw, :reason)",
                     raw=dump_json(payload), reason=reason)

"""Connections, transactions and error mapping for the PostgreSQL backend.

* Explicit SQL through pg8000.native; every change runs in one explicit
  transaction, rolled back on any exception (nothing half-written).
* Driver errors are mapped to the storage errors the app already handles:
  temporary problems (connection lost, lock timeout, a concurrent duplicate
  write, serialization failure) -> StorageUnavailableError (retry is safe);
  a write the database refuses as invalid -> StorageIntegrityError.
* Phase 3a: only a database on this computer (loopback) is accepted.
"""

from __future__ import annotations

import contextlib
import threading
from dataclasses import dataclass
from typing import Any, Iterator
from urllib.parse import quote, unquote, urlsplit

from .. import config
from ..storage import StorageIntegrityError, StorageUnavailableError

LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}
_TEMPORARY_SQLSTATES = {"40001", "40P01", "55P03", "57014", "53300", "23505"}


@dataclass(frozen=True)
class DatabaseParams:
    host: str
    port: int
    user: str
    password: str
    database: str

    def url(self, driver: str = "postgresql") -> str:
        return (f"{driver}://{quote(self.user, safe='')}:{quote(self.password, safe='')}"
                f"@{self.host}:{self.port}/{quote(self.database, safe='')}")

    def redacted(self) -> str:
        return f"postgresql://{self.user}:***@{self.host}:{self.port}/{self.database}"


def parse_url(url: str) -> DatabaseParams:
    parts = urlsplit(url)
    if parts.scheme not in ("postgresql", "postgres", "postgresql+pg8000"):
        raise ValueError("The database URL must start with postgresql://")
    if not parts.hostname or not parts.path.strip("/"):
        raise ValueError("The database URL needs a host and a database name.")
    return DatabaseParams(
        host=parts.hostname, port=parts.port or 5432,
        user=unquote(parts.username or "postgres"), password=unquote(parts.password or ""),
        database=unquote(parts.path.lstrip("/")),
    )


def require_loopback(params: DatabaseParams) -> None:
    """Phase 3a guard: no network database (lifted only with Phase 3b approval)."""
    if params.host not in LOOPBACK_HOSTS:
        raise ValueError(f"Phase 3a only allows a database on this computer (127.0.0.1/localhost); "
                         f"refusing host {params.host!r}.")


def sqlstate(exc: BaseException) -> str:
    info = exc.args[0] if getattr(exc, "args", None) and isinstance(exc.args[0], dict) else {}
    return str(info.get("C", ""))


def map_error(exc: BaseException) -> Exception:
    """A driver/OS error as one of the app's storage errors."""
    import pg8000.exceptions as pgx

    if isinstance(exc, pgx.DatabaseError):
        info = exc.args[0] if exc.args and isinstance(exc.args[0], dict) else {}
        code, message = str(info.get("C", "")), str(info.get("M", exc))
        if code in _TEMPORARY_SQLSTATES or code.startswith(("08", "57P")):
            return StorageUnavailableError(f"The database is busy or a concurrent change won ({code}: {message}). "
                                           "Nothing was saved by this request; retrying is safe.")
        if code.startswith("23") or code.startswith("22") or code == "P0001":
            return StorageIntegrityError(f"The database refused an invalid change ({code}: {message}). "
                                         "Nothing was saved.")
        return StorageUnavailableError(f"Database error ({code}: {message}). Nothing was saved.")
    return StorageUnavailableError(f"The database cannot be reached: {exc}")


def _driver_errors() -> tuple[type[BaseException], ...]:
    import pg8000.exceptions as pgx
    return (pgx.Error, pgx.InterfaceError, OSError, EOFError)


class _Slot:
    def __init__(self, conn: Any) -> None:
        self.conn = conn
        self.broken = False


class Database:
    """A small thread-safe connection pool (one transaction per connection)."""

    def __init__(self, params: DatabaseParams, max_connections: int = 8,
                 acquire_timeout: float | None = None, statement_timeout_ms: int = 30_000) -> None:
        self.params = params
        self._idle: list[Any] = []
        self._lock = threading.Lock()
        self._slots = threading.BoundedSemaphore(max_connections)
        self._acquire_timeout = acquire_timeout if acquire_timeout is not None else config.LOCK_TIMEOUT_SECONDS
        self._statement_timeout_ms = statement_timeout_ms
        self._closed = False

    @classmethod
    def from_url(cls, url: str, **kwargs: Any) -> "Database":
        params = parse_url(url)
        require_loopback(params)
        return cls(params, **kwargs)

    def _connect(self) -> Any:
        import pg8000.native
        p = self.params
        try:
            conn = pg8000.native.Connection(p.user, password=p.password, host=p.host, port=p.port,
                                            database=p.database, timeout=60, application_name="dinsii")
            # Exact floats on output (shortest round-trip form), UTC, and
            # bounded waits so a stuck lock becomes "busy", never a hang.
            conn.run("SET extra_float_digits = 3")
            conn.run("SET TIME ZONE 'UTC'")
            conn.run(f"SET lock_timeout = {int(config.LOCK_TIMEOUT_SECONDS * 1000)}")
            conn.run(f"SET statement_timeout = {int(self._statement_timeout_ms)}")
            return conn
        except _driver_errors() as exc:
            raise map_error(exc) from exc

    @contextlib.contextmanager
    def _checkout(self) -> Iterator[_Slot]:
        if self._closed:
            raise StorageUnavailableError("The database connection pool is closed.")
        if not self._slots.acquire(timeout=self._acquire_timeout):
            raise StorageUnavailableError("All database connections are busy; try again.")
        slot = None
        try:
            with self._lock:
                conn = self._idle.pop() if self._idle else None
            slot = _Slot(conn if conn is not None else self._connect())
            yield slot
        finally:
            if slot is not None:
                if slot.broken or self._closed:
                    with contextlib.suppress(Exception):
                        slot.conn.close()
                else:
                    with self._lock:
                        self._idle.append(slot.conn)
            self._slots.release()

    @contextlib.contextmanager
    def transaction(self, isolation: str = "READ COMMITTED", read_only: bool = False) -> Iterator[Any]:
        """BEGIN ... COMMIT. Any exception rolls back and is re-raised (driver
        errors as storage errors). A failed COMMIT has an unknown outcome and
        is reported as StorageUnavailableError: callers retry, and the
        attempt_id duplicate guard keeps that retry exactly-once."""
        errors = _driver_errors()
        with self._checkout() as slot:
            conn = slot.conn
            try:
                conn.run(f"START TRANSACTION ISOLATION LEVEL {isolation}" + (" READ ONLY" if read_only else ""))
            except errors as exc:
                slot.broken = True
                raise map_error(exc) from exc
            try:
                yield conn
            except BaseException as exc:
                try:
                    conn.run("ROLLBACK")
                except Exception:
                    slot.broken = True
                if isinstance(exc, errors):
                    raise map_error(exc) from exc
                raise
            try:
                conn.run("COMMIT")
            except errors as exc:
                slot.broken = True
                raise map_error(exc) from exc

    def close(self) -> None:
        self._closed = True
        with self._lock:
            idle, self._idle = self._idle, []
        for conn in idle:
            with contextlib.suppress(Exception):
                conn.close()

"""H2 regression tests: temporary file contention is retried and is never
reported as corruption. The `windows_only` tests use real OS-level locking
(sharing violations) in separate processes, which is what OneDrive, antivirus
and a second Dinsii process do in practice."""

from __future__ import annotations

import os
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

from dinsii import config
from dinsii.storage import (ProgressStore, StorageCorruptError, StorageError,
                            StorageUnavailableError)

ROOT = Path(__file__).resolve().parent.parent
windows_only = pytest.mark.skipif(os.name != "nt", reason="Windows file-sharing semantics")


def _hold(path: Path, mode: str, seconds: float) -> subprocess.Popen:
    """Start a process that holds `path` ('range' = byte-range lock like
    antivirus; 'open' = open handle without FILE_SHARE_DELETE like OneDrive),
    and wait until it is actually holding it."""
    code = (
        "import sys, time, msvcrt\n"
        f"f = open({str(path)!r}, 'r+b')\n"
        f"size = max(1, len(f.read())); f.seek(0)\n"
        f"if {mode!r} == 'range': msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, size)\n"
        "print('held', flush=True)\n"
        f"time.sleep({seconds})\n"
        f"if {mode!r} == 'range': f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, size)\n"
        "f.close()\n"
    )
    proc = subprocess.Popen([sys.executable, "-c", code], stdout=subprocess.PIPE, text=True)
    assert proc.stdout.readline().strip() == "held"
    return proc


# ---------------------------------------------------------------- unit level

def test_error_types_keep_backward_compatibility():
    assert issubclass(StorageCorruptError, StorageError)
    assert issubclass(StorageUnavailableError, StorageError)


def test_persistent_read_failure_is_unavailable_not_corrupt(progress_path, monkeypatch):
    monkeypatch.setattr(config, "READ_RETRY_SECONDS", 0.3)
    original = progress_path.read_bytes()
    real = Path.read_bytes
    monkeypatch.setattr(Path, "read_bytes", lambda self: (_ for _ in ()).throw(PermissionError(13, "in use"))
                        if self == progress_path else real(self))
    with pytest.raises(StorageUnavailableError):
        ProgressStore(progress_path).load()
    monkeypatch.undo()
    assert progress_path.read_bytes() == original


def test_invalid_content_twice_is_confirmed_corruption(progress_path):
    progress_path.write_text("{ not json", encoding="utf-8")
    with pytest.raises(StorageCorruptError):
        ProgressStore(progress_path).load()


def test_half_rewritten_file_is_reread_not_declared_corrupt(progress_path, monkeypatch):
    good = progress_path.read_bytes()
    calls = {"n": 0}
    real = Path.read_bytes

    def flaky(self):
        if self == progress_path:
            calls["n"] += 1
            if calls["n"] == 1:
                return good[: len(good) // 2]  # caught mid-rewrite by an external tool
        return real(self)

    monkeypatch.setattr(Path, "read_bytes", flaky)
    assert ProgressStore(progress_path).get_student("83")["stage_progress"] == 25.0


def test_briefly_missing_file_is_not_treated_as_empty_database(progress_path, monkeypatch):
    calls = {"n": 0}
    real = Path.read_bytes

    def vanish_once(self):
        if self == progress_path:
            calls["n"] += 1
            if calls["n"] == 1:
                raise FileNotFoundError(2, "gone for a moment")
        return real(self)

    monkeypatch.setattr(Path, "read_bytes", vanish_once)
    with ProgressStore(progress_path).transaction() as data:
        assert {"7316", "83"} <= set(data["students"])  # never an empty DB to save over


def test_failed_write_leaves_original_intact_and_no_temp_file(progress_path, monkeypatch):
    monkeypatch.setattr(config, "WRITE_RETRY_SECONDS", 0.3)
    original = progress_path.read_bytes()
    monkeypatch.setattr(os, "replace", lambda *a: (_ for _ in ()).throw(PermissionError(13, "locked")))
    with pytest.raises(StorageUnavailableError):
        with ProgressStore(progress_path).transaction() as data:
            data["students"]["83"]["stage_progress"] = 99.0
    monkeypatch.undo()
    assert progress_path.read_bytes() == original
    assert not progress_path.with_suffix(".tmp").exists()


# ------------------------------------------------- real Windows file locking

@windows_only
def test_read_waits_out_an_antivirus_style_byte_range_lock(progress_path):
    holder = _hold(progress_path, "range", 0.8)
    started = time.monotonic()
    assert ProgressStore(progress_path).get_student("83")["stage_progress"] == 25.0
    assert time.monotonic() - started >= 0.3  # it really had to wait
    holder.wait(timeout=10)


@windows_only
def test_long_byte_range_lock_is_unavailable_not_corrupt(progress_path, monkeypatch):
    monkeypatch.setattr(config, "READ_RETRY_SECONDS", 0.5)
    holder = _hold(progress_path, "range", 2.0)
    with pytest.raises(StorageUnavailableError):
        ProgressStore(progress_path).load()
    holder.wait(timeout=10)
    assert ProgressStore(progress_path).get_student("83")["stage_progress"] == 25.0


@windows_only
def test_write_waits_out_a_onedrive_style_open_handle(progress_path):
    holder = _hold(progress_path, "open", 0.8)
    with ProgressStore(progress_path).transaction() as data:
        data["students"]["83"]["class_level"] = "6"
    holder.wait(timeout=10)
    assert ProgressStore(progress_path).get_student("83")["class_level"] == "6"


@windows_only
def test_write_blocked_too_long_fails_safely(progress_path, monkeypatch):
    monkeypatch.setattr(config, "WRITE_RETRY_SECONDS", 0.5)
    original = progress_path.read_bytes()
    holder = _hold(progress_path, "open", 2.5)
    with pytest.raises(StorageUnavailableError):
        with ProgressStore(progress_path).transaction() as data:
            data["students"]["83"]["stage_progress"] = 99.0
    holder.wait(timeout=10)
    assert progress_path.read_bytes() == original


def test_readers_never_fail_while_other_processes_write(progress_path):
    """Regression for the audit probe (293 failures / 119k reads before H2)."""
    code = (f"import sys; sys.path.insert(0, {str(ROOT)!r})\n"
            "from dinsii.storage import ProgressStore\n"
            f"s = ProgressStore({str(progress_path)!r})\n"
            "for _ in range(150):\n"
            "    with s.transaction() as d: d['students']['7316']['total_attempts'] += 1\n")
    writers = [subprocess.Popen([sys.executable, "-c", code]) for _ in range(2)]
    store, reads, errors = ProgressStore(progress_path), 0, []

    def reader():
        nonlocal reads
        while any(w.poll() is None for w in writers):
            try:
                store.load()
                reads += 1
            except Exception as exc:  # noqa: BLE001 - we want to count everything
                errors.append(repr(exc))

    threads = [threading.Thread(target=reader) for _ in range(2)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert all(w.wait() == 0 for w in writers)
    assert errors == [] and reads > 50
    assert store.get_student("7316")["total_attempts"] == 307  # 7 + 2 x 150


# ------------------------------------------------------------- API mapping

def test_api_reports_busy_and_corrupt_differently(progress_path, monkeypatch):
    from fastapi.testclient import TestClient
    from dinsii.api import create_app
    client = TestClient(create_app(progress_path, backup_on_start=False))
    monkeypatch.setattr(config, "READ_RETRY_SECONDS", 0.2)
    real = Path.read_bytes
    monkeypatch.setattr(Path, "read_bytes", lambda self: (_ for _ in ()).throw(PermissionError(13, "in use"))
                        if self == progress_path else real(self))
    busy = client.get("/api/students/83")
    assert busy.status_code == 503 and busy.json()["code"] == "storage_busy" and busy.headers["Retry-After"]
    monkeypatch.undo()
    progress_path.write_text("garbage", encoding="utf-8")
    corrupt = client.get("/api/students/83")
    assert corrupt.status_code == 503 and corrupt.json()["code"] == "storage_corrupt"
    assert progress_path.read_text() == "garbage"  # never "repaired" by overwriting

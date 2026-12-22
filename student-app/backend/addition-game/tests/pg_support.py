"""Throwaway PostgreSQL for tests (Phase 3a).

* Only the local `postgres:16` image (`--pull=never`: nothing is downloaded).
* Published on 127.0.0.1 only, random port, random password; removed after
  the test session (`--rm` + `docker stop`).
* A template database is migrated once (alembic upgrade head); every test
  gets its own copy (CREATE DATABASE ... TEMPLATE), so tests never share state.
* No Docker -> the PostgreSQL tests are SKIPPED (reported as skipped, never
  as passed). Set DINSII_PG_TESTS=0 to skip them deliberately.

Only synthetic data is ever written to these databases.
"""

from __future__ import annotations

import atexit
import os
import secrets
import shutil
import subprocess
import time
from dataclasses import dataclass

import pytest

IMAGE = "postgres:16"


@dataclass
class PgServer:
    container: str
    host: str
    port: int
    password: str

    def url(self, database: str) -> str:
        return f"postgresql://postgres:{self.password}@{self.host}:{self.port}/{database}"

    def admin(self):
        import pg8000.native
        return pg8000.native.Connection("postgres", password=self.password, host=self.host,
                                        port=self.port, database="postgres")

    def create_database(self, template: str = "template0") -> str:
        name = "t_" + secrets.token_hex(6)
        conn = self.admin()
        try:
            conn.run(f'CREATE DATABASE "{name}" TEMPLATE "{template}"')
        finally:
            conn.close()
        return self.url(name)


def _docker(*args: str, timeout: float = 120) -> subprocess.CompletedProcess:
    return subprocess.run(["docker", *args], capture_output=True, text=True, timeout=timeout)


def _start() -> PgServer:
    if os.environ.get("DINSII_PG_TESTS", "1") == "0":
        pytest.skip("PostgreSQL tests disabled (DINSII_PG_TESTS=0)")
    if shutil.which("docker") is None:
        pytest.skip("PostgreSQL tests skipped: docker is not installed")
    try:
        if _docker("image", "inspect", IMAGE, timeout=30).returncode != 0:
            pytest.skip(f"PostgreSQL tests skipped: local image {IMAGE} not present (it is never pulled)")
    except (OSError, subprocess.TimeoutExpired) as exc:
        pytest.skip(f"PostgreSQL tests skipped: docker not usable ({exc})")
    password = secrets.token_hex(16)
    name = "dinsii-test-" + secrets.token_hex(4)
    run = _docker("run", "-d", "--rm", "--pull=never", "--name", name,
                  "-e", f"POSTGRES_PASSWORD={password}", "-p", "127.0.0.1::5432", IMAGE)
    if run.returncode != 0:
        pytest.skip(f"PostgreSQL tests skipped: could not start {IMAGE}: {run.stderr.strip()[:200]}")
    atexit.register(lambda: _docker("stop", name, timeout=60))
    mapping = _docker("port", name, "5432").stdout.strip().splitlines()[0]
    host, port = mapping.rsplit(":", 1)
    assert host == "127.0.0.1", f"database must only listen on loopback, got {mapping!r}"
    server = PgServer(name, host, int(port), password)
    deadline = time.monotonic() + 90
    while True:  # the image restarts once during first-time init
        try:
            conn = server.admin()
            conn.run("SELECT 1")
            conn.close()
            time.sleep(0.5)
            conn = server.admin()
            conn.run("SELECT 1")
            conn.close()
            break
        except Exception:
            if time.monotonic() > deadline:
                _docker("stop", name)
                pytest.fail("PostgreSQL test container did not become ready")
            time.sleep(0.5)
    return server


@pytest.fixture(scope="session")
def pg_server():
    server = _start()
    from dinsii.pg import schema

    conn = server.admin()
    conn.run('CREATE DATABASE "dinsii_template" TEMPLATE "template0"')
    conn.close()
    schema.upgrade(server.url("dinsii_template"))
    yield server
    _docker("stop", server.container, timeout=60)


@pytest.fixture
def pg_url(pg_server) -> str:
    """A fresh database at schema head."""
    return pg_server.create_database("dinsii_template")


@pytest.fixture
def pg_empty_url(pg_server) -> str:
    """A fresh database with no schema at all."""
    return pg_server.create_database("template0")


@pytest.fixture
def pg_repo(pg_url):
    from dinsii.pg.repository import PostgresRepository
    repo = PostgresRepository.connect(pg_url)
    yield repo
    repo.close()


# ------------------------------------------------- both backends, same data
def make_backend(kind: str, request, tmp_path, data: dict):
    """A repository of `kind` ('json' or 'postgres') holding `data` (synthetic).
    PostgreSQL is filled through the importer, so it starts byte-equivalent."""
    import json
    from dinsii.repository import JsonRepository
    from dinsii.storage import ProgressStore

    seed = tmp_path / f"seed-{kind}.json"
    seed.write_text(json.dumps(data, indent=2), encoding="utf-8")
    if kind == "json":
        folder = tmp_path / "json-db"
        folder.mkdir(exist_ok=True)
        path = folder / "progress.json"
        path.write_bytes(seed.read_bytes())
        return JsonRepository(ProgressStore(path))
    from dinsii.migrate import import_json
    from dinsii.pg.repository import PostgresRepository
    server = request.getfixturevalue("pg_server")
    url = server.create_database("dinsii_template")
    import_json(seed, url)
    repo = PostgresRepository.connect(url)
    request.addfinalizer(repo.close)
    repo.url = url  # for tests that open a second connection
    return repo

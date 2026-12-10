"""/readyz: TLS reporting, required-TLS enforcement and safe error handling."""

from __future__ import annotations

import logging
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.db.session import Readiness, _transport_tls
from app.main import create_app
from tests.unit.conftest import POOLER, PW, REF

SENSITIVE = f"connection to dinsii_api.{REF}:{PW}@{POOLER} failed"


class FakeDatabase:
    def __init__(self, outcome: Readiness | BaseException) -> None:
        self.outcome = outcome

    async def check_ready(self) -> Readiness:
        if isinstance(self.outcome, BaseException):
            raise self.outcome
        return self.outcome

    async def dispose(self) -> None:
        return None


def _client(outcome: Readiness | BaseException) -> Iterator[TestClient]:
    settings = Settings(_env_file=None, environment="test")
    app = create_app(settings, database=FakeDatabase(outcome))  # type: ignore[arg-type]
    with TestClient(app) as client:
        yield client


def _get(outcome: Readiness | BaseException) -> Any:
    for client in _client(outcome):
        return client.get("/api/v1/readyz")
    raise AssertionError("unreachable")


def _ready(**changes: bool) -> Readiness:
    values = {"role_safe": True, "tls": True, "tls_verified": True, "tls_required": True}
    values.update(changes)
    return Readiness(**values)


def test_ready_with_verified_tls() -> None:
    response = _get(_ready())
    assert response.status_code == 200
    assert response.json() == {"status": "ready", "tls": True}


def test_local_database_without_tls_is_ready_and_says_so() -> None:
    response = _get(_ready(tls=False, tls_verified=False, tls_required=False))
    assert response.status_code == 200
    assert response.json() == {"status": "ready", "tls": False}


@pytest.mark.parametrize(
    "readiness",
    [
        _ready(tls=False, tls_verified=False),  # plaintext where TLS is required
        _ready(tls=True, tls_verified=False),  # encrypted but unverified
    ],
)
def test_required_tls_that_is_not_verified_is_not_ready(readiness: Readiness) -> None:
    response = _get(readiness)
    assert response.status_code == 503
    assert response.json() == {"status": "tls_required", "tls": readiness.tls}


def test_privileged_role_is_not_ready() -> None:
    response = _get(_ready(role_safe=False))
    assert response.status_code == 503
    assert response.json() == {"status": "unsafe_role", "tls": True}


def test_failure_exposes_no_details_in_body_or_logs(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.DEBUG):
        response = _get(OSError(SENSITIVE))
    assert response.status_code == 503
    assert response.json() == {"status": "unavailable"}
    logged = " ".join(
        record.getMessage() + str(record.exc_info or "") + str(record.exc_text or "")
        for record in caplog.records
    )
    for fragment in (PW, REF, POOLER, "dinsii_api."):
        assert fragment not in response.text
        assert fragment not in logged
    assert "OSError" in logged


class _SSLObject:
    def __init__(self, cert: dict[str, Any]) -> None:
        self._cert = cert

    def getpeercert(self) -> dict[str, Any]:
        return self._cert


class _Transport:
    def __init__(self, ssl_object: object) -> None:
        self._ssl_object = ssl_object

    def get_extra_info(self, name: str) -> object:
        return self._ssl_object if name == "ssl_object" else None


class _Driver:
    def __init__(self, transport: object) -> None:
        self._transport = transport


@pytest.mark.parametrize(
    ("driver", "expected"),
    [
        (_Driver(_Transport(_SSLObject({"subject": ()}))), (True, True)),
        (_Driver(_Transport(_SSLObject({}))), (True, False)),  # CERT_NONE: not verified
        (_Driver(_Transport(None)), (False, False)),
        (_Driver(None), (False, False)),
        (object(), (False, False)),
    ],
)
def test_transport_tls_detection(driver: object, expected: tuple[bool, bool]) -> None:
    assert _transport_tls(driver) == expected

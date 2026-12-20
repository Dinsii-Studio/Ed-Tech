"""B04: request-body size limit and development-only API documentation.

The limit is set to a small value so the boundaries are exact. Two layers are
exercised: the real application through TestClient, and the ASGI interface
directly, where a body arrives as several ``http.request`` messages without
Content-Length (TestClient delivers a body as one message).
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi import Body, FastAPI, Request
from fastapi.testclient import TestClient
from pydantic import ValidationError
from starlette.exceptions import HTTPException
from starlette.types import Message, Receive, Scope, Send

from app.core.config import Settings
from app.core.errors import HTTP_ERROR_CODES, HTTP_ERROR_MESSAGES
from app.core.request_limits import RequestBodyLimitMiddleware
from app.main import create_app

LIMIT = 64
ORIGIN = "http://localhost:3000"


def _settings(environment: str = "test", **overrides: Any) -> Settings:
    values: dict[str, Any] = {"cors_origins": [ORIGIN], "request_max_bytes": LIMIT}
    values.update(overrides)
    return Settings(_env_file=None, environment=environment, **values)


def _app(settings: Settings | None = None) -> FastAPI:
    """The real application plus three test-only endpoints."""
    application = create_app(settings or _settings())
    calls: list[str] = []
    application.state.calls = calls

    async def raw(request: Request) -> dict[str, Any]:
        body = await request.body()
        calls.append("raw")
        return {
            "bytes": len(body),
            "content_length": request.headers.get("content-length"),
            "transfer_encoding": request.headers.get("transfer-encoding"),
        }

    async def parsed(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
        calls.append("parsed")
        return {"keys": sorted(payload)}

    async def ignores_body() -> dict[str, bool]:
        calls.append("ignores_body")  # a side effect; never reads the body
        return {"ok": True}

    application.add_api_route("/echo/raw", raw, methods=["POST"])
    application.add_api_route("/echo/json", parsed, methods=["POST"])
    application.add_api_route("/echo/ignore", ignores_body, methods=["POST"])
    return application


@pytest.fixture
def application() -> FastAPI:
    return _app()


@pytest.fixture
def client(application: FastAPI) -> Iterator[TestClient]:
    with TestClient(application) as test_client:
        yield test_client


def _assert_envelope(response_json: Any, code: str) -> None:
    assert set(response_json) == {"error"}
    assert response_json["error"]["code"] == code
    assert isinstance(response_json["error"]["message"], str)
    assert response_json["error"]["details"] is None


def _chunks(total: int, size: int = 16) -> Iterator[bytes]:
    while total > 0:
        yield b"x" * min(size, total)
        total -= size


# --- Body size through the real application ------------------------------------


def test_a_body_below_the_limit_is_accepted(client: TestClient) -> None:
    response = client.post("/echo/raw", content=b"x" * (LIMIT - 1))
    assert response.status_code == 200
    assert response.json()["bytes"] == LIMIT - 1


def test_a_body_exactly_at_the_limit_is_accepted(client: TestClient) -> None:
    response = client.post("/echo/raw", content=b"x" * LIMIT)
    assert response.status_code == 200
    assert response.json()["bytes"] == LIMIT


def test_a_content_length_over_the_limit_is_refused_with_the_error_envelope(
    client: TestClient,
) -> None:
    response = client.post("/echo/raw", content=b"x" * (LIMIT + 1))
    assert response.status_code == 413
    assert response.headers["content-type"] == "application/json"
    _assert_envelope(response.json(), "content_too_large")
    assert response.json()["error"]["message"] == "The request body is too large."


def test_a_content_length_over_the_limit_is_refused_before_the_endpoint_runs(
    application: FastAPI, client: TestClient
) -> None:
    response = client.post("/echo/ignore", content=b"x" * (LIMIT + 1))
    assert response.status_code == 413
    assert application.state.calls == []  # no side effect happened


def test_a_body_without_content_length_within_the_limit_is_accepted(client: TestClient) -> None:
    response = client.post("/echo/raw", content=_chunks(LIMIT))
    assert response.status_code == 200
    assert response.json() == {
        "bytes": LIMIT,
        "content_length": None,
        "transfer_encoding": "chunked",
    }


def test_a_chunked_body_over_the_limit_is_refused(client: TestClient) -> None:
    response = client.post("/echo/raw", content=_chunks(LIMIT + 1))
    assert "content-length" not in response.request.headers
    assert response.status_code == 413
    _assert_envelope(response.json(), "content_too_large")


def test_a_parsed_json_body_over_the_limit_is_refused(client: TestClient) -> None:
    body = json.dumps({"k": "v" * LIMIT}).encode()
    response = client.post(
        "/echo/json", content=iter([body]), headers={"content-type": "application/json"}
    )
    assert "content-length" not in response.request.headers
    assert response.status_code == 413
    _assert_envelope(response.json(), "content_too_large")


def test_validation_and_routing_errors_keep_their_handlers(client: TestClient) -> None:
    invalid = client.post(
        "/echo/json", content=b"{not json", headers={"content-type": "application/json"}
    )
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "validation_error"
    valid = client.post("/echo/json", json={"a": 1})
    assert valid.status_code == 200 and valid.json() == {"keys": ["a"]}
    missing = client.post("/api/v1/does-not-exist", content=b"x" * (LIMIT + 1))
    assert missing.status_code == 413  # the size is checked before routing
    assert client.get("/api/v1/does-not-exist").status_code == 404
    assert client.post("/api/v1/health").status_code == 405


def test_health_is_unaffected(client: TestClient) -> None:
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_the_413_keeps_cors_headers(client: TestClient) -> None:
    response = client.post("/echo/raw", content=b"x" * (LIMIT + 1), headers={"Origin": ORIGIN})
    assert response.status_code == 413
    assert response.headers["access-control-allow-origin"] == ORIGIN


def test_the_413_handles_x_request_id_like_every_other_error(client: TestClient) -> None:
    # The API does not echo X-Request-ID on any response yet (B04 request-ID
    # work is separate); the 413 must not differ from the other errors.
    headers = {"X-Request-ID": "req-123"}
    too_large = client.post("/echo/raw", content=b"x" * (LIMIT + 1), headers=headers)
    not_found = client.get("/api/v1/does-not-exist", headers=headers)
    assert too_large.status_code == 413 and not_found.status_code == 404
    assert ("x-request-id" in too_large.headers) == ("x-request-id" in not_found.headers)


# --- Body size at the ASGI interface ----------------------------------------------


def _scope(path: str, headers: list[tuple[bytes, bytes]]) -> Scope:
    return {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "root_path": "",
        "query_string": b"",
        "headers": [(b"host", b"testserver"), *headers],
        "client": ("127.0.0.1", 50000),
        "server": ("testserver", 80),
    }


async def _call(
    app: Any, path: str, chunks: list[bytes], headers: list[tuple[bytes, bytes]] | None = None
) -> tuple[int, Any, int]:
    """Send ``chunks`` as separate http.request messages; return status, JSON, chunks read."""
    pending = list(chunks)
    read = 0

    async def receive() -> Message:
        nonlocal read
        if pending:
            read += 1
            body = pending.pop(0)
            return {"type": "http.request", "body": body, "more_body": bool(pending)}
        return {"type": "http.disconnect"}

    sent: list[Message] = []

    async def send(message: Message) -> None:
        sent.append(message)

    await app(_scope(path, headers or []), receive, send)
    start = next(message for message in sent if message["type"] == "http.response.start")
    body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    return start["status"], json.loads(body), read


async def test_streamed_chunks_within_the_limit_are_accepted() -> None:
    status, payload, read = await _call(_app(), "/echo/raw", [b"x" * 16] * 4)
    assert status == 200
    assert payload == {"bytes": 64, "content_length": None, "transfer_encoding": None}
    assert read == 4


async def test_streamed_chunks_over_the_limit_stop_being_read() -> None:
    status, payload, read = await _call(_app(), "/echo/raw", [b"x" * 16] * 10)
    assert status == 413
    _assert_envelope(payload, "content_too_large")
    # 5 × 16 = 80 > 64: the fifth message triggers the 413; the other five are
    # never read, so no more than one message beyond the limit is ever held.
    assert read == 5


async def test_a_content_length_over_the_limit_is_refused_without_reading() -> None:
    application = _app()
    status, payload, read = await _call(
        application, "/echo/raw", [b"x" * 16] * 10, [(b"content-length", b"160")]
    )
    assert (status, read) == (413, 0)
    _assert_envelope(payload, "content_too_large")
    assert application.state.calls == []


@pytest.mark.parametrize(
    "values",
    [
        [b"abc"],
        [b"-1"],
        [b"+5"],
        [b"5, 5"],
        [b"1_0"],
        [b""],
        [b"5", b"6"],
    ],
)
async def test_a_malformed_content_length_is_refused_before_the_endpoint_runs(
    values: list[bytes],
) -> None:
    application = _app()
    headers = [(b"content-length", value) for value in values]
    status, payload, read = await _call(application, "/echo/ignore", [b"x" * 5], headers)
    assert (status, read) == (400, 0)
    _assert_envelope(payload, "bad_request")
    assert payload["error"]["message"] == "The Content-Length header is invalid."
    assert application.state.calls == []


async def test_repeated_identical_content_lengths_are_accepted() -> None:
    headers = [(b"content-length", b"5"), (b"content-length", b"5")]
    status, payload, _ = await _call(_app(), "/echo/raw", [b"x" * 5], headers)
    assert status == 200 and payload["bytes"] == 5


async def test_a_client_disconnect_passes_through_the_limit_unchanged() -> None:
    received: list[Message] = []

    async def inner(scope: Scope, receive: Receive, send: Send) -> None:
        received.append(await receive())
        received.append(await receive())
        await send({"type": "http.response.start", "status": 204, "headers": []})
        await send({"type": "http.response.body", "body": b""})

    middleware = RequestBodyLimitMiddleware(inner, max_body_bytes=LIMIT)
    messages: list[Message] = [
        {"type": "http.request", "body": b"x" * 10, "more_body": True},
        {"type": "http.disconnect"},
    ]

    async def receive() -> Message:
        return messages.pop(0)

    sent: list[Message] = []

    async def send(message: Message) -> None:
        sent.append(message)

    await middleware(_scope("/", []), receive, send)
    assert received == [
        {"type": "http.request", "body": b"x" * 10, "more_body": True},
        {"type": "http.disconnect"},
    ]
    assert sent[0]["status"] == 204


async def test_a_413_after_the_response_started_is_not_hidden() -> None:
    async def inner(scope: Scope, receive: Receive, send: Send) -> None:
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await receive()  # crosses the limit after the response started

    middleware = RequestBodyLimitMiddleware(inner, max_body_bytes=LIMIT)

    async def receive() -> Message:
        return {"type": "http.request", "body": b"x" * (LIMIT + 1)}

    async def send(_: Message) -> None:
        return None

    with pytest.raises(Exception) as raised:
        await middleware(_scope("/", []), receive, send)
    assert getattr(raised.value, "status_code", None) == 413


async def test_non_http_scopes_pass_through() -> None:
    seen: list[str] = []

    async def inner(scope: Scope, receive: Receive, send: Send) -> None:
        seen.append(scope["type"])

    async def receive() -> Message:
        return {"type": "lifespan.startup"}

    async def send(_: Message) -> None:
        return None

    await RequestBodyLimitMiddleware(inner, max_body_bytes=1)({"type": "lifespan"}, receive, send)
    assert seen == ["lifespan"]


# --- The 413 in the shared error mapping ----------------------------------------------


def test_413_is_in_the_shared_error_mapping() -> None:
    assert HTTP_ERROR_CODES[413] == "content_too_large"
    assert HTTP_ERROR_MESSAGES[413] == "The request body is too large."


def test_an_http_exception_413_from_an_endpoint_uses_the_mapping() -> None:
    # The StarletteHTTPException handler path, independent of the middleware.
    # Starlette's default detail is Python's status phrase, which differs by
    # version ("Request Entity Too Large" < 3.13, "Content Too Large" >= 3.13),
    # so the message is checked through the mapping's fallback (empty detail).
    application = create_app(_settings(request_max_bytes=10_000_000))

    async def empty_detail() -> None:
        raise HTTPException(status_code=413, detail="")

    async def default_detail() -> None:
        raise HTTPException(status_code=413)

    application.add_api_route("/raise/empty", empty_detail, methods=["GET"])
    application.add_api_route("/raise/default", default_detail, methods=["GET"])
    with TestClient(application) as client:
        empty = client.get("/raise/empty")
        default = client.get("/raise/default")
    assert empty.status_code == 413
    _assert_envelope(empty.json(), "content_too_large")
    assert empty.json()["error"]["message"] == "The request body is too large."
    assert default.status_code == 413
    _assert_envelope(default.json(), "content_too_large")


def test_the_middleware_and_the_handler_give_the_same_413(client: TestClient) -> None:
    before_app = client.post("/echo/raw", content=b"x" * (LIMIT + 1))  # Content-Length path
    while_read = client.post("/echo/raw", content=_chunks(LIMIT + 1))  # handler path
    assert before_app.status_code == while_read.status_code == 413
    assert before_app.json() == while_read.json()


# --- Configuration ------------------------------------------------------------------


def test_the_default_limit_is_ten_million_bytes() -> None:
    assert Settings(_env_file=None).request_max_bytes == 10_000_000


def test_the_limit_comes_from_the_settings_environment_variable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("DINSII_REQUEST_MAX_BYTES", "2048")
    assert Settings(_env_file=None).request_max_bytes == 2048


@pytest.mark.parametrize("value", [0, -1, 100_000_001])
def test_an_out_of_range_limit_is_refused(value: int) -> None:
    with pytest.raises(ValidationError):
        Settings(_env_file=None, request_max_bytes=value)


@pytest.mark.parametrize("value", [0, -5, True])
def test_the_middleware_refuses_a_non_positive_limit(value: int) -> None:
    async def inner(scope: Scope, receive: Receive, send: Send) -> None:
        return None

    with pytest.raises(ValueError):
        RequestBodyLimitMiddleware(inner, max_body_bytes=value)


# --- API documentation --------------------------------------------------------------

DOC_PATHS = ("/docs", "/redoc", "/openapi.json")


def _registered_paths(application: FastAPI) -> set[str | None]:
    return {getattr(route, "path", None) for route in application.routes}


def test_development_serves_the_api_documentation() -> None:
    application = create_app(_settings("development"))
    assert {*DOC_PATHS, "/docs/oauth2-redirect"} <= _registered_paths(application)
    with TestClient(application) as client:
        for path in DOC_PATHS:
            assert client.get(path).status_code == 200, path
        assert "/api/v1/health" in client.get("/openapi.json").json()["paths"]
        assert client.get("/docs/oauth2-redirect").status_code == 200
        assert client.get("/api/v1/health").status_code == 200


@pytest.mark.parametrize("environment", ["test", "staging", "production"])
def test_other_environments_do_not_serve_the_api_documentation(environment: str) -> None:
    application = create_app(_settings(environment))
    registered = _registered_paths(application)
    with TestClient(application) as client:
        for path in (*DOC_PATHS, "/docs/oauth2-redirect"):
            assert path not in registered
            response = client.get(path)
            assert response.status_code == 404, (environment, path)
            _assert_envelope(response.json(), "not_found")
        assert client.get("/api/v1/health").status_code == 200
    # The schema is still built for tooling; only its routes are absent.
    assert "/api/v1/health" in application.openapi()["paths"]


# --- Fail closed when DINSII_ENVIRONMENT is not set ---------------------------------


def test_an_unset_environment_does_not_serve_the_api_documentation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The field still defaults to development (local work keeps its behaviour),
    # but a deployment that forgets the variable must not publish its docs.
    monkeypatch.delenv("DINSII_ENVIRONMENT", raising=False)
    settings = Settings(_env_file=None, cors_origins=[ORIGIN])
    assert settings.environment == "development"
    assert settings.api_docs_enabled is False
    application = create_app(settings)
    assert not {*DOC_PATHS, "/docs/oauth2-redirect"} & _registered_paths(application)
    with TestClient(application) as client:
        for path in DOC_PATHS:
            assert client.get(path).status_code == 404, path
        assert client.get("/api/v1/health").status_code == 200


def test_development_from_the_process_environment_serves_the_documentation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("DINSII_ENVIRONMENT", "development")
    assert Settings(_env_file=None, cors_origins=[ORIGIN]).api_docs_enabled is True


def test_development_from_a_dotenv_file_serves_the_documentation(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Any
) -> None:
    monkeypatch.delenv("DINSII_ENVIRONMENT", raising=False)
    env_file = tmp_path / "local.env"
    env_file.write_text("DINSII_ENVIRONMENT=development\n", encoding="utf-8")
    assert Settings(_env_file=env_file, cors_origins=[ORIGIN]).api_docs_enabled is True

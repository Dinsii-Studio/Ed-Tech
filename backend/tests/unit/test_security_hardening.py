"""Security-hardening pass (no database needed).

* P2-1  SQL bound parameters are hidden from database errors and logs.
* P2-2  Anonymous Supabase sessions are refused; the token's email is never
        stored, because access tokens carry no trustworthy confirmation claim.
* P3-7  Migrations run only as dinsii_migrator.
* P3-8  Login-lockout buckets are HMAC-SHA256 under a dedicated key.
* P3-12 The database suite fails instead of skipping when required (CI).
* Final review: database errors are logged without their message or DETAIL;
  is_anonymous is a required claim; bootstrap_parent takes no email.

Live counterparts: tests/integration/test_security_hardening.py.
"""

from __future__ import annotations

import inspect
import logging
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.api.deps import (
    get_consent_service,
    get_curriculum_service,
    get_identity_service,
    get_optional_identity_service,
)
from app.core.config import Settings
from app.core.errors import database_error_sqlstate, is_database_error
from app.db.session import Database, engine_options
from app.domain.identity.login_lockout import (
    MIN_KEY_BYTES,
    LockoutKeyError,
    LoginLockout,
    ip_bucket,
    username_bucket,
)
from app.domain.identity.service import INSERT_PROFILE_SQL, IdentityService
from app.main import create_app
from app.schemas.auth import SupabaseTokenClaims
from app.services.auth import SupabaseAuthService
from tests.auth_helpers import FakeJWKS, create_access_token, generate_ec_keypair
from tests.integration.conftest import database_suite_required
from tests.unit.test_api_contracts import (
    FakeConsent,
    FakeCurriculum,
    FakeIdentity,
    _DatabaseStub,
)

ROOT = Path(__file__).resolve().parents[2]
USER_ID = UUID("11111111-1111-4111-8111-111111111111")
KEY = b"synthetic-lockout-hmac-key-0123456789"  # invented, test only
OTHER_KEY = b"another-synthetic-lockout-key-9876543210"  # invented, test only
LOCAL_API_URL = "postgresql://dinsii_api:synthetic-db-password-123@127.0.0.1:55432/dinsii_local"


# --- P2-1: hidden SQL parameters ------------------------------------------------


def test_api_engine_hides_bound_parameters() -> None:
    settings = Settings(_env_file=None, environment="test", database_url_api=LOCAL_API_URL)
    assert engine_options(settings)["hide_parameters"] is True
    database = Database.from_settings(settings)
    assert database.engine.sync_engine.hide_parameters is True


def test_alembic_engine_hides_bound_parameters() -> None:
    env = (ROOT / "migrations" / "env.py").read_text(encoding="utf-8")
    assert "hide_parameters=True" in env


# --- P2-2: anonymous sessions and the token's email ------------------------------


@pytest.fixture
def jwks() -> FakeJWKS:
    return FakeJWKS()


@pytest.fixture
def settings() -> Settings:
    return Settings(
        _env_file=None,
        environment="test",
        cors_origins=["http://localhost:3000"],
        supabase_url="https://test-project.supabase.co",
    )


@pytest.fixture
def signing_key(jwks: FakeJWKS) -> Any:
    key = generate_ec_keypair()
    jwks.add_key(key, key_id="unit-key")
    return key


@pytest.fixture
def identity() -> FakeIdentity:
    return FakeIdentity()


@pytest.fixture
def client(settings: Settings, jwks: FakeJWKS, identity: FakeIdentity) -> Iterator[TestClient]:
    application = create_app(
        settings,
        auth_service=SupabaseAuthService(settings, jwks_fetcher=jwks),
        database=_DatabaseStub(),  # type: ignore[arg-type]
    )
    application.dependency_overrides[get_identity_service] = lambda: identity
    application.dependency_overrides[get_optional_identity_service] = lambda: identity
    application.dependency_overrides[get_consent_service] = lambda: FakeConsent()
    application.dependency_overrides[get_curriculum_service] = lambda: FakeCurriculum()
    with TestClient(application) as test_client:
        yield test_client


def _headers(
    signing_key: Any, settings: Settings, *, omit: tuple[str, ...] = (), **claims: Any
) -> dict[str, str]:
    token = create_access_token(
        signing_key,
        settings,
        key_id="unit-key",
        subject=str(USER_ID),
        email="parent@example.test",
        extra_claims=claims or None,
        omit_claims=omit,
    )
    return {"Authorization": f"Bearer {token}"}


ANONYMOUS_ROUTES = (
    ("GET", "/api/v1/me"),
    ("POST", "/api/v1/me/bootstrap"),
    ("GET", "/api/v1/parents/children"),
    ("GET", "/api/v1/consent-documents/current"),
    ("GET", "/api/v1/curriculum/subjects"),
)


@pytest.mark.parametrize(("method", "path"), ANONYMOUS_ROUTES)
def test_anonymous_sessions_are_refused_before_any_service_call(
    client: TestClient,
    signing_key: Any,
    settings: Settings,
    identity: FakeIdentity,
    method: str,
    path: str,
) -> None:
    headers = _headers(signing_key, settings, is_anonymous=True)
    response = client.request(method, path, json={"full_name": "Anon"}, headers=headers)
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "anonymous_not_allowed"
    assert identity.calls == []


@pytest.mark.parametrize("value", ["true", "false", 1, 0, 0.0, "yes", None, [], {"v": True}])
def test_a_non_boolean_is_anonymous_claim_is_an_invalid_token(
    client: TestClient, signing_key: Any, settings: Settings, value: Any
) -> None:
    headers = _headers(signing_key, settings, is_anonymous=value)
    response = client.get("/api/v1/me", headers=headers)
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "invalid_token"


@pytest.mark.parametrize(("method", "path"), ANONYMOUS_ROUTES)
def test_a_token_without_is_anonymous_is_an_invalid_token(
    client: TestClient,
    signing_key: Any,
    settings: Settings,
    identity: FakeIdentity,
    method: str,
    path: str,
) -> None:
    headers = _headers(signing_key, settings, omit=("is_anonymous",))
    response = client.request(method, path, json={"full_name": "No Claim"}, headers=headers)
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "invalid_token"
    assert identity.calls == []


def _claims(**overrides: Any) -> dict[str, Any]:
    claims: dict[str, Any] = {
        "sub": str(USER_ID),
        "iss": "https://issuer.example.test/auth/v1",
        "aud": "authenticated",
        "exp": 2_000_000_000,
        "iat": 1_900_000_000,
        "is_anonymous": False,
    }
    claims.update(overrides)
    return {key: value for key, value in claims.items() if value is not _MISSING}


_MISSING = object()


@pytest.mark.parametrize("value", [_MISSING, None, "false", "true", 0, 1, 0.0], ids=repr)
def test_the_claims_model_requires_an_explicit_boolean(value: Any) -> None:
    with pytest.raises(ValidationError):
        SupabaseTokenClaims.model_validate(_claims(is_anonymous=value))


@pytest.mark.parametrize("value", [False, True])
def test_the_claims_model_accepts_explicit_booleans(value: bool) -> None:
    assert SupabaseTokenClaims.model_validate(_claims(is_anonymous=value)).is_anonymous is value


def test_a_permanent_user_is_accepted(
    client: TestClient, signing_key: Any, settings: Settings
) -> None:
    response = client.get("/api/v1/me", headers=_headers(signing_key, settings, is_anonymous=False))
    assert response.status_code == 200


@pytest.mark.parametrize(
    "claims",
    [
        pytest.param({"is_anonymous": False}, id="unconfirmed-no-confirmation-claim"),
        pytest.param(
            {"is_anonymous": False, "user_metadata": {"email_verified": False}},
            id="unconfirmed-email-verified-false",
        ),
        pytest.param(
            # What a confirmed user's token can look like. user_metadata is
            # editable by the user and email_confirmed_at is not an access-token
            # claim, so neither is trusted.
            {
                "is_anonymous": False,
                "user_metadata": {"email_verified": True},
                "email_confirmed_at": "2026-12-01T00:00:00Z",
                "email_verified": True,
            },
            id="confirmed-looking-claims",
        ),
    ],
)
def test_bootstrap_never_stores_the_token_email(
    client: TestClient,
    signing_key: Any,
    settings: Settings,
    identity: FakeIdentity,
    claims: dict[str, Any],
) -> None:
    response = client.post(
        "/api/v1/me/bootstrap",
        json={"full_name": "Synthetic Parent"},
        headers=_headers(signing_key, settings, **claims),
    )
    assert response.status_code == 201
    [(name, kwargs)] = identity.calls
    assert name == "bootstrap_parent"
    assert "email" not in kwargs
    assert kwargs["full_name"] == "Synthetic Parent"


def test_me_still_reports_the_token_email_without_storing_it(
    client: TestClient, signing_key: Any, settings: Settings
) -> None:
    body = client.get("/api/v1/me", headers=_headers(signing_key, settings)).json()
    assert body["email"] == "parent@example.test"


# --- P3-7: migrations run only as dinsii_migrator ---------------------------------

GUARDED_MIGRATIONS = (
    "001_identity",
    "002_platform",
    "003_rls",
    "004_curriculum",
    "005_lesson_content",
    "006_people_admin",
    "007_learning",
    "008_consent_revocation",
    "009_student_binding",
)


def _function_body(source: str, name: str) -> str:
    match = re.search(rf"^def {name}\(\) -> None:\n((?:    .*\n|\n)+)", source, re.MULTILINE)
    assert match is not None, name
    return match.group(1)


@pytest.mark.parametrize("revision", GUARDED_MIGRATIONS)
def test_migrations_check_the_role_first_in_upgrade_and_downgrade(revision: str) -> None:
    source = (ROOT / "migrations" / "versions" / f"{revision}.py").read_text(encoding="utf-8")
    assert "IF current_user <> 'dinsii_migrator' THEN" in source
    assert f"'migration {revision} must run as dinsii_migrator" in source
    for function in ("upgrade", "downgrade"):
        first = _function_body(source, function).strip().splitlines()[0]
        assert first == "op.execute(REQUIRE_MIGRATOR_SQL)", (revision, function)


def test_alembic_env_refuses_every_role_but_the_migrator() -> None:
    env = (ROOT / "migrations" / "env.py").read_text(encoding="utf-8")
    assert 'MIGRATOR_ROLE = "dinsii_migrator"' in env
    assert "if row.name != MIGRATOR_ROLE:" in env


# --- P3-8: keyed lockout buckets --------------------------------------------------


def test_buckets_are_keyed_deterministic_and_separated_by_kind() -> None:
    assert username_bucket("Ravi_K8", KEY) == username_bucket(" ravi_k8 ", KEY)
    assert username_bucket("ravi_k8", KEY) != username_bucket("ravi_k8", OTHER_KEY)
    assert ip_bucket("203.0.113.7", KEY) != ip_bucket("203.0.113.7", OTHER_KEY)
    # The same text as a username and as an IP never shares a digest.
    same = "203.0.113.7"
    assert username_bucket(same, KEY).split(":", 1)[1] != ip_bucket(same, KEY).split(":", 1)[1]


def test_buckets_are_not_plain_hashes() -> None:
    import hashlib

    plain = hashlib.sha256(b"203.0.113.7").hexdigest()
    assert plain not in ip_bucket("203.0.113.7", KEY)
    plain_user = hashlib.sha256(b"ravi_k8").hexdigest()
    assert plain_user not in username_bucket("ravi_k8", KEY)


@pytest.mark.parametrize("key", [None, b"", b"x" * (MIN_KEY_BYTES - 1)])
def test_a_missing_or_short_key_fails_closed(key: bytes | None) -> None:
    with pytest.raises(LockoutKeyError) as excinfo:
        username_bucket("ravi_k8", key)  # type: ignore[arg-type]
    if key:
        assert key.decode() not in str(excinfo.value)
    with pytest.raises(LockoutKeyError):
        LoginLockout(object(), key)  # type: ignore[arg-type]


def test_lockout_from_settings_requires_the_key() -> None:
    with pytest.raises(LockoutKeyError):
        LoginLockout.from_settings(object(), Settings(_env_file=None, environment="test"))  # type: ignore[arg-type]
    configured = Settings(_env_file=None, environment="test", login_lockout_hmac_key=KEY.decode())
    assert configured.login_lockout_key == KEY


@pytest.mark.parametrize(
    "value",
    [
        pytest.param("short-key-123", id="too-short"),
        pytest.param("a" * 40, id="placeholder"),
        pytest.param("ab" * 20, id="low-variety"),
    ],
)
def test_settings_refuse_weak_keys_without_echoing_them(value: str) -> None:
    with pytest.raises(ValidationError) as excinfo:
        Settings(_env_file=None, environment="test", login_lockout_hmac_key=value)
    assert "DINSII_LOGIN_LOCKOUT_HMAC_KEY" in str(excinfo.value)
    assert value not in str(excinfo.value)


def test_settings_refuse_a_reused_secret_as_the_key() -> None:
    reused = "synthetic-anon-key-value-0123456789abcdef"
    with pytest.raises(ValidationError) as excinfo:
        Settings(
            _env_file=None,
            environment="test",
            supabase_anon_key=reused,
            login_lockout_hmac_key=reused,
        )
    assert "dedicated secret" in str(excinfo.value) and reused not in str(excinfo.value)
    password = "synthetic-db-password-0123456789abcdef"
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            environment="test",
            database_url_api=f"postgresql://dinsii_api:{password}@127.0.0.1:5432/x",
            login_lockout_hmac_key=password,
        )


def test_the_key_is_never_shown_in_reprs() -> None:
    settings = Settings(_env_file=None, environment="test", login_lockout_hmac_key=KEY.decode())
    assert KEY.decode() not in repr(settings) and KEY.decode() not in str(settings)


@pytest.mark.parametrize("environment", ["staging", "production"])
def test_the_key_must_come_from_the_process_environment_in_staging_and_production(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, environment: str
) -> None:
    for name in ("DINSII_LOGIN_LOCKOUT_HMAC_KEY", "DINSII_ENVIRONMENT"):
        monkeypatch.delenv(name, raising=False)
    env_file = tmp_path / ".env"
    env_file.write_text(f"DINSII_LOGIN_LOCKOUT_HMAC_KEY={KEY.decode()}\n", encoding="utf-8")
    monkeypatch.setenv("DINSII_ENVIRONMENT", environment)
    with pytest.raises(Exception, match="process environment") as excinfo:
        Settings(_env_file=env_file)
    assert KEY.decode() not in str(excinfo.value)


# --- P3-12: required database suite -------------------------------------------------


@pytest.mark.parametrize(
    ("environ", "required"),
    [
        ({}, False),
        ({"CI": "false"}, False),
        ({"DINSII_REQUIRE_DB_TESTS": "0"}, False),
        ({"CI": "true"}, True),
        ({"CI": "1"}, True),
        ({"GITHUB_ACTIONS": "true"}, True),
        ({"DINSII_REQUIRE_DB_TESTS": "1"}, True),
    ],
)
def test_database_suite_required_in_ci(environ: dict[str, str], required: bool) -> None:
    assert database_suite_required(environ) is required


def test_ci_workflow_requires_the_database_suite() -> None:
    # GitHub runs workflows only from the repository root, one level above backend/.
    workflow_path = ROOT.parent / ".github" / "workflows" / "backend.yml"
    workflow = workflow_path.read_text(encoding="utf-8")
    assert 'DINSII_REQUIRE_DB_TESTS: "1"' in workflow
    assert "working-directory: backend" in workflow
    assert not (ROOT / ".github" / "workflows" / "ci.yml").exists()


# --- Final review: bootstrap_parent has no email input --------------------------


def test_bootstrap_parent_accepts_no_email() -> None:
    parameters = inspect.signature(IdentityService.bootstrap_parent).parameters
    assert "email" not in parameters
    assert not any(p.kind is inspect.Parameter.VAR_KEYWORD for p in parameters.values())


def test_the_profile_insert_binds_no_email() -> None:
    sql = str(INSERT_PROFILE_SQL)
    assert ":email" not in sql
    assert re.search(r"VALUES\s*\(:id,\s*:full_name,\s*NULL\)", sql)


# --- Final review: database errors are logged without their text ---------------


def _wrapped_database_error(secret: str) -> Exception:
    import asyncpg
    from sqlalchemy.exc import IntegrityError

    original = asyncpg.UniqueViolationError(f"duplicate key\nDETAIL:  Key (email)=({secret})")
    try:
        try:
            raise original
        except asyncpg.UniqueViolationError as exc:
            raise IntegrityError("INSERT ...", None, exc) from exc
    except IntegrityError as wrapped:
        return wrapped


def test_database_errors_are_recognised_through_the_chain() -> None:
    error = _wrapped_database_error("x@example.test")
    assert is_database_error(error)
    try:
        raise RuntimeError("raised while handling") from error
    except RuntimeError as outer:
        assert is_database_error(outer)
    assert not is_database_error(ValueError("plain"))


def test_the_sqlstate_comes_from_the_driver_not_the_message() -> None:
    import asyncpg

    error = asyncpg.UniqueViolationError("duplicate key")
    assert database_error_sqlstate(error) == "23505"
    assert database_error_sqlstate(ValueError("23505")) is None


def _app_raising(settings: Settings, exc: Exception) -> TestClient:
    application = create_app(
        settings,
        auth_service=SupabaseAuthService(settings, jwks_fetcher=FakeJWKS()),
        database=_DatabaseStub(),  # type: ignore[arg-type]
    )

    async def boom() -> None:
        raise exc

    application.add_api_route("/__test__/boom", boom, methods=["GET"])
    return TestClient(application, raise_server_exceptions=False)


def test_a_database_error_logs_metadata_only_and_does_not_propagate(
    settings: Settings, caplog: pytest.LogCaptureFixture
) -> None:
    secret = "sentinel-db-detail-5c1e@example.test"
    caplog.set_level(logging.DEBUG)
    application = create_app(
        settings,
        auth_service=SupabaseAuthService(settings, jwks_fetcher=FakeJWKS()),
        database=_DatabaseStub(),  # type: ignore[arg-type]
    )

    async def boom() -> None:
        raise _wrapped_database_error(secret)

    application.add_api_route("/__test__/boom", boom, methods=["GET"])
    # raise_server_exceptions=True: a database error must not escape to the
    # server, which would log it again in full.
    with TestClient(application) as client:
        response = client.get("/__test__/boom", headers={"X-Request-ID": "req-123"})

    assert response.status_code == 500
    assert response.json() == {
        "error": {
            "code": "internal_error",
            "message": "An unexpected error occurred.",
            "details": None,
        }
    }
    assert secret not in caplog.text
    assert "DETAIL" not in caplog.text
    [record] = [r for r in caplog.records if r.name == "app.core.errors"]
    assert record.exc_info is None
    assert record.db_sqlstate == "23505"  # type: ignore[attr-defined]
    assert "sqlalchemy.exc.IntegrityError" in record.db_exception_types  # type: ignore[attr-defined]
    assert "asyncpg.exceptions.UniqueViolationError" in record.db_exception_types  # type: ignore[attr-defined]
    assert record.request_id == "req-123"  # type: ignore[attr-defined]
    assert "boom" in record.getMessage()  # code location kept


def test_an_unsafe_request_id_is_not_logged(
    settings: Settings, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    with _app_raising(settings, _wrapped_database_error("y@example.test")) as client:
        client.get("/__test__/boom", headers={"X-Request-ID": "bad id\r\nforged"})
    [record] = [r for r in caplog.records if r.name == "app.core.errors"]
    assert record.request_id is None  # type: ignore[attr-defined]
    assert "forged" not in caplog.text


def test_non_database_errors_are_still_logged_in_full(
    settings: Settings, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    with _app_raising(settings, ValueError("ordinary failure 42")) as client:
        response = client.get("/__test__/boom")

    assert response.status_code == 500
    assert response.json()["error"]["code"] == "internal_error"
    [record] = [r for r in caplog.records if r.name == "app.core.errors"]
    assert record.getMessage() == "Unhandled error while processing GET /__test__/boom"
    assert record.exc_info is not None and record.exc_info[0] is ValueError
    assert "ordinary failure 42" in caplog.text

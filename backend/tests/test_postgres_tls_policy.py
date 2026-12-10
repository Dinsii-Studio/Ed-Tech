from pathlib import Path
from types import SimpleNamespace
from urllib.parse import quote

import pytest

import tests.test_live_supabase as live
from tests.test_live_supabase import (
    LiveTestConfigurationError,
    _postgres_connection_environment,
    _run_live_sql,
    validate_destructive_live_config,
)


@pytest.fixture(autouse=True)
def resolve_psql_without_installation(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep configuration tests hermetic without installing a psql client."""
    monkeypatch.setattr(live, "_which_psql", lambda executable, path=None: executable)


PROJECT_REF = "abcdefghijklmnopqrst"
SUPABASE_URL = f"https://{PROJECT_REF}.supabase.co"
SUPABASE_ANON_KEY = "anon-key-placeholder"
SERVICE_ROLE_KEY = "service-role-key-placeholder"
DB_PASSWORD = "tls-password"
ENCODED_DB_PASSWORD = quote(DB_PASSWORD, safe="")
VALID_CA_PATH = Path(__file__).resolve().parent / "fixtures" / "test-ca-cert.pem"
ENCODED_VALID_CA_PATH = quote(str(VALID_CA_PATH), safe="")
DIRECT_AUTHORITY = (
    f"postgresql://postgres:{ENCODED_DB_PASSWORD}@db.{PROJECT_REF}.supabase.co:5432/postgres"
)


def dsn_with_query(query: str) -> str:
    return f"{DIRECT_AUTHORITY}?{query}"


def destructive_config_kwargs(**overrides: object) -> dict[str, object]:
    kwargs: dict[str, object] = {
        "supabase_url": SUPABASE_URL,
        "supabase_anon_key": SUPABASE_ANON_KEY,
        "expected_project_ref": PROJECT_REF,
        "service_role_key": SERVICE_ROLE_KEY,
        "postgres_dsn": dsn_with_query(f"sslmode=verify-full&sslrootcert={ENCODED_VALID_CA_PATH}"),
        "psql_command": ("psql",),
        "psql_available": True,
        "live_writes_enabled": True,
        "disposable_dev_confirmed": True,
    }
    kwargs.update(overrides)
    return kwargs


def test_verify_full_with_usable_ca_is_accepted() -> None:
    config = validate_destructive_live_config(**destructive_config_kwargs())

    assert config.project_ref == PROJECT_REF

    environment, _ = _postgres_connection_environment(config.postgres_dsn)

    assert environment["PGSSLMODE"] == "verify-full"
    assert environment["PGSSLROOTCERT"] == str(VALID_CA_PATH)


@pytest.mark.parametrize(
    "query",
    [
        f"sslrootcert={ENCODED_VALID_CA_PATH}",
        f"sslmode=&sslrootcert={ENCODED_VALID_CA_PATH}",
    ],
    ids=["missing-sslmode", "empty-sslmode"],
)
def test_missing_sslmode_is_rejected(query: str) -> None:
    with pytest.raises(LiveTestConfigurationError, match="sslmode=verify-full"):
        validate_destructive_live_config(
            **destructive_config_kwargs(postgres_dsn=dsn_with_query(query))
        )


@pytest.mark.parametrize(
    "sslmode",
    ["disable", "allow", "prefer", "require", "verify-ca"],
)
def test_weaker_sslmode_is_rejected(sslmode: str) -> None:
    dsn = dsn_with_query(f"sslmode={sslmode}&sslrootcert={ENCODED_VALID_CA_PATH}")

    with pytest.raises(LiveTestConfigurationError, match="sslmode=verify-full"):
        validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))


def test_missing_ca_configuration_is_rejected() -> None:
    with pytest.raises(
        LiveTestConfigurationError,
        match="sslrootcert",
    ):
        validate_destructive_live_config(
            **destructive_config_kwargs(postgres_dsn=dsn_with_query("sslmode=verify-full"))
        )


def test_empty_ca_configuration_is_rejected() -> None:
    with pytest.raises(
        LiveTestConfigurationError,
        match="sslrootcert",
    ):
        validate_destructive_live_config(
            **destructive_config_kwargs(
                postgres_dsn=dsn_with_query("sslmode=verify-full&sslrootcert=")
            )
        )


def test_invalid_ca_file_is_rejected_without_leaking_path(
    tmp_path: Path,
) -> None:
    sensitive_name = "sensitive-local-ca-location"
    invalid_ca = tmp_path / sensitive_name
    invalid_ca.write_text("this is not a certificate", encoding="utf-8")
    dsn = dsn_with_query("sslmode=verify-full&sslrootcert=" + quote(str(invalid_ca), safe=""))

    with pytest.raises(
        LiveTestConfigurationError,
        match="usable CA certificate",
    ) as excinfo:
        validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))

    assert sensitive_name not in str(excinfo.value)
    assert str(invalid_ca) not in str(excinfo.value)


def test_missing_ca_file_is_rejected_without_leaking_path(
    tmp_path: Path,
) -> None:
    sensitive_name = "missing-local-ca-location"
    missing_ca = tmp_path / sensitive_name
    dsn = dsn_with_query("sslmode=verify-full&sslrootcert=" + quote(str(missing_ca), safe=""))

    with pytest.raises(
        LiveTestConfigurationError,
        match="usable CA certificate",
    ) as excinfo:
        validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))

    assert sensitive_name not in str(excinfo.value)
    assert str(missing_ca) not in str(excinfo.value)


@pytest.mark.parametrize(
    "query",
    [
        f"sslmode=verify-full&sslmode=prefer&sslrootcert={ENCODED_VALID_CA_PATH}",
        f"sslmode=prefer&sslmode=verify-full&sslrootcert={ENCODED_VALID_CA_PATH}",
        f"sslmode=verify-full&sslmode=disable&sslrootcert={ENCODED_VALID_CA_PATH}",
        f"sslmode=verify-full&sslrootcert={ENCODED_VALID_CA_PATH}&sslmode=require",
        f"SSLMode=disable&sslrootcert={ENCODED_VALID_CA_PATH}",
    ],
    ids=[
        "verify-full-then-prefer",
        "prefer-then-verify-full",
        "verify-full-then-disable",
        "verify-full-then-require",
        "case-variant-disable",
    ],
)
def test_sslmode_query_override_attempts_are_rejected(query: str) -> None:
    with pytest.raises(LiveTestConfigurationError, match="sslmode=verify-full"):
        validate_destructive_live_config(
            **destructive_config_kwargs(postgres_dsn=dsn_with_query(query))
        )


@pytest.mark.parametrize(
    "query",
    [
        f"sslmode=verify-full&sslrootcert={ENCODED_VALID_CA_PATH}&sslrootcert=",
        (
            f"sslmode=verify-full&sslrootcert={ENCODED_VALID_CA_PATH}"
            "&sslrootcert=%2Fnonexistent%2Fsensitive-ca.pem"
        ),
    ],
    ids=["empty-rootcert-override", "invalid-rootcert-override"],
)
def test_sslrootcert_query_override_attempts_are_rejected(query: str) -> None:
    with pytest.raises(LiveTestConfigurationError):
        validate_destructive_live_config(
            **destructive_config_kwargs(postgres_dsn=dsn_with_query(query))
        )


@pytest.mark.parametrize(
    "dsn",
    [
        DIRECT_AUTHORITY,
        dsn_with_query(f"sslmode=disable&sslrootcert={ENCODED_VALID_CA_PATH}"),
        dsn_with_query("sslmode=verify-full"),
    ],
    ids=["missing-tls", "plaintext", "missing-ca"],
)
def test_unsafe_tls_configuration_cannot_reach_subprocess(
    monkeypatch: pytest.MonkeyPatch,
    dsn: str,
) -> None:
    calls: list[list[str]] = []

    def fake_run(command: list[str], **kwargs: object) -> SimpleNamespace:
        calls.append(command)
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(live, "SUPABASE_URL", SUPABASE_URL)
    monkeypatch.setattr(live, "SUPABASE_ANON_KEY", SUPABASE_ANON_KEY)
    monkeypatch.setattr(live, "EXPECTED_PROJECT_REF", PROJECT_REF)
    monkeypatch.setattr(live, "SERVICE_ROLE_KEY", SERVICE_ROLE_KEY)
    monkeypatch.setattr(live, "PSQL_COMMAND", ("psql",))
    monkeypatch.setattr(live, "PSQL_AVAILABLE", True)
    monkeypatch.setattr(live, "LIVE_WRITES_ENABLED", True)
    monkeypatch.setattr(live, "DISPOSABLE_DEV_CONFIRMED", True)
    monkeypatch.setattr(live.subprocess, "run", fake_run)

    with pytest.raises(LiveTestConfigurationError):
        _run_live_sql(
            "select 1;",
            postgres_dsn=dsn,
            psql_command=("psql",),
        )

    assert calls == []


@pytest.mark.parametrize(
    "query",
    [
        (
            f"sslmode=verify-full&sslrootcert={ENCODED_VALID_CA_PATH}"
            f"&sslrootcert={ENCODED_VALID_CA_PATH}"
        ),
        (
            f"sslmode=verify-full&sslrootcert={ENCODED_VALID_CA_PATH}"
            "&SSLROOTCERT=%2Fnonexistent%2Fsensitive-ca.pem"
        ),
    ],
    ids=["duplicate-valid-rootcert", "case-variant-rootcert-override"],
)
def test_conflicting_sslrootcert_parameters_are_rejected(query: str) -> None:
    with pytest.raises(LiveTestConfigurationError, match="sslrootcert"):
        validate_destructive_live_config(
            **destructive_config_kwargs(postgres_dsn=dsn_with_query(query))
        )


@pytest.mark.parametrize(
    "parameter",
    [
        "sslcert=%2Ftmp%2Fclient.crt",
        "sslkey=%2Ftmp%2Fclient.key",
        "sslcrl=%2Ftmp%2Frevoked.crl",
        "sslpassword=secret",
        "ssl_min_protocol_version=TLSv1",
    ],
)
def test_unsupported_tls_parameters_are_rejected(parameter: str) -> None:
    dsn = dsn_with_query(f"sslmode=verify-full&sslrootcert={ENCODED_VALID_CA_PATH}&{parameter}")

    with pytest.raises(LiveTestConfigurationError, match="unsupported query parameter"):
        validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))

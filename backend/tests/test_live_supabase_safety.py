import logging
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import quote

import pytest

import tests.test_live_supabase as live
from tests.test_live_supabase import (
    DestructiveLiveTestConfig,
    LiveTestConfigurationError,
    _postgres_connection_environment,
    _resolve_postgres_connection,
    _run_live_sql,
    extract_supabase_project_ref,
    validate_destructive_live_config,
)


@pytest.fixture(autouse=True)
def resolve_psql_without_installation(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep configuration tests hermetic without installing a psql client."""
    monkeypatch.setattr(live, "_which_psql", lambda executable, path=None: executable)


PROJECT_REF = "abcdefghijklmnopqrst"
OTHER_PROJECT_REF = "zyxwvutsrqponmlkjihg"
SUPABASE_URL = f"https://{PROJECT_REF}.supabase.co"
SUPABASE_ANON_KEY = "anon-key-placeholder"
SERVICE_ROLE_KEY = "service-role-key-placeholder"
DB_PASSWORD = "s3cret/password!"
ENCODED_DB_PASSWORD = quote(DB_PASSWORD, safe="")
TEST_CA_PATH = Path(__file__).resolve().parent / "fixtures" / "test-ca-cert.pem"
ENCODED_TEST_CA_PATH = quote(str(TEST_CA_PATH), safe="")
POSTGRES_DSN = (
    f"postgresql://postgres:{ENCODED_DB_PASSWORD}@db.{PROJECT_REF}.supabase.co:5432/postgres"
    f"?sslmode=verify-full&sslrootcert={ENCODED_TEST_CA_PATH}"
)


def destructive_config_kwargs(**overrides: object) -> dict[str, object]:
    kwargs: dict[str, object] = {
        "supabase_url": SUPABASE_URL,
        "supabase_anon_key": SUPABASE_ANON_KEY,
        "expected_project_ref": PROJECT_REF,
        "service_role_key": SERVICE_ROLE_KEY,
        "postgres_dsn": POSTGRES_DSN,
        "psql_command": ("psql",),
        "psql_available": True,
        "live_writes_enabled": True,
        "disposable_dev_confirmed": True,
    }
    kwargs.update(overrides)
    return kwargs


def test_valid_destructive_configuration_is_accepted() -> None:
    config = validate_destructive_live_config(**destructive_config_kwargs())

    assert isinstance(config, DestructiveLiveTestConfig)
    assert config.supabase_url == SUPABASE_URL
    assert config.project_ref == PROJECT_REF
    assert config.service_role_key == SERVICE_ROLE_KEY
    assert config.postgres_dsn == POSTGRES_DSN
    assert config.psql_command == ("psql",)


def test_project_reference_extraction_accepts_trailing_slash() -> None:
    assert extract_supabase_project_ref(f"{SUPABASE_URL}/") == PROJECT_REF


@pytest.mark.parametrize(
    "overrides",
    [
        {"live_writes_enabled": False},
        {"disposable_dev_confirmed": False},
        {"expected_project_ref": None},
        {"expected_project_ref": ""},
        {"supabase_anon_key": None},
        {"supabase_anon_key": ""},
        {"service_role_key": None},
        {"service_role_key": "   "},
        {"postgres_dsn": None},
        {"postgres_dsn": ""},
        {"psql_command": None},
        {"psql_available": False},
    ],
    ids=[
        "write-opt-in-disabled",
        "disposable-confirmation-disabled",
        "expected-ref-missing",
        "expected-ref-blank",
        "anon-key-missing",
        "anon-key-blank",
        "service-role-key-missing",
        "service-role-key-blank",
        "postgres-dsn-missing",
        "postgres-dsn-blank",
        "psql-command-missing",
        "psql-executable-missing",
    ],
)
def test_missing_safety_configuration_is_rejected(
    overrides: dict[str, object],
) -> None:
    with pytest.raises(LiveTestConfigurationError):
        validate_destructive_live_config(**destructive_config_kwargs(**overrides))


def test_destructive_flag_defaults_are_false() -> None:
    import inspect

    parameters = inspect.signature(validate_destructive_live_config).parameters

    assert parameters["live_writes_enabled"].default is False
    assert parameters["disposable_dev_confirmed"].default is False


@pytest.mark.parametrize(
    ("flag", "environment_name"),
    [
        ("live_writes_enabled", "DINSII_TEST_LIVE_ALLOW_WRITES"),
        ("disposable_dev_confirmed", "DINSII_TEST_CONFIRM_DISPOSABLE_DEV_ENV"),
    ],
)
def test_omitted_destructive_opt_in_is_rejected(
    flag: str,
    environment_name: str,
) -> None:
    kwargs = destructive_config_kwargs()
    kwargs.pop(flag)

    with pytest.raises(LiveTestConfigurationError, match=environment_name):
        validate_destructive_live_config(**kwargs)


def test_missing_supabase_url_is_rejected() -> None:
    with pytest.raises(LiveTestConfigurationError, match="DINSII_SUPABASE_URL"):
        validate_destructive_live_config(**destructive_config_kwargs(supabase_url=None))


@pytest.mark.parametrize(
    "supabase_url",
    [
        "not-a-url",
        "ftp://abcdefghijklmnopqrst.supabase.co",
        "https://supabase.co",
        "https://abcdefghijklmnopqrst.example.com",
        "https://abcdefghijklmnopqrst.supabase.co:8443",
        "https://user:password@abcdefghijklmnopqrst.supabase.co",
        "https://abcdefghijklmnopqrst.supabase.co/rest/v1",
        "https://abcdefghijklmnopqrst.supabase.co?redirect=1",
        "https://abcdefghijklmnopqrst.supabase.co#fragment",
        "https://.supabase.co",
        "https://foo..supabase.co",
        "https://foo_bar.supabase.co",
        "https://-foo.supabase.co",
        "https://foo-.supabase.co",
    ],
)
def test_malformed_supabase_urls_are_rejected(supabase_url: str) -> None:
    with pytest.raises(LiveTestConfigurationError):
        extract_supabase_project_ref(supabase_url)
    with pytest.raises(LiveTestConfigurationError):
        validate_destructive_live_config(**destructive_config_kwargs(supabase_url=supabase_url))


def test_mismatched_supabase_url_project_reference_is_rejected() -> None:
    with pytest.raises(
        LiveTestConfigurationError,
        match="does not exactly match",
    ):
        validate_destructive_live_config(
            **destructive_config_kwargs(supabase_url=f"https://{OTHER_PROJECT_REF}.supabase.co")
        )


def test_case_variant_project_reference_is_not_accepted() -> None:
    with pytest.raises(LiveTestConfigurationError):
        validate_destructive_live_config(
            **destructive_config_kwargs(expected_project_ref=PROJECT_REF.upper())
        )


def test_dev_or_test_name_does_not_imply_disposable_environment() -> None:
    dev_url = "https://dinsii-dev-test.supabase.co"

    with pytest.raises(LiveTestConfigurationError):
        validate_destructive_live_config(
            **destructive_config_kwargs(
                supabase_url=dev_url,
                expected_project_ref="dinsii-dev-test",
                disposable_dev_confirmed=False,
            )
        )


def test_run_live_sql_keeps_password_out_of_subprocess_arguments(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, object] = {}

    def fake_run(command: list[str], **kwargs: object) -> SimpleNamespace:
        captured["command"] = command
        captured.update(kwargs)
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr("tests.test_live_supabase.subprocess.run", fake_run)

    config = validate_destructive_live_config(**destructive_config_kwargs())
    _run_live_sql(
        "select 1;",
        validated_config=config,
    )

    command = captured["command"]
    assert isinstance(command, list)
    command_text = " ".join(command)
    assert DB_PASSWORD not in command_text
    assert ENCODED_DB_PASSWORD not in command_text
    assert POSTGRES_DSN not in command_text
    assert "postgresql://" not in command_text
    assert "-d" not in command

    assert command[0] == "psql"
    assert "-X" in command
    assert "-q" in command
    assert "-w" in command
    assert "ON_ERROR_STOP=1" in command
    assert captured["input"] == "select 1;"

    environment = captured["env"]
    assert isinstance(environment, dict)
    assert environment["PGHOST"] == f"db.{PROJECT_REF}.supabase.co"
    assert environment["PGPORT"] == "5432"
    assert environment["PGUSER"] == "postgres"
    assert environment["PGPASSWORD"] == DB_PASSWORD
    assert environment["PGDATABASE"] == "postgres"
    assert environment["PGSSLMODE"] == "verify-full"
    assert environment["PGSSLROOTCERT"] == str(TEST_CA_PATH)


@pytest.mark.parametrize(
    "postgres_dsn",
    [
        "not-a-postgres-uri",
        "mysql://postgres:password@db.example.test/postgres",
        "postgresql://",
        "postgresql://postgres@db.example.test",
        "postgresql://postgres@/postgres",
    ],
)
def test_invalid_postgres_dsn_is_rejected_before_writes(
    postgres_dsn: str,
) -> None:
    with pytest.raises(LiveTestConfigurationError):
        validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=postgres_dsn))


def test_postgres_environment_rejects_malformed_dsn_without_leaking_secret() -> None:
    malformed_dsn = f"not-a-postgres-uri:{DB_PASSWORD}@db.example.test/postgres"

    with pytest.raises(LiveTestConfigurationError) as excinfo:
        _postgres_connection_environment(malformed_dsn)

    message = str(excinfo.value)
    assert DB_PASSWORD not in message
    assert malformed_dsn not in message


def test_postgres_environment_maps_libpq_query_aliases() -> None:
    dsn = (
        "postgresql://postgres@db.example.test/postgres"
        "?application_name=dinsii-live&dbname=other&sslmode=verify-full"
        f"&sslrootcert={ENCODED_TEST_CA_PATH}"
    )

    environment, password = _postgres_connection_environment(dsn)

    assert password is None
    assert environment["PGAPPNAME"] == "dinsii-live"
    assert environment["PGDATABASE"] == "other"
    assert environment["PGSSLMODE"] == "verify-full"
    assert environment["PGSSLROOTCERT"] == str(TEST_CA_PATH)


def test_run_live_sql_redacts_secrets_from_subprocess_errors(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fake_run(command: list[str], **kwargs: object) -> SimpleNamespace:
        return SimpleNamespace(
            returncode=1,
            stdout="",
            stderr=(f"connection failed for {POSTGRES_DSN} using password {DB_PASSWORD}"),
        )

    monkeypatch.setattr("tests.test_live_supabase.subprocess.run", fake_run)

    config = validate_destructive_live_config(**destructive_config_kwargs())

    with pytest.raises(RuntimeError) as excinfo:
        _run_live_sql(
            "select 1;",
            operation="fixture",
            validated_config=config,
        )

    message = str(excinfo.value)
    assert DB_PASSWORD not in message
    assert POSTGRES_DSN not in message
    assert "[redacted-password]" in message
    assert "[redacted-dsn]" in message


def test_percent_encoded_credentials_are_decoded_for_psql(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    encoded_user = quote("postgres", safe="")
    dsn = (
        f"postgresql://{encoded_user}:%24%24w%2Frd@db.{PROJECT_REF}.supabase.co:5432"
        f"/postgres?sslmode=verify-full&sslrootcert={ENCODED_TEST_CA_PATH}"
    )

    captured: dict[str, object] = {}

    def fake_run(command: list[str], **kwargs: object) -> SimpleNamespace:
        captured["command"] = command
        captured.update(kwargs)
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(live.subprocess, "run", fake_run)

    config = validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))
    _run_live_sql("select 1;", validated_config=config)

    environment = captured["env"]
    assert isinstance(environment, dict)
    assert environment["PGUSER"] == "postgres"
    assert environment["PGPASSWORD"] == "$$w/rd"
    command_text = " ".join(captured["command"])
    assert "$$w/rd" not in command_text
    assert "%24%24w%2Frd" not in command_text


def test_ipv6_authority_and_percent_encoded_database_are_parsed() -> None:
    dsn = (
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@[2001:db8::1]:6543"
        f"/data%2Dbase?sslmode=verify-full&sslrootcert={ENCODED_TEST_CA_PATH}"
    )

    connection = _resolve_postgres_connection(dsn)

    assert connection.host == "2001:db8::1"
    assert connection.port == 6543
    assert connection.user == "postgres"
    assert connection.database == "data-base"
    assert connection.password == DB_PASSWORD
    assert connection.environment["PGHOST"] == "2001:db8::1"


@pytest.mark.parametrize(
    "dsn",
    [
        f"postgresql://a:b@c@db.{PROJECT_REF}.supabase.co/postgres",
        f"postgresql://postgres:pw@db.{PROJECT_REF}.supabase.co:/postgres",
        "postgresql://postgres:pw@[2001:db8::zz]:5432/postgres",
        "postgresql://postgres:pw@[2001:db8::1:5432/postgres",
        f"postgresql://:pw@db.{PROJECT_REF}.supabase.co/postgres",
        f"postgresql://postgres:pw@db.{PROJECT_REF}.supabase.co/postgres ",
    ],
    ids=[
        "multiple-at-signs",
        "empty-port",
        "invalid-ipv6",
        "unterminated-ipv6",
        "missing-username",
        "trailing-whitespace",
    ],
)
def test_malformed_authorities_are_rejected_without_leaking_secrets(
    dsn: str,
) -> None:
    with pytest.raises(LiveTestConfigurationError) as excinfo:
        _resolve_postgres_connection(dsn)

    message = str(excinfo.value)
    assert "DINSII_TEST_POSTGRES_DSN" in message
    assert "postgresql://" not in message


def test_execution_revalidates_before_every_invocation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    config = validate_destructive_live_config(**destructive_config_kwargs())
    config.psql_available = False

    calls: list[list[str]] = []

    def fake_run(command: list[str], **kwargs: object) -> SimpleNamespace:
        calls.append(command)
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(live.subprocess, "run", fake_run)

    with pytest.raises(LiveTestConfigurationError):
        _run_live_sql("select 1;", validated_config=config)

    assert calls == []


def test_each_sql_invocation_revalidates_the_configuration(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    config = validate_destructive_live_config(**destructive_config_kwargs())
    original_validate = live.validate_destructive_live_config
    validations: list[dict[str, object]] = []

    def counting_validate(**kwargs: object) -> DestructiveLiveTestConfig:
        validations.append(kwargs)
        return original_validate(**kwargs)

    monkeypatch.setattr(live, "validate_destructive_live_config", counting_validate)
    monkeypatch.setattr(
        live.subprocess,
        "run",
        lambda command, **kwargs: SimpleNamespace(returncode=0, stdout="", stderr=""),
    )

    _run_live_sql("select 1;", validated_config=config)
    _run_live_sql("select 2;", validated_config=config)

    assert len(validations) == 2


def test_successful_execution_logs_no_credentials_or_certificate_path(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    config = validate_destructive_live_config(**destructive_config_kwargs())
    monkeypatch.setattr(
        live.subprocess,
        "run",
        lambda command, **kwargs: SimpleNamespace(returncode=0, stdout="", stderr=""),
    )
    caplog.set_level(logging.INFO, logger="tests.test_live_supabase")

    _run_live_sql("select 1;", validated_config=config, operation="fixture")

    for message in caplog.messages:
        assert DB_PASSWORD not in message
        assert POSTGRES_DSN not in message
        assert str(TEST_CA_PATH) not in message
        assert "select 1" not in message

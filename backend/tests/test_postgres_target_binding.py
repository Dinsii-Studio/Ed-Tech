from pathlib import Path
from types import SimpleNamespace
from urllib.parse import quote, quote_plus

import pytest

import tests.test_live_supabase as live
import tests.test_postgres_migrations as local_postgres
from tests.test_live_supabase import (
    LiveTestConfigurationError,
    _resolve_postgres_connection,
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
TLS_QUERY = f"sslmode=verify-full&sslrootcert={ENCODED_TEST_CA_PATH}"
DIRECT_DSN = (
    f"postgresql://postgres:{ENCODED_DB_PASSWORD}@"
    f"db.{PROJECT_REF}.supabase.co:5432/postgres?{TLS_QUERY}"
)
POOLER_DSN = (
    f"postgresql://postgres.{PROJECT_REF}:{ENCODED_DB_PASSWORD}@"
    f"aws-0-us-east-1.pooler.supabase.com:6543/postgres?{TLS_QUERY}"
)


def with_tls(dsn: str) -> str:
    separator = "&" if "?" in dsn else "?"
    return f"{dsn}{separator}{TLS_QUERY}"


def destructive_config_kwargs(**overrides: object) -> dict[str, object]:
    kwargs: dict[str, object] = {
        "supabase_url": SUPABASE_URL,
        "supabase_anon_key": SUPABASE_ANON_KEY,
        "expected_project_ref": PROJECT_REF,
        "service_role_key": SERVICE_ROLE_KEY,
        "postgres_dsn": DIRECT_DSN,
        "psql_command": ("psql",),
        "psql_available": True,
        "live_writes_enabled": True,
        "disposable_dev_confirmed": True,
    }
    kwargs.update(overrides)
    return kwargs


@pytest.mark.parametrize(
    "host",
    [
        f"db.{PROJECT_REF}.supabase.co",
        f"DB.{PROJECT_REF}.SUPABASE.CO",
        f"db.{PROJECT_REF}.supabase.co.",
    ],
)
def test_direct_supabase_host_binds_to_expected_project(host: str) -> None:
    dsn = with_tls(f"postgresql://postgres:{ENCODED_DB_PASSWORD}@{host}:5432/postgres")

    config = validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))

    assert config.project_ref == PROJECT_REF
    connection = _resolve_postgres_connection(dsn)
    assert connection.host == f"db.{PROJECT_REF}.supabase.co"


def test_direct_supabase_connection_requires_postgres_username() -> None:
    dsn = with_tls(
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@db.{PROJECT_REF}.supabase.co:5432/postgres"
    )

    config = validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))

    assert config.project_ref == PROJECT_REF


@pytest.mark.parametrize(
    "username",
    [
        "admin",
        "postgresql",
        f"postgres.{PROJECT_REF}",
        f"postgres.{OTHER_PROJECT_REF}",
        "POSTGRES",
    ],
)
def test_direct_supabase_connection_rejects_unexpected_username(
    username: str,
) -> None:
    dsn = with_tls(
        f"postgresql://{quote(username, safe='')}:{ENCODED_DB_PASSWORD}@"
        f"db.{PROJECT_REF}.supabase.co:5432/postgres"
    )

    with pytest.raises(LiveTestConfigurationError, match="postgres database user"):
        validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))


def test_direct_supabase_connection_rejects_query_user_override() -> None:
    dsn = (
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@"
        f"db.{PROJECT_REF}.supabase.co:5432/postgres"
        f"?user=admin&{TLS_QUERY}"
    )

    with pytest.raises(LiveTestConfigurationError, match="postgres database user"):
        validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))


@pytest.mark.parametrize(
    "host",
    [
        "aws-0-us-east-1.pooler.supabase.com",
        "aws-1-ap-southeast-2.pooler.supabase.com",
        "us-east-1.pooler.supabase.com",
    ],
)
def test_pooler_host_and_username_bind_to_expected_project(host: str) -> None:
    dsn = with_tls(
        f"postgresql://postgres.{PROJECT_REF}:{ENCODED_DB_PASSWORD}@{host}:6543/postgres"
    )

    config = validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))

    assert config.project_ref == PROJECT_REF


@pytest.mark.parametrize(
    "dsn",
    [
        with_tls(
            f"postgresql://postgres:{ENCODED_DB_PASSWORD}@"
            f"db.{OTHER_PROJECT_REF}.supabase.co:5432/postgres"
        ),
        with_tls(
            f"postgresql://postgres.{OTHER_PROJECT_REF}:{ENCODED_DB_PASSWORD}@"
            "aws-0-us-east-1.pooler.supabase.com:6543/postgres"
        ),
        with_tls(
            f"postgresql://postgres:{ENCODED_DB_PASSWORD}@"
            f"db.{OTHER_PROJECT_REF}.supabase.co:5432/postgres"
            f"?host=db.{OTHER_PROJECT_REF}.supabase.co"
        ),
    ],
)
def test_dsn_project_mismatch_is_rejected(dsn: str) -> None:
    with pytest.raises(LiveTestConfigurationError) as excinfo:
        validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))

    message = str(excinfo.value)
    assert "DINSII_TEST_POSTGRES_DSN" in message
    assert "DINSII_TEST_EXPECTED_PROJECT_REF" in message
    assert OTHER_PROJECT_REF not in message
    assert DB_PASSWORD not in message


@pytest.mark.parametrize(
    "dsn",
    [
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@db.production.example.com:5432/postgres",
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@"
        f"db.{PROJECT_REF}.supabase.co.evil.example/postgres",
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@evil-db.{PROJECT_REF}.supabase.co/postgres",
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@{PROJECT_REF}.supabase.co/postgres",
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@db.{PROJECT_REF}.example.com/postgres",
    ],
)
def test_unrelated_or_lookalike_hosts_are_rejected(dsn: str) -> None:
    with pytest.raises(LiveTestConfigurationError):
        validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))


@pytest.mark.parametrize(
    "username",
    [
        "postgres",
        f"postgres.{OTHER_PROJECT_REF}",
        "admin",
    ],
)
def test_pooler_connection_rejects_unexpected_username(username: str) -> None:
    dsn = with_tls(
        f"postgresql://{quote(username, safe='')}:{ENCODED_DB_PASSWORD}@"
        "aws-0-us-east-1.pooler.supabase.com:6543/postgres"
    )

    with pytest.raises(LiveTestConfigurationError, match="postgres database user"):
        validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))


@pytest.mark.parametrize(
    "dsn",
    [
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@"
        "aws-0-us-east-1.pooler.supabase.com:6543/postgres",
        f"postgresql://postgres.{OTHER_PROJECT_REF}:{ENCODED_DB_PASSWORD}@"
        "aws-0-us-east-1.pooler.supabase.com:6543/postgres",
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@pooler.supabase.com:6543/postgres",
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@db.supabase.co:5432/postgres",
    ],
)
def test_missing_or_unsupported_project_identity_is_rejected(dsn: str) -> None:
    with pytest.raises(LiveTestConfigurationError):
        validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))


def test_query_host_override_is_part_of_effective_target() -> None:
    dsn = (
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@"
        "db.production.example.com:5432/postgres"
        f"?host=db.{PROJECT_REF}.supabase.co&{TLS_QUERY}"
    )

    connection = _resolve_postgres_connection(dsn)
    validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))

    assert connection.host == f"db.{PROJECT_REF}.supabase.co"


@pytest.mark.parametrize(
    "query",
    [
        f"host=db.{OTHER_PROJECT_REF}.supabase.co",
        "host=db.production.example.com",
        "host=a.example.com,b.example.com",
        "host=/var/run/postgresql",
        "hostaddr=203.0.113.10",
        "service=dinsii-production",
        "servicefile=/tmp/pg_service.conf",
    ],
)
def test_target_changing_query_overrides_fail_closed(query: str) -> None:
    dsn = (
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@"
        f"db.{PROJECT_REF}.supabase.co:5432/postgres?{query}&{TLS_QUERY}"
    )

    with pytest.raises(LiveTestConfigurationError) as excinfo:
        validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))

    message = str(excinfo.value)
    assert "DINSII_TEST_POSTGRES_DSN" in message
    assert DB_PASSWORD not in message


def test_repeated_host_override_uses_last_value() -> None:
    dsn = (
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@"
        f"db.{PROJECT_REF}.supabase.co:5432/postgres"
        f"?host=db.{OTHER_PROJECT_REF}.supabase.co"
        f"&host=db.{PROJECT_REF}.supabase.co"
        f"&{TLS_QUERY}"
    )

    config = validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))

    assert config.project_ref == PROJECT_REF


def test_explicit_query_overrides_apply_before_validation() -> None:
    dsn = (
        f"postgresql://postgres:wrong-password@db.production.example.com:5432/wrong"
        f"?host=db.{PROJECT_REF}.supabase.co"
        "&port=6543"
        "&user=postgres"
        "&dbname=postgres"
        f"&password={quote('override/password', safe='')}"
        f"&{TLS_QUERY}"
    )

    connection = _resolve_postgres_connection(dsn)

    assert connection.host == f"db.{PROJECT_REF}.supabase.co"
    assert connection.port == 6543
    assert connection.user == "postgres"
    assert connection.database == "postgres"
    assert connection.password == "override/password"
    assert connection.environment["PGPASSWORD"] == "override/password"
    config = validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))
    assert config.project_ref == PROJECT_REF


def test_query_user_override_is_used_for_pooler_identity() -> None:
    dsn = (
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@"
        "aws-0-us-east-1.pooler.supabase.com:6543/postgres"
        f"?user=postgres.{PROJECT_REF}&{TLS_QUERY}"
    )

    config = validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))

    assert config.project_ref == PROJECT_REF


@pytest.mark.parametrize(
    "dsn",
    [
        "not-a-postgres-uri",
        "mysql://postgres:password@db.example.test/postgres",
        "postgresql://",
        "postgresql://postgres@db.example.test",
        "postgresql://postgres@/postgres",
        f"postgresql://db.{PROJECT_REF}.supabase.co/postgres",
        f"postgresql://postgres:pw@db.{PROJECT_REF}.supabase.co:notaport/postgres",
        f"postgresql://postgres:pw@db.{PROJECT_REF}.supabase.co/postgres#fragment",
        f"postgresql://postgres:pw@db.{PROJECT_REF}.supabase.co/postgres"
        "?sslmode=require&unknown_parameter=1",
    ],
)
def test_malformed_or_unsupported_dsns_are_rejected(dsn: str) -> None:
    with pytest.raises(LiveTestConfigurationError) as excinfo:
        validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=dsn))

    message = str(excinfo.value)
    assert "DINSII_TEST_POSTGRES_DSN" in message
    assert DB_PASSWORD not in message


@pytest.mark.parametrize(
    "dsn",
    [
        f"host=db.{PROJECT_REF}.supabase.co dbname=postgres user=postgres password={DB_PASSWORD}",
        f"host=db.{PROJECT_REF}.supabase.co password={DB_PASSWORD}",
    ],
)
def test_keyword_value_connection_strings_are_rejected(dsn: str) -> None:
    with pytest.raises(LiveTestConfigurationError) as excinfo:
        _resolve_postgres_connection(dsn)

    message = str(excinfo.value)
    assert "DINSII_TEST_POSTGRES_DSN" in message
    assert "keyword/value" in message
    assert DB_PASSWORD not in message


@pytest.mark.parametrize(
    "expected_project_ref",
    [
        "",
        "   ",
        f" {PROJECT_REF}",
        f"{PROJECT_REF} ",
        PROJECT_REF.upper(),
        f"https://{PROJECT_REF}.supabase.co",
        "-foo",
        "foo-",
        "foo_bar",
        "foo..bar",
    ],
)
def test_invalid_expected_project_reference_is_rejected(
    expected_project_ref: str,
) -> None:
    with pytest.raises(LiveTestConfigurationError):
        validate_destructive_live_config(
            **destructive_config_kwargs(expected_project_ref=expected_project_ref)
        )


@pytest.mark.parametrize(
    "overrides",
    [
        {"expected_project_ref": None},
        {"expected_project_ref": ""},
        {"disposable_dev_confirmed": False},
        {"live_writes_enabled": False},
        {"service_role_key": None},
        {"postgres_dsn": "not-a-postgres-uri"},
        {
            "postgres_dsn": (
                f"postgresql://postgres:{ENCODED_DB_PASSWORD}@"
                f"db.{OTHER_PROJECT_REF}.supabase.co:5432/postgres"
            )
        },
        {"psql_available": False},
        {"psql_command": ()},
        {"supabase_url": f"https://{OTHER_PROJECT_REF}.supabase.co"},
    ],
    ids=[
        "expected-ref-missing",
        "expected-ref-blank",
        "disposable-confirmation-missing",
        "write-opt-in-missing",
        "service-role-key-missing",
        "dsn-invalid",
        "dsn-project-mismatch",
        "psql-executable-missing",
        "psql-command-missing",
        "supabase-url-mismatch",
    ],
)
def test_invalid_destructive_config_cannot_create_auth_users_or_fixtures(
    monkeypatch: pytest.MonkeyPatch,
    overrides: dict[str, object],
) -> None:
    calls: list[str] = []

    def fail_if_called(name: str):
        def record(*args: object, **kwargs: object) -> SimpleNamespace:
            calls.append(name)
            return SimpleNamespace(returncode=0, stdout="", stderr="")

        return record

    monkeypatch.setattr(live, "SUPABASE_URL", SUPABASE_URL)
    monkeypatch.setattr(live, "SUPABASE_ANON_KEY", SUPABASE_ANON_KEY)
    monkeypatch.setattr(live, "EXPECTED_PROJECT_REF", PROJECT_REF)
    monkeypatch.setattr(live, "SERVICE_ROLE_KEY", SERVICE_ROLE_KEY)
    monkeypatch.setattr(live, "POSTGRES_DSN", DIRECT_DSN)
    monkeypatch.setattr(live, "PSQL_COMMAND", ("psql",))
    monkeypatch.setattr(live, "PSQL_AVAILABLE", True)
    monkeypatch.setattr(live, "LIVE_WRITES_ENABLED", True)
    monkeypatch.setattr(live, "DISPOSABLE_DEV_CONFIRMED", True)

    attributes = {
        "supabase_url": "SUPABASE_URL",
        "expected_project_ref": "EXPECTED_PROJECT_REF",
        "service_role_key": "SERVICE_ROLE_KEY",
        "postgres_dsn": "POSTGRES_DSN",
        "psql_command": "PSQL_COMMAND",
        "psql_available": "PSQL_AVAILABLE",
        "live_writes_enabled": "LIVE_WRITES_ENABLED",
        "disposable_dev_confirmed": "DISPOSABLE_DEV_CONFIRMED",
    }
    for key, value in overrides.items():
        monkeypatch.setattr(live, attributes[key], value)

    monkeypatch.setattr(
        live,
        "_run_two_organization_isolation",
        fail_if_called("isolation"),
    )
    monkeypatch.setattr(live, "_create_auth_user", fail_if_called("auth-user"))
    monkeypatch.setattr(live, "_run_live_sql", fail_if_called("fixture-sql"))
    monkeypatch.setattr(live.subprocess, "run", fail_if_called("subprocess"))

    with pytest.raises(LiveTestConfigurationError):
        live._validate_and_run_destructive_live_test()

    assert calls == []


def test_live_psql_environment_excludes_unrelated_secrets(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sentinels = {
        "DINSII_SUPABASE_SERVICE_ROLE_KEY": "sentinel-service-role",
        "DINSII_SUPABASE_ANON_KEY": "sentinel-anon-key",
        "DINSII_SUPABASE_ACCESS_TOKEN": "sentinel-access-token",
        "DINSII_TEST_SUPABASE_SERVICE_ROLE_KEY": "sentinel-test-service-role",
        "DINSII_TEST_POSTGRES_DSN": DIRECT_DSN,
        "UNRELATED_SECRET": "sentinel-unrelated-secret",
    }
    for key, value in sentinels.items():
        monkeypatch.setenv(key, value)

    captured: dict[str, object] = {}

    def fake_run(command: list[str], **kwargs: object) -> SimpleNamespace:
        captured["command"] = command
        captured.update(kwargs)
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(live.subprocess, "run", fake_run)

    config = validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=DIRECT_DSN))
    live._run_live_sql("select 1;", validated_config=config)

    environment = captured["env"]
    assert isinstance(environment, dict)
    allowed_environment = {
        "PATH",
        "SYSTEMROOT",
        "WINDIR",
        "COMSPEC",
        "PATHEXT",
        "PGHOST",
        "PGPORT",
        "PGUSER",
        "PGPASSWORD",
        "PGDATABASE",
        "PGSSLMODE",
        "PGSSLROOTCERT",
    }
    assert set(environment) <= allowed_environment
    assert {"PGHOST", "PGUSER", "PGPASSWORD", "PGDATABASE"} <= set(environment)
    for key in sentinels:
        assert key not in environment
    for secret in sentinels.values():
        assert all(secret not in value for value in environment.values())
    assert DIRECT_DSN not in environment.values()


def test_local_psql_keeps_dsn_out_of_argv_and_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sentinels = {
        "DINSII_SUPABASE_SERVICE_ROLE_KEY": "sentinel-service-role",
        "DINSII_SUPABASE_ANON_KEY": "sentinel-anon-key",
        "DINSII_SUPABASE_ACCESS_TOKEN": "sentinel-access-token",
        "UNRELATED_SECRET": "sentinel-unrelated-secret",
    }
    for key, value in sentinels.items():
        monkeypatch.setenv(key, value)

    local_dsn = (
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@localhost:55432/disposable?sslmode=disable"
    )
    monkeypatch.setattr(local_postgres, "LOCAL_POSTGRES_DSN", local_dsn)
    monkeypatch.setattr(local_postgres, "LOCAL_POSTGRES_EXPECTED_HOST", None)
    monkeypatch.setattr(local_postgres, "LOCAL_WRITES_ENABLED", True)
    monkeypatch.setattr(local_postgres, "LOCAL_DISPOSABLE_CONFIRMED", True)
    monkeypatch.setattr(local_postgres, "PSQL_COMMAND", ["psql"])
    monkeypatch.setattr(local_postgres, "PSQL_AVAILABLE", True)

    captured: dict[str, object] = {}

    def fake_run(command: list[str], **kwargs: object) -> SimpleNamespace:
        captured["command"] = command
        captured.update(kwargs)
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(local_postgres.subprocess, "run", fake_run)

    local_postgres.run_psql("select 1;")

    command = captured["command"]
    assert isinstance(command, list)
    command_text = " ".join(command)
    assert DB_PASSWORD not in command_text
    assert ENCODED_DB_PASSWORD not in command_text
    assert local_dsn not in command_text
    assert "postgresql://" not in command_text
    assert "-d" not in command
    assert command[0] == "psql"
    assert "-X" in command
    assert "-q" in command
    assert "-w" in command
    assert "-A" in command
    assert "-t" in command
    assert "ON_ERROR_STOP=1" in command
    assert captured["input"] == "select 1;"

    environment = captured["env"]
    assert isinstance(environment, dict)
    allowed_environment = {
        "PATH",
        "SYSTEMROOT",
        "WINDIR",
        "COMSPEC",
        "PATHEXT",
        "PGHOST",
        "PGPORT",
        "PGUSER",
        "PGPASSWORD",
        "PGDATABASE",
        "PGSSLMODE",
    }
    assert set(environment) <= allowed_environment
    assert {"PGHOST", "PGUSER", "PGPASSWORD", "PGDATABASE"} <= set(environment)
    assert environment["PGHOST"] == "localhost"
    assert environment["PGSSLMODE"] == "disable"
    for key in sentinels:
        assert key not in environment
    for secret in sentinels.values():
        assert all(secret not in value for value in environment.values())


def test_local_psql_error_redacts_dsn_and_password(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    local_dsn = (
        f"postgresql://postgres:{ENCODED_DB_PASSWORD}@localhost:55432/disposable?sslmode=disable"
    )
    monkeypatch.setattr(local_postgres, "LOCAL_POSTGRES_DSN", local_dsn)
    monkeypatch.setattr(local_postgres, "LOCAL_POSTGRES_EXPECTED_HOST", None)
    monkeypatch.setattr(local_postgres, "LOCAL_WRITES_ENABLED", True)
    monkeypatch.setattr(local_postgres, "LOCAL_DISPOSABLE_CONFIRMED", True)
    monkeypatch.setattr(local_postgres, "PSQL_COMMAND", ["psql"])
    monkeypatch.setattr(local_postgres, "PSQL_AVAILABLE", True)

    def fake_run(command: list[str], **kwargs: object) -> SimpleNamespace:
        return SimpleNamespace(
            returncode=1,
            stdout="",
            stderr=(
                f"could not connect using {local_dsn} with "
                f"raw={DB_PASSWORD} encoded={ENCODED_DB_PASSWORD} "
                f"encoded_lower={ENCODED_DB_PASSWORD.lower()} "
                f"plus={quote_plus(DB_PASSWORD)}"
            ),
        )

    monkeypatch.setattr(local_postgres.subprocess, "run", fake_run)

    with pytest.raises(RuntimeError) as excinfo:
        local_postgres.run_psql("select 1;")

    message = str(excinfo.value)
    assert DB_PASSWORD not in message
    assert ENCODED_DB_PASSWORD not in message
    assert ENCODED_DB_PASSWORD.lower() not in message
    assert quote_plus(DB_PASSWORD) not in message
    assert local_dsn not in message
    assert "[redacted-password]" in message
    assert "[redacted-dsn]" in message


def test_live_psql_error_redacts_raw_and_percent_encoded_password(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fake_run(command: list[str], **kwargs: object) -> SimpleNamespace:
        return SimpleNamespace(
            returncode=1,
            stdout="",
            stderr=(
                f"connection failed for {DIRECT_DSN} "
                f"raw={DB_PASSWORD} encoded={ENCODED_DB_PASSWORD} "
                f"encoded_lower={ENCODED_DB_PASSWORD.lower()} "
                f"plus={quote_plus(DB_PASSWORD)}"
            ),
        )

    monkeypatch.setattr(live.subprocess, "run", fake_run)

    config = validate_destructive_live_config(**destructive_config_kwargs(postgres_dsn=DIRECT_DSN))
    with pytest.raises(RuntimeError) as excinfo:
        live._run_live_sql(
            "select 1;",
            operation="fixture",
            validated_config=config,
        )

    message = str(excinfo.value)
    assert DB_PASSWORD not in message
    assert ENCODED_DB_PASSWORD not in message
    assert ENCODED_DB_PASSWORD.lower() not in message
    assert quote_plus(DB_PASSWORD) not in message
    assert DIRECT_DSN not in message
    assert "[redacted-password]" in message
    assert "[redacted-dsn]" in message

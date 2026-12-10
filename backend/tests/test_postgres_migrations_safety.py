import os
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

import tests.test_postgres_migrations as local_postgres
from tests.test_postgres_migrations import (
    LOCAL_POSTGRES_ALLOW_WRITES_ENV,
    LOCAL_POSTGRES_CONFIRM_DISPOSABLE_ENV,
    LOCAL_POSTGRES_DSN_ENV,
    LOCAL_POSTGRES_EXPECTED_HOST_ENV,
    LocalPostgresTestConfig,
    LocalPostgresTestConfigurationError,
    validate_local_postgres_test_config,
)

ROOT = Path(__file__).resolve().parents[1]
VALID_LOCAL_DSN = "postgresql://postgres:local-password@localhost:55432/disposable"
PROJECT_REF = "abcdefghijklmnopqrst"


def validation_kwargs(**overrides: object) -> dict[str, object]:
    kwargs: dict[str, object] = {
        "postgres_dsn": VALID_LOCAL_DSN,
        "psql_command": ("psql",),
        "psql_available": True,
        "allow_writes": True,
        "disposable_confirmed": True,
        "expected_host": None,
    }
    kwargs.update(overrides)
    return kwargs


def configure_local_run(
    monkeypatch: pytest.MonkeyPatch,
    **overrides: object,
) -> list[list[str]]:
    values: dict[str, object] = {
        "LOCAL_POSTGRES_DSN": VALID_LOCAL_DSN,
        "LOCAL_POSTGRES_EXPECTED_HOST": None,
        "PSQL_COMMAND": ["psql"],
        "PSQL_AVAILABLE": True,
        "LOCAL_WRITES_ENABLED": True,
        "LOCAL_DISPOSABLE_CONFIRMED": True,
    }
    values.update(overrides)
    for name, value in values.items():
        monkeypatch.setattr(local_postgres, name, value)

    calls: list[list[str]] = []

    def fake_run(command: list[str], **kwargs: object) -> SimpleNamespace:
        calls.append(command)
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(local_postgres.subprocess, "run", fake_run)
    return calls


def test_local_migration_test_is_skipped_by_default() -> None:
    environment = os.environ.copy()
    for name in (
        LOCAL_POSTGRES_DSN_ENV,
        LOCAL_POSTGRES_ALLOW_WRITES_ENV,
        LOCAL_POSTGRES_CONFIRM_DISPOSABLE_ENV,
        LOCAL_POSTGRES_EXPECTED_HOST_ENV,
    ):
        environment.pop(name, None)

    result = subprocess.run(
        [
            sys.executable,
            "-m",
            "pytest",
            "-q",
            "--no-header",
            "-p",
            "no:cacheprovider",
            "-p",
            "no:asyncio",
            "tests/test_postgres_migrations.py",
        ],
        cwd=ROOT,
        env=environment,
        text=True,
        capture_output=True,
        check=False,
    )

    assert result.returncode == 0, result.stdout + result.stderr
    assert "skipped" in result.stdout.lower()


def test_valid_local_disposable_configuration_is_accepted() -> None:
    config = validate_local_postgres_test_config(**validation_kwargs())

    assert isinstance(config, LocalPostgresTestConfig)
    assert config.postgres_dsn == VALID_LOCAL_DSN
    assert config.psql_command == ("psql",)
    assert config.connection.host == "localhost"
    assert config.connection.database == "disposable"


@pytest.mark.parametrize(
    ("host", "dsn"),
    [
        (
            "localhost",
            "postgresql://postgres:local-password@localhost:55432/disposable",
        ),
        (
            "127.0.0.1",
            "postgresql://postgres:local-password@127.0.0.1:55432/disposable",
        ),
        (
            "::1",
            "postgresql://postgres:local-password@[::1]:55432/disposable",
        ),
    ],
    ids=["localhost", "ipv4-loopback", "ipv6-loopback"],
)
def test_loopback_targets_are_accepted(host: str, dsn: str) -> None:
    config = validate_local_postgres_test_config(**validation_kwargs(postgres_dsn=dsn))

    assert config.connection.host == host


@pytest.mark.parametrize(
    "host",
    [
        "db.example.com",
        "db.production.example.com",
        "prod-postgres.internal.example.com",
        "10.0.0.5",
        "192.168.1.20",
    ],
    ids=[
        "arbitrary-external",
        "production-like",
        "internal-production",
        "private-ipv4",
        "private-ipv4-second",
    ],
)
def test_unapproved_non_loopback_hosts_are_rejected(host: str) -> None:
    dsn = f"postgresql://postgres:local-password@{host}:55432/disposable"

    with pytest.raises(
        LocalPostgresTestConfigurationError,
        match=LOCAL_POSTGRES_EXPECTED_HOST_ENV,
    ):
        validate_local_postgres_test_config(**validation_kwargs(postgres_dsn=dsn))


@pytest.mark.parametrize(
    "host",
    [
        f"db.{PROJECT_REF}.supabase.co",
        "aws-0-us-east-1.pooler.supabase.com",
    ],
    ids=["supabase-direct", "supabase-pooler"],
)
def test_supabase_hosts_are_rejected_even_when_explicitly_approved(
    host: str,
) -> None:
    dsn = f"postgresql://postgres:password@{host}:5432/postgres"

    with pytest.raises(
        LocalPostgresTestConfigurationError,
        match="Supabase-hosted endpoint",
    ):
        validate_local_postgres_test_config(
            **validation_kwargs(postgres_dsn=dsn, expected_host=host)
        )


def test_explicitly_approved_remote_hostname_is_accepted() -> None:
    dsn = "postgresql://postgres:local-password@db.disposable.example.test:55432/disposable"

    config = validate_local_postgres_test_config(
        **validation_kwargs(
            postgres_dsn=dsn,
            expected_host="DB.Disposable.Example.Test.",
        )
    )

    assert config.connection.host == "db.disposable.example.test"


@pytest.mark.parametrize(
    ("dsn_host", "expected_host"),
    [
        ("db.approved.example.test", "db.unexpected.example.test"),
        ("localhost", "db.approved.example.test"),
    ],
    ids=["remote-mismatch", "loopback-versus-remote-expected"],
)
def test_expected_hostname_mismatch_is_rejected(
    dsn_host: str,
    expected_host: str,
) -> None:
    dsn = f"postgresql://postgres:local-password@{dsn_host}:55432/disposable"

    with pytest.raises(
        LocalPostgresTestConfigurationError,
        match=LOCAL_POSTGRES_EXPECTED_HOST_ENV,
    ):
        validate_local_postgres_test_config(
            **validation_kwargs(
                postgres_dsn=dsn,
                expected_host=expected_host,
            )
        )


def test_unexpected_remote_hostname_is_rejected() -> None:
    dsn = "postgresql://postgres:local-password@db.unexpected.example.test:55432/disposable"

    with pytest.raises(
        LocalPostgresTestConfigurationError,
        match=LOCAL_POSTGRES_EXPECTED_HOST_ENV,
    ):
        validate_local_postgres_test_config(
            **validation_kwargs(
                postgres_dsn=dsn,
                expected_host="db.approved.example.test",
            )
        )


def test_query_host_override_cannot_bypass_default_allowlist() -> None:
    dsn = (
        "postgresql://postgres:local-password@localhost:55432/disposable"
        "?host=db.unapproved.example.test"
    )

    with pytest.raises(
        LocalPostgresTestConfigurationError,
        match=LOCAL_POSTGRES_EXPECTED_HOST_ENV,
    ):
        validate_local_postgres_test_config(**validation_kwargs(postgres_dsn=dsn))


def test_query_host_override_is_validated_as_effective_target() -> None:
    dsn = (
        "postgresql://postgres:local-password@"
        "db.approved.example.test:55432/disposable"
        "?host=db.unexpected.example.test"
    )

    with pytest.raises(
        LocalPostgresTestConfigurationError,
        match=LOCAL_POSTGRES_EXPECTED_HOST_ENV,
    ):
        validate_local_postgres_test_config(
            **validation_kwargs(
                postgres_dsn=dsn,
                expected_host="db.approved.example.test",
            )
        )


def test_query_host_override_to_approved_remote_host_is_accepted() -> None:
    dsn = (
        "postgresql://postgres:local-password@localhost:55432/disposable"
        "?host=db.approved.example.test"
    )

    config = validate_local_postgres_test_config(
        **validation_kwargs(
            postgres_dsn=dsn,
            expected_host="db.approved.example.test",
        )
    )

    assert config.connection.host == "db.approved.example.test"


@pytest.mark.parametrize(
    "expected_host",
    [
        "https://db.disposable.example.test",
        "db.disposable.example.test:5432",
        "db.disposable.example.test,db.other.example.test",
        "*.example.test",
        "/var/run/postgresql",
        "db disposable example test",
    ],
    ids=[
        "url",
        "host-and-port",
        "host-list",
        "wildcard",
        "socket-path",
        "whitespace",
    ],
)
def test_invalid_expected_host_configuration_is_rejected(
    expected_host: str,
) -> None:
    dsn = "postgresql://postgres:local-password@db.disposable.example.test:55432/disposable"

    with pytest.raises(LocalPostgresTestConfigurationError):
        validate_local_postgres_test_config(
            **validation_kwargs(
                postgres_dsn=dsn,
                expected_host=expected_host,
            )
        )


def test_missing_expected_remote_hostname_prevents_subprocess_execution(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = configure_local_run(
        monkeypatch,
        LOCAL_POSTGRES_DSN=(
            "postgresql://postgres:local-password@db.disposable.example.test:55432/disposable"
        ),
        LOCAL_POSTGRES_EXPECTED_HOST=None,
    )

    with pytest.raises(
        LocalPostgresTestConfigurationError,
        match=LOCAL_POSTGRES_EXPECTED_HOST_ENV,
    ):
        local_postgres.run_psql("select 1;")

    assert calls == []


def test_local_configuration_never_falls_back_to_live_dsn(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv(
        "DINSII_TEST_POSTGRES_DSN",
        f"postgresql://postgres:password@db.{PROJECT_REF}.supabase.co:5432/postgres",
    )

    with pytest.raises(
        LocalPostgresTestConfigurationError,
        match=LOCAL_POSTGRES_DSN_ENV,
    ):
        validate_local_postgres_test_config(**validation_kwargs(postgres_dsn=None))


def test_missing_confirmation_prevents_subprocess_execution(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = configure_local_run(monkeypatch, LOCAL_DISPOSABLE_CONFIRMED=False)

    with pytest.raises(
        LocalPostgresTestConfigurationError,
        match=LOCAL_POSTGRES_CONFIRM_DISPOSABLE_ENV,
    ):
        local_postgres.run_psql("select 1;")

    assert calls == []


def test_missing_write_opt_in_prevents_subprocess_execution(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = configure_local_run(monkeypatch, LOCAL_WRITES_ENABLED=False)

    with pytest.raises(
        LocalPostgresTestConfigurationError,
        match=LOCAL_POSTGRES_ALLOW_WRITES_ENV,
    ):
        local_postgres.run_psql("select 1;")

    assert calls == []


@pytest.mark.parametrize(
    "host",
    [
        f"db.{PROJECT_REF}.supabase.co",
        "aws-0-us-east-1.pooler.supabase.com",
        "supabase.co",
        "project.supabase.com",
    ],
)
def test_hosted_supabase_endpoint_is_rejected(
    monkeypatch: pytest.MonkeyPatch,
    host: str,
) -> None:
    calls = configure_local_run(
        monkeypatch,
        LOCAL_POSTGRES_DSN=f"postgresql://postgres:password@{host}:5432/postgres",
    )

    with pytest.raises(
        LocalPostgresTestConfigurationError,
        match="Supabase-hosted endpoint",
    ):
        local_postgres.run_psql("select 1;")

    assert calls == []


@pytest.mark.parametrize(
    "postgres_dsn",
    [
        "not-a-postgres-uri",
        "mysql://postgres:password@localhost:3306/disposable",
        "postgresql://",
        "postgresql://postgres@localhost",
        "postgresql://postgres@/disposable",
        "postgresql://postgres:password@localhost:notaport/disposable",
        "postgresql://postgres:password@localhost/disposable#fragment",
        ("postgresql://postgres:password@localhost/disposable?unknown_parameter=1"),
    ],
)
def test_malformed_local_dsn_is_rejected_before_subprocess(
    monkeypatch: pytest.MonkeyPatch,
    postgres_dsn: str,
) -> None:
    calls = configure_local_run(monkeypatch, LOCAL_POSTGRES_DSN=postgres_dsn)

    with pytest.raises(LocalPostgresTestConfigurationError):
        local_postgres.run_psql("select 1;")

    assert calls == []


@pytest.mark.parametrize(
    "overrides",
    [
        {"LOCAL_WRITES_ENABLED": False},
        {"LOCAL_DISPOSABLE_CONFIRMED": False},
        {"LOCAL_POSTGRES_DSN": None},
        {"LOCAL_POSTGRES_DSN": "not-a-postgres-uri"},
        {
            "LOCAL_POSTGRES_DSN": (
                f"postgresql://postgres:password@db.{PROJECT_REF}.supabase.co:5432/postgres"
            )
        },
        {
            "LOCAL_POSTGRES_DSN": (
                "postgresql://postgres:password@db.unapproved.example.test:5432/disposable"
            )
        },
        {
            "LOCAL_POSTGRES_DSN": (
                "postgresql://postgres:password@db.approved.example.test:5432/disposable"
            ),
            "LOCAL_POSTGRES_EXPECTED_HOST": "db.unexpected.example.test",
        },
        {
            "LOCAL_POSTGRES_DSN": (
                "postgresql://postgres:password@localhost:5432/disposable"
                "?host=db.unapproved.example.test"
            )
        },
        {
            "LOCAL_POSTGRES_DSN": (
                "postgresql://postgres:password@db.approved.example.test:5432/disposable"
            ),
            "LOCAL_POSTGRES_EXPECTED_HOST": "*.example.test",
        },
        {"PSQL_COMMAND": []},
        {"PSQL_AVAILABLE": False},
    ],
    ids=[
        "write-opt-in-disabled",
        "disposable-confirmation-missing",
        "local-dsn-missing",
        "local-dsn-malformed",
        "local-dsn-supabase-hosted",
        "remote-host-without-expected-host",
        "remote-host-mismatch",
        "query-host-override-unapproved",
        "invalid-expected-host",
        "psql-command-missing",
        "psql-executable-missing",
    ],
)
def test_invalid_configuration_cannot_execute_bootstrap_sql_or_migrations(
    monkeypatch: pytest.MonkeyPatch,
    overrides: dict[str, object],
) -> None:
    calls = configure_local_run(monkeypatch, **overrides)

    with pytest.raises(LocalPostgresTestConfigurationError):
        local_postgres.test_postgres_migrations_enforce_security_contract()

    assert calls == []

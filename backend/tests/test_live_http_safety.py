"""Focused safety tests for live HTTP destinations and psql command configuration."""

from pathlib import Path
from types import SimpleNamespace
from urllib.parse import quote

import pytest

import tests.test_live_supabase as live
from tests.test_live_supabase import (
    LiveHttpConfig,
    LiveTestConfigurationError,
    validate_live_http_configuration,
)


@pytest.fixture(autouse=True)
def resolve_psql_without_installation(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep configuration tests hermetic without installing a psql client."""
    monkeypatch.setattr(live, "_which_psql", lambda executable, path=None: executable)


PROJECT_REF = "abcdefghijklmnopqrst"
OTHER_PROJECT_REF = "zyxwvutsrqponmlkjihg"
SUPABASE_URL = f"https://{PROJECT_REF}.supabase.co"
ANON_KEY = "anon-key-placeholder"
SERVICE_ROLE_KEY = "service-role-key-placeholder"
ACCESS_TOKEN = "access-token-placeholder"
TEST_CA_PATH = Path(__file__).resolve().parent / "fixtures" / "test-ca-cert.pem"
DIRECT_DSN = (
    f"postgresql://postgres:{quote('db-password', safe='')}@"
    f"db.{PROJECT_REF}.supabase.co:5432/postgres"
    f"?sslmode=verify-full&sslrootcert={quote(str(TEST_CA_PATH), safe='')}"
)


class _CountingHttpClient:
    """A context-managed HTTP client that records requests instead of sending."""

    def __init__(self, registry: list["_CountingHttpClient"], status_code: int):
        self.requests: list[dict[str, object]] = []
        self._status_code = status_code
        registry.append(self)

    def __enter__(self) -> "_CountingHttpClient":
        return self

    def __exit__(self, *args: object) -> bool:
        return False

    def _respond(self, method: str, url: str, **kwargs: object) -> SimpleNamespace:
        self.requests.append({"method": method, "url": url, **kwargs})
        return SimpleNamespace(
            status_code=self._status_code,
            raise_for_status=lambda: None,
            json=lambda: {},
        )

    def get(self, url: str, **kwargs: object) -> SimpleNamespace:
        return self._respond("GET", url, **kwargs)

    def post(self, url: str, **kwargs: object) -> SimpleNamespace:
        return self._respond("POST", url, **kwargs)

    def delete(self, url: str, **kwargs: object) -> SimpleNamespace:
        return self._respond("DELETE", url, **kwargs)


def install_http_recorder(
    monkeypatch: pytest.MonkeyPatch, *, status_code: int = 401
) -> list[_CountingHttpClient]:
    registry: list[_CountingHttpClient] = []

    def factory(timeout: float = 30.0) -> _CountingHttpClient:
        return _CountingHttpClient(registry, status_code)

    monkeypatch.setattr(live, "_http_client", factory)
    return registry


def set_live_settings(
    monkeypatch: pytest.MonkeyPatch,
    *,
    url: str = SUPABASE_URL,
    expected_ref: str = PROJECT_REF,
    anon_key: str = ANON_KEY,
    access_token: str = "",
) -> None:
    monkeypatch.setattr(live, "SUPABASE_URL", url)
    monkeypatch.setattr(live, "EXPECTED_PROJECT_REF", expected_ref)
    monkeypatch.setattr(live, "SUPABASE_ANON_KEY", anon_key)
    monkeypatch.setattr(live, "TEST_ACCESS_TOKEN", access_token)


def all_request_urls(clients: list[_CountingHttpClient]) -> list[str]:
    return [str(request["url"]) for client in clients for request in client.requests]


@pytest.mark.parametrize(
    "url",
    [
        "not-a-url",
        f"https://{PROJECT_REF}.example.com",
        f"http://{PROJECT_REF}.supabase.co",
        f"https://{PROJECT_REF}.supabase.co:8443",
        f"https://{PROJECT_REF}.supabase.co/rest/v1",
        f"https://{PROJECT_REF}.supabase.co?redirect=1",
        f"https://{PROJECT_REF}.supabase.co#fragment",
        f"https://user:password@{PROJECT_REF}.supabase.co",
        "http://localhost:54321",
        "http://127.0.0.1:54321",
        "http://[::1]:54321",
        "https://.supabase.co",
        "https://evil-db.supabase.co",
    ],
)
def test_invalid_or_untrusted_urls_result_in_zero_http_calls(
    monkeypatch: pytest.MonkeyPatch,
    url: str,
) -> None:
    set_live_settings(monkeypatch, url=url, access_token=ACCESS_TOKEN)
    clients = install_http_recorder(monkeypatch, status_code=401)

    with pytest.raises(LiveTestConfigurationError):
        live.test_live_anonymous_postgrest_access_is_denied()

    assert clients == []
    assert all_request_urls(clients) == []


@pytest.mark.parametrize(
    ("url", "expected_ref"),
    [
        (SUPABASE_URL, f" {PROJECT_REF}"),
        (SUPABASE_URL, f"{PROJECT_REF} "),
        (SUPABASE_URL, PROJECT_REF.upper()),
        (SUPABASE_URL, ""),
        (SUPABASE_URL, None),
        (f"https://{OTHER_PROJECT_REF}.supabase.co", PROJECT_REF),
        (SUPABASE_URL, OTHER_PROJECT_REF),
    ],
    ids=[
        "leading-whitespace-ref",
        "trailing-whitespace-ref",
        "uppercase-ref",
        "blank-ref",
        "missing-ref",
        "wrong-project-url",
        "wrong-expected-ref",
    ],
)
def test_missing_or_mismatched_expected_reference_results_in_zero_http_calls(
    monkeypatch: pytest.MonkeyPatch,
    url: str,
    expected_ref: str | None,
) -> None:
    set_live_settings(monkeypatch, url=url, expected_ref=expected_ref)
    clients = install_http_recorder(monkeypatch, status_code=200)

    with pytest.raises((LiveTestConfigurationError, pytest.skip.Exception)):
        live.test_live_token_identity_and_membership_read()

    assert clients == []


def test_absent_configuration_skips_without_http_calls(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    set_live_settings(monkeypatch, url="", expected_ref="", anon_key="")
    clients = install_http_recorder(monkeypatch, status_code=401)

    with pytest.raises(pytest.skip.Exception):
        live.test_live_anonymous_postgrest_access_is_denied()

    assert clients == []


def test_absent_access_token_skips_without_http_calls(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    set_live_settings(monkeypatch, access_token="")
    clients = install_http_recorder(monkeypatch, status_code=200)

    with pytest.raises(pytest.skip.Exception):
        live.test_live_token_identity_and_membership_read()

    assert clients == []


def test_readiness_is_not_the_security_boundary(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    set_live_settings(monkeypatch, url=f"https://{OTHER_PROJECT_REF}.supabase.co")

    # Every setting is present, so the readiness check reports ready...
    assert live._missing_live_http_settings() == ()
    # ...but validation still fails closed before any request.
    with pytest.raises(LiveTestConfigurationError):
        live.validate_live_http_configuration(
            supabase_url=live.SUPABASE_URL,
            expected_project_ref=live.EXPECTED_PROJECT_REF,
            anon_key=live.SUPABASE_ANON_KEY,
        )


def test_valid_configuration_targets_only_the_validated_url(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    set_live_settings(monkeypatch)
    clients = install_http_recorder(monkeypatch, status_code=401)

    live.test_live_anonymous_postgrest_access_is_denied()

    assert len(clients) == 1
    assert all_request_urls(clients) == [f"{SUPABASE_URL}/rest/v1/batches"]
    validated = validate_live_http_configuration(
        supabase_url=SUPABASE_URL,
        expected_project_ref=PROJECT_REF,
        anon_key=ANON_KEY,
    )
    assert isinstance(validated, LiveHttpConfig)
    assert validated.supabase_url == SUPABASE_URL
    request = clients[0].requests[0]
    assert str(request["url"]).startswith(f"{validated.supabase_url}/")


def test_read_only_requests_use_only_the_validated_url(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    set_live_settings(monkeypatch, access_token=ACCESS_TOKEN)
    clients = install_http_recorder(monkeypatch, status_code=200)

    live.test_live_token_identity_and_membership_read()

    assert len(clients) == 1
    assert all_request_urls(clients) == [
        f"{SUPABASE_URL}/auth/v1/user",
        f"{SUPABASE_URL}/rest/v1/organizations",
    ]
    for request in clients[0].requests:
        headers = request["headers"]
        assert isinstance(headers, dict)
        assert headers["apikey"] == ANON_KEY
        assert headers["Authorization"] == f"Bearer {ACCESS_TOKEN}"


def test_access_token_is_not_sent_when_url_validation_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    set_live_settings(
        monkeypatch,
        url="https://untrusted.example.com",
        access_token=ACCESS_TOKEN,
    )
    clients = install_http_recorder(monkeypatch, status_code=200)

    with pytest.raises(LiveTestConfigurationError):
        live.test_live_token_identity_and_membership_read()

    assert clients == []


def test_destructive_validation_fails_before_http_or_subprocess(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    set_live_settings(
        monkeypatch,
        url=f"https://{OTHER_PROJECT_REF}.supabase.co",
        access_token="",
    )
    monkeypatch.setattr(live, "SERVICE_ROLE_KEY", SERVICE_ROLE_KEY)
    monkeypatch.setattr(live, "POSTGRES_DSN", DIRECT_DSN)
    monkeypatch.setattr(live, "PSQL_COMMAND", ("psql",))
    monkeypatch.setattr(live, "PSQL_COMMAND_ERROR", None)
    monkeypatch.setattr(live, "PSQL_AVAILABLE", True)
    monkeypatch.setattr(live, "LIVE_WRITES_ENABLED", True)
    monkeypatch.setattr(live, "DISPOSABLE_DEV_CONFIRMED", True)

    clients = install_http_recorder(monkeypatch, status_code=200)
    executions: list[object] = []

    def fail_if_called(*args: object, **kwargs: object) -> None:
        executions.append(args)

    monkeypatch.setattr(live, "_run_live_sql", fail_if_called)
    monkeypatch.setattr(live, "_create_auth_user", fail_if_called)
    monkeypatch.setattr(live.subprocess, "run", fail_if_called)

    with pytest.raises(LiveTestConfigurationError):
        live._validate_and_run_destructive_live_test()

    assert clients == []
    assert executions == []


def test_destructive_configuration_rejects_missing_service_role_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with pytest.raises(LiveTestConfigurationError, match="DINSII_TEST_SUPABASE_SERVICE_ROLE_KEY"):
        validate_live_http_configuration(
            supabase_url=SUPABASE_URL,
            expected_project_ref=PROJECT_REF,
            anon_key=ANON_KEY,
            service_role_key=None,
            require_service_role_key=True,
        )


@pytest.mark.parametrize(
    "access_token",
    ["", "   ", "token with space", "token\tvalue"],
    ids=["empty", "blank", "space", "tab"],
)
def test_invalid_access_tokens_are_rejected(access_token: str) -> None:
    with pytest.raises(LiveTestConfigurationError):
        validate_live_http_configuration(
            supabase_url=SUPABASE_URL,
            expected_project_ref=PROJECT_REF,
            anon_key=ANON_KEY,
            access_token=access_token,
            require_access_token=True,
        )


###############################################################################
# psql command configuration
###############################################################################


@pytest.mark.parametrize(
    "setting",
    [
        "",
        "   ",
        "psql -h evil.example.test",
        "psql -p 5432",
        "psql -U postgres",
        "psql -d other",
        "psql -c 'select 1'",
        "psql -f /tmp/other.sql",
        "psql --command=select 1",
        "psql --file=/tmp/other.sql",
        "psql postgresql://user:password@host/database",
        "-h",
        "--command=select 1",
        "psql; rm -rf /",
    ],
)
def test_psql_command_setting_rejects_extra_arguments(setting: str) -> None:
    with pytest.raises(LiveTestConfigurationError):
        live._parse_psql_command_setting(setting)


def test_psql_command_setting_accepts_a_single_executable() -> None:
    assert live._parse_psql_command_setting("psql") == ("psql",)
    assert live._parse_psql_command_setting('"C:/Program Files/psql.exe"') == (
        "C:/Program Files/psql.exe",
    )


@pytest.mark.parametrize(
    "command",
    [
        ("psql",),
        ("/usr/local/bin/psql",),
    ],
)
def test_single_executable_configuration_is_accepted(
    command: tuple[str, ...],
) -> None:
    assert live._validate_psql_configuration(command, True) == command


@pytest.mark.parametrize(
    "command",
    [
        ("psql", "-h", "evil.example.test"),
        ("psql", "-p", "6543"),
        ("psql", "-U", "admin"),
        ("psql", "-d", "other"),
        ("psql", "-c", "select 1"),
        ("psql", "-f", "/tmp/other.sql"),
        ("psql", "--command=select 1"),
        ("-h",),
        ("postgresql://user:password@host/database",),
        (),
    ],
)
def test_psql_configuration_rejects_extra_arguments(
    command: tuple[str, ...],
) -> None:
    with pytest.raises(LiveTestConfigurationError):
        live._validate_psql_configuration(command, True)


def psql_config_kwargs(**overrides: object) -> dict[str, object]:
    kwargs: dict[str, object] = {
        "supabase_url": SUPABASE_URL,
        "supabase_anon_key": ANON_KEY,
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


def test_subprocess_argv_is_exactly_executable_plus_safety_arguments(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, object] = {}

    def fake_run(command: list[str], **kwargs: object) -> SimpleNamespace:
        captured["command"] = command
        captured.update(kwargs)
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(live.subprocess, "run", fake_run)
    config = live.validate_destructive_live_config(**psql_config_kwargs())

    live._run_live_sql("select 1;", validated_config=config)

    assert captured["command"] == [
        "psql",
        "-X",
        "-q",
        "-w",
        "-v",
        "ON_ERROR_STOP=1",
    ]
    assert captured["input"] == "select 1;"
    environment = captured["env"]
    assert isinstance(environment, dict)
    assert environment["PGHOST"] == f"db.{PROJECT_REF}.supabase.co"
    assert environment["PGPORT"] == "5432"
    assert environment["PGUSER"] == "postgres"
    assert environment["PGDATABASE"] == "postgres"
    assert environment["PGPASSWORD"] == "db-password"
    assert environment["PGSSLMODE"] == "verify-full"


@pytest.mark.parametrize(
    "injected_command",
    [
        ("psql", "-h", "evil.example.test"),
        ("psql", "-p", "6543"),
        ("psql", "-U", "admin"),
        ("psql", "-d", "other"),
        ("psql", "-c", "select 1"),
        ("psql", "-f", "/tmp/other.sql"),
    ],
)
def test_tampered_psql_command_cannot_reach_subprocess(
    monkeypatch: pytest.MonkeyPatch,
    injected_command: tuple[str, ...],
) -> None:
    runs: list[list[str]] = []

    def fake_run(command: list[str], **kwargs: object) -> SimpleNamespace:
        runs.append(command)
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(live.subprocess, "run", fake_run)
    config = live.validate_destructive_live_config(**psql_config_kwargs())
    config.psql_command = injected_command

    with pytest.raises(LiveTestConfigurationError):
        live._run_live_sql("select 1;", validated_config=config)

    assert runs == []


def test_psql_arguments_cannot_override_validated_pg_settings(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("PGHOST", "evil.example.test")
    monkeypatch.setenv("PGSSLMODE", "disable")
    monkeypatch.setenv("PGSSLROOTCERT", "/nonexistent/other-ca.pem")
    captured: dict[str, object] = {}

    def fake_run(command: list[str], **kwargs: object) -> SimpleNamespace:
        captured["command"] = command
        captured.update(kwargs)
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(live.subprocess, "run", fake_run)
    config = live.validate_destructive_live_config(**psql_config_kwargs())

    live._run_live_sql("select 1;", validated_config=config)

    environment = captured["env"]
    assert isinstance(environment, dict)
    assert environment["PGHOST"] == f"db.{PROJECT_REF}.supabase.co"
    assert environment["PGSSLMODE"] == "verify-full"
    assert environment["PGSSLROOTCERT"] == str(TEST_CA_PATH)
    assert "evil.example.test" not in environment.values()


###############################################################################
# Strict Supabase URL input
###############################################################################


@pytest.mark.parametrize(
    "url",
    [
        f" {SUPABASE_URL}",
        f"{SUPABASE_URL} ",
        f"\t{SUPABASE_URL}",
        f"{SUPABASE_URL}\t",
        f"\n{SUPABASE_URL}",
        f"{SUPABASE_URL}\n",
        f"{SUPABASE_URL}\r\n",
        f"\r\n{SUPABASE_URL}",
    ],
    ids=[
        "leading-space",
        "trailing-space",
        "leading-tab",
        "trailing-tab",
        "leading-newline",
        "trailing-newline",
        "trailing-crlf",
        "leading-crlf",
    ],
)
def test_whitespace_padded_urls_are_rejected_before_http(
    monkeypatch: pytest.MonkeyPatch,
    url: str,
) -> None:
    set_live_settings(monkeypatch, url=url, access_token=ACCESS_TOKEN)
    clients = install_http_recorder(monkeypatch, status_code=200)

    with pytest.raises(LiveTestConfigurationError, match="whitespace"):
        live.test_live_anonymous_postgrest_access_is_denied()
    with pytest.raises(LiveTestConfigurationError, match="whitespace"):
        live.test_live_token_identity_and_membership_read()

    assert clients == []


def test_whitespace_padded_url_blocks_destructive_execution(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    set_live_settings(monkeypatch, url=f" {SUPABASE_URL}")
    monkeypatch.setattr(live, "SERVICE_ROLE_KEY", SERVICE_ROLE_KEY)
    monkeypatch.setattr(live, "POSTGRES_DSN", DIRECT_DSN)
    monkeypatch.setattr(live, "PSQL_COMMAND", ("psql",))
    monkeypatch.setattr(live, "PSQL_COMMAND_ERROR", None)
    monkeypatch.setattr(live, "PSQL_AVAILABLE", True)
    monkeypatch.setattr(live, "LIVE_WRITES_ENABLED", True)
    monkeypatch.setattr(live, "DISPOSABLE_DEV_CONFIRMED", True)

    clients = install_http_recorder(monkeypatch, status_code=200)
    executions: list[object] = []

    def fail_if_called(*args: object, **kwargs: object) -> None:
        executions.append(args)

    monkeypatch.setattr(live, "_run_live_sql", fail_if_called)
    monkeypatch.setattr(live, "_create_auth_user", fail_if_called)
    monkeypatch.setattr(live.subprocess, "run", fail_if_called)

    with pytest.raises(LiveTestConfigurationError, match="whitespace"):
        live._validate_and_run_destructive_live_test()

    assert clients == []
    assert executions == []


###############################################################################
# Runtime psql executable resolution
###############################################################################


def install_subprocess_recorder(
    monkeypatch: pytest.MonkeyPatch,
) -> list[dict[str, object]]:
    calls: list[dict[str, object]] = []

    def fake_run(command: list[str], **kwargs: object) -> SimpleNamespace:
        calls.append({"command": command, **kwargs})
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(live.subprocess, "run", fake_run)
    return calls


@pytest.mark.parametrize(
    "executable",
    ["psql", "psql.exe", "PSQL.EXE", "/usr/local/bin/psql", "C:/pg/bin/psql.exe"],
)
def test_psql_client_executable_names_are_accepted(executable: str) -> None:
    assert live._validate_psql_executable(executable) == (executable,)


@pytest.mark.parametrize(
    "executable",
    [
        "curl",
        "sh",
        "/bin/sh",
        "psql-wrapper",
        "psql.exe.bak",
        "pg_dump",
        "psql-16",
        "psql.cmd",
    ],
)
def test_non_psql_executables_are_rejected(executable: str) -> None:
    with pytest.raises(LiveTestConfigurationError):
        live._validate_psql_executable(executable)


def test_unavailable_executable_fails_validation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(live, "_which_psql", lambda executable, path=None: None)

    with pytest.raises(LiveTestConfigurationError, match="not available"):
        live.validate_destructive_live_config(**psql_config_kwargs())


def test_changed_path_that_removes_psql_blocks_execution(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    config = live.validate_destructive_live_config(**psql_config_kwargs())
    monkeypatch.setattr(live, "_which_psql", lambda executable, path=None: None)
    runs = install_subprocess_recorder(monkeypatch)

    with pytest.raises(LiveTestConfigurationError, match="not available"):
        live._run_live_sql("select 1;", validated_config=config)

    assert runs == []


def test_resolution_uses_the_child_environment_path(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("PATH", "/resolved/test/bin")
    observed_paths: list[str | None] = []

    def fake_which(executable: str, path: str | None = None) -> str | None:
        observed_paths.append(path)
        return executable

    monkeypatch.setattr(live, "_which_psql", fake_which)
    config = live.validate_destructive_live_config(**psql_config_kwargs())
    install_subprocess_recorder(monkeypatch)

    live._run_live_sql("select 1;", validated_config=config)

    assert observed_paths
    assert all(path == "/resolved/test/bin" for path in observed_paths)


def test_executable_changes_between_validation_and_execution_are_rejected(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    config = live.validate_destructive_live_config(**psql_config_kwargs())
    monkeypatch.setattr(live, "_which_psql", lambda executable, path=None: "/usr/local/bin/psql")
    runs = install_subprocess_recorder(monkeypatch)

    with pytest.raises(LiveTestConfigurationError, match="changed"):
        live._run_live_sql("select 1;", validated_config=config)

    assert runs == []


def test_argv_uses_the_resolved_validated_executable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(live, "_which_psql", lambda executable, path=None: "/opt/pg/bin/psql")
    config = live.validate_destructive_live_config(**psql_config_kwargs())
    calls = install_subprocess_recorder(monkeypatch)

    live._run_live_sql("select 1;", validated_config=config)

    assert config.psql_executable == "/opt/pg/bin/psql"
    assert calls[0]["command"] == [
        "/opt/pg/bin/psql",
        "-X",
        "-q",
        "-w",
        "-v",
        "ON_ERROR_STOP=1",
    ]


def test_absolute_psql_path_is_preserved(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    config = live.validate_destructive_live_config(
        **psql_config_kwargs(psql_command=("/opt/postgresql/bin/psql",))
    )
    calls = install_subprocess_recorder(monkeypatch)

    live._run_live_sql("select 1;", validated_config=config)

    assert config.psql_executable == "/opt/postgresql/bin/psql"
    assert calls[0]["command"][0] == "/opt/postgresql/bin/psql"


def test_psql_exe_name_is_supported(monkeypatch: pytest.MonkeyPatch) -> None:
    config = live.validate_destructive_live_config(**psql_config_kwargs(psql_command=("psql.exe",)))
    calls = install_subprocess_recorder(monkeypatch)

    live._run_live_sql("select 1;", validated_config=config)

    assert config.psql_executable == "psql.exe"
    assert calls[0]["command"][0] == "psql.exe"

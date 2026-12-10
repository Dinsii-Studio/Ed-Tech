"""Optional live Supabase integration tests and their safety boundary.

The live tests contact a real Supabase project and are skipped unless the
documented environment variables are set. Everything below the safety
boundary (DSN parsing, target binding, TLS policy, subprocess construction) is
also unit-tested without any network or database access.
"""

from __future__ import annotations

import ipaddress
import logging
import os
import re
import shlex
import shutil
import subprocess
import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote, quote_plus, unquote, urlsplit

import pytest

from app.core.supabase_urls import (
    SupabaseURLValidationError,
    validate_project_reference,
    validate_supabase_project_url,
)

# Path to the test CA certificate used by the safety tests.
CA_PATH = str(Path(__file__).resolve().parent / "fixtures" / "test-ca-cert.pem")

DSN_PARAMETER_NAME = "DINSII_TEST_POSTGRES_DSN"
EXPECTED_REF_PARAMETER_NAME = "DINSII_TEST_EXPECTED_PROJECT_REF"
SUPABASE_URL_PARAMETER_NAME = "DINSII_SUPABASE_URL"

_POSTGRES_SCHEMES = frozenset({"postgresql", "postgres"})
_VERIFY_FULL = "verify-full"
_ALLOWED_SSLMODES = frozenset({"disable", "allow", "prefer", "require", "verify-ca", "verify-full"})
_SUPPORTED_QUERY_PARAMETERS = {
    "application_name": "PGAPPNAME",
    "connect_timeout": "PGCONNECT_TIMEOUT",
    "dbname": "PGDATABASE",
    "host": "PGHOST",
    "password": "PGPASSWORD",
    "port": "PGPORT",
    "sslmode": "PGSSLMODE",
    "sslrootcert": "PGSSLROOTCERT",
    "user": "PGUSER",
}
_REPEATABLE_QUERY_PARAMETERS = frozenset({"host"})
_ALLOWED_PG_ENVIRONMENT_KEYS = frozenset(_SUPPORTED_QUERY_PARAMETERS.values())
_INHERITED_ENVIRONMENT_KEYS = ("PATH", "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT")
_KEYWORD_VALUE_PATTERN = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*\s*=")
_HOST_LABEL_PATTERN = re.compile(r"^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$")
_CONTROL_CHARACTER_PATTERN = re.compile(r"[\x00-\x1f\x7f]")
_MAX_HOST_LABEL_LENGTH = 63
_MAX_HOST_LENGTH = 253
_MIN_PORT = 1
_MAX_PORT = 65535
_DEFAULT_PORT = 5432
_REDACTED_DSN = "[redacted-dsn]"
_REDACTED_PASSWORD = "[redacted-password]"
_PSQL_SAFETY_ARGUMENTS = ("-X", "-q", "-w", "-v", "ON_ERROR_STOP=1")
_PSQL_EXECUTABLE_NAMES = frozenset({"psql", "psql.exe"})
_SQL_TIMEOUT_SECONDS = 30
_TENANT_TABLES = (
    "organizations",
    "batches",
    "students",
    "attendance_sessions",
    "attendance_records",
)
_AUTH_USER_EMAIL_DOMAIN = "example.test"


class LiveTestConfigurationError(Exception):
    """Raised when live test configuration is invalid."""


class _PostgresDSNError(ValueError):
    """Raised by the authoritative parser; messages never contain secrets."""


def _validate_psql_executable(executable: str) -> tuple[str, ...]:
    """Validate that a configured psql value is a single executable token."""
    if not isinstance(executable, str) or not executable.strip():
        raise LiveTestConfigurationError("A psql executable must be configured to run live SQL.")
    if executable != executable.strip():
        raise LiveTestConfigurationError(
            "The psql executable must not have leading or trailing whitespace."
        )
    if _CONTROL_CHARACTER_PATTERN.search(executable):
        raise LiveTestConfigurationError("The psql executable must not contain control characters.")
    if executable.startswith("-"):
        raise LiveTestConfigurationError(
            "The psql executable must be a path or name, not an option."
        )
    if "://" in executable:
        raise LiveTestConfigurationError("The psql executable must not be a connection URI.")
    if any(character in executable for character in "\"';&|<>`"):
        raise LiveTestConfigurationError(
            "The psql executable must not contain shell metacharacters."
        )
    if os.path.basename(executable).lower() not in _PSQL_EXECUTABLE_NAMES:
        raise LiveTestConfigurationError(
            "The psql executable must be named psql (or psql.exe on Windows)."
        )
    return (executable,)


def _which_psql(executable: str, path: str | None) -> str | None:
    """Resolve an executable on an explicit PATH (the child PATH when run)."""
    return shutil.which(executable, path=path)


def _resolve_psql_executable(executable: str, *, path: str | None) -> str:
    """Resolve and validate the psql client that will actually be invoked."""
    resolved = _which_psql(executable, path=path)
    if not resolved:
        raise LiveTestConfigurationError(
            "The configured psql executable is not available on the effective PATH."
        )
    if os.path.basename(resolved).lower() not in _PSQL_EXECUTABLE_NAMES:
        raise LiveTestConfigurationError("The resolved executable is not a PostgreSQL psql client.")
    return resolved


###############################################################################
# Environment-derived live test configuration
###############################################################################


def _environment_flag(name: str) -> bool:
    return os.environ.get(name, "").strip().lower() in {"1", "true", "yes"}


def _parse_psql_command_setting(value: str) -> tuple[str, ...]:
    """Parse DINSII_TEST_PSQL into exactly one executable token.

    Additional psql arguments are rejected so an operator-supplied value can
    never override the validated ``PG*`` settings or run alternative SQL.
    """
    if not isinstance(value, str) or not value.strip():
        raise LiveTestConfigurationError(
            "DINSII_TEST_PSQL must be a single psql executable path or name."
        )
    try:
        tokens = shlex.split(value)
    except ValueError:
        raise LiveTestConfigurationError(
            "DINSII_TEST_PSQL must be a single psql executable path or name."
        ) from None
    if len(tokens) != 1:
        raise LiveTestConfigurationError(
            "DINSII_TEST_PSQL must contain only one executable path or name; "
            "additional psql arguments are not supported."
        )
    return _validate_psql_executable(tokens[0])


# Environment values are kept raw so the shared validators, not the module,
# decide whether whitespace or other malformed input is acceptable.
SUPABASE_URL = os.environ.get("DINSII_SUPABASE_URL", "")
SUPABASE_ANON_KEY = os.environ.get("DINSII_SUPABASE_ANON_KEY", "").strip()
EXPECTED_PROJECT_REF = os.environ.get(EXPECTED_REF_PARAMETER_NAME, "")
SERVICE_ROLE_KEY = os.environ.get("DINSII_TEST_SUPABASE_SERVICE_ROLE_KEY", "").strip()
POSTGRES_DSN = os.environ.get(DSN_PARAMETER_NAME, "").strip()
TEST_ACCESS_TOKEN = os.environ.get("DINSII_TEST_ACCESS_TOKEN", "")
LIVE_WRITES_ENABLED = _environment_flag("DINSII_TEST_LIVE_ALLOW_WRITES")
DISPOSABLE_DEV_CONFIRMED = _environment_flag("DINSII_TEST_CONFIRM_DISPOSABLE_DEV_ENV")
PSQL_COMMAND_SETTING = os.environ.get("DINSII_TEST_PSQL", "psql")
try:
    PSQL_COMMAND = _parse_psql_command_setting(PSQL_COMMAND_SETTING)
    PSQL_COMMAND_ERROR: str | None = None
except LiveTestConfigurationError as exc:
    PSQL_COMMAND = ()
    PSQL_COMMAND_ERROR = str(exc)
PSQL_AVAILABLE = bool(PSQL_COMMAND) and shutil.which(PSQL_COMMAND[0]) is not None


###############################################################################
# Host normalization and credential redaction
###############################################################################


def _normalize_host(host: str) -> str:
    """Lowercase a hostname and remove a single trailing root dot."""
    normalized = host.strip().lower()
    if normalized.endswith("."):
        normalized = normalized[:-1]
    return normalized


def _password_redaction_variants(password: str) -> list[str]:
    variants = {
        password,
        quote(password, safe=""),
        quote_plus(password),
    }
    expanded: set[str] = set()
    for variant in variants:
        expanded.update({variant, variant.lower(), variant.upper()})
    return sorted(expanded, key=len, reverse=True)


def _redact_connection_secrets(
    text: str,
    *,
    postgres_dsn: str | None = None,
    password: str | None = None,
) -> str:
    """Redact a DSN and every raw/percent-encoded password form from text."""
    if not text or not isinstance(text, str):
        return "" if text is None else text

    redacted = text
    if postgres_dsn:
        redacted = redacted.replace(postgres_dsn, _REDACTED_DSN)
    redacted = re.sub(r"postgres(?:ql)?://[^\s\"']+", _REDACTED_DSN, redacted)
    if password:
        for variant in _password_redaction_variants(password):
            if variant:
                redacted = redacted.replace(variant, _REDACTED_PASSWORD)
    return redacted


def _reject(reason: str) -> None:
    raise _PostgresDSNError(reason)


###############################################################################
# Authoritative PostgreSQL DSN parser
###############################################################################


@dataclass(frozen=True)
class ParsedPostgresDSN:
    """The single authoritative parsed representation of a postgres URI."""

    host: str
    port: int
    user: str
    password: str
    database: str
    sslmode: str | None
    sslrootcert: str | None
    application_name: str | None
    connect_timeout: str | None

    def environment(self) -> dict[str, str]:
        environment = {
            "PGHOST": self.host,
            "PGPORT": str(self.port),
            "PGUSER": self.user,
            "PGDATABASE": self.database,
            "PGPASSWORD": self.password,
        }
        optional = {
            "PGSSLMODE": self.sslmode,
            "PGSSLROOTCERT": self.sslrootcert,
            "PGAPPNAME": self.application_name,
            "PGCONNECT_TIMEOUT": self.connect_timeout,
        }
        for key, value in optional.items():
            if value is not None:
                environment[key] = value
        return environment


def _validate_host_value(host: str) -> str:
    if not host:
        _reject("connection string must include a host")
    if len(host) > _MAX_HOST_LENGTH:
        _reject("connection string host is too long")
    if (
        "%" in host
        or "," in host
        or "@" in host
        or "/" in host
        or any(character.isspace() for character in host)
        or _CONTROL_CHARACTER_PATTERN.search(host)
    ):
        _reject("connection string host must be a single bare hostname")

    normalized = _normalize_host(host)
    if not normalized:
        _reject("connection string must include a host")

    try:
        ipaddress.ip_address(normalized)
        return normalized
    except ValueError:
        pass

    if ":" in normalized:
        _reject("connection string contains a malformed IPv6 host")

    labels = normalized.split(".")
    if any(not label or len(label) > _MAX_HOST_LABEL_LENGTH for label in labels):
        _reject("connection string contains a malformed hostname")
    for label in labels:
        if not _HOST_LABEL_PATTERN.fullmatch(label):
            _reject("connection string contains a malformed hostname")
    return normalized


def _parse_port(value: str, *, source: str) -> int:
    if not value:
        _reject(f"connection string {source} port must not be empty")
    try:
        port = int(value, 10)
    except (TypeError, ValueError):
        _reject(f"connection string {source} port must be numeric")
    if not _MIN_PORT <= port <= _MAX_PORT:
        _reject(f"connection string {source} port is out of range")
    return port


def _decode_userinfo(value: str, *, kind: str) -> str:
    decoded = unquote(value)
    if kind == "username" and not decoded:
        _reject("connection string must include a username")
    if _CONTROL_CHARACTER_PATTERN.search(decoded):
        _reject(f"connection string {kind} contains control characters")
    if kind == "username" and any(character.isspace() for character in decoded):
        _reject("connection string username must not contain whitespace")
    return decoded


def _parse_query(query: str) -> dict[str, str]:
    overrides: dict[str, str] = {}
    seen: set[str] = set()
    for raw_chunk in query.split("&"):
        if not raw_chunk:
            continue
        if "=" not in raw_chunk:
            _reject("connection string query parameters must use key=value form")
        raw_key, raw_value = raw_chunk.split("=", 1)
        key = unquote(raw_key).lower()
        if not key:
            _reject("connection string contains an empty query parameter name")
        if key not in _SUPPORTED_QUERY_PARAMETERS:
            _reject(f"connection string uses unsupported query parameter '{key}'")
        if key in seen and key not in _REPEATABLE_QUERY_PARAMETERS:
            if key == "sslmode":
                _reject(
                    "connection string contains conflicting sslmode parameters; "
                    "sslmode=verify-full is required"
                )
            if key == "sslrootcert":
                _reject("connection string contains conflicting sslrootcert parameters")
            _reject(f"connection string contains a duplicate '{key}' parameter")
        seen.add(key)

        value = unquote(raw_value)
        if _CONTROL_CHARACTER_PATTERN.search(value):
            _reject(f"connection string '{key}' value contains control characters")
        overrides[key] = value
    return overrides


def _parse_postgres_dsn(dsn: str) -> ParsedPostgresDSN:
    """Parse a postgres URI into validated, percent-decoded components.

    Supported query parameters are ``application_name``, ``connect_timeout``,
    ``dbname``, ``host``, ``password``, ``port``, ``sslmode``, ``sslrootcert``
    and ``user``. ``host`` may be repeated (last value wins, matching libpq);
    every other parameter must appear at most once.
    """
    if not isinstance(dsn, str) or not dsn:
        _reject("connection string must be a non-empty string")
    if "://" not in dsn:
        if _KEYWORD_VALUE_PATTERN.match(dsn.lstrip()):
            _reject("keyword/value connection strings are not supported; use a postgresql:// URI")
        _reject("connection string must be a postgresql:// URI")
    if dsn != dsn.strip():
        _reject("connection string must not have leading or trailing whitespace")
    if any(character.isspace() for character in dsn):
        _reject("connection string must not contain whitespace")
    if _CONTROL_CHARACTER_PATTERN.search(dsn):
        _reject("connection string must not contain control characters")

    try:
        parts = urlsplit(dsn)
        parsed_port = parts.port
        hostname = parts.hostname
    except ValueError:
        _reject("connection string contains a malformed authority or port")

    if parts.scheme.lower() not in _POSTGRES_SCHEMES:
        _reject("connection string must use the postgresql:// scheme")
    if parts.fragment:
        _reject("connection string must not contain a fragment")
    if not parts.netloc:
        _reject("connection string must include an authority")
    if parts.netloc.count("@") != 1:
        _reject("connection string authority must contain exactly one userinfo separator")

    userinfo, authority = parts.netloc.split("@", 1)
    if not authority:
        _reject("connection string must include a host")
    if authority.endswith(":"):
        _reject("connection string authority must not end with an empty port")
    if not hostname:
        _reject("connection string must include a host")

    user_raw, separator, password_raw = userinfo.partition(":")
    user = _decode_userinfo(user_raw, kind="username")
    password = _decode_userinfo(password_raw, kind="password") if separator else ""

    host = _validate_host_value(hostname)
    port = (
        _parse_port(str(parsed_port), source="authority")
        if parsed_port is not None
        else _DEFAULT_PORT
    )

    path = parts.path
    if not path or path == "/":
        _reject("connection string must include a database name")
    database = unquote(path[1:])
    if not database or "/" in database:
        _reject("connection string must include a single database name")
    if any(character.isspace() for character in database) or (
        _CONTROL_CHARACTER_PATTERN.search(database)
    ):
        _reject("connection string database name contains invalid characters")

    overrides = _parse_query(parts.query)
    if "host" in overrides:
        host = _validate_host_value(overrides["host"])
    if "port" in overrides:
        port = _parse_port(overrides["port"], source="query")
    if "user" in overrides:
        user = _decode_userinfo(overrides["user"], kind="username")
    if "password" in overrides:
        password = _decode_userinfo(overrides["password"], kind="password")
    if "dbname" in overrides:
        database = overrides["dbname"]
        if not database or "/" in database:
            _reject("connection string dbname must be a single database name")

    sslmode = overrides.get("sslmode")
    if sslmode is not None:
        sslmode = sslmode.lower()
        if sslmode not in _ALLOWED_SSLMODES:
            _reject(
                "connection string sslmode is not a supported libpq value; "
                "sslmode=verify-full is required"
            )

    sslrootcert = overrides.get("sslrootcert")
    if sslrootcert == "":
        _reject("connection string sslrootcert must reference a CA certificate")

    application_name = overrides.get("application_name")
    if application_name == "":
        _reject("connection string application_name must not be empty")

    connect_timeout = overrides.get("connect_timeout")
    if connect_timeout is not None:
        if not connect_timeout.isdigit() or int(connect_timeout) <= 0:
            _reject("connection string connect_timeout must be a positive integer")

    return ParsedPostgresDSN(
        host=host,
        port=port,
        user=user,
        password=password,
        database=database,
        sslmode=sslmode,
        sslrootcert=sslrootcert,
        application_name=application_name,
        connect_timeout=connect_timeout,
    )


@dataclass(frozen=True)
class ResolvedPostgresConnection:
    """A parsed DSN together with the exact child environment for libpq."""

    host: str
    port: int
    user: str
    database: str
    password: str
    sslmode: str | None
    sslrootcert: str | None
    environment: Mapping[str, str]


def _verify_ca_certificate(
    certificate_path: str,
    *,
    parameter_name: str = DSN_PARAMETER_NAME,
) -> None:
    """Require a readable PEM bundle without ever echoing the path."""
    try:
        with open(certificate_path, encoding="utf-8", errors="replace") as handle:
            content = handle.read(1_048_576)
    except OSError:
        raise LiveTestConfigurationError(
            f"{parameter_name} does not reference a readable, usable CA certificate."
        ) from None
    if "-----BEGIN CERTIFICATE-----" not in content:
        raise LiveTestConfigurationError(
            f"{parameter_name} does not reference a readable, usable CA certificate."
        )


def _resolve_postgres_connection(
    dsn: str,
    *,
    parameter_name: str = DSN_PARAMETER_NAME,
    require_secure_tls: bool = True,
) -> ResolvedPostgresConnection:
    """Resolve and validate a DSN using the authoritative parser."""
    try:
        parsed = _parse_postgres_dsn(dsn)
    except _PostgresDSNError as exc:
        raise LiveTestConfigurationError(f"{parameter_name} is malformed: {exc}.") from None

    if require_secure_tls:
        if parsed.sslmode != _VERIFY_FULL:
            raise LiveTestConfigurationError(
                f"{parameter_name} must use sslmode=verify-full for a "
                "destructive live PostgreSQL connection."
            )
        if not parsed.sslrootcert:
            raise LiveTestConfigurationError(
                f"{parameter_name} must configure a CA certificate with sslrootcert."
            )
    if parsed.sslrootcert:
        _verify_ca_certificate(parsed.sslrootcert, parameter_name=parameter_name)

    return ResolvedPostgresConnection(
        host=parsed.host,
        port=parsed.port,
        user=parsed.user,
        database=parsed.database,
        password=parsed.password,
        sslmode=parsed.sslmode,
        sslrootcert=parsed.sslrootcert,
        environment=parsed.environment(),
    )


def _postgres_connection_environment(
    dsn: str,
) -> tuple[dict[str, str], None]:
    """Return libpq PG* variables for a DSN, plus the historical ``None``."""
    connection = _resolve_postgres_connection(dsn)
    return dict(connection.environment), None


def _subprocess_environment(
    connection_environment: Mapping[str, str],
) -> dict[str, str]:
    """Build a minimal child environment containing only required PG* values."""
    environment = {key: os.environ[key] for key in _INHERITED_ENVIRONMENT_KEYS if key in os.environ}
    for key, value in connection_environment.items():
        if key not in _ALLOWED_PG_ENVIRONMENT_KEYS:
            raise LiveTestConfigurationError(
                "Refusing to pass an unsupported environment variable to psql."
            )
        environment[key] = value
    return environment


###############################################################################
# Destructive live configuration validation
###############################################################################


class DestructiveLiveTestConfig:
    """Validated destructive live test configuration."""

    def __init__(
        self,
        supabase_url: str,
        supabase_anon_key: str,
        expected_project_ref: str,
        service_role_key: str,
        postgres_dsn: str,
        psql_command: tuple[str, ...],
        psql_available: bool,
        live_writes_enabled: bool,
        disposable_dev_confirmed: bool,
        connection: ResolvedPostgresConnection,
        http: LiveHttpConfig,
        psql_executable: str,
    ) -> None:
        self.supabase_url = supabase_url
        self.supabase_anon_key = supabase_anon_key
        self.expected_project_ref = expected_project_ref
        self.service_role_key = service_role_key
        self.postgres_dsn = postgres_dsn
        self.psql_command = psql_command
        self.psql_available = psql_available
        self.live_writes_enabled = live_writes_enabled
        self.disposable_dev_confirmed = disposable_dev_confirmed
        self.connection = connection
        self.http = http
        self.psql_executable = psql_executable

    @property
    def project_ref(self) -> str:
        return self.expected_project_ref


def _validate_expected_project_ref(expected_project_ref: str | None) -> str:
    if not isinstance(expected_project_ref, str) or not expected_project_ref.strip():
        raise LiveTestConfigurationError(
            f"{EXPECTED_REF_PARAMETER_NAME} must be set to the bare Supabase project reference."
        )
    if any(character.isspace() for character in expected_project_ref):
        raise LiveTestConfigurationError(
            f"{EXPECTED_REF_PARAMETER_NAME} must not contain whitespace."
        )
    try:
        return validate_project_reference(
            expected_project_ref,
            parameter_name=EXPECTED_REF_PARAMETER_NAME,
        )
    except SupabaseURLValidationError as exc:
        raise LiveTestConfigurationError(str(exc)) from None


@dataclass(frozen=True)
class LiveHttpConfig:
    """A validated Supabase HTTP target and the credentials for one test."""

    supabase_url: str
    project_ref: str
    anon_key: str
    access_token: str | None
    service_role_key: str | None


def _validate_live_credential(value: str | None, name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise LiveTestConfigurationError(f"{name} must be set to a non-empty value.")
    if value != value.strip():
        raise LiveTestConfigurationError(f"{name} must not contain whitespace.")
    if any(character.isspace() for character in value) or (
        _CONTROL_CHARACTER_PATTERN.search(value)
    ):
        raise LiveTestConfigurationError(f"{name} must not contain whitespace.")
    return value


def validate_live_http_configuration(
    *,
    supabase_url: str | None,
    expected_project_ref: str | None,
    anon_key: str | None,
    access_token: str | None = None,
    service_role_key: str | None = None,
    require_access_token: bool = False,
    require_service_role_key: bool = False,
) -> LiveHttpConfig:
    """Validate the single hosted Supabase HTTP destination for live tests.

    This is the only place a live HTTP test may learn its base URL, so
    credentials can never be sent to a host that was not validated against the
    expected project reference.
    """
    if not isinstance(supabase_url, str) or not supabase_url.strip():
        raise LiveTestConfigurationError(
            f"{SUPABASE_URL_PARAMETER_NAME} must be set to the disposable Supabase project URL."
        )
    if supabase_url != supabase_url.strip():
        raise LiveTestConfigurationError(
            f"{SUPABASE_URL_PARAMETER_NAME} must not have leading or trailing whitespace."
        )
    try:
        validated_url = validate_supabase_project_url(supabase_url, environment="test")
    except SupabaseURLValidationError as exc:
        raise LiveTestConfigurationError(
            f"{SUPABASE_URL_PARAMETER_NAME} validation failed: {exc}"
        ) from None
    if validated_url.project_ref is None:
        raise LiveTestConfigurationError(
            f"{SUPABASE_URL_PARAMETER_NAME} must be a hosted HTTPS Supabase "
            "project URL, not a loopback endpoint."
        )

    project_ref = _validate_expected_project_ref(expected_project_ref)
    if validated_url.project_ref != project_ref:
        raise LiveTestConfigurationError(
            f"{SUPABASE_URL_PARAMETER_NAME} project reference does not exactly "
            f"match {EXPECTED_REF_PARAMETER_NAME}."
        )

    return LiveHttpConfig(
        supabase_url=validated_url.url,
        project_ref=project_ref,
        anon_key=_validate_live_credential(anon_key, "DINSII_SUPABASE_ANON_KEY"),
        access_token=(
            _validate_live_credential(access_token, "DINSII_TEST_ACCESS_TOKEN")
            if require_access_token or access_token is not None
            else None
        ),
        service_role_key=(
            _validate_live_credential(service_role_key, "DINSII_TEST_SUPABASE_SERVICE_ROLE_KEY")
            if require_service_role_key or service_role_key is not None
            else None
        ),
    )


def _missing_live_http_settings(
    *,
    require_access_token: bool = False,
    require_service_role_key: bool = False,
) -> tuple[str, ...]:
    """List missing settings. This only decides whether a live test skips."""
    missing: list[str] = []
    if not isinstance(SUPABASE_URL, str) or not SUPABASE_URL.strip():
        missing.append(SUPABASE_URL_PARAMETER_NAME)
    if not isinstance(EXPECTED_PROJECT_REF, str) or not EXPECTED_PROJECT_REF.strip():
        missing.append(EXPECTED_REF_PARAMETER_NAME)
    if not isinstance(SUPABASE_ANON_KEY, str) or not SUPABASE_ANON_KEY.strip():
        missing.append("DINSII_SUPABASE_ANON_KEY")
    if require_access_token and (
        not isinstance(TEST_ACCESS_TOKEN, str) or not TEST_ACCESS_TOKEN.strip()
    ):
        missing.append("DINSII_TEST_ACCESS_TOKEN")
    if require_service_role_key and (
        not isinstance(SERVICE_ROLE_KEY, str) or not SERVICE_ROLE_KEY.strip()
    ):
        missing.append("DINSII_TEST_SUPABASE_SERVICE_ROLE_KEY")
    return tuple(missing)


def _require_live_http_config(
    *,
    require_access_token: bool = False,
    require_service_role_key: bool = False,
) -> LiveHttpConfig:
    """Skip when settings are absent; fail closed when they are invalid."""
    missing = _missing_live_http_settings(
        require_access_token=require_access_token,
        require_service_role_key=require_service_role_key,
    )
    if missing:
        pytest.skip("Set " + ", ".join(missing) + " to run this live Supabase test.")
    return validate_live_http_configuration(
        supabase_url=SUPABASE_URL,
        expected_project_ref=EXPECTED_PROJECT_REF,
        anon_key=SUPABASE_ANON_KEY,
        access_token=TEST_ACCESS_TOKEN if require_access_token else None,
        service_role_key=SERVICE_ROLE_KEY if require_service_role_key else None,
        require_access_token=require_access_token,
        require_service_role_key=require_service_role_key,
    )


def _validate_psql_configuration(
    psql_command: tuple[str, ...] | None,
    psql_available: bool,
) -> tuple[str, ...]:
    if psql_command is None:
        raise LiveTestConfigurationError("A psql executable must be configured to run live SQL.")
    if isinstance(psql_command, str):
        raise LiveTestConfigurationError(
            "The psql command must be a single executable, not a command string."
        )
    command = tuple(psql_command)
    if len(command) != 1:
        raise LiveTestConfigurationError(
            "The psql command must contain exactly one executable; additional "
            "arguments are not supported."
        )
    executable = _validate_psql_executable(command[0])
    if psql_available is not True:
        raise LiveTestConfigurationError(
            "The psql executable must be available on PATH (or DINSII_TEST_PSQL)."
        )
    return executable


def _validate_project_binding(
    connection: ResolvedPostgresConnection,
    expected_project_ref: str,
) -> None:
    host = connection.host
    direct_host = f"db.{expected_project_ref}.supabase.co"
    pooler_suffix = ".pooler.supabase.com"

    if host == direct_host:
        if connection.user != "postgres":
            raise LiveTestConfigurationError(
                "Direct Supabase connections must use the postgres database user."
            )
        return

    if host.endswith(pooler_suffix) and host != pooler_suffix.lstrip("."):
        if connection.user != f"postgres.{expected_project_ref}":
            raise LiveTestConfigurationError(
                f"{DSN_PARAMETER_NAME} does not resolve to the effective target "
                f"required by {EXPECTED_REF_PARAMETER_NAME}: Supabase pooler "
                "connections must use the project-qualified postgres database user."
            )
        return

    raise LiveTestConfigurationError(
        f"{DSN_PARAMETER_NAME} does not resolve to the effective target required "
        f"by {EXPECTED_REF_PARAMETER_NAME}: the host must be "
        "db.<project-ref>.supabase.co or a Supabase pooler host."
    )


def validate_destructive_live_config(
    supabase_url: str | None,
    supabase_anon_key: str | None,
    expected_project_ref: str | None,
    service_role_key: str | None,
    postgres_dsn: str | None = None,
    psql_command: tuple[str, ...] | None = ("psql",),
    psql_available: bool = True,
    live_writes_enabled: bool = False,
    disposable_dev_confirmed: bool = False,
) -> DestructiveLiveTestConfig:
    """Validate the complete destructive live configuration, failing closed.

    Both destructive flags default to ``False``; a caller must pass ``True``
    explicitly before any Auth user, fixture SQL or psql subprocess can run.
    """
    http = validate_live_http_configuration(
        supabase_url=supabase_url,
        expected_project_ref=expected_project_ref,
        anon_key=supabase_anon_key,
        service_role_key=service_role_key,
        require_service_role_key=True,
    )
    project_ref = http.project_ref

    if live_writes_enabled is not True:
        raise LiveTestConfigurationError(
            "DINSII_TEST_LIVE_ALLOW_WRITES must be explicitly set to True."
        )
    if disposable_dev_confirmed is not True:
        raise LiveTestConfigurationError(
            "DINSII_TEST_CONFIRM_DISPOSABLE_DEV_ENV must be explicitly set to True."
        )

    command = _validate_psql_configuration(psql_command, psql_available)

    if not isinstance(postgres_dsn, str) or not postgres_dsn.strip():
        raise LiveTestConfigurationError(
            f"{DSN_PARAMETER_NAME} must be set to a valid PostgreSQL DSN."
        )

    connection = _resolve_postgres_connection(
        postgres_dsn,
        parameter_name=DSN_PARAMETER_NAME,
        require_secure_tls=True,
    )
    _validate_project_binding(connection, project_ref)

    child_environment = _subprocess_environment(connection.environment)
    psql_executable = _resolve_psql_executable(command[0], path=child_environment.get("PATH"))

    return DestructiveLiveTestConfig(
        supabase_url=http.supabase_url,
        supabase_anon_key=http.anon_key,
        expected_project_ref=project_ref,
        service_role_key=service_role_key,
        postgres_dsn=postgres_dsn,
        psql_command=command,
        psql_available=psql_available,
        live_writes_enabled=live_writes_enabled,
        disposable_dev_confirmed=disposable_dev_confirmed,
        connection=connection,
        http=http,
        psql_executable=psql_executable,
    )


def _config_from_module_environment(
    postgres_dsn: str | None = None,
    psql_command: tuple[str, ...] | None = None,
) -> DestructiveLiveTestConfig:
    if psql_command is None and not PSQL_COMMAND and PSQL_COMMAND_ERROR is not None:
        raise LiveTestConfigurationError(PSQL_COMMAND_ERROR)
    return validate_destructive_live_config(
        supabase_url=SUPABASE_URL,
        supabase_anon_key=SUPABASE_ANON_KEY,
        expected_project_ref=EXPECTED_PROJECT_REF,
        service_role_key=SERVICE_ROLE_KEY,
        postgres_dsn=POSTGRES_DSN if postgres_dsn is None else postgres_dsn,
        psql_command=PSQL_COMMAND if psql_command is None else psql_command,
        psql_available=PSQL_AVAILABLE,
        live_writes_enabled=LIVE_WRITES_ENABLED,
        disposable_dev_confirmed=DISPOSABLE_DEV_CONFIRMED,
    )


def _revalidate_config(
    config: DestructiveLiveTestConfig,
    *,
    postgres_dsn: str | None,
    psql_command: tuple[str, ...] | None,
) -> DestructiveLiveTestConfig:
    if postgres_dsn is not None and postgres_dsn != config.postgres_dsn:
        raise LiveTestConfigurationError(
            "The SQL DSN does not match the validated destructive configuration."
        )
    if psql_command is not None and tuple(psql_command) != config.psql_command:
        raise LiveTestConfigurationError(
            "The psql command does not match the validated destructive configuration."
        )
    revalidated = validate_destructive_live_config(
        supabase_url=config.supabase_url,
        supabase_anon_key=config.supabase_anon_key,
        expected_project_ref=config.expected_project_ref,
        service_role_key=config.service_role_key,
        postgres_dsn=config.postgres_dsn,
        psql_command=config.psql_command,
        psql_available=config.psql_available,
        live_writes_enabled=config.live_writes_enabled,
        disposable_dev_confirmed=config.disposable_dev_confirmed,
    )
    if revalidated.psql_executable != config.psql_executable:
        raise LiveTestConfigurationError(
            "The psql executable changed between validation and execution."
        )
    return revalidated


###############################################################################
# SQL execution boundary
###############################################################################


def _run_live_sql(
    sql: str,
    postgres_dsn: str | None = None,
    psql_command: tuple[str, ...] | None = None,
    operation: str = "live",
    *,
    validated_config: DestructiveLiveTestConfig | None = None,
    timeout_seconds: int = _SQL_TIMEOUT_SECONDS,
) -> None:
    """Run SQL through psql only after re-validating the full safety boundary.

    The validated connection is translated into a minimal ``PG*`` child
    environment. The SQL travels over stdin, and neither the DSN nor the
    password is ever placed in argv or a log line.
    """
    if validated_config is None:
        config = _config_from_module_environment(postgres_dsn, psql_command)
    else:
        config = _revalidate_config(
            validated_config,
            postgres_dsn=postgres_dsn,
            psql_command=psql_command,
        )

    connection = config.connection
    environment = _subprocess_environment(connection.environment)

    # Resolve the executable against the exact PATH handed to the child and
    # require it to be the same binary that validation approved. The argv entry
    # is that resolved path, so no second resolution can disagree with it.
    psql_executable = _resolve_psql_executable(config.psql_command[0], path=environment.get("PATH"))
    if psql_executable != config.psql_executable:
        raise LiveTestConfigurationError(
            "The psql executable changed between validation and execution."
        )

    command = [psql_executable, *_PSQL_SAFETY_ARGUMENTS]

    try:
        result = subprocess.run(
            command,
            input=sql,
            text=True,
            capture_output=True,
            check=False,
            timeout=timeout_seconds,
            env=environment,
        )
    except subprocess.TimeoutExpired:
        raise RuntimeError(
            f"{operation} SQL execution timed out after {timeout_seconds} seconds."
        ) from None
    except OSError as exc:
        raise RuntimeError(
            f"{operation} SQL execution could not start psql: "
            + _redact_connection_secrets(
                str(exc),
                postgres_dsn=config.postgres_dsn,
                password=connection.password,
            )
        ) from None

    redacted_stderr = _redact_connection_secrets(
        result.stderr or "",
        postgres_dsn=config.postgres_dsn,
        password=connection.password,
    )
    logging.getLogger(__name__).info(
        "%s SQL submitted to psql via stdin; rc=%s; stderr=%s",
        operation,
        result.returncode,
        redacted_stderr[:200],
    )

    if result.returncode != 0:
        raise RuntimeError(
            f"psql failed with exit code {result.returncode} during {operation} "
            f"SQL: {redacted_stderr}"
        )


def extract_supabase_project_ref(supabase_url: str) -> str | None:
    """Extract the hosted Supabase project reference, or fail closed."""
    if not isinstance(supabase_url, str) or not supabase_url.strip():
        raise LiveTestConfigurationError(
            f"{SUPABASE_URL_PARAMETER_NAME} must be set to the disposable Supabase project URL."
        )
    try:
        validated = validate_supabase_project_url(supabase_url.rstrip("/"), environment="test")
    except SupabaseURLValidationError as exc:
        raise LiveTestConfigurationError(
            f"{SUPABASE_URL_PARAMETER_NAME} validation failed: {exc}"
        ) from None
    if validated.project_ref is None:
        raise LiveTestConfigurationError(
            f"{SUPABASE_URL_PARAMETER_NAME} must be a hosted HTTPS Supabase "
            "project URL, not a loopback endpoint."
        )
    return validated.project_ref


###############################################################################
# Live Supabase helpers (only executed when the live suite is enabled)
###############################################################################


def _http_client(timeout: float = 30.0):
    import httpx2

    return httpx2.Client(timeout=timeout)


def _service_role_headers(config: DestructiveLiveTestConfig) -> dict[str, str]:
    service_role_key = str(config.http.service_role_key)
    return {
        "apikey": service_role_key,
        "Authorization": f"Bearer {service_role_key}",
    }


def _create_auth_user(config: DestructiveLiveTestConfig, email: str, password: str) -> str:
    """Create a synthetic Auth user through the Supabase Admin API."""
    with _http_client() as client:
        response = client.post(
            f"{config.http.supabase_url}/auth/v1/admin/users",
            headers=_service_role_headers(config),
            json={
                "email": email,
                "password": password,
                "email_confirm": True,
            },
        )
    response.raise_for_status()
    user_id = response.json().get("id")
    if not user_id:
        raise RuntimeError("Supabase Auth did not return a user id.")
    return str(user_id)


def _delete_auth_user(config: DestructiveLiveTestConfig, user_id: str) -> None:
    with _http_client() as client:
        response = client.delete(
            f"{config.http.supabase_url}/auth/v1/admin/users/{user_id}",
            headers=_service_role_headers(config),
        )
    response.raise_for_status()


def _sign_in(config: DestructiveLiveTestConfig, email: str, password: str) -> str:
    """Sign in through the password grant to obtain a real access token."""
    with _http_client() as client:
        response = client.post(
            f"{config.http.supabase_url}/auth/v1/token",
            params={"grant_type": "password"},
            headers={"apikey": config.http.anon_key},
            json={"email": email, "password": password},
        )
    response.raise_for_status()
    access_token = response.json().get("access_token")
    if not access_token:
        raise RuntimeError("Supabase Auth did not return an access token.")
    return str(access_token)


def _postgrest_rows(
    config: DestructiveLiveTestConfig,
    access_token: str,
    table: str,
    *,
    select: str = "id",
    organization_id: str | None = None,
) -> list[dict]:
    params = {"select": select}
    if organization_id is not None:
        params["organization_id"] = f"eq.{organization_id}"
    with _http_client() as client:
        response = client.get(
            f"{config.http.supabase_url}/rest/v1/{table}",
            params=params,
            headers={
                "apikey": config.http.anon_key,
                "Authorization": f"Bearer {access_token}",
            },
        )
    response.raise_for_status()
    return list(response.json())


def _run_two_organization_isolation(
    config: DestructiveLiveTestConfig,
    owner_a_token: str,
    owner_b_token: str,
    organization_a: str,
    organization_b: str,
) -> None:
    """Verify that each signed-in owner can only see their own tenant rows."""
    for table in _TENANT_TABLES:
        own_rows = _postgrest_rows(
            config,
            owner_a_token,
            table,
            organization_id=organization_a if table != "organizations" else None,
        )
        assert own_rows, f"owner A could not read their own {table} rows"

        foreign_rows = _postgrest_rows(
            config,
            owner_b_token,
            table,
            organization_id=organization_a if table != "organizations" else None,
        )
        foreign_ids = {row.get("id") for row in foreign_rows if isinstance(row, dict)}
        assert not foreign_ids, f"owner B could read owner A rows in {table}"


def _cleanup_run_scoped_resources(
    config: DestructiveLiveTestConfig,
    *,
    auth_user_ids: list[str],
    organization_ids: list[str],
    primary_error: BaseException,
) -> None:
    """Remove run-scoped fixtures, annotating the primary failure on error."""
    if organization_ids:
        quoted_ids = ", ".join(f"'{value}'::uuid" for value in organization_ids)
        try:
            _run_live_sql(
                f"delete from public.attendance_records "
                f"where session_id in (select id from public.attendance_sessions "
                f"where organization_id in ({quoted_ids}));"
                f"delete from public.attendance_sessions "
                f"where organization_id in ({quoted_ids});"
                f"delete from public.students "
                f"where organization_id in ({quoted_ids});"
                f"delete from public.batches "
                f"where organization_id in ({quoted_ids});"
                f"delete from public.organizations "
                f"where id in ({quoted_ids});",
                validated_config=config,
                operation="cleanup",
            )
        except BaseException as cleanup_error:  # pragma: no cover - live only
            primary_error.add_note(
                "database cleanup failed; remove the run-scoped rows manually: "
                + _redact_connection_secrets(
                    str(cleanup_error),
                    postgres_dsn=config.postgres_dsn,
                    password=config.connection.password,
                )
            )

    for user_id in auth_user_ids:
        try:
            _delete_auth_user(config, user_id)
        except BaseException as cleanup_error:  # pragma: no cover - live only
            primary_error.add_note(
                "Auth user deletion failed for a synthetic live test user: "
                + _redact_connection_secrets(
                    str(cleanup_error),
                    postgres_dsn=config.postgres_dsn,
                    password=config.connection.password,
                )
            )


def _validate_and_run_destructive_live_test() -> None:
    """Validate every precondition, then run the destructive isolation test."""
    config = _config_from_module_environment()

    run_id = uuid.uuid4().hex[:12]
    email_a = f"dinsii-owner-a-{run_id}@{_AUTH_USER_EMAIL_DOMAIN}"
    email_b = f"dinsii-owner-b-{run_id}@{_AUTH_USER_EMAIL_DOMAIN}"
    password = uuid.uuid4().hex + "Aa1!"

    created_users: list[str] = []
    organization_ids: list[str] = []
    try:
        user_a = _create_auth_user(config, email_a, password)
        created_users.append(user_a)
        user_b = _create_auth_user(config, email_b, password)
        created_users.append(user_b)

        token_a = _sign_in(config, email_a, password)
        token_b = _sign_in(config, email_b, password)

        organization_a = str(uuid.uuid4())
        organization_b = str(uuid.uuid4())
        organization_ids.extend([organization_a, organization_b])

        _run_live_sql(
            f"insert into public.organizations (id, name) values "
            f"('{organization_a}', 'Dinsii live A'), "
            f"('{organization_b}', 'Dinsii live B');"
            f"insert into public.organization_memberships "
            f"(organization_id, user_id, role) values "
            f"('{organization_a}', '{user_a}', 'owner'), "
            f"('{organization_b}', '{user_b}', 'owner');",
            validated_config=config,
            operation="fixture",
        )

        _run_two_organization_isolation(
            config,
            token_a,
            token_b,
            organization_a,
            organization_b,
        )
    except BaseException as primary_error:
        _cleanup_run_scoped_resources(
            config,
            auth_user_ids=created_users,
            organization_ids=organization_ids,
            primary_error=primary_error,
        )
        raise
    else:
        _cleanup_run_scoped_resources(
            config,
            auth_user_ids=created_users,
            organization_ids=organization_ids,
            primary_error=RuntimeError("post-live-test cleanup"),
        )


###############################################################################
# Live tests (skipped without explicit credentials)
###############################################################################

pytestmark = pytest.mark.integration

# Explicit per-run opt-in, deliberately NOT a value that .env ever holds. Editors
# such as VS Code load .env into the environment of test runs by default, which
# would otherwise be enough to send live requests to the real project. These
# tests target the legacy attendance schema and are never run in CI.
LIVE_OPT_IN_ENV = "DINSII_TEST_LIVE_SUPABASE"
LIVE_OPT_IN_VALUE = "legacy-attendance-project"
_CI_MARKERS = ("CI", "GITHUB_ACTIONS")


def live_opt_in_skip_reason(environ: Mapping[str, str]) -> str | None:
    """Why the live tests must skip in this environment, or None to let them run."""
    if any(environ.get(marker, "").strip().lower() in {"1", "true"} for marker in _CI_MARKERS):
        return "Live Supabase tests never run in CI."
    if environ.get(LIVE_OPT_IN_ENV, "").strip() != LIVE_OPT_IN_VALUE:
        return (
            f"Live Supabase tests are off. Set {LIVE_OPT_IN_ENV}={LIVE_OPT_IN_VALUE} in the "
            "process environment (never in .env) to run them against the separate legacy "
            "attendance project. Never run them against dinsii-studio-dev."
        )
    return None


@pytest.fixture(autouse=True)
def _require_explicit_live_opt_in() -> None:
    """Skip every live test in this module unless the run explicitly opts in.

    Applies only when pytest runs this module's tests; the safety modules call
    the test functions directly with fakes and are unaffected.
    """
    reason = live_opt_in_skip_reason(os.environ)
    if reason is not None:
        pytest.skip(reason)


def test_live_anonymous_postgrest_access_is_denied() -> None:
    config = _require_live_http_config()
    with _http_client() as client:
        response = client.get(
            f"{config.supabase_url}/rest/v1/batches",
            headers={
                "apikey": config.anon_key,
                "Authorization": f"Bearer {config.anon_key}",
            },
        )
    assert response.status_code in {401, 403}


def test_live_token_identity_and_membership_read() -> None:
    config = _require_live_http_config(require_access_token=True)
    access_token = str(config.access_token)
    headers = {
        "apikey": config.anon_key,
        "Authorization": f"Bearer {access_token}",
    }
    with _http_client() as client:
        identity = client.get(f"{config.supabase_url}/auth/v1/user", headers=headers)
        assert identity.status_code == 200
        response = client.get(
            f"{config.supabase_url}/rest/v1/organizations",
            params={"select": "id"},
            headers=headers,
        )
    assert response.status_code == 200


def test_live_two_organization_isolation() -> None:
    if not LIVE_WRITES_ENABLED:
        pytest.skip("Set DINSII_TEST_LIVE_ALLOW_WRITES=1 to enable writes.")
    _validate_and_run_destructive_live_test()

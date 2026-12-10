from __future__ import annotations

import ipaddress
import re
from dataclasses import dataclass
from urllib.parse import unquote, urlsplit

SUPABASE_HOST_SUFFIX = ".supabase.co"
PROJECT_REF_PATTERN = re.compile(r"^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$")
LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})
INSECURE_HTTP_ENVIRONMENTS = frozenset({"development", "test"})
ALLOWED_URL_SCHEMES = frozenset({"http", "https"})
_HOST_LABEL_PATTERN = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
_CONTROL_CHARACTER_PATTERN = re.compile(r"[\x00-\x1f\x7f]")
_MAX_HOST_LENGTH = 253
_MAX_PROJECT_REF_LENGTH = 63


class SupabaseURLValidationError(ValueError):
    """Raised when a configured Supabase URL is unsafe or malformed."""


@dataclass(frozen=True)
class SupabaseProjectURL:
    """A validated Supabase project URL and its extracted project reference."""

    url: str
    project_ref: str | None


@dataclass(frozen=True)
class _ParsedSupabaseURL:
    scheme: str
    hostname: str
    port: int | None
    path: str
    is_loopback: bool


def _raise(parameter_name: str, message: str) -> None:
    raise SupabaseURLValidationError(f"{parameter_name} {message}")


def _reject_unsafe_characters(value: str, *, parameter_name: str) -> None:
    if any(character.isspace() for character in value):
        _raise(parameter_name, "must not contain whitespace.")
    if "\\" in value:
        _raise(parameter_name, "must not contain backslashes.")
    if _CONTROL_CHARACTER_PATTERN.search(value):
        _raise(parameter_name, "must not contain control characters.")


def _validate_hostname(
    hostname: str,
    *,
    parameter_name: str,
) -> bool:
    """Validate a DNS/IP hostname and return whether it is loopback."""

    if not hostname:
        _raise(parameter_name, "must include a hostname.")
    if not hostname.isascii():
        _raise(parameter_name, "must use an ASCII hostname.")
    if hostname.endswith("."):
        _raise(parameter_name, "must not use a trailing dot in the hostname.")
    if "%" in hostname:
        _raise(parameter_name, "must not use a scoped or encoded hostname.")

    normalized = hostname.lower()
    if normalized in LOOPBACK_HOSTS:
        return True

    try:
        address = ipaddress.ip_address(normalized)
    except ValueError:
        address = None
    if address is not None:
        if address.is_loopback:
            return True
        _raise(parameter_name, "must use a DNS hostname, not a non-loopback IP address.")

    if ":" in normalized:
        _raise(parameter_name, "must use a DNS hostname, not an IPv6 address.")

    if len(normalized) > _MAX_HOST_LENGTH:
        _raise(parameter_name, "contains a hostname that is too long.")

    labels = normalized.split(".")
    if len(labels) < 2:
        _raise(parameter_name, "must use a fully qualified hostname.")
    for label in labels:
        if not _HOST_LABEL_PATTERN.fullmatch(label):
            _raise(parameter_name, "contains a malformed hostname label.")
    return False


def _validate_path(path: str, *, parameter_name: str) -> None:
    decoded_path = unquote(path)
    if "\\" in decoded_path:
        _raise(parameter_name, "must not contain backslashes in the path.")
    if _CONTROL_CHARACTER_PATTERN.search(decoded_path):
        _raise(parameter_name, "must not contain control characters in the path.")
    if any(segment == ".." for segment in decoded_path.split("/")):
        _raise(parameter_name, "must not contain parent-directory path segments.")


def _parse_absolute_url(value: str, *, parameter_name: str) -> _ParsedSupabaseURL:
    candidate = value.strip()
    if not candidate:
        _raise(parameter_name, "must not be blank.")
    _reject_unsafe_characters(candidate, parameter_name=parameter_name)

    try:
        parsed = urlsplit(candidate)
        port = parsed.port
        hostname = parsed.hostname
    except ValueError:
        _raise(parameter_name, "is malformed.")

    scheme = parsed.scheme.lower()
    if scheme not in ALLOWED_URL_SCHEMES:
        _raise(parameter_name, "must use the http or https URL scheme.")
    if parsed.username is not None or parsed.password is not None:
        _raise(parameter_name, "must not contain embedded usernames or passwords.")
    if parsed.query or parsed.fragment:
        _raise(parameter_name, "must not contain a query string or fragment.")
    if hostname is None:
        _raise(parameter_name, "must include a hostname.")

    is_loopback = _validate_hostname(hostname, parameter_name=parameter_name)
    _validate_path(parsed.path, parameter_name=parameter_name)

    return _ParsedSupabaseURL(
        scheme=scheme,
        hostname=hostname.lower(),
        port=port,
        path=parsed.path,
        is_loopback=is_loopback,
    )


def _normalized_netloc(hostname: str, port: int | None) -> str:
    display_host = f"[{hostname}]" if ":" in hostname else hostname
    if port is not None:
        return f"{display_host}:{port}"
    return display_host


def _normalized_url(parsed: _ParsedSupabaseURL) -> str:
    path = parsed.path.rstrip("/")
    return f"{parsed.scheme}://{_normalized_netloc(parsed.hostname, parsed.port)}{path}"


def _loopback_http_allowed(environment: str) -> bool:
    return environment.strip().lower() in INSECURE_HTTP_ENVIRONMENTS


def validate_project_reference(
    value: str,
    *,
    parameter_name: str = "Supabase project reference",
) -> str:
    """Validate a bare Supabase project reference without normalizing it."""

    candidate = value.strip()
    if not candidate:
        _raise(parameter_name, "must not be blank.")
    if len(candidate) > _MAX_PROJECT_REF_LENGTH:
        _raise(parameter_name, "is too long.")
    if not candidate.isascii() or not PROJECT_REF_PATTERN.fullmatch(candidate):
        _raise(
            parameter_name,
            "must be a bare lowercase Supabase project reference, not a URL or "
            "a value containing whitespace.",
        )
    return candidate


def validate_supabase_project_url(
    value: str,
    *,
    environment: str,
    parameter_name: str = "Supabase URL",
) -> SupabaseProjectURL:
    """Validate the base Supabase project URL and extract its project reference.

    Hosted project URLs must be HTTPS and use the standard
    ``https://<project-ref>.supabase.co`` structure. A loopback HTTP URL is
    accepted only in the development or test environment; external HTTP URLs
    are never accepted. Credentials, explicit ports on hosted URLs, paths,
    query strings, and fragments are rejected.
    """

    parsed = _parse_absolute_url(value, parameter_name=parameter_name)

    if parsed.is_loopback:
        if not _loopback_http_allowed(environment):
            _raise(
                parameter_name,
                "must use the standard hosted Supabase HTTPS URL outside development or test.",
            )
        if parsed.path not in {"", "/"}:
            _raise(parameter_name, "must not contain a path.")
        return SupabaseProjectURL(url=_normalized_url(parsed), project_ref=None)

    if parsed.scheme != "https":
        _raise(parameter_name, "must use HTTPS for a non-loopback host.")
    if parsed.port is not None:
        _raise(parameter_name, "must not contain an explicit port.")
    if parsed.path not in {"", "/"}:
        _raise(parameter_name, "must not contain a path.")
    if not parsed.hostname.endswith(SUPABASE_HOST_SUFFIX):
        _raise(parameter_name, "must use the standard .supabase.co host.")

    project_ref = parsed.hostname[: -len(SUPABASE_HOST_SUFFIX)]
    try:
        validated_ref = validate_project_reference(
            project_ref,
            parameter_name=f"{parameter_name} project reference",
        )
    except SupabaseURLValidationError:
        _raise(parameter_name, "does not contain a valid Supabase project reference.")

    return SupabaseProjectURL(
        url=f"https://{parsed.hostname}",
        project_ref=validated_ref,
    )


def validate_supabase_endpoint_url(
    value: str,
    *,
    environment: str,
    parameter_name: str = "Supabase endpoint URL",
) -> str:
    """Validate an explicit Supabase Auth issuer or JWKS endpoint.

    Explicit endpoints may use a custom HTTPS hostname, but external HTTP is
    never allowed. Loopback HTTP is allowed only in development or test.
    Credentials, explicit ports on external hosts, query strings, fragments,
    malformed hosts, and parent-directory paths are rejected.
    """

    parsed = _parse_absolute_url(value, parameter_name=parameter_name)

    if parsed.is_loopback:
        if not _loopback_http_allowed(environment):
            _raise(
                parameter_name,
                "must use HTTPS outside development or test.",
            )
        return _normalized_url(parsed)

    if parsed.scheme != "https":
        _raise(parameter_name, "must use HTTPS for a non-loopback host.")
    if parsed.port is not None:
        _raise(parameter_name, "must not contain an explicit port.")
    return _normalized_url(parsed)

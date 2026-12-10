import asyncio
import json
import logging
import time
from collections.abc import Callable, Mapping
from typing import Any
from urllib.error import URLError
from urllib.request import Request, urlopen

import jwt
from pydantic import ValidationError

from app.core.config import Settings
from app.core.supabase_urls import (
    SupabaseURLValidationError,
    validate_supabase_endpoint_url,
)
from app.schemas.auth import SupabaseTokenClaims

logger = logging.getLogger(__name__)

JWKS_CACHE_TTL_SECONDS = 300
JWKS_FETCH_TIMEOUT_SECONDS = 10

JWKSFetcher = Callable[[], Mapping[str, Any]]


class AuthenticationError(Exception):
    """The supplied access token cannot be trusted."""


class AuthenticationConfigurationError(Exception):
    """Access-token verification is not configured on the server."""


class JWKSUnavailableError(Exception):
    """Supabase signing keys could not be retrieved or parsed."""


class SupabaseAuthService:
    """Verifies Supabase access tokens using the project's published JWKS.

    No JWT signing secret is stored. Signing keys are fetched from Supabase,
    cached by `kid`, and refreshed when the cache expires or a rotated key is
    encountered.
    """

    def __init__(
        self,
        settings: Settings,
        *,
        jwks_fetcher: JWKSFetcher | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._settings = settings
        self._jwks_fetcher = jwks_fetcher or self._fetch_jwks_from_supabase
        self._clock = clock
        self._signing_keys: dict[str, jwt.PyJWK] = {}
        self._keys_fetched_at: float | None = None
        self._refresh_lock = asyncio.Lock()

    @property
    def is_configured(self) -> bool:
        return self._settings.jwt_configured

    async def verify_access_token(self, token: str) -> SupabaseTokenClaims:
        """Verify a raw JWT and return its validated claims.

        Raises `AuthenticationError` for untrusted tokens,
        `AuthenticationConfigurationError` when server settings are missing,
        and `JWKSUnavailableError` when signing keys cannot be fetched.
        """
        if not self.is_configured:
            raise AuthenticationConfigurationError("Supabase JWT verification is not configured.")

        compact_token = token.strip()
        if not compact_token:
            raise AuthenticationError("The access token is missing.")

        try:
            header = jwt.get_unverified_header(compact_token)
        except jwt.PyJWTError as exc:
            raise AuthenticationError("The access token is malformed.") from exc

        algorithm = header.get("alg")
        key_id = header.get("kid")
        if (
            not isinstance(algorithm, str)
            or algorithm not in self._settings.supabase_jwt_algorithms
        ):
            raise AuthenticationError("The token signing algorithm is not allowed.")
        if not isinstance(key_id, str) or not key_id:
            raise AuthenticationError("The token key ID is missing.")

        signing_key = await self._get_signing_key(key_id, algorithm)

        issuer = self._settings.resolved_jwt_issuer
        if issuer is None:
            raise AuthenticationConfigurationError("The Supabase JWT issuer is missing.")

        try:
            payload = jwt.decode(
                compact_token,
                signing_key,
                algorithms=[algorithm],
                audience=self._settings.supabase_jwt_audience,
                issuer=issuer,
                options={
                    "require": ["exp", "iat", "sub", "iss", "aud"],
                    "verify_signature": True,
                    "verify_exp": True,
                    "verify_nbf": True,
                    "verify_iat": True,
                    "verify_aud": True,
                    "verify_iss": True,
                    "verify_sub": True,
                },
            )
        except jwt.PyJWTError as exc:
            raise AuthenticationError("The access token is invalid or expired.") from exc

        try:
            return SupabaseTokenClaims.model_validate(payload)
        except ValidationError as exc:
            raise AuthenticationError("The access token claims are invalid.") from exc

    async def _get_signing_key(self, key_id: str, algorithm: str) -> jwt.PyJWK:
        cached_key = self._signing_keys.get(key_id)
        if self._is_cache_fresh() and cached_key is not None:
            return self._validate_signing_key(cached_key, algorithm)

        async with self._refresh_lock:
            cached_key = self._signing_keys.get(key_id)
            if self._is_cache_fresh() and cached_key is not None:
                return self._validate_signing_key(cached_key, algorithm)

            try:
                await self._refresh_signing_keys()
            except JWKSUnavailableError:
                if cached_key is not None:
                    logger.warning("Supabase JWKS refresh failed; using a cached signing key.")
                    return self._validate_signing_key(cached_key, algorithm)
                raise

            refreshed_key = self._signing_keys.get(key_id)
            if refreshed_key is None:
                raise AuthenticationError("The token references an unknown signing key.")
            return self._validate_signing_key(refreshed_key, algorithm)

    def _is_cache_fresh(self) -> bool:
        if self._keys_fetched_at is None:
            return False
        return self._clock() - self._keys_fetched_at < JWKS_CACHE_TTL_SECONDS

    async def _refresh_signing_keys(self) -> None:
        try:
            raw_jwks = await asyncio.to_thread(self._jwks_fetcher)
        except (AuthenticationConfigurationError, JWKSUnavailableError):
            raise
        except Exception as exc:
            raise JWKSUnavailableError("Unable to fetch Supabase signing keys.") from exc

        if not isinstance(raw_jwks, Mapping):
            raise JWKSUnavailableError("The Supabase JWKS response is not a JSON object.")

        try:
            jwks = jwt.PyJWKSet.from_dict(dict(raw_jwks))
        except (jwt.PyJWTError, TypeError, ValueError) as exc:
            raise JWKSUnavailableError("The Supabase JWKS response is invalid.") from exc

        allowed_algorithms = set(self._settings.supabase_jwt_algorithms)
        signing_keys: dict[str, jwt.PyJWK] = {}
        for key in jwks.keys:
            if not key.key_id:
                continue
            if key.algorithm_name not in allowed_algorithms:
                continue
            if key.public_key_use not in (None, "sig"):
                continue
            signing_keys[key.key_id] = key

        if not signing_keys:
            raise JWKSUnavailableError("The Supabase JWKS has no usable signing keys.")

        self._signing_keys = signing_keys
        self._keys_fetched_at = self._clock()

    def _validate_signing_key(self, key: jwt.PyJWK, algorithm: str) -> jwt.PyJWK:
        if key.algorithm_name not in self._settings.supabase_jwt_algorithms:
            raise AuthenticationError("The signing-key algorithm is not allowed.")
        if key.algorithm_name != algorithm:
            raise AuthenticationError("The token algorithm does not match its signing key.")
        return key

    def _fetch_jwks_from_supabase(self) -> Mapping[str, Any]:
        jwks_url = self._settings.resolved_jwks_url
        if jwks_url is None:
            raise AuthenticationConfigurationError("The Supabase JWKS URL is missing.")

        self._validate_jwks_url(jwks_url)

        request = Request(
            jwks_url,
            headers={"Accept": "application/json", "User-Agent": "dinsii-backend"},
        )
        try:
            with urlopen(request, timeout=JWKS_FETCH_TIMEOUT_SECONDS) as response:
                if response.status != 200:
                    raise JWKSUnavailableError("Supabase JWKS returned an unexpected status.")
                body = response.read()
        except (URLError, TimeoutError, OSError) as exc:
            raise JWKSUnavailableError("Unable to fetch the Supabase JWKS.") from exc

        try:
            payload = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise JWKSUnavailableError("The Supabase JWKS response was not valid JSON.") from exc

        if not isinstance(payload, dict):
            raise JWKSUnavailableError("The Supabase JWKS response is not a JSON object.")
        return payload

    def _validate_jwks_url(self, jwks_url: str) -> None:
        """Validate the JWKS endpoint before fetching.

        Enforces environment-specific HTTPS rules: external hosts must use HTTPS,
        loopback HTTP is allowed only in development or test environment.
        Rejects credentials, query strings, fragments and malformed hosts.
        """
        environment = self._settings.environment
        try:
            validate_supabase_endpoint_url(jwks_url, environment=environment)
        except SupabaseURLValidationError as exc:
            raise AuthenticationConfigurationError(
                f"Supabase JWKS endpoint validation failed: {exc}"
            ) from None

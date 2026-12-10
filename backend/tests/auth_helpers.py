import time
from collections.abc import Mapping
from typing import Any

import jwt
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from cryptography.hazmat.primitives.asymmetric.ec import EllipticCurvePrivateKey
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPrivateKey
from jwt.algorithms import ECAlgorithm, RSAAlgorithm

from app.core.config import Settings
from app.services.auth import JWKSUnavailableError

PrivateKey = EllipticCurvePrivateKey | RSAPrivateKey


def generate_ec_keypair() -> EllipticCurvePrivateKey:
    return ec.generate_private_key(ec.SECP256R1())


def generate_rsa_keypair() -> RSAPrivateKey:
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def build_public_jwk(private_key: PrivateKey, *, key_id: str, algorithm: str) -> dict[str, Any]:
    if algorithm.startswith("ES"):
        jwk = ECAlgorithm.to_jwk(private_key.public_key(), as_dict=True)
    elif algorithm.startswith("RS"):
        jwk = RSAAlgorithm.to_jwk(private_key.public_key(), as_dict=True)
    else:
        raise ValueError(f"Unsupported test algorithm: {algorithm}")

    return {**jwk, "kid": key_id, "alg": algorithm, "use": "sig"}


class FakeJWKS:
    """In-memory JWKS endpoint that can simulate outages and key rotation."""

    def __init__(self) -> None:
        self._keys: dict[str, dict[str, Any]] = {}
        self.fetch_count = 0
        self.fail = False

    def add_key(self, private_key: PrivateKey, *, key_id: str, algorithm: str = "ES256") -> None:
        self._keys[key_id] = build_public_jwk(private_key, key_id=key_id, algorithm=algorithm)

    def remove_key(self, key_id: str) -> None:
        self._keys.pop(key_id, None)

    def __call__(self) -> Mapping[str, Any]:
        self.fetch_count += 1
        if self.fail:
            raise JWKSUnavailableError("Simulated JWKS outage.")
        return {"keys": list(self._keys.values())}


def create_access_token(
    private_key: PrivateKey,
    settings: Settings,
    *,
    key_id: str = "test-key-1",
    algorithm: str = "ES256",
    subject: str = "test-user-id",
    email: str | None = "user@example.com",
    issuer: str | None = None,
    audience: str | list[str] | None = None,
    expires_in: int = 300,
    issued_at_offset: int = -5,
    app_metadata: dict[str, Any] | None = None,
    extra_claims: dict[str, Any] | None = None,
    omit_claims: tuple[str, ...] = (),
) -> str:
    now = int(time.time())
    payload: dict[str, Any] = {
        "sub": subject,
        "iss": issuer if issuer is not None else settings.resolved_jwt_issuer,
        "aud": audience if audience is not None else settings.supabase_jwt_audience,
        "iat": now + issued_at_offset,
        "exp": now + expires_in,
        "session_id": "test-session-id",
        "aal": "aal1",
        "role": "authenticated",
        "app_metadata": app_metadata
        if app_metadata is not None
        else {"provider": "email", "providers": ["email"]},
        "user_metadata": {"role": "admin", "display_name": "Test User"},
        "is_anonymous": False,
    }
    if email is not None:
        payload["email"] = email
    if extra_claims:
        payload.update(extra_claims)
    for claim in omit_claims:
        payload.pop(claim, None)

    return jwt.encode(
        payload,
        private_key,
        algorithm=algorithm,
        headers={"kid": key_id, "typ": "JWT"},
    )


def build_symmetric_token(settings: Settings, *, key_id: str = "test-key-1") -> str:
    now = int(time.time())
    payload = {
        "sub": "test-user-id",
        "iss": settings.resolved_jwt_issuer,
        "aud": settings.supabase_jwt_audience,
        "iat": now - 5,
        "exp": now + 300,
        "email": "user@example.com",
        "is_anonymous": False,
    }
    return jwt.encode(
        payload,
        "test-only-symmetric-secret-value",
        algorithm="HS256",
        headers={"kid": key_id, "typ": "JWT"},
    )

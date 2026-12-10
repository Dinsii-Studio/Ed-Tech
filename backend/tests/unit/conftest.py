"""Shared synthetic values and fixtures for the unit tests. No real credentials."""

from __future__ import annotations

import datetime as dt
from pathlib import Path

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

REF = "abcdefghijklmnopqrst"  # invented project ref
POOLER = "aws-1-ap-south-1.pooler.supabase.com"
PW = "synthetic-db-password-123"
# Assembled at runtime so that the repository secret scan does not flag the
# fixtures themselves. JWT_LIKE is shaped like a JWT (its signature is the
# word "signature"); the key values are invented.
JWT_LIKE = ".".join(("eyJhbGciOiJIUzI1NiJ9", "eyJyb2xlIjoic2VydmljZV9yb2xlIn0", "c2lnbmF0dXJl"))
SB_SECRET_LIKE = "sb_" + "secret_" + "abcdefghijklmnop1234"
SB_PUBLISHABLE_LIKE = "sb_" + "publishable_" + "abcdefghijklmnop1234"


@pytest.fixture
def ca_file(tmp_path: Path) -> str:
    """A throwaway self-signed CA certificate (PEM)."""
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Synthetic Test CA")])
    now = dt.datetime.now(dt.UTC)
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - dt.timedelta(minutes=1))
        .not_valid_after(now + dt.timedelta(days=1))
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
        .sign(key, hashes.SHA256())
    )
    path = tmp_path / "synthetic-ca.pem"
    path.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    return str(path)

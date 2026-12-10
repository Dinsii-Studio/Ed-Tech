"""Print a PostgreSQL SCRAM-SHA-256 verifier for a password read from stdin.

scripts/db_bootstrap.sql accepts verifiers only, never plaintext passwords, so
the password never reaches the server, its logs, or psql's echo. PostgreSQL
stores a pre-computed verifier as-is (CREATE ROLE ... PASSWORD 'SCRAM-SHA-256$...').

Usage (the password is read without echo from a terminal, or from a pipe):

    python scripts/scram_verifier.py < migrator.password
    python scripts/scram_verifier.py            # prompts, input hidden

Output: exactly one line, the verifier. The verifier is not a password, but it
allows an offline guessing attack, so treat it as sensitive and do not commit it.

The password must be 16 to 128 printable ASCII characters (no spaces). That
keeps SASLprep normalisation the identity, so the verifier always matches what
the server derives at login.
"""

from __future__ import annotations

import base64
import getpass
import hashlib
import hmac
import secrets
import sys

ITERATIONS = 4096  # PostgreSQL's default scram_iterations
MIN_LENGTH = 16
MAX_LENGTH = 128


class PasswordRejected(ValueError):
    """The password does not meet the bootstrap's rules (message never includes it)."""


def validate_password(password: str) -> None:
    if not MIN_LENGTH <= len(password) <= MAX_LENGTH:
        raise PasswordRejected(f"password must be {MIN_LENGTH} to {MAX_LENGTH} characters")
    if not all("!" <= ch <= "~" for ch in password):
        raise PasswordRejected("password must be printable ASCII without spaces")


def scram_sha256_verifier(
    password: str, *, salt: bytes | None = None, iterations: int = ITERATIONS
) -> str:
    """The verifier PostgreSQL would store for this password (RFC 5802 / RFC 7677)."""
    validate_password(password)
    salt = secrets.token_bytes(16) if salt is None else salt
    salted = hashlib.pbkdf2_hmac("sha256", password.encode("ascii"), salt, iterations)
    client_key = hmac.new(salted, b"Client Key", hashlib.sha256).digest()
    stored_key = hashlib.sha256(client_key).digest()
    server_key = hmac.new(salted, b"Server Key", hashlib.sha256).digest()

    def b64(raw: bytes) -> str:
        return base64.b64encode(raw).decode("ascii")

    return f"SCRAM-SHA-256${iterations}:{b64(salt)}${b64(stored_key)}:{b64(server_key)}"


def _read_password() -> str:
    if sys.stdin.isatty():
        return getpass.getpass("Password (hidden): ")
    return sys.stdin.readline().rstrip("\r\n")


def main() -> int:
    try:
        print(scram_sha256_verifier(_read_password()))
    except PasswordRejected as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

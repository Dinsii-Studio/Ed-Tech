"""A lightweight secret scan of the files git would commit (CI also runs gitleaks).

Scans tracked and untracked-but-not-ignored files. ``.env`` is git-ignored and
therefore never read here.
"""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]

PATTERNS = {
    "jwt": re.compile(r"eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}"),
    "supabase_secret_key": re.compile(r"sb_secret_[A-Za-z0-9_-]{10,}"),
    "private_key": re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    # A database URL with an inline password of 8+ characters that is not a
    # placeholder: <password>, ${VAR}, ***, {f-string} or an obviously fake word
    # (the legacy safety tests use DSNs such as postgres:password@...).
    "database_password": re.compile(
        r"postgres(?:ql)?(?:\+asyncpg)?://[^:@/\s\"']+:"
        r"(?![<${*%])"  # placeholders, f-strings and URL-encoded test values
        r"(?![^@]*(?i:example|placeholder|changeme|password|local|wrong|dummy|fake|test))"
        r"[^@\s\"'<>]{8,}@"
    ),
}

SKIP_SUFFIXES = {".png", ".jpg", ".jpeg", ".gif", ".pdf", ".ico", ".lock"}


def _candidate_files() -> list[Path]:
    try:
        output = subprocess.run(
            ["git", "ls-files", "--cached", "--others", "--exclude-standard"],
            cwd=ROOT,
            check=True,
            capture_output=True,
            text=True,
        ).stdout
    except (OSError, subprocess.CalledProcessError):
        pytest.skip("git is not available")
    files = [ROOT / line for line in output.splitlines() if line.strip()]
    return [path for path in files if path.is_file() and path.suffix not in SKIP_SUFFIXES]


def test_env_file_is_ignored() -> None:
    files = {path.relative_to(ROOT).as_posix() for path in _candidate_files()}
    assert ".env" not in files


def test_no_secrets_in_committable_files() -> None:
    findings: list[str] = []
    for path in _candidate_files():
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        for name, pattern in PATTERNS.items():
            for match in pattern.finditer(text):
                line = text.count("\n", 0, match.start()) + 1
                findings.append(f"{path.relative_to(ROOT).as_posix()}:{line}: {name}")
    assert findings == []

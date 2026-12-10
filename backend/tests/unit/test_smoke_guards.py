"""Guards of the opt-in Supabase smoke test, exercised without any network access."""

from __future__ import annotations

import pytest
from _pytest.outcomes import Failed, Skipped

from tests.supabase_smoke import test_readonly_smoke as smoke
from tests.unit.conftest import POOLER, PW, REF


@pytest.fixture(autouse=True)
def _clean_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("DINSII_SUPABASE_SMOKE", "DINSII_SUPABASE_SMOKE_EXPECTED_HOST", "CI",
                 "GITHUB_ACTIONS", "DINSII_DATABASE_URL_API"):  # fmt: skip
        monkeypatch.delenv(name, raising=False)


def test_skips_without_opt_in() -> None:
    with pytest.raises(Skipped):
        smoke._opted_in_settings()


@pytest.mark.parametrize("marker", ["CI", "GITHUB_ACTIONS"])
def test_never_runs_in_ci(monkeypatch: pytest.MonkeyPatch, marker: str) -> None:
    monkeypatch.setenv("DINSII_SUPABASE_SMOKE", "1")
    monkeypatch.setenv(marker, "true")
    with pytest.raises(Skipped, match="CI"):
        smoke._opted_in_settings()


@pytest.mark.parametrize("host", ["", "db.example.supabase.co", f"{POOLER}.evil.example"])
def test_requires_the_exact_approved_host(monkeypatch: pytest.MonkeyPatch, host: str) -> None:
    monkeypatch.setenv("DINSII_SUPABASE_SMOKE", "1")
    monkeypatch.setenv("DINSII_SUPABASE_SMOKE_EXPECTED_HOST", host)
    with pytest.raises(Failed, match="BLOCKED"):
        smoke._opted_in_settings()


def test_refuses_a_local_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DINSII_SUPABASE_SMOKE", "1")
    monkeypatch.setenv("DINSII_SUPABASE_SMOKE_EXPECTED_HOST", POOLER)
    monkeypatch.setenv(
        "DINSII_DATABASE_URL_API", f"postgresql://dinsii_api:{PW}@127.0.0.1:55432/dinsii_local"
    )
    with pytest.raises(Failed, match="does not match") as info:
        smoke._opted_in_settings()
    assert PW not in str(info.value)


class _DriverError(Exception):
    pass


@pytest.mark.parametrize(
    ("error", "expected"),
    [
        (_DriverError("Tenant or user not found"), "not provisioned"),
        (_DriverError("password authentication failed for user"), "not provisioned"),
        (_DriverError("certificate verify failed: unable to get local issuer"), "TLS"),
        (TimeoutError(), "could not be reached"),
        (_DriverError("anything else"), "connection failed"),
    ],
)
def test_failures_are_classified_without_details(error: Exception, expected: str) -> None:
    wrapper = RuntimeError(f"dinsii_api.{REF}:{PW}@{POOLER}")
    wrapper.orig = error  # type: ignore[attr-defined]  # like SQLAlchemy's DBAPIError
    reason = smoke._classify(wrapper)
    assert expected in reason
    for fragment in (PW, REF, POOLER):
        assert fragment not in reason

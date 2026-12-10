"""The legacy live Supabase tests need an explicit per-run opt-in (no network here).

Loading .env into the test environment (as editors do by default) must never be
enough to contact a real Supabase project.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from tests import test_live_supabase as live

ROOT = Path(__file__).resolve().parents[2]

# Everything a developer's .env could contain for the live tests, all synthetic.
DOTENV_LIKE = {
    "DINSII_SUPABASE_URL": "https://abcdefghijklmnopqrst.supabase.co",
    "DINSII_SUPABASE_ANON_KEY": "synthetic-anon-key",
    "DINSII_TEST_EXPECTED_PROJECT_REF": "abcdefghijklmnopqrst",
    "DINSII_TEST_POSTGRES_DSN": "postgresql://postgres.abcdefghijklmnopqrst:x@h:5432/postgres",
    "DINSII_TEST_ACCESS_TOKEN": "synthetic-token",
}


def test_dotenv_style_settings_alone_do_not_enable_live_tests() -> None:
    assert live.live_opt_in_skip_reason(DOTENV_LIKE) is not None


@pytest.mark.parametrize("value", ["1", "true", "yes", "legacy-attendance-project ", ""])
def test_only_the_exact_opt_in_value_enables_live_tests(value: str) -> None:
    environ = {**DOTENV_LIKE, live.LIVE_OPT_IN_ENV: value}
    expected_enabled = value.strip() == live.LIVE_OPT_IN_VALUE
    assert (live.live_opt_in_skip_reason(environ) is None) is expected_enabled


def test_exact_opt_in_enables_live_tests_outside_ci() -> None:
    environ = {**DOTENV_LIKE, live.LIVE_OPT_IN_ENV: live.LIVE_OPT_IN_VALUE}
    assert live.live_opt_in_skip_reason(environ) is None


@pytest.mark.parametrize("marker", ["CI", "GITHUB_ACTIONS"])
def test_live_tests_never_run_in_ci_even_when_opted_in(marker: str) -> None:
    environ = {**DOTENV_LIKE, live.LIVE_OPT_IN_ENV: live.LIVE_OPT_IN_VALUE, marker: "true"}
    reason = live.live_opt_in_skip_reason(environ)
    assert reason is not None and "CI" in reason


def test_the_opt_in_is_not_in_env_example() -> None:
    """The opt-in is a per-run decision and must never be suggested for .env."""
    example = (ROOT / ".env.example").read_text(encoding="utf-8")
    assert live.LIVE_OPT_IN_ENV not in example
    assert live.LIVE_OPT_IN_VALUE not in example


def test_the_live_module_wires_the_guard_as_an_autouse_fixture() -> None:
    source = (ROOT / "tests" / "test_live_supabase.py").read_text(encoding="utf-8")
    source = source.replace("\r\n", "\n")
    assert "@pytest.fixture(autouse=True)\ndef _require_explicit_live_opt_in()" in source
    assert "live_opt_in_skip_reason(os.environ)" in source

"""G6: the required status checks on main stay unique and always report.

Branch protection on main requires three checks by name: backend-tests,
cms-tests and secrets-gitleaks. A required check that never reports blocks a
pull request forever, and a check name used by two jobs is ambiguous. These
text checks keep the workflows in the shape the protection rules expect (no
YAML library: the dev dependencies do not include one).
"""

from __future__ import annotations

import re
from pathlib import Path

WORKFLOWS = Path(__file__).resolve().parents[3] / ".github" / "workflows"
REQUIRED = {
    "backend.yml": "backend-tests",
    "cms.yml": "cms-tests",
    "secrets.yml": "secrets-gitleaks",
}


def _text(name: str) -> str:
    return (WORKFLOWS / name).read_text(encoding="utf-8")


def _job_names() -> list[str]:
    names: list[str] = []
    for path in sorted(WORKFLOWS.glob("*.yml")):
        names += re.findall(r"^    name: (\S+)\s*$", path.read_text(encoding="utf-8"), re.M)
    return names


def _pull_request_block(text: str) -> str:
    match = re.search(r"^  pull_request:\n((?:    .*\n)*)", text, re.M)
    assert match is not None, "no pull_request trigger"
    return match.group(1)


def test_required_check_names_exist_and_are_unique() -> None:
    names = _job_names()
    assert len(names) == len(set(names)), names
    for workflow, check in REQUIRED.items():
        assert f"\n    name: {check}\n" in _text(workflow), (workflow, check)


def test_pull_requests_are_never_filtered_by_path() -> None:
    """A path filter would leave the required check pending on other pull requests."""
    for workflow in REQUIRED:
        assert "paths" not in _pull_request_block(_text(workflow)), workflow


def test_gitleaks_runs_only_in_its_own_workflow_on_every_pull_request() -> None:
    text = _text("secrets.yml")
    assert "paths" not in text
    assert "fetch-depth: 0" in text  # the whole history
    assert "ghcr.io/gitleaks/gitleaks:v8.21.2" in text
    for workflow in ("backend.yml", "cms.yml"):
        assert "gitleaks" not in _text(workflow), workflow


def test_skipped_tests_fail_safe() -> None:
    """The tests run unless change detection succeeded and found nothing relevant."""
    for workflow, check in (("backend.yml", "backend-tests"), ("cms.yml", "cms-tests")):
        text = _text(workflow)
        assert f"  {check}:\n    # Required status check" in text, workflow
        assert (
            "if: ${{ !cancelled() && (needs.changes.result != 'success' "
            "|| needs.changes.outputs.run == 'true') }}"
        ) in text, workflow
        # Untrusted event values reach the shell only through env, never inline.
        assert '"$BASE...$HEAD"' in text and "BASE: ${{ github.event.pull_request" in text

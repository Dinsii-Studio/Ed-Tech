"""Pure rules behind the CMS workflow (no database)."""

import pytest
from pydantic import ValidationError

from app.domain.cms.service import TRANSITIONS
from app.domain.policies import can_manage_content, can_publish_content
from app.schemas.cms import TransitionRequest


@pytest.mark.parametrize(
    ("roles", "manage", "publish"),
    [
        ({"content_editor"}, True, False),
        ({"content_publisher"}, True, True),
        ({"super_admin"}, True, True),
        ({"parent"}, False, False),
        ({"student"}, False, False),
        (set(), False, False),
    ],
)
def test_role_policies(roles: set[str], manage: bool, publish: bool) -> None:
    assert can_manage_content(roles) is manage
    assert can_publish_content(roles) is publish


def test_only_submit_is_open_to_editors() -> None:
    assert [name for name, rule in TRANSITIONS.items() if not rule.publisher_only] == ["submit"]


def test_nothing_reaches_published_except_from_approved() -> None:
    sources = {
        source
        for rule in TRANSITIONS.values()
        if rule.target == "published"
        for source in rule.sources
    }
    assert sources == {"approved"}


def test_reject_needs_a_note() -> None:
    with pytest.raises(ValidationError):
        TransitionRequest(action="reject")
    with pytest.raises(ValidationError):
        TransitionRequest(action="reject", note="   ok  ")
    assert TransitionRequest(action="reject", note="  needs examples ").note == "needs examples"


def test_unknown_fields_and_actions_are_refused() -> None:
    with pytest.raises(ValidationError):
        TransitionRequest.model_validate({"action": "submit", "status": "published"})
    with pytest.raises(ValidationError):
        TransitionRequest.model_validate({"action": "force_publish"})
    with pytest.raises(ValidationError):
        TransitionRequest(action="submit", note="x" * 301)

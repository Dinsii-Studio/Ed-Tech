"""Synthetic API-01 cases for learner HTTP integration tests."""

from dataclasses import dataclass
from typing import Any
from uuid import UUID

from tests.integration.world import World


@dataclass(frozen=True)
class ReadCase:
    name: str
    path: str
    actor: UUID | None
    status: int


def read_cases(w: World) -> list[ReadCase]:
    cases = []
    for resource, visible, draft, foreign, suffix in (
        ("chapters", w.ch_pub, w.ch_draft, w.ch_orgb, "/concepts"),
        ("concepts", w.k_pub, w.k_draft, w.k_orgb, ""),
    ):
        for label, actor, target, status in (
            ("anonymous", None, visible, 401),
            ("parent", w.parent_a, visible, 403),
            ("editor", w.editor, visible, 403),
            ("publisher", w.publisher, visible, 403),
            ("pending", w.child_p_user, visible, 403),
            ("draft", w.child_a_user, draft, 404),
            ("foreign", w.child_a_user, foreign, 404),
            ("unknown", w.child_a_user, UUID(int=0), 404),
            ("malformed", w.child_a_user, "bad-id", 422),
            ("visible", w.child_a_user, visible, 200),
        ):
            cases.append(
                ReadCase(
                    f"{resource}-{label}",
                    f"/api/v1/learn/{resource}/{target}{suffix}",
                    actor,
                    status,
                )
            )
    return cases


SUMMARY = {"id", "order_no", "title_en", "est_minutes"}


def _ordered(rows: list[dict[str, Any]], fields: set[str]) -> None:
    assert all(set(row) == fields for row in rows)
    keys = [(row["order_no"], row.get("id", "")) for row in rows]
    assert keys == sorted(keys)
    assert len(keys) == len(set(keys))


def assert_learner_projection(body: dict[str, Any]) -> None:
    """Fail closed on new staff-only fields at any DTO level."""
    if "chapter" in body:
        assert set(body) == {"chapter", "concepts"}
        assert set(body["chapter"]) == {"id", "order_no"}
        _ordered(body["concepts"], SUMMARY)
        return
    assert set(body) == SUMMARY | {"summary_en", "video", "key_points", "questions"}
    if body["video"] is not None:
        assert set(body["video"]) == {"provider", "external_id", "duration_s"}
    _ordered(body["key_points"], {"order_no", "text"})
    _ordered(body["questions"], {"id", "order_no", "prompt", "options"})
    for question in body["questions"]:
        _ordered(question["options"], {"id", "order_no", "text"})

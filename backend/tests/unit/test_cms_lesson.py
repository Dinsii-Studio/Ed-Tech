"""Lesson content in the CMS (task BE-03): detail assembly, publish checks, answer key.

No database: a fake session answers each SQL statement the service sends and
records which database role was active, so the tests can check that the answer
key is read only as dinsii_system and that dinsii_api never names is_correct.
The same rules against real PostgreSQL are in tests/integration/test_cms_api.py.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import pytest
from pydantic import ValidationError

from app.api.v1.routes.cms import _detail
from app.domain.cms import service as svc
from app.domain.cms.service import (
    CmsService,
    KeyPoint,
    Lesson,
    Option,
    Question,
    Video,
    completeness_failures,
)
from app.domain.errors import CompletenessError
from app.schemas.cms import CmsConceptDetailResponse, CmsConceptResponse
from tests.unit.cms_fakes import FakeDatabase, FakeSession
from tests.unit.cms_fakes import Result as _Result

NOW = datetime(2026, 12, 10, tzinfo=UTC)


def _concept_row(concept_id: UUID, **overrides: Any) -> dict[str, Any]:
    row = {
        "id": concept_id,
        "code": "syn-k1",
        "title_en": "Adding fractions",
        "summary_en": "How to add two fractions.",
        "difficulty": 2,
        "est_minutes": 10,
        "status": "draft",
        "organization_id": None,
        "updated_at": NOW,
    }
    row.update(overrides)
    return row


TEST_VIDEO = uuid4().hex[:11]


def _lesson_answers(
    concept_id: UUID,
    *,
    questions: int = 5,
    key_points: int = 3,
    video: bool = True,
    correct_per_question: int = 1,
) -> dict[Any, _Result]:
    q_ids = [uuid4() for _ in range(questions)]
    options = []
    correct = []
    for q in q_ids:
        for n in range(1, 5):
            option_id = uuid4()
            options.append({"id": option_id, "question_id": q, "order_no": n, "text_en": f"o{n}"})
            if n <= correct_per_question:
                correct.append({"id": option_id})
    return {
        svc.VIDEO_SQL: _Result(
            [{"provider": "youtube", "external_id": TEST_VIDEO, "duration_s": 300}] if video else []
        ),
        svc.KEY_POINTS_SQL: _Result(
            [{"order_no": n, "text_en": f"point {n}"} for n in range(1, key_points + 1)]
        ),
        svc.QUESTIONS_SQL: _Result(
            [
                {"id": q, "order_no": n, "prompt_en": f"q{n}?", "explanation_en": "because"}
                for n, q in enumerate(q_ids, 1)
            ]
        ),
        svc.OPTIONS_SQL: _Result(options),
        svc.ANSWER_KEY_SQL: _Result(correct),
    }


def _lesson(
    *, video: str | None = TEST_VIDEO, key_points: int = 3, questions: int = 5, correct: int = 1
) -> Lesson:
    return Lesson(
        video=Video("youtube", video, None) if video else None,
        key_points=tuple(KeyPoint(n, f"p{n}") for n in range(1, key_points + 1)),
        questions=tuple(
            Question(
                uuid4(),
                n,
                f"q{n}",
                None,
                tuple(Option(uuid4(), m, f"o{m}", m <= correct) for m in range(1, 5)),
            )
            for n in range(1, questions + 1)
        ),
    )


# --- Publish completeness ------------------------------------------------------------


def test_partial_check_covers_only_the_chapter_link() -> None:
    assert completeness_failures(linked_chapters=1) == []
    assert [f["check"] for f in completeness_failures(linked_chapters=0)] == ["linked_to_chapter"]
    # Without a lesson (media checked separately), missing content is not a failure.
    assert completeness_failures(linked_chapters=1, title_en=None) == []


def test_a_complete_lesson_passes_the_publish_check() -> None:
    assert completeness_failures(linked_chapters=1, title_en="T", lesson=_lesson()) == []
    eight = _lesson(key_points=8, questions=12)
    assert completeness_failures(linked_chapters=2, title_en="T", lesson=eight) == []


def test_every_failed_check_is_one_details_entry_in_a_stable_order() -> None:
    empty = Lesson(video=None, key_points=(), questions=())
    failures = completeness_failures(linked_chapters=0, title_en="  ", lesson=empty)
    assert [f["check"] for f in failures] == [
        "linked_to_chapter",
        "title",
        "video",
        "key_points",
        "questions",
    ]
    assert failures[3]["message"] == "Add 3 to 8 key points (this concept has 0)."
    assert failures[4]["message"] == "Add at least 5 questions (this concept has 0)."
    assert all(set(f) == {"check", "message"} for f in failures)


@pytest.mark.parametrize(("count", "ok"), [(2, False), (3, True), (8, True), (9, False)])
def test_key_point_bounds(count: int, ok: bool) -> None:
    failures = completeness_failures(
        linked_chapters=1, title_en="T", lesson=_lesson(key_points=count)
    )
    assert (failures == []) is ok


@pytest.mark.parametrize("correct", [0, 2])
def test_each_question_needs_exactly_one_correct_option(correct: int) -> None:
    failures = completeness_failures(
        linked_chapters=1, title_en="T", lesson=_lesson(correct=correct)
    )
    assert failures == [
        {
            "check": "one_correct_option",
            "message": "Give each question exactly one correct option (question 1, 2, 3, 4, 5).",
        }
    ]


def test_a_placeholder_video_cannot_be_published() -> None:
    failures = completeness_failures(
        linked_chapters=1, title_en="T", lesson=_lesson(video="REPLACE_ME")
    )
    assert failures == [{"check": "video", "message": "Replace the placeholder video id."}]


# --- Detail assembly and the answer key ------------------------------------------------


async def test_detail_reads_the_answer_key_only_as_dinsii_system() -> None:
    concept_id = uuid4()
    answers = {
        svc.LIST_CONCEPTS_SQL: _Result([_concept_row(concept_id)]),
        **_lesson_answers(concept_id),
    }
    session = FakeSession(answers)
    service = CmsService(FakeDatabase(session, ("content_editor",)))  # type: ignore[arg-type]

    detail = await service.get_concept(uuid4(), concept_id)

    assert detail.concept.title_en == "Adding fractions"
    assert detail.lesson.video == Video("youtube", TEST_VIDEO, 300)
    assert [k.order_no for k in detail.lesson.key_points] == [1, 2, 3]
    assert len(detail.lesson.questions) == 5
    for question in detail.lesson.questions:
        assert [o.is_correct for o in question.options] == [True, False, False, False]

    for role, sql in session.log:
        if "is_correct" in sql:
            assert role == "dinsii_system", sql
    assert session.role == "dinsii_api"  # switched back
    assert "is_correct" not in str(svc.OPTIONS_SQL)
    assert "is_correct" in str(svc.ANSWER_KEY_SQL)


async def test_detail_without_questions_never_switches_role() -> None:
    concept_id = uuid4()
    answers = {
        svc.LIST_CONCEPTS_SQL: _Result([_concept_row(concept_id, title_en=None)]),
        **_lesson_answers(concept_id, questions=0, key_points=0, video=False),
    }
    session = FakeSession(answers)
    service = CmsService(FakeDatabase(session, ("content_publisher",)))  # type: ignore[arg-type]
    detail = await service.get_concept(uuid4(), concept_id)
    assert detail.lesson == Lesson(video=None, key_points=(), questions=())
    assert all(role == "dinsii_api" for role, _ in session.log)


def test_detail_response_has_exactly_the_fields_the_cms_reads() -> None:
    concept_id = uuid4()
    concept = svc.CmsConcept(
        id=concept_id,
        code="syn-k1",
        difficulty=2,
        est_minutes=10,
        status="draft",
        organization_id=None,
        updated_at=NOW,
        placements=(),
        prerequisite_ids=(),
        title_en="T",
        summary_en="S",
    )
    body = _detail(svc.CmsConceptDetail(concept, _lesson())).model_dump(mode="json")
    added = set(body) - set(CmsConceptResponse.model_fields)
    assert added == {"summary_en", "video", "key_points", "questions"}
    assert body["title_en"] == "T"
    assert set(body["video"]) == {"provider", "external_id", "duration_s"}
    assert set(body["key_points"][0]) == {"order_no", "text"}
    assert set(body["questions"][0]) == {"id", "order_no", "prompt", "explanation", "options"}
    assert set(body["questions"][0]["options"][0]) == {"id", "order_no", "text", "is_correct"}

    empty = _detail(svc.CmsConceptDetail(concept, Lesson(None, (), ()))).model_dump(mode="json")
    assert empty["video"] is None and empty["key_points"] == [] and empty["questions"] == []


def test_list_items_carry_title_but_not_lesson_content() -> None:
    fields = set(CmsConceptResponse.model_fields)
    assert "title_en" in fields
    assert not fields & {"summary_en", "video", "key_points", "questions"}
    assert issubclass(CmsConceptDetailResponse, CmsConceptResponse)


def test_video_provider_is_restricted() -> None:
    with pytest.raises(ValidationError):
        CmsConceptDetailResponse.model_validate(
            {
                "id": str(uuid4()),
                "code": "x",
                "difficulty": 1,
                "est_minutes": 5,
                "status": "draft",
                "updated_at": NOW.isoformat(),
                "placements": [],
                "prerequisite_ids": [],
                "video": {"provider": "dailymotion", "external_id": "x"},
                "key_points": [],
                "questions": [],
            }
        )


# --- Transitions -----------------------------------------------------------------------


def _transition_answers(concept_id: UUID, status: str, **lesson: Any) -> dict[Any, _Result]:
    return {
        svc.LOCK_CONCEPT_SQL: _Result(
            [
                {
                    "id": concept_id,
                    "status": status,
                    "updated_by": None,
                    "organization_id": None,
                    "title_en": lesson.pop("title_en", "Adding fractions"),
                }
            ]
        ),
        svc.COUNT_PLACEMENTS_SQL: _Result(scalar=lesson.pop("linked", 1)),
        svc.UPDATE_STATUS_SQL: _Result(scalar=NOW),
        **_lesson_answers(concept_id, **lesson),
    }


async def test_submit_requires_video_but_not_questions_or_key_points() -> None:
    concept_id = uuid4()
    session = FakeSession(
        _transition_answers(concept_id, "draft", questions=0, key_points=0, video=True)
    )
    service = CmsService(FakeDatabase(session, ("content_editor",)))  # type: ignore[arg-type]
    result = await service.transition_concept(uuid4(), concept_id, "submit")
    assert result.to_status == "in_review"
    assert str(svc.VIDEO_SQL) in {sql for _, sql in session.log}
    assert not any("concept_key_points" in sql for _, sql in session.log)


async def test_publish_reports_every_failed_check_and_changes_nothing() -> None:
    concept_id = uuid4()
    session = FakeSession(
        _transition_answers(
            concept_id, "approved", title_en=None, questions=4, key_points=2, video=False
        )
    )
    service = CmsService(FakeDatabase(session, ("content_publisher",)))  # type: ignore[arg-type]
    with pytest.raises(CompletenessError) as error:
        await service.transition_concept(uuid4(), concept_id, "publish")
    assert [d["check"] for d in error.value.details or []] == [
        "title",
        "video",
        "key_points",
        "questions",
    ]
    assert not any(sql.lstrip().startswith("UPDATE") for _, sql in session.log)


async def test_publish_also_publishes_the_video_and_questions() -> None:
    concept_id = uuid4()
    session = FakeSession(_transition_answers(concept_id, "approved"))
    service = CmsService(FakeDatabase(session, ("content_publisher",)))  # type: ignore[arg-type]
    result = await service.transition_concept(uuid4(), concept_id, "publish")
    assert result.to_status == "published"
    statements = [sql for _, sql in session.log]
    assert str(svc.PUBLISH_VIDEO_SQL) in statements
    assert str(svc.PUBLISH_QUESTIONS_SQL) in statements
    # Status first, then the children, then the audit row (as dinsii_system).
    assert statements.index(str(svc.UPDATE_STATUS_SQL)) < statements.index(
        str(svc.PUBLISH_VIDEO_SQL)
    )
    audit = [(role, sql) for role, sql in session.log if "INSERT INTO audit_log" in sql]
    assert [role for role, _ in audit] == ["dinsii_system"]

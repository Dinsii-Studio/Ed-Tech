"""Content import (scripts/import_content.py): file validation, comparison and decisions.

No database: run_import is driven through the fake session in cms_fakes, which
answers the import's SQL and records the role of every statement. The real
import against PostgreSQL is run by hand (see the script's docstring).
"""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
from pydantic import ValidationError

from app.domain.cms import content_import as ci
from app.domain.cms import service as svc
from app.domain.cms.content_import import (
    ContentFile,
    ImportRefusedError,
    decide,
    file_snapshot,
    format_summary,
    lesson_from_file,
    parse_content,
    publish_warnings,
    run_import,
    snapshot,
)
from tests.unit.cms_fakes import FakeDatabase, FakeSession, Result

ROOT = Path(__file__).resolve().parents[2]
DEMO = ROOT / "content" / "demo" / "class8_maths_ch1_rational_numbers.json"


def _minimal() -> dict[str, Any]:
    return {
        "format": "dinsii-content/1",
        "synthetic": True,
        "board": "CBSE",
        "grade": 8,
        "subject": "maths",
        "chapter": {"number": 1, "title": "Rational Numbers"},
        "concepts": [
            {
                "code": "syn-import-k1",
                "title": "A title",
                "summary": "A summary.",
                "difficulty": 2,
                "est_minutes": 10,
                "video": {"provider": "youtube", "external_id": uuid4().hex[:11]},
                "key_points": ["one", "two", "three"],
                "questions": [
                    {
                        "prompt": f"Question {n}?",
                        "options": [
                            {"text": "right", "correct": True},
                            {"text": "wrong a"},
                            {"text": "wrong b"},
                            {"text": "wrong c"},
                        ],
                        "explanation": "Because.",
                    }
                    for n in range(1, 6)
                ],
            }
        ],
    }


def _parse(data: dict[str, Any]) -> ContentFile:
    return parse_content(json.dumps(data))


# --- The demo file ------------------------------------------------------------------------


def test_demo_file_is_valid_synthetic_and_complete_except_for_video_ids() -> None:
    content = parse_content(DEMO.read_bytes())
    assert content.synthetic is True
    assert content.notice is not None and "SYNTHETIC" in content.notice
    assert (content.board, content.grade, content.subject) == ("CBSE", 8, "maths")
    assert (content.chapter.number, content.chapter.title) == (1, "Rational Numbers")
    assert len(content.concepts) == 10
    for concept in content.concepts:
        assert 3 <= len(concept.key_points) <= 5, concept.code
        assert len(concept.questions) == 5, concept.code
        for question in concept.questions:
            assert len(question.options) == 4, concept.code
            assert sum(option.correct for option in question.options) == 1
            assert question.explanation
        assert concept.video is not None and concept.video.external_id == "REPLACE_ME"
        # The only thing the publish check still asks for is a real video id.
        assert publish_warnings(concept) == ["Replace the placeholder video id."], concept.code


def test_demo_answers_are_not_always_in_the_same_position() -> None:
    content = parse_content(DEMO.read_bytes())
    positions = {
        [option.correct for option in question.options].index(True)
        for concept in content.concepts
        for question in concept.questions
    }
    assert positions == {0, 1, 2, 3}


# --- Validation ---------------------------------------------------------------------------


def _broken(path: str, value: Any) -> dict[str, Any]:
    data = _minimal()
    target: Any = data
    keys = path.split(".")
    for key in keys[:-1]:
        target = target[int(key)] if key.isdigit() else target[key]
    last = keys[-1]
    if value is _DELETE:
        del target[last]
    elif last.isdigit():
        target[int(last)] = value
    else:
        target[last] = value
    return data


_DELETE = object()


def test_minimal_file_is_valid() -> None:
    assert _parse(_minimal()).concepts[0].code == "syn-import-k1"


@pytest.mark.parametrize(
    ("path", "value"),
    [
        ("format", "dinsii-content/2"),
        ("synthetic", _DELETE),
        ("surprise", 1),  # unknown fields are refused everywhere
        ("concepts.0.surprise", 1),
        ("grade", 13),
        ("chapter.title", ""),
        ("concepts", []),
        ("concepts.0.code", "Has Spaces"),
        ("concepts.0.difficulty", 6),
        ("concepts.0.est_minutes", 0),
        ("concepts.0.title", "x" * 201),
        ("concepts.0.video.provider", "dailymotion"),
        ("concepts.0.video.external_id", "https://youtu.be/abc"),
        ("concepts.0.video.duration_s", 0),
        ("concepts.0.key_points.0", "   "),
        ("concepts.0.key_points.1", "x" * 301),
        ("concepts.0.questions.0.options.1.correct", True),  # two correct
        ("concepts.0.questions.0.options.0.correct", False),  # none correct
        ("concepts.0.questions.0.options", [{"text": "only", "correct": True}]),
        ("concepts.0.questions.0.options.1.text", "RIGHT"),  # duplicate option text
    ],
)
def test_invalid_files_are_refused(path: str, value: Any) -> None:
    with pytest.raises(ValidationError):
        _parse(_broken(path, value))


@pytest.mark.parametrize("code", ["CBSE-ENG-08-CH01-C01", "aB", "X" * 64, "legacy_01"])
def test_concept_code_spelling_is_preserved(code: str) -> None:
    assert _parse(_broken("concepts.0.code", code)).concepts[0].code == code


@pytest.mark.parametrize("code", ["A", "Z" * 65, "-ENG", "_ENG", "EN.G", "EN/G", "EN\u00c9"])
def test_invalid_concept_code_is_refused(code: str) -> None:
    with pytest.raises(ValidationError, match="concepts.0.code"):
        _parse(_broken("concepts.0.code", code))


def test_case_variant_concept_codes_are_refused() -> None:
    data = _broken("concepts.0.code", "CBSE-ENG-08-CH01-C01")
    alternate = copy.deepcopy(data["concepts"][0])
    alternate["code"] = alternate["code"].lower()
    data["concepts"].append(alternate)
    with pytest.raises(ValidationError, match="duplicate concept codes"):
        _parse(data)


def test_duplicate_concept_codes_are_refused() -> None:
    data = _minimal()
    data["concepts"].append(copy.deepcopy(data["concepts"][0]))
    with pytest.raises(ValidationError, match="duplicate concept codes: syn-import-k1"):
        _parse(data)


def test_text_is_trimmed() -> None:
    data = _broken("concepts.0.title", "  Padded  ")
    assert _parse(data).concepts[0].title == "Padded"


# --- Comparison and decisions -------------------------------------------------------------


def test_the_file_matches_the_same_lesson_read_back_from_the_database() -> None:
    concept = _parse(_minimal()).concepts[0]
    from_db = lesson_from_file(concept)
    # Ids and order numbers come from the database; they must not affect the comparison.
    reread = svc.Lesson(
        video=from_db.video,
        key_points=tuple(svc.KeyPoint(n * 10, k.text) for n, k in enumerate(from_db.key_points)),
        questions=tuple(
            svc.Question(uuid4(), q.order_no, q.prompt, q.explanation, q.options)
            for q in from_db.questions
        ),
    )
    existing = snapshot(
        title=concept.title,
        summary=concept.summary,
        difficulty=concept.difficulty,
        est_minutes=concept.est_minutes,
        lesson=reread,
    )
    assert existing == file_snapshot(concept)

    edited = _broken("concepts.0.key_points.2", "three, reworded")
    assert file_snapshot(_parse(edited).concepts[0]) != existing


@pytest.mark.parametrize(
    ("status", "same", "action"),
    [
        (None, False, "create"),
        ("draft", True, "unchanged"),
        ("draft", False, "update"),
        ("in_review", False, "update"),
        ("in_review", True, "unchanged"),
        ("approved", False, "refuse"),
        ("published", False, "refuse"),
        ("archived", False, "refuse"),
        ("published", True, "unchanged"),
    ],
)
def test_decisions(status: str | None, same: bool, action: str) -> None:
    assert decide(status, same) == action


# --- run_import against the fake database ------------------------------------------------

BOARD, GRADE, SUBJECT, CHAPTER = uuid4(), uuid4(), uuid4(), uuid4()


def _lookup(**missing: bool) -> Result:
    return Result(
        [
            {
                "board_id": None if missing.get("board") else BOARD,
                "grade_id": None if missing.get("grade") else GRADE,
                "subject_id": None if missing.get("subject") else SUBJECT,
            }
        ]
    )


def _fresh_answers() -> dict[Any, Result]:
    return {
        ci.IMPORT_LOCK_SQL: Result(scalar="read committed"),
        ci.LOOKUP_SQL: _lookup(),
        ci.INSERT_CHAPTER_SQL: Result(scalar=CHAPTER),
        ci.INSERT_CONCEPT_SQL: Result(scalar=uuid4()),
        ci.UPSERT_QUESTION_SQL: Result(scalar=uuid4()),
    }


async def _run(
    answers: dict[Any, Result],
    content: ContentFile,
    *,
    roles: tuple[str, ...] = ("content_publisher",),
    dry_run: bool = False,
) -> tuple[ci.ImportSummary, FakeSession]:
    session = FakeSession(answers)
    summary = await run_import(
        FakeDatabase(session, roles),  # type: ignore[arg-type]
        uuid4(),
        content,
        source_name="test.json",
        dry_run=dry_run,
    )
    return summary, session


async def test_stale_snapshot_is_refused() -> None:
    answers = _fresh_answers()
    answers[ci.IMPORT_LOCK_SQL] = Result(scalar="repeatable read")
    with pytest.raises(ImportRefusedError, match="READ COMMITTED"):
        await _run(answers, _parse(_minimal()))


async def test_editors_cannot_import() -> None:
    with pytest.raises(ImportRefusedError, match="content_publisher or super_admin"):
        await _run(_fresh_answers(), _parse(_minimal()), roles=("content_editor",))


async def test_missing_reference_data_is_reported_and_nothing_is_written() -> None:
    answers = {
        ci.IMPORT_LOCK_SQL: Result(scalar="read committed"),
        ci.LOOKUP_SQL: _lookup(board=True, subject=True),
    }
    session = FakeSession(answers)
    with pytest.raises(ImportRefusedError) as error:
        await run_import(
            FakeDatabase(session, ("super_admin",)),  # type: ignore[arg-type]
            uuid4(),
            _parse(_minimal()),
            source_name="x.json",
            dry_run=False,
        )
    assert error.value.problems == ["board 'CBSE' does not exist", "subject 'maths' does not exist"]
    assert not any(
        sql.lstrip().startswith(("INSERT", "UPDATE", "DELETE")) for sql in session.statements()
    )


async def test_a_fresh_import_creates_chapter_concepts_lesson_placements_and_audit() -> None:
    content = parse_content(DEMO.read_bytes())
    summary, session = await _run(_fresh_answers(), content)

    assert summary.chapter_action == "created"
    assert summary.count("create") == 10 and summary.placements_changed == 10
    statements = session.statements()
    assert statements.count(str(ci.INSERT_CONCEPT_SQL)) == 10
    assert statements.count(str(ci.INSERT_KEY_POINT_SQL)) == sum(
        len(c.key_points) for c in content.concepts
    )
    assert statements.count(str(ci.INSERT_OPTION_SQL)) == 10 * 5 * 4
    assert statements.count(str(ci.INSERT_PLACEMENT_SQL)) == 10
    # One audit row per concept plus one for the chapter, each as dinsii_system.
    audits = [role for role, sql in session.log if sql == str(ci.INSERT_AUDIT_SQL)]
    assert audits == ["dinsii_system"] * 11
    # dinsii_api never reads the answer key (it may only write it).
    for role, sql in session.log:
        if role == "dinsii_api" and sql.lstrip().startswith("SELECT"):
            assert "is_correct" not in sql, sql
    # Placements follow the order of the file.
    placements = [
        params["order_no"]
        for (_, sql), params in zip(session.log, session.params, strict=True)
        if sql == str(ci.INSERT_PLACEMENT_SQL)
    ]
    assert placements == list(range(1, 11))
    # Exactly one correct option written per question.
    written = [
        params["correct"]
        for (_, sql), params in zip(session.log, session.params, strict=True)
        if sql == str(ci.INSERT_OPTION_SQL)
    ]
    assert sum(written) == 50
    text = format_summary(summary)
    assert "IMPORTED (committed)" in text
    assert "Concepts: 10 created, 0 updated, 0 unchanged; placements changed: 10" in text


async def test_dry_run_returns_the_summary_and_rolls_back() -> None:
    summary, session = await _run(_fresh_answers(), _parse(_minimal()), dry_run=True)
    assert summary.dry_run is True
    assert summary.count("create") == 1
    assert format_summary(summary).startswith("DRY RUN (rolled back, nothing written)")
    # The writes were attempted (so RLS and constraints are checked) inside the transaction.
    assert str(ci.INSERT_CONCEPT_SQL) in session.statements()


def _existing(concept_id: UUID, status: str, content: ContentFile) -> dict[Any, Result]:
    """Answers for one existing concept whose stored lesson equals the file's."""
    concept = content.concepts[0]
    lesson = lesson_from_file(concept)
    question_ids = [uuid4() for _ in lesson.questions]
    option_rows, correct = [], []
    for question_id, question in zip(question_ids, lesson.questions, strict=True):
        for option in question.options:
            option_id = uuid4()
            option_rows.append(
                {
                    "id": option_id,
                    "question_id": question_id,
                    "order_no": option.order_no,
                    "text_en": option.text,
                }
            )
            if option.is_correct:
                correct.append({"id": option_id})
    assert lesson.video is not None
    return {
        ci.IMPORT_LOCK_SQL: Result(scalar="read committed"),
        ci.LOOKUP_SQL: _lookup(),
        ci.CHAPTER_SQL: Result(
            [
                {
                    "id": CHAPTER,
                    "title_en": "Rational Numbers",
                    "status": "published",
                    "organization_id": None,
                }
            ]
        ),
        ci.CONCEPTS_BY_CODE_SQL: Result(
            [
                {
                    "id": concept_id,
                    "code": concept.code,
                    "title_en": concept.title,
                    "summary_en": concept.summary,
                    "difficulty": concept.difficulty,
                    "est_minutes": concept.est_minutes,
                    "status": status,
                    "organization_id": None,
                }
            ]
        ),
        svc.VIDEO_SQL: Result(
            [
                {
                    "provider": lesson.video.provider,
                    "external_id": lesson.video.external_id,
                    "duration_s": lesson.video.duration_s,
                }
            ]
        ),
        svc.KEY_POINTS_SQL: Result(
            [{"order_no": k.order_no, "text_en": k.text} for k in lesson.key_points]
        ),
        svc.QUESTIONS_SQL: Result(
            [
                {
                    "id": qid,
                    "order_no": q.order_no,
                    "prompt_en": q.prompt,
                    "explanation_en": q.explanation,
                }
                for qid, q in zip(question_ids, lesson.questions, strict=True)
            ]
        ),
        svc.OPTIONS_SQL: Result(option_rows),
        svc.ANSWER_KEY_SQL: Result(correct),
        ci.PLACEMENT_SQL: Result(scalar=1),
        ci.UPSERT_QUESTION_SQL: Result(scalar=question_ids[0]),
    }


@pytest.mark.parametrize("status", ["draft", "published"])
async def test_identical_content_is_left_alone(status: str) -> None:
    content = _parse(_minimal())
    summary, session = await _run(_existing(uuid4(), status, content), content)
    assert summary.chapter_action == "unchanged"
    assert [(r.action, r.placement) for r in summary.concepts] == [("unchanged", "kept")]
    assert not any(
        sql.lstrip().startswith(("INSERT", "UPDATE", "DELETE")) for sql in session.statements()
    )


async def test_a_changed_draft_is_updated_and_stays_draft() -> None:
    stored = _parse(_minimal())
    incoming = _parse(_broken("concepts.0.title", "A new title"))
    summary, session = await _run(_existing(uuid4(), "in_review", stored), incoming)
    assert [(r.action, r.old_status) for r in summary.concepts] == [("update", "in_review")]
    assert str(ci.UPDATE_CONCEPT_SQL) in session.statements()
    assert "status = 'draft'" in str(ci.UPDATE_CONCEPT_SQL)


@pytest.mark.parametrize("status", ["approved", "published", "archived"])
async def test_a_changed_locked_concept_refuses_the_whole_import(status: str) -> None:
    stored = _parse(_minimal())
    incoming = _parse(_broken("concepts.0.key_points.0", "reworded"))
    answers = _existing(uuid4(), status, stored)
    session = FakeSession(answers)
    with pytest.raises(ImportRefusedError) as error:
        await run_import(
            FakeDatabase(session, ("content_publisher",)),  # type: ignore[arg-type]
            uuid4(),
            incoming,
            source_name="x.json",
            dry_run=False,
        )
    assert error.value.problems[0].startswith(f"concept syn-import-k1 is {status}")
    # Decided before any write: nothing was even attempted.
    assert not any(
        sql.lstrip().startswith(("INSERT", "UPDATE", "DELETE")) for sql in session.statements()
    )


def test_the_script_names_its_role_and_holds_no_keys() -> None:
    script = (ROOT / "scripts" / "import_content.py").read_text(encoding="utf-8")
    assert "It runs as **dinsii_api**" in script
    assert "DINSII_DATABASE_URL_API" in script
    for forbidden in ("service_role_key", "SERVICE_ROLE_KEY", "sb_secret_", "eyJ"):
        assert forbidden not in script, forbidden


def test_missing_draft_video():
    data = _minimal()
    del data["concepts"][0]["video"]
    assert _parse(data).concepts[0].video is None


def test_duration_coercion():
    from pydantic import ValidationError

    from app.domain.cms.content_import import ImportVideo

    data = {"provider": "vimeo", "external_id": "123", "duration_s": "30"}
    assert ImportVideo.model_validate(data).duration_s == 30
    for value in (True, False, 1.25, "1.25"):
        with pytest.raises(ValidationError):
            ImportVideo.model_validate(dict(data, duration_s=value))

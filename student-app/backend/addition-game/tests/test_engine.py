"""Stages, operand generation, the 12 formats and answer validation."""

from __future__ import annotations

import random

import pytest

from dinsii.config import SESSION_SIZE
from dinsii.questions import FORMATS, build_question, build_stage_questions, check_answer
from dinsii.stages import BASE_PATTERNS, LEARNING_STAGES, TOTAL_STAGES, count_carries, digit_range, make_operands

EXPECTED_PATTERNS = ["1-1", "2-1", "2-2", "3-1", "3-2", "3-3", "4-1", "4-2",
                     "4-3", "4-4", "5-1", "5-2", "5-3", "5-4", "5-5"]


def test_sixty_stages_in_original_order():
    assert TOTAL_STAGES == 60
    assert [p for p, _, _ in BASE_PATTERNS] == EXPECTED_PATTERNS
    for i, stage in enumerate(LEARNING_STAGES):
        assert stage["pattern"] == EXPECTED_PATTERNS[i // 4]
        assert (stage["carry_required"], stage["tier"]) == [
            (False, "Simple"), (False, "Hard"), (True, "Simple"), (True, "Hard")][i % 4]


@pytest.mark.parametrize("index", range(60))
def test_every_stage_generates_valid_operands(index):
    stage = LEARNING_STAGES[index]
    lo_a, hi_a = digit_range(stage["digits_a"])
    lo_b, hi_b = digit_range(stage["digits_b"])
    for _ in range(25):
        a, b = make_operands(stage)
        assert lo_a <= a <= hi_a and lo_b <= b <= hi_b
        carries = count_carries(a, b)
        if stage["carry_required"]:
            assert carries >= 1
            if stage["tier"] == "Simple":
                assert carries == 1
        else:
            assert carries == 0


@pytest.mark.parametrize("index", range(0, 60, 3))
def test_attempt_has_twelve_questions_with_each_format_once(index):
    questions = build_stage_questions(LEARNING_STAGES[index])
    assert len(questions) == SESSION_SIZE == 12
    assert sorted(q.format_name for q in questions) == sorted(FORMATS)
    assert [q.question_id for q in questions] == list(range(1, 13))


@pytest.mark.parametrize("fmt", FORMATS)
def test_each_format_validates_correct_and_rejects_wrong(fmt):
    for seed in range(40):
        random.seed(seed)
        a, b = random.randint(10, 99), random.randint(1, 9)
        q = build_question(1, "test", ("2-1",), fmt, a, b)
        assert check_answer(q, q.expected_input)
        assert check_answer(q, "  " + q.expected_input.upper() + " ")  # normalised
        assert not check_answer(q, "definitely wrong")
        assert q.display, "every format needs a structured display for the UI"


def test_order_by_size_accepts_expression_or_value_order():
    random.seed(3)
    q = build_question(1, "t", ("2-1",), "Order by Size", 23, 4)
    values = ",".join(str(eval(part)) for part in q.expected_input.split(","))
    assert check_answer(q, q.expected_input)
    assert check_answer(q, values)
    assert not check_answer(q, ",".join(reversed(q.expected_input.split(","))))


def test_match_pairs_answer_is_in_expression_order():
    q = build_question(1, "t", ("2-1",), "Match Pairs", 31, 5)
    expected = ",".join(str(eval(e)) for e in q.display["expressions"])
    assert check_answer(q, expected)
    assert sorted(q.display["answers"]) == sorted(expected.split(","))


def test_number_line_answer_is_not_always_the_middle():
    positions = set()
    for seed in range(60):
        random.seed(seed)
        q = build_question(1, "t", ("2-2",), "Number Line", 40, 25)
        assert q.answer in q.display["points"]
        positions.add(q.display["points"].index(q.answer))
    assert len(positions) > 1


def test_public_dict_never_leaks_answers():
    for seed in range(30):
        random.seed(seed)
        for q in build_stage_questions(LEARNING_STAGES[25]):
            public = q.public_dict()
            for secret in ("answer", "expected_input", "explanation", "a", "b", "choices"):
                assert secret not in public
            if q.format_name == "Missing Operand":
                d = public["display"]
                assert None in (d["left"], d["right"])
            if q.format_name == "Number Pattern":
                assert None in public["display"]["sequence"]
            if q.format_name == "Balance Scale":
                assert q.expected_input in public["display"]["options"]

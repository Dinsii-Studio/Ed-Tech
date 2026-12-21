"""H1 regression tests: every expression any format displays is a pair the
stage could itself have asked (one shared rule, `stage_accepts`), distractors
stay close, Stage 2 uses 3 items, Number Pattern is carry-free in no-carry
stages, and the operand generator itself is unchanged."""

from __future__ import annotations

import hashlib
import json
import random

import pytest
from fastapi.testclient import TestClient

from dinsii.api import create_app
from dinsii.questions import FORMATS, build_stage_questions, check_answer
from dinsii.stages import LEARNING_STAGES, count_carries, make_operands, operand_bounds, stage_accepts
from dinsii.storage import ProgressStore
from tests.conftest import correct_answer_for

# sha256 of make_operands output for every stage (seed 5000+i, 60 draws),
# captured BEFORE stage_accepts was extracted (phase 2, step 0).
GOLDEN_OPERANDS_SHA256 = "a1ce9a12bce40ebd797d08ddfbb97f647e771ffb1ae617cb46e4c771e80600c1"


def displayed_pairs(fmt: str, d: dict) -> list[tuple[int, int]]:
    """Every a + b expression a format shows (Number Pattern shows none)."""
    split = lambda s: tuple(map(int, s.split("+")))
    if fmt in ("Multiple Choice", "Number Pad", "Missing Operator", "True / False", "Number Line", "Visual Blocks"):
        return [(d["a"], d["b"])]
    if fmt == "Missing Operand":
        return [(d["left"] if d["left"] is not None else d["total"] - d["right"],
                 d["right"] if d["right"] is not None else d["total"] - d["left"])]
    if fmt == "Compare":
        return [tuple(d["left"]), tuple(d["right"])]
    if fmt == "Balance Scale":
        total = sum(d["left_pan"])
        return [tuple(d["left_pan"]), (d["right_known"], total - d["right_known"])]
    if fmt == "Order by Size":
        return [split(s) for s in d["items"]]
    if fmt == "Match Pairs":
        return [split(s) for s in d["expressions"]]
    assert fmt == "Number Pattern"
    return []


# ------------------------------------------------- the shared rule itself

def test_generator_output_is_unchanged_by_the_refactor():
    draws = []
    for i, stage in enumerate(LEARNING_STAGES):
        random.seed(5000 + i)
        draws.append([list(make_operands(stage)) for _ in range(60)])
    blob = json.dumps(draws, separators=(",", ":"))
    assert hashlib.sha256(blob.encode()).hexdigest() == GOLDEN_OPERANDS_SHA256


@pytest.mark.parametrize("index", range(len(LEARNING_STAGES)))
def test_stage_accepts_everything_make_operands_produces(index):
    stage = LEARNING_STAGES[index]
    random.seed(index)
    for _ in range(300):
        assert stage_accepts(stage, *make_operands(stage))


@pytest.mark.parametrize("index", range(4))
def test_one_digit_stages_accepted_set_equals_reachable_set(index):
    stage = LEARNING_STAGES[index]
    lo_a, hi_a, lo_b, hi_b = operand_bounds(stage)
    accepted = {(a, b) for a in range(1, 10) for b in range(1, 10) if stage_accepts(stage, a, b)}
    assert accepted <= {(a, b) for a in range(lo_a, hi_a + 1) for b in range(lo_b, hi_b + 1)}
    random.seed(index)
    reachable = {make_operands(stage) for _ in range(5000)}
    assert reachable == accepted
    assert len(accepted) == [15, 21, 30, 15][index]


def test_stage_accepts_rejects_off_objective_pairs():
    s = LEARNING_STAGES
    assert not stage_accepts(s[0], 5, 2)      # Stage 1: sum must be <= 6
    assert not stage_accepts(s[1], 2, 3)      # Stage 2: sum must be >= 7
    assert not stage_accepts(s[2], 9, 9)      # Stage 3: sum 10-13
    assert not stage_accepts(s[4], 5, 5)      # 2-1: wrong digit width
    assert not stage_accepts(s[4], 18, 2)     # 2-1 no carry: carries
    assert not stage_accepts(s[6], 21, 3)     # 2-1 carry: no carry
    assert not stage_accepts(s[7], 19, 2)     # 2-1 carry hard: only one carry
    assert not stage_accepts(s[4], True, 1)   # bools are not numbers
    assert stage_accepts(s[7], 95, 7)


# ------------------------------- what the API actually shows, all 60 stages

@pytest.fixture
def stage_students(progress_path):
    with ProgressStore(progress_path).transaction() as data:
        base = data["students"]["7316"]
        for i in range(len(LEARNING_STAGES)):
            data["students"][f"s{i}"] = {**base, "student_id": f"s{i}", "student_name": f"S{i}",
                                         "stage_index": i, "completed_stages": i, "attempt_history": []}
    app = create_app(progress_path, backup_on_start=False)
    return app, TestClient(app)


def test_every_expression_displayed_by_the_api_fits_the_stage(stage_students):
    """Plays real rounds through the API for every stage and checks every
    expression in every format's display payload with stage_accepts."""
    app, client = stage_students
    random.seed(2026)
    checked = 0
    for i, stage in enumerate(LEARNING_STAGES):
        for _ in range(1):  # one full round per stage: all 60 x 12 formats
            aid = client.post(f"/api/students/s{i}/attempts").json()["attempt_id"]
            seen_formats = set()
            for n in range(1, 13):
                q = client.get(f"/api/attempts/{aid}/question").json()
                seen_formats.add(q["format_name"])
                for x, y in displayed_pairs(q["format_name"], q["display"]):
                    assert stage_accepts(stage, x, y), (stage["label"], q["format_name"], x, y)
                    checked += 1
                if q["format_name"] == "Number Pattern" and not stage["carry_required"]:
                    seq = q["display"]["sequence"]
                    known = [v for v in seq if v is not None]
                    step = (known[-1] - known[0]) // (seq.index(known[-1]) - seq.index(known[0]))
                    full = [seq[0] if seq[0] is not None else seq[1] - step]
                    for _ in range(4):
                        full.append(full[-1] + step)
                    assert all(count_carries(v, step) == 0 for v in full[:-1]), (stage["label"], seq)
                client.post(f"/api/attempts/{aid}/answer",
                            json={"question_number": n, "answer": correct_answer_for(app, aid)})
            assert seen_formats == set(FORMATS)
    assert checked > 60 * 14


# ---------------------------------------------------- format-specific rules

def rounds(index, n=60, seed=0):
    random.seed(seed + index)
    for _ in range(n):
        yield from build_stage_questions(LEARNING_STAGES[index])


@pytest.mark.parametrize("index", range(len(LEARNING_STAGES)))
def test_order_and_match_have_unique_sums_and_right_item_count(index):
    expected_items = 3 if index == 1 else 4  # Stage 2 can only make 7, 8, 9
    for q in rounds(index, 25):
        if q.format_name == "Order by Size":
            sums = [sum(map(int, s.split("+"))) for s in q.display["items"]]
        elif q.format_name == "Match Pairs":
            sums = [sum(map(int, s.split("+"))) for s in q.display["expressions"]]
            assert len(set(q.display["answers"])) == len(q.display["answers"])  # no duplicate cards
            assert sorted(q.display["answers"]) == sorted(map(str, sums))
            assert len(set(q.display["expressions"])) == len(q.display["expressions"])
        else:
            continue
        assert len(sums) == len(set(sums)) == expected_items, (index + 1, q.format_name, sums)
        assert q.a + q.b in sums
        assert check_answer(q, q.expected_input)


def test_stage_2_order_and_match_use_three_items_every_time():
    for q in rounds(1, 200):
        if q.format_name == "Order by Size":
            assert sorted(sum(map(int, s.split("+"))) for s in q.display["items"]) == [7, 8, 9]
            assert "the three answers" not in q.prompt
        if q.format_name == "Match Pairs":
            assert sorted(q.display["answers"]) == ["7", "8", "9"] and "three answers" in q.prompt


def test_distractors_stay_close_to_the_question():
    near = far = 0
    for index, stage in enumerate(LEARNING_STAGES):
        lo_a, hi_a, lo_b, hi_b = operand_bounds(stage)
        limit = max(0.10 * ((hi_a + hi_b) - (lo_a + lo_b)), 5)
        for q in rounds(index, 15, seed=77):
            answer = q.a + q.b
            if q.format_name == "Order by Size":
                sums = [sum(map(int, s.split("+"))) for s in q.display["items"]]
            elif q.format_name == "Match Pairs":
                sums = [sum(map(int, s.split("+"))) for s in q.display["expressions"]]
            elif q.format_name == "Compare":
                sums = [sum(q.display["right"])]
            else:
                continue
            for total in sums:
                if total != answer:
                    near += abs(total - answer) <= limit
                    far += abs(total - answer) > limit
    assert far / (near + far) < 0.01, (near, far)  # measured: 0.09%


def test_compare_keeps_equal_mode_and_shows_correct_direction():
    modes = {"equal": 0, "less": 0, "greater": 0}
    for index in range(len(LEARNING_STAGES)):
        for q in rounds(index, 10, seed=5):
            if q.format_name != "Compare":
                continue
            left, right = q.display["left"], q.display["right"]
            if right == left:
                modes["equal"] += 1
                assert q.expected_input == "="
            else:
                diff = sum(left) - sum(right)
                assert diff != 0  # a different-looking expression never has the same total
                assert q.expected_input == (">" if diff > 0 else "<")
                modes["greater" if diff > 0 else "less"] += 1
    assert min(modes.values()) > 100, modes


def test_balance_scale_right_pan_is_a_valid_and_usually_different_pair():
    different = total = 0
    for index, stage in enumerate(LEARNING_STAGES):
        for q in rounds(index, 10, seed=9):
            if q.format_name != "Balance Scale":
                continue
            k, hidden = q.display["right_known"], int(q.expected_input)
            assert k + hidden == q.a + q.b and stage_accepts(stage, k, hidden)
            assert check_answer(q, str(hidden))
            total += 1
            different += k != q.a
    assert different / total > 0.9, (different, total)


@pytest.mark.parametrize("index", [i for i, s in enumerate(LEARNING_STAGES) if not s["carry_required"]])
def test_number_pattern_is_carry_free_in_no_carry_stages(index):
    for q in rounds(index, 30, seed=3):
        if q.format_name != "Number Pattern":
            continue
        step = int(q.explanation.split("increases by ")[1].split(":")[0])
        full = list(map(int, q.explanation.split(": ")[1].split(", ")))
        assert all(full[i + 1] - full[i] == step for i in range(4))
        assert all(count_carries(v, step) == 0 for v in full[:-1]), (index + 1, full)
        assert q.a + q.b in full and check_answer(q, q.expected_input)

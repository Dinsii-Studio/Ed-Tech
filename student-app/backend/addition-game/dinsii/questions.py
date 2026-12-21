"""Question generation and answer validation.

The generation rules, prompts and `expected_input` formats are the original
engine's. Additions (all backward-compatible):

* `display` — a structured, answer-free description of the question that a
  graphical UI can render (the CLI keeps using `prompt`).
* `public_dict()` no longer leaks `a`/`b` (they reveal the hidden operand in
  Missing Operand and one pair in Match Pairs).
* Number Line: the correct point is no longer always the middle tick.
* Balance Scale: `display.options` offers selectable numbers for touch UIs.
* Friendlier explanations for Compare / True-False / Balance Scale.
* Stage-aligned formats (audit H1, phase 2): every expression a format
  shows - Order by Size and Match Pairs items, both sides of Compare, the
  Balance Scale right pan - is a pair `stage_accepts` allows (the same rule
  make_operands uses), chosen close to the question's own pair. When the
  stage has fewer than 4 distinct sums (Stage 2: only 7, 8, 9), Order by
  Size and Match Pairs show 3 items. Number Pattern is carry-free at every
  step in no-carry stages. Compare's "equal" mode is unchanged.
"""

from __future__ import annotations

import random
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Any, Callable

from .config import SESSION_SIZE
from .stages import LEARNING_STAGES, count_carries, make_operands, operand_bounds, stage_accepts

FORMATS = [
    "Multiple Choice",
    "Number Pad",
    "Missing Operand",
    "Missing Operator",
    "Compare",
    "True / False",
    "Balance Scale",
    "Number Line",
    "Order by Size",
    "Match Pairs",
    "Number Pattern",
    "Visual Blocks",
]

# Short, child-friendly instruction shown above each interaction.
INSTRUCTIONS = {
    "Multiple Choice": "Pick the right answer!",
    "Number Pad": "Type the answer.",
    "Missing Operand": "Find the missing number.",
    "Missing Operator": "Which sign makes it true?",
    "Compare": "Which side is bigger?",
    "True / False": "Is this true or false?",
    "Balance Scale": "Make both sides balance!",
    "Number Line": "Find the answer on the number line.",
    "Order by Size": "Put them in order, smallest first.",
    "Match Pairs": "Match each sum to its answer.",
    "Number Pattern": "Find the missing number in the pattern.",
    "Visual Blocks": "Count all the blocks!",
}


@dataclass
class Question:
    question_id: int
    difficulty: str
    pattern: str
    format_name: str
    a: int
    b: int
    answer: int
    prompt: str
    expected_input: str
    choices: list[str] | None = None
    explanation: str = ""
    display: dict[str, Any] = field(default_factory=dict)

    def public_dict(self) -> dict[str, Any]:
        """Question payload suitable for a UI: no answer, no hidden operands."""
        return {
            "question_id": self.question_id,
            "difficulty": self.difficulty,
            "pattern": self.pattern,
            "format_name": self.format_name,
            "instruction": INSTRUCTIONS[self.format_name],
            "display": self.display,
        }


def distractors(answer: int, count: int = 3) -> list[int]:
    values = {answer}
    offsets = [1, -1, 2, -2, 3, -3, 5, -5, 10, -10, 11, -11]
    random.shuffle(offsets)
    for offset in offsets:
        if len(values) >= count + 1:
            break
        if answer + offset >= 0:
            values.add(answer + offset)
    while len(values) < count + 1:
        values.add(answer + random.randint(1, 20))
    result = list(values)
    random.shuffle(result)
    return result


def expression(a: int, b: int) -> str:
    return f"{a} + {b}"


# ------------------------------------------------ stage-aligned helpers (H1)

Accept = Callable[[int, int], bool]
_RADII = [1, 2, 3, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000]
_COUNT_WORDS = {3: "three", 4: "four"}


@lru_cache(maxsize=None)
def _distinct_sum_count(stage_index: int) -> int:
    """Distinct sums the stage can produce, capped at 4 (enumerated only
    for small operand spaces; larger stages always have plenty)."""
    stage = LEARNING_STAGES[stage_index]
    lo_a, hi_a, lo_b, hi_b = operand_bounds(stage)
    if (hi_a - lo_a + 1) * (hi_b - lo_b + 1) > 10000:
        return 4
    sums = {x + y for x in range(lo_a, hi_a + 1) for y in range(lo_b, hi_b + 1)
            if stage_accepts(stage, x, y)}
    return min(4, len(sums))


def _stage_tools(stage: dict[str, Any] | None) -> tuple[Accept, Callable[[], tuple[int, int]] | None, int]:
    """(accepts, sampler, item_count). Without a stage (legacy callers)
    any pair of positive numbers is allowed."""
    if stage is None:
        return (lambda x, y: x >= 1 and y >= 1), None, 4
    index = LEARNING_STAGES.index(stage) if stage in LEARNING_STAGES else None
    count = _distinct_sum_count(index) if index is not None else 4
    return (lambda x, y: stage_accepts(stage, x, y)), (lambda: make_operands(stage)), count


def near_pairs(a: int, b: int, accepts: Accept, count: int, taken_sums: set[int],
               sampler: Callable[[], tuple[int, int]] | None,
               want: Callable[[int], bool] = lambda total: True,
               max_radius: int | None = None) -> list[tuple[int, int]]:
    """Up to `count` accepted pairs with new, distinct sums (and `want(sum)`),
    searched close to (a, b) first, then from the stage's own generator."""
    found: list[tuple[int, int]] = []
    sums = set(taken_sums)

    def consider(x: int, y: int) -> None:
        total = x + y
        if total not in sums and want(total) and accepts(x, y):
            sums.add(total)
            found.append((x, y))

    for radius in _RADII:
        if max_radius is not None and radius > 2 * max_radius:
            break  # already covering the whole operand range
        for _ in range(60):
            if len(found) >= count:
                return found
            consider(random.randint(a - radius, a + radius), random.randint(b - radius, b + radius))
    if sampler is not None:
        for _ in range(400):
            if len(found) >= count:
                break
            consider(*sampler())
    return found


def _number_pattern(answer: int, carry_free: bool) -> tuple[list[int], int]:
    """(sequence of 5, step). Carry stages: the original rule. No-carry
    stages: every step start+step... is carry-free (the answer may sit at
    any position; step 1 always works)."""
    step_max = max(2, min(20, answer // 2 or 2))
    if not carry_free:
        step = random.randint(1, step_max)
        start = max(0, answer - step * 2)
        return [start + step * i for i in range(5)], step
    options = []
    for step in range(1, step_max + 1):
        for position in range(5):
            start = answer - position * step
            if start < 0:
                continue
            sequence = [start + step * i for i in range(5)]
            if all(count_carries(v, step) == 0 for v in sequence[:-1]):
                options.append((sequence, step))
    if not options:  # unreachable (step 1 at position min(ones digit, 4)); kept as a guard
        position = min(answer % 10, 4)
        return [answer - position + i for i in range(5)], 1
    preferred = [o for o in options if o[0][2] == answer]  # original layout when possible
    return random.choice(preferred or options)


def build_question(
    question_id: int,
    difficulty: str,
    pattern: tuple,
    format_name: str,
    a: int,
    b: int,
    stage: dict[str, Any] | None = None,
) -> Question:
    """`stage` (recommended) keeps every displayed sum inside the stage
    objective (audit H1)."""
    accepts, sampler, item_count = _stage_tools(stage)
    if stage is not None:
        lo_a, hi_a, lo_b, hi_b = operand_bounds(stage)
        span = max(hi_a - lo_a, hi_b - lo_b, 1)
    else:
        span = None
    answer = a + b
    expr = expression(a, b)
    explanation = f"{a} + {b} = {answer}"
    choices: list[str] | None = None
    display: dict[str, Any]

    if format_name == "Multiple Choice":
        choices = [str(x) for x in distractors(answer)]
        prompt = f"{expr} = ?\nChoose the correct answer: {', '.join(choices)}"
        expected = str(answer)
        display = {"a": a, "b": b, "choices": choices}

    elif format_name == "Number Pad":
        prompt = f"{expr} = ?\nType the exact answer."
        expected = str(answer)
        display = {"a": a, "b": b}

    elif format_name == "Missing Operand":
        hide_a = random.choice([True, False])
        if hide_a:
            prompt = f"? + {b} = {answer}\nFind the missing number."
            expected = str(a)
            display = {"left": None, "right": b, "total": answer}
        else:
            prompt = f"{a} + ? = {answer}\nFind the missing number."
            expected = str(b)
            display = {"left": a, "right": None, "total": answer}

    elif format_name == "Missing Operator":
        prompt = f"{a} ? {b} = {answer}\nWhich operator completes the equation? (+, -, *, /)"
        expected = "+"
        display = {"a": a, "b": b, "total": answer, "operators": ["+", "-", "*", "/"]}

    elif format_name == "Compare":
        other_a, other_b = a, b
        mode = random.choice(["less", "equal", "greater"])
        if mode != "equal":  # "equal" keeps the identical expression, as before
            order = [mode, "greater" if mode == "less" else "less"]
            for direction in order:  # an extreme pair may allow only one direction
                want = (lambda t: t < answer) if direction == "less" else (lambda t: t > answer)
                # Prefer changing only the first number (as before), then both.
                found = near_pairs(a, b, lambda x, y: y == b and accepts(x, y), 1, {answer}, None, want, span) \
                    or near_pairs(a, b, accepts, 1, {answer}, sampler, want, span)
                if found:
                    other_a, other_b = found[0]
                    break
        other_result = other_a + other_b
        prompt = f"{expr}  __  {other_a} + {other_b}\nEnter <, =, or >."
        expected = "<" if answer < other_result else ">" if answer > other_result else "="
        explanation = (
            f"{a} + {b} = {answer} and {other_a} + {other_b} = {other_result}, "
            f"so {expr} {expected} {other_a} + {other_b}"
        )
        display = {"left": [a, b], "right": [other_a, other_b], "symbols": ["<", "=", ">"]}

    elif format_name == "True / False":
        is_true = random.choice([True, False])
        shown = answer if is_true else max(0, answer + random.choice([-3, -2, -1, 1, 2, 3]))
        prompt = f"True or False: {expr} = {shown}\nEnter true or false."
        expected = "true" if shown == answer else "false"
        if shown != answer:
            explanation = f"{a} + {b} = {answer}, not {shown}"
        display = {"a": a, "b": b, "shown": shown}

    elif format_name == "Balance Scale":
        # The right pan shows `left + ?`; that pair must fit the stage too.
        # Search near a first, then the whole range; the identical pair
        # (left = a, hidden = b) is always valid and is the fallback.
        left = a
        lo_a, hi_a = (operand_bounds(stage)[:2] if stage else (1, max(1, answer - 1)))
        candidates = [random.randint(a - r, a + r) for r in _RADII for _ in range(20)]
        for k in candidates:
            if k != a and lo_a <= k <= hi_a and accepts(k, answer - k):
                left = k
                break
        else:
            span = list(range(lo_a, hi_a + 1)) if hi_a - lo_a <= 20000 else []
            random.shuffle(span)
            for k in span:
                if k != a and accepts(k, answer - k):
                    left = k
                    break
        right = answer - left
        prompt = (
            f"Balance the scale:\n"
            f"Left pan: {expr}\nRight pan: {left} + ?\n"
            f"What number balances both pans?"
        )
        expected = str(right)
        explanation = f"{a} + {b} = {answer}, and {left} + {right} = {answer} too"
        display = {
            "left_pan": [a, b],
            "right_known": left,
            "options": [str(x) for x in distractors(right)],
        }

    elif format_name == "Number Line":
        step = 1 if answer < 20 else 5 if answer < 100 else 10
        # Original engine always centred the answer (index 2), which children
        # quickly learn to exploit. Place it at a random tick instead.
        start = max(0, answer - step * random.randint(0, 4))
        points = [start + step * i for i in range(5)]
        if answer not in points:
            points[2] = answer
            points.sort()
        choices = [str(x) for x in points]
        prompt = f"Find {expr} on the number line.\nAvailable points: {' | '.join(choices)}"
        expected = str(answer)
        display = {"a": a, "b": b, "points": points}

    elif format_name == "Order by Size":
        pairs = [(a, b)] + near_pairs(a, b, accepts, item_count - 1, {answer}, sampler, max_radius=span)
        random.shuffle(pairs)
        prompt = (
            "Order these expressions from smallest result to largest.\n"
            + " | ".join(f"{x}+{y}" for x, y in pairs)
            + "\nEnter the expressions in order, separated by commas."
        )
        ordered = sorted(pairs, key=lambda pair: pair[0] + pair[1])
        expected = ",".join(f"{x}+{y}" for x, y in ordered)
        explanation = "Correct order: " + " < ".join(
            f"{x}+{y}={x+y}" for x, y in ordered
        )
        display = {"items": [f"{x}+{y}" for x, y in pairs]}

    elif format_name == "Match Pairs":
        # Distinct sums, so no two answer cards are the same.
        pairs = [(a, b)] + near_pairs(a, b, accepts, item_count - 1, {answer}, sampler, max_radius=span)
        random.shuffle(pairs)
        left_side = [f"{x}+{y}" for x, y in pairs]
        right_side = [str(x + y) for x, y in pairs]
        random.shuffle(right_side)
        prompt = (
            "Match each expression to its answer.\n"
            f"Expressions: {', '.join(left_side)}\n"
            f"Answers: {', '.join(right_side)}\n"
            f"Enter the {_COUNT_WORDS.get(len(pairs), len(pairs))} answers in expression order, separated by commas."
        )
        expected = ",".join(str(x + y) for x, y in pairs)
        explanation = "Correct matches: " + ", ".join(
            f"{x}+{y}={x+y}" for x, y in pairs
        )
        display = {"expressions": left_side, "answers": right_side}

    elif format_name == "Number Pattern":
        carry_free = stage is not None and not stage["carry_required"]
        sequence, step = _number_pattern(answer, carry_free)
        missing_index = random.randint(1, 3)
        expected = str(sequence[missing_index])
        shown = ["?" if i == missing_index else str(v) for i, v in enumerate(sequence)]
        prompt = (
            "Find the missing number in this pattern:\n"
            + " , ".join(shown)
        )
        explanation = f"Pattern increases by {step}: " + ", ".join(map(str, sequence))
        display = {"sequence": [None if i == missing_index else v for i, v in enumerate(sequence)]}

    else:  # Visual Blocks — the web UI draws place-value blocks.
        prompt = (
            f"Visualise {a} blocks, then add {b} more blocks.\n"
            "How many blocks are there altogether?"
        )
        expected = str(answer)
        display = {"a": a, "b": b}

    return Question(
        question_id=question_id,
        difficulty=difficulty,
        pattern=pattern[0],
        format_name=format_name,
        a=a,
        b=b,
        answer=answer,
        prompt=prompt,
        expected_input=expected,
        choices=choices,
        explanation=explanation,
        display=display,
    )


def build_stage_questions(stage: dict[str, Any]) -> list[Question]:
    """Build one 12-question attempt for the student's current learning stage."""
    formats = random.sample(FORMATS, k=SESSION_SIZE)
    questions: list[Question] = []
    used_pairs: set[tuple[int, int]] = set()

    pattern_tuple = (
        stage["pattern"],
        stage["digits_a"],
        stage["digits_b"],
        stage["carry_required"],
    )

    for index, format_name in enumerate(formats, start=1):
        a, b = make_operands(stage)
        # Avoid duplicate operand pairs within an attempt when possible.
        for _ in range(500):
            if (a, b) not in used_pairs:
                break
            a, b = make_operands(stage)
        used_pairs.add((a, b))

        # Multiplication can accidentally make Missing Operator ambiguous.
        if format_name == "Missing Operator":
            for _ in range(500):
                if a * b != a + b:
                    break
                a, b = make_operands(stage)

        questions.append(build_question(index, stage["label"], pattern_tuple, format_name, a, b, stage))

    return questions


def normalise(value: str) -> str:
    return value.strip().lower().replace(" ", "")


def check_answer(question: Question, user_answer: str) -> bool:
    correct = normalise(user_answer) == normalise(question.expected_input)
    if question.format_name == "Order by Size" and not correct:
        ordered_values = ",".join(
            str(int(part.split("+")[0]) + int(part.split("+")[1]))
            for part in question.expected_input.split(",")
        )
        correct = normalise(user_answer) == normalise(ordered_values)
    return correct


_FORMAT_HINTS = {
    "Multiple Choice": "Work out the sum first, then find it in the cards.",
    "Number Pad": "Add the ones first, then the tens.",
    "Missing Operand": "Think: what number joins the other one to make the total? Try counting up.",
    "Missing Operator": "Which sign puts two numbers together to make a bigger number?",
    "Compare": "Work out each side first. Then see which total is bigger.",
    "True / False": "Solve the sum yourself first, then check the answer shown.",
    "Balance Scale": "Both pans must make the same total. Work out the left pan first.",
    "Number Line": "Start at the first number and jump forward by the second number.",
    "Order by Size": "Find each total first, then start with the smallest.",
    "Match Pairs": "Solve one sum at a time, then find its partner.",
    "Number Pattern": "Look at how much the numbers grow each step.",
    "Visual Blocks": "Count the biggest blocks first, then the smaller ones.",
}


def hint_for(question: Question, carry_required: bool) -> str:
    """A strategy hint that never reveals the answer."""
    hint = _FORMAT_HINTS[question.format_name]
    if carry_required:
        hint += " Remember: if a column makes 10 or more, carry 1 to the next column."
    return hint

"""The 60 learning stages and operand generation.

Moved verbatim (logic-wise) from the original dinsii_addition_game_FIXED.py.
15 operand-width patterns x 4 stages = 60 stages.
"""

from __future__ import annotations

import random
from typing import Any

# Canonical operand patterns: larger/equal digit width first.
# This avoids duplicate reversed patterns such as 1-2 and 2-1.
BASE_PATTERNS = [
    (f"{left}-{right}", left, right)
    for left in range(1, 6)
    for right in range(1, left + 1)
]

STAGES_PER_PATTERN = [
    ("no-carry-simple", False, "Simple"),
    ("no-carry-hard", False, "Hard"),
    ("with-carry-simple", True, "Simple"),
    ("with-carry-hard", True, "Hard"),
]

LEARNING_STAGES: list[dict[str, Any]] = []
for pattern_name, digits_a, digits_b in BASE_PATTERNS:
    for stage_code, carry_required, tier in STAGES_PER_PATTERN:
        LEARNING_STAGES.append({
            "pattern": pattern_name,
            "digits_a": digits_a,
            "digits_b": digits_b,
            "stage_code": stage_code,
            "carry_required": carry_required,
            "tier": tier,
            "label": f"{pattern_name} | {'With Carry' if carry_required else 'No Carry'} | {tier}",
        })

TOTAL_STAGES = len(LEARNING_STAGES)


def digit_range(digits: int) -> tuple[int, int]:
    if digits == 1:
        return 1, 9
    return 10 ** (digits - 1), (10 ** digits) - 1


def count_carries(a: int, b: int) -> int:
    count = carry = 0
    while a or b:
        total = (a % 10) + (b % 10) + carry
        carry = 1 if total >= 10 else 0
        count += carry
        a //= 10
        b //= 10
    return count


def has_carry(a: int, b: int) -> bool:
    """True when at least one decimal column produces a carry."""
    return count_carries(a, b) > 0


def operand_bounds(stage: dict[str, Any]) -> tuple[int, int, int, int]:
    """(min_a, max_a, min_b, max_b) that make_operands draws from."""
    digits_a = stage["digits_a"]
    digits_b = stage["digits_b"]
    min_a, max_a = digit_range(digits_a)
    min_b, max_b = digit_range(digits_b)

    # The two 1-digit carry stages are defined purely by the sum
    # (Simple: 10-13, Hard: 14-18, operands 1-9; approved 2026-12-15).
    # The Simple cap of 5 used below made 5+5 the ONLY possible Stage 3
    # question (audit C2), so those stages skip the cap.
    one_digit_carry = stage["carry_required"] and digits_a == 1 and digits_b == 1

    # Simple questions use a narrower value range. Hard questions use the
    # complete range for the requested digit widths.
    if stage["tier"] == "Simple" and not one_digit_carry:
        if digits_a == 1:
            max_a = 5
        else:
            max_a = min(max_a, min_a + int((max_a - min_a) * 0.45))
        if digits_b == 1:
            max_b = 5
        else:
            max_b = min(max_b, min_b + int((max_b - min_b) * 0.45))
    return min_a, max_a, min_b, max_b


def stage_accepts(stage: dict[str, Any], a: int, b: int) -> bool:
    """True exactly when make_operands could have produced (a, b) for this
    stage: digit widths and tier range, carry rule, carry count and the
    1-digit sum bands. The single rule shared by generation, every question
    format's displayed sums, and the tests (audit H1)."""
    if type(a) is not int or type(b) is not int:
        return False
    min_a, max_a, min_b, max_b = operand_bounds(stage)
    if not (min_a <= a <= max_a and min_b <= b <= max_b):
        return False
    digits_a, digits_b = stage["digits_a"], stage["digits_b"]
    carry_required, tier = stage["carry_required"], stage["tier"]
    carries = count_carries(a, b)

    if not carry_required and carries != 0:
        return False
    if carry_required:
        if carries == 0:
            return False
        if tier == "Simple" and carries != 1:
            return False
        if tier == "Hard":
            # For one-digit addition, hard means a larger carried sum.
            if max(digits_a, digits_b) == 1:
                if not (14 <= a + b <= 18):
                    return False
            # For multi-digit addition, require multiple carry events.
            elif carries < 2:
                return False

    one_one = digits_a == 1 and digits_b == 1
    if not carry_required and tier == "Simple" and one_one and a + b > 6:
        return False
    if carry_required and tier == "Simple" and one_one and not (10 <= a + b <= 13):
        return False
    if not carry_required and tier == "Hard" and one_one and a + b < 7:
        return False
    return True


def make_operands(stage: dict[str, Any]) -> tuple[int, int]:
    """Generate operands matching the stage's width, carry rule and tier.
    (Same random draws as before the stage_accepts refactor.)"""
    min_a, max_a, min_b, max_b = operand_bounds(stage)
    for _ in range(30000):
        a = random.randint(min_a, max_a)
        b = random.randint(min_b, max_b)
        if stage_accepts(stage, a, b):
            return a, b

    # Fallback (never observed in practice): a deterministic search that
    # obeys the same rule, so even this path cannot leave the stage objective.
    for a in range(min_a, max_a + 1):
        for b in range(min_b, max_b + 1):
            if stage_accepts(stage, a, b):
                return a, b
    raise RuntimeError(f"Unable to generate operands for stage {stage['label']}")


def stage_public(index: int) -> dict[str, Any]:
    """Stage description safe to send to a UI (index is 0-based)."""
    stage = LEARNING_STAGES[index]
    return {
        "number": index + 1,
        "pattern": stage["pattern"],
        "digits_a": stage["digits_a"],
        "digits_b": stage["digits_b"],
        "carry_required": stage["carry_required"],
        "tier": stage["tier"],
        "label": stage["label"],
    }

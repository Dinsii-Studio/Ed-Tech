"""Purely synthetic progress databases for the Phase 3a migration tests.

No real student data: every name, ID and number here is invented. Five
"eras" mirror the shapes Dinsii files have had, plus a seeded random
generator for broad coverage.
"""

from __future__ import annotations

import json
import random
import uuid
from typing import Any

FIRST = ["Asha", "Ravi", "Meera", "Kabir", "Zoya", "Ishan", "Tara", "Neel", "Lina", "Omar",
         "अनु", "செல்வி", "ليلى", "Chloé", "Søren", "Nguyễn", "🦊 Fox"]
STAGE_LABELS = ["1-1 | No Carry | Simple", "1-1 | No Carry | Hard", "1-1 | With Carry | Simple",
                "2-1 | No Carry | Simple", "3-2 | With Carry | Hard"]


def entry(rng: random.Random, n: int, attempt_id: str | None = None, *, stage: int = 1) -> dict[str, Any]:
    score = rng.randint(0, 12)
    before = round(rng.uniform(0, 60), 2)
    gained = round(score / 12 * 50, 2)
    e = {
        "stage_number": stage,
        "stage_label": rng.choice(STAGE_LABELS),
        "attempt_number": n,
        "score": score,
        "total_questions": 12,
        "accuracy_percent": round(score / 12 * 100, 2),
        "mastery_before": before,
        "mastery_gained": gained,
        "mastery_after": round(min(100.0, before + gained), 2),
        "average_response_seconds": round(rng.uniform(1, 20), 2),
        "completed_at": f"2026-0{rng.randint(1, 9)}-1{rng.randint(0, 9)}T1{rng.randint(0, 9)}:0{rng.randint(0, 9)}:00+00:00",
    }
    if attempt_id is not None:
        e["attempt_id"] = attempt_id
    return e


def profile(sid: str, name: str, cls: str, rng: random.Random, history: list[Any], *,
            stage_index: int = 0, progress: Any = 0.0) -> dict[str, Any]:
    return {
        "student_id": sid, "student_name": name, "class_level": cls,
        "stage_index": stage_index, "stage_progress": progress,
        "attempts_in_stage": len(history), "total_attempts": len(history) + stage_index * 2,
        "completed_stages": stage_index, "attempt_history": history,
        "created_at": "2026-01-02T03:04:05+00:00", "updated_at": "2026-02-03T04:05:06+00:00",
    }


# ------------------------------------------------------------------- eras
def era1_preweb() -> tuple[str, dict]:
    """The original CLI format (pre-web): version 1, no attempt_id."""
    rng = random.Random(101)
    students = {}
    for i, (sid, progress) in enumerate([("1001", 0.0), ("1002", 37.5), ("1003", 12.345678901234567),
                                         ("1004", 0.30000000000000004), ("1005", 99.99999999999999)]):
        hist = [entry(rng, k + 1) for k in range(i)]
        students[sid] = profile(sid, FIRST[i], str(3 + i % 3), rng, hist, stage_index=i, progress=progress)
    return "era1_preweb", {"version": 1, "students": students}


def era2_legacy_missing_keys() -> tuple[str, dict]:
    """Older files: no version key, students first, missing keys, int progress."""
    return "era2_legacy", {"students": {
        "201": {"student_id": "201", "student_name": "Tara", "stage_progress": 50},
        "202": {"student_name": "Neel", "class_level": "4", "stage_index": 3, "stage_progress": 0,
                "completed_stages": 3},
        "203": {},
        "204": {"student_id": "204", "attempt_history": [], "stage_progress": 100, "stage_index": 2,
                "completed_stages": 2, "total_attempts": 9, "attempts_in_stage": 3},
    }}


def era3_web_attempt_ids() -> tuple[str, dict]:
    """Web era: history carries attempt_id (web uuid hex and CLI 'cli-' ids)."""
    rng = random.Random(303)
    students = {}
    for i in range(6):
        sid = f"W-{i}" if i % 2 else f"web_{i}"
        hist = [entry(rng, k + 1, uuid.UUID(int=rng.getrandbits(128)).hex if k % 2 else
                      "cli-" + uuid.UUID(int=rng.getrandbits(128)).hex) for k in range(i + 1)]
        students[sid] = profile(sid, FIRST[i + 5], str(i + 1), rng, hist, stage_index=min(60, i * 11),
                                progress=round(rng.uniform(0, 99), 2) if i * 11 < 60 else 0.0)
    students["done"] = profile("done", "Finisher", "7", rng, [entry(rng, 1, "f" * 32, stage=60)],
                               stage_index=60, progress=0.0)
    return "era3_web", {"version": 1, "students": students}


def era4_h5_mixed() -> tuple[str, dict]:
    """Phase 2 era: quarantined profiles, malformed history, extra keys,
    awkward text. Built as a JSON *text* (NaN/Infinity are not dict-able
    through json.dumps defaults in every position we want)."""
    rng = random.Random(404)
    good_hist: list[Any] = [
        entry(rng, 1, "aa" * 16),
        "a plain string",
        None,
        [1, 2, 3],
        {"stage_number": "1", "score": 9},                    # wrong types
        {"stage_number": 1, "score": True, "total_questions": 12, "stage_label": "x",
         "accuracy_percent": 1, "mastery_gained": 1, "completed_at": "t"},  # bool score
        {"nested": {"deep": [{"x": 1.5e300}, -0.0, 5e-324]}, "attempt_id": "bb" * 16},
        entry(rng, 2),
        {"stage_number": 1, "stage_label": "big", "score": 2 ** 70, "total_questions": 12,
         "accuracy_percent": 1e308, "mastery_gained": 0, "completed_at": "2026"},
    ]
    students: dict[str, Any] = {
        "ok-1": profile("ok-1", "Zoya", "5", rng, good_hist, progress=37.5) | {
            "favourite_colour": "teal", "settings": {"sound": False, "level": [1, 2.0, "3"]},
            "big_number": 2 ** 80, "precise": 0.1, "negative_zero": -0.0},
        "ok-2": profile("ok-2", "Name\u0000With NUL", "class \ud800 lone surrogate", rng, [], progress=1e-7),
        "ok-3": profile("ok-3", "Omar", "6", rng, [entry(rng, 1)], progress=5e-324) | {"created_at": 1700000000},
        "ok-4": {"student_id": "ok-4", "student_name": "Søren 🦊", "class_level": "३",
                 "stage_index": 1, "stage_progress": 25.0, "attempts_in_stage": 0, "total_attempts": 4,
                 "completed_stages": 0, "attempt_history": []},       # warning: completed != stage
        "मीरा": profile("मीरा", "मीरा", "४", rng, [entry(rng, 1)], progress=62.5),
        "q-null": None,
        "q-list": [1, 2, 3],
        "q-negative-stage": profile("q-negative-stage", "Ravi", "3", rng, [], stage_index=-1),
        "q-mismatch": profile("other-id", "Asha", "3", rng, []),
        "q-string-counter": profile("q-string-counter", "Kabir", "3", rng, []) | {"total_attempts": "7"},
        "q-history-not-list": profile("q-history-not-list", "Lina", "3", rng, []) | {"attempt_history": {"a": 1}},
        "q-over": profile("q-over", "Ishan", "3", rng, [], progress=100.5),
    }
    text = json.dumps({"version": 1, "students": students}, indent=2)
    # Insert non-finite numbers that only a hand-edited file would contain.
    text = text.replace('"students": {', '"students": {\n    "q-nan": {"student_id": "q-nan", "stage_progress": NaN},\n'
                        '    "q-inf-history": {"student_id": "q-inf-history", "attempt_history": '
                        '[{"score": Infinity}, {"x": -Infinity}]},', 1)
    return "era4_mixed", text  # type: ignore[return-value]


def era5_large(students: int = 1500, max_history: int = 25) -> tuple[str, dict]:
    rng = random.Random(505)
    out: dict[str, Any] = {}
    for i in range(students):
        sid = f"L{i:05d}"
        hist = [entry(rng, k + 1, f"{sid}-{k}" if rng.random() < 0.6 else None) for k in range(rng.randint(0, max_history))]
        idx = rng.randint(0, 60)
        out[sid] = profile(sid, rng.choice(FIRST), str(rng.randint(1, 8)), rng, hist, stage_index=idx,
                           progress=0.0 if idx == 60 else rng.choice([rng.uniform(0, 100), rng.randint(0, 100),
                                                                       round(rng.uniform(0, 100), 2)]))
    return "era5_large", {"version": 1, "students": out}


ERAS = [era1_preweb, era2_legacy_missing_keys, era3_web_attempt_ids, era4_h5_mixed, era5_large]


# --------------------------------------------------------- random databases
def _random_value(rng: random.Random, depth: int = 0) -> Any:
    kinds = ["int", "float", "str", "bool", "null"] + (["list", "dict"] if depth < 3 else [])
    kind = rng.choice(kinds)
    if kind == "int":
        return rng.choice([0, -1, 7, 2 ** 31, 2 ** 63, -(2 ** 64), rng.randint(-10 ** 6, 10 ** 6)])
    if kind == "float":
        return rng.choice([0.0, -0.0, 0.1, 1 / 3, 1e-300, 5e-324, 1.7976931348623157e308, rng.uniform(-1e6, 1e6)])
    if kind == "str":
        return rng.choice(["", "x", "line\nbreak", "quote\"", "tab\t", "é", "ञ", "🦊", "\u0000", "\ud83d", "\\"])
    if kind == "bool":
        return rng.random() < 0.5
    if kind == "null":
        return None
    if kind == "list":
        return [_random_value(rng, depth + 1) for _ in range(rng.randint(0, 3))]
    return {f"k{rng.randint(0, 9)}{i}": _random_value(rng, depth + 1) for i in range(rng.randint(0, 3))}


def random_database(seed: int) -> dict[str, Any]:
    rng = random.Random(seed)
    students: dict[str, Any] = {}
    used_ids: set[str] = set()
    for i in range(rng.randint(0, 8)):
        sid = rng.choice([f"r{seed}-{i}", f"R_{i}", f"{seed}{i}", f"ü{i}", f"id with space {i}"])
        if sid in students:
            continue
        roll = rng.random()
        if roll < 0.12:
            students[sid] = rng.choice([None, [1], "text", 3, {"stage_progress": float("nan")},
                                        {"stage_index": 99}, {"student_id": sid + "x"}])
            continue
        hist: list[Any] = []
        for k in range(rng.randint(0, 6)):
            if rng.random() < 0.2:
                hist.append(_random_value(rng))
            else:
                aid = None
                if rng.random() < 0.5:
                    aid = f"{seed}-{i}-{k}"
                    if aid in used_ids:
                        aid = None
                    else:
                        used_ids.add(aid)
                hist.append(entry(rng, k + 1, aid))
        idx = rng.randint(0, 60)
        p = profile(sid, rng.choice(FIRST + ["\u0000odd", "x\udfffy"]), str(rng.randint(1, 9)), rng, hist,
                    stage_index=idx, progress=rng.choice([0, 0.0, 100, 37.5, rng.uniform(0, 100), 5e-324, -0.0]))
        for key in list(p):
            if key not in ("student_id",) and rng.random() < 0.15:
                del p[key]  # older files miss keys
        if rng.random() < 0.3:
            p[f"extra_{rng.randint(0, 99)}"] = _random_value(rng)
        if rng.random() < 0.1:
            p["created_at"] = _random_value(rng)
        if rng.random() < 0.3:  # shuffle key order
            items = list(p.items())
            rng.shuffle(items)
            p = dict(items)
        students[sid] = p
    data: dict[str, Any] = {"version": 1, "students": students}
    if rng.random() < 0.2:
        data = {"students": students}
    elif rng.random() < 0.2:
        data = {"students": students, "version": 1}
    return data


def to_text(data: Any, seed: int = 0) -> str:
    """Varied but valid formatting (the importer must not depend on layout)."""
    if isinstance(data, str):
        return data
    style = seed % 3
    if style == 0:
        return json.dumps(data, indent=2)
    if style == 1:
        return json.dumps(data, indent=4)
    return json.dumps(data, separators=(",", ":"))

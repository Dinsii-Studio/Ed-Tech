"""Phase 3a: the profile <-> rows codec, without a database (always runs)."""

from __future__ import annotations

import json

import pytest

from dinsii.migrate import _same
from dinsii.pg.codec import CodecError, decode_active, encode_active, encode_history_entry
from dinsii.storage import ProgressStore, build_progress_data
from tests.synthetic_data import ERAS, random_database, to_text


def roundtrip(sid, profile):
    rows = encode_active(sid, profile)
    row = rows.child_columns() | rows.progress_columns()
    return decode_active(sid, row, [h.raw_json for h in rows.history])


def valid_profiles(text):
    raw, dups = ProgressStore._parse(text.encode("utf-8"))
    data = build_progress_data(raw, dups, "synthetic")
    return [(sid, p) for sid, p in data["students"].items() if not data.reports[sid].quarantined]


@pytest.mark.parametrize("era", ERAS[:4], ids=[e.__name__ for e in ERAS[:4]])
def test_eras_encode_decode_exactly(era):
    _, data = era()
    for sid, profile in valid_profiles(to_text(data)):
        problems: list[str] = []
        _same(profile, roundtrip(sid, profile), sid, problems)
        assert problems == []


def test_random_profiles_encode_decode_exactly():
    checked = 0
    for seed in range(300):
        for sid, profile in valid_profiles(to_text(random_database(seed), seed)):
            problems: list[str] = []
            _same(profile, roundtrip(sid, profile), sid, problems)
            assert problems == [], (seed, problems)
            checked += 1
    assert checked > 500


def test_int_and_float_progress_kept_apart():
    base = {"student_id": "x", "student_name": "x", "class_level": "1", "stage_index": 0,
            "attempts_in_stage": 0, "total_attempts": 0, "completed_stages": 0, "attempt_history": []}
    for value in (50, 50.0, 0, -0.0, 5e-324, 99.99999999999999):
        back = roundtrip("x", base | {"stage_progress": value})["stage_progress"]
        assert type(back) is type(value) and repr(back) == repr(value)


def test_unstorable_text_goes_to_extra_and_survives():
    p = {"student_id": "x", "student_name": "a\x00b", "class_level": "\udc00", "stage_index": 0,
         "stage_progress": 0.0, "attempts_in_stage": 0, "total_attempts": 0, "completed_stages": 0,
         "attempt_history": [], "created_at": 17}
    rows = encode_active("x", p)
    assert rows.student_name is None and rows.class_level is None and rows.created_at is None
    assert json.loads(rows.extra) == {"student_name": "a\x00b", "class_level": "\udc00", "created_at": 17}
    assert rows.extra.isascii() and rows.key_order.isascii()
    assert roundtrip("x", p) == p and list(roundtrip("x", p)) == list(p)


def test_history_raw_text_is_exact_and_ascii():
    for entry in ["text", None, [1, {"a": float("nan")}], {"score": 2 ** 90}, {"x": -0.0}]:
        row = encode_history_entry(entry)
        assert row.raw_json.isascii()
        assert json.dumps(json.loads(row.raw_json)) == json.dumps(entry)
        assert row.valid is False


def test_codec_refuses_what_it_cannot_store():
    base = {"student_id": "x", "student_name": "x", "class_level": "1", "stage_index": 0, "stage_progress": 0.0,
            "attempts_in_stage": 0, "total_attempts": 0, "completed_stages": 0, "attempt_history": []}
    with pytest.raises(CodecError, match="too large"):
        encode_active("x", base | {"total_attempts": 2 ** 63})
    with pytest.raises(CodecError, match="cannot store"):
        encode_active("a\x00", base | {"student_id": "a\x00"})
    with pytest.raises(CodecError, match="attempt_id"):
        encode_active("x", base | {"attempt_history": [{"attempt_id": "bad\x00id"}]})

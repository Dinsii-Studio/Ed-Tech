"""Pure rules: permission policies, login buckets, idempotency hashing."""

import pytest

from app.domain.identity.login_lockout import (
    ip_bucket,
    normalize_username,
    username_bucket,
)
from app.domain.platform.idempotency import request_hash
from app.domain.policies import can_list_own_children, can_read_curriculum

KEY = b"synthetic-lockout-hmac-key-0123456789"  # invented, test only


@pytest.mark.parametrize(
    ("roles", "expected"),
    [
        ({"parent"}, True),
        ({"parent", "mentor"}, True),
        ({"student"}, False),
        ({"content_editor"}, False),
        ({"super_admin"}, False),
        (set(), False),
    ],
)
def test_only_parents_list_children(roles: set[str], expected: bool) -> None:
    assert can_list_own_children(roles) is expected


@pytest.mark.parametrize(
    ("roles", "expected"),
    [
        ({"parent"}, True),
        ({"student"}, True),
        ({"content_editor"}, True),
        ({"content_publisher"}, True),
        ({"super_admin"}, True),
        ({"mentor"}, False),
        ({"org_admin"}, False),
        (set(), False),
    ],
)
def test_curriculum_readers(roles: set[str], expected: bool) -> None:
    assert can_read_curriculum(roles) is expected


def test_username_bucket_is_normalised_and_hashed() -> None:
    assert normalize_username("  Ravi_K8 ") == "ravi_k8"
    bucket = username_bucket("Ravi_K8", KEY)
    assert bucket == username_bucket(" ravi_k8", KEY)
    assert bucket.startswith("child:")
    assert "ravi" not in bucket
    assert len(bucket) == len("child:") + 64


def test_ip_bucket_never_contains_the_address() -> None:
    bucket = ip_bucket("203.0.113.7", KEY)
    assert bucket.startswith("ip:")
    assert "203.0.113.7" not in bucket


def test_request_hash_is_canonical() -> None:
    assert request_hash({"a": 1, "b": [1, 2]}) == request_hash({"b": [1, 2], "a": 1})
    assert request_hash({"a": 1}) != request_hash({"a": 2})
    assert len(request_hash({})) == 32

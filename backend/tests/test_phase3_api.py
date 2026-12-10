from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from app.db.errors import DataAccessError
from app.db.models import (
    AttendanceSummaryRecord,
    BatchRecord,
    MembershipRole,
    OrganizationMembershipRecord,
)
from app.services.attendance import calculate_attendance_percentage
from tests.fakes import FakeDataRepository

ORGANIZATION_ID = UUID("11111111-1111-4111-8111-111111111111")
OTHER_ORGANIZATION_ID = UUID("11111111-1111-4111-8111-111111111112")
BATCH_ID = UUID("22222222-2222-4222-8222-222222222222")
OTHER_BATCH_ID = UUID("22222222-2222-4222-8222-222222222223")
USER_ID = "test-user-id"


def add_membership(
    repository: FakeDataRepository,
    *,
    role: MembershipRole = "owner",
    organization_id: UUID = ORGANIZATION_ID,
    organization_name: str = "Dinsii Academy",
) -> None:
    repository.memberships_by_user.setdefault(USER_ID, []).append(
        OrganizationMembershipRecord(
            organization_id=organization_id,
            organization_name=organization_name,
            role=role,
        )
    )


def add_batch(
    repository: FakeDataRepository,
    *,
    organization_id: UUID = ORGANIZATION_ID,
    batch_id: UUID = BATCH_ID,
) -> None:
    repository.batches_by_organization.setdefault(organization_id, []).append(
        BatchRecord(
            id=batch_id,
            organization_id=organization_id,
            name="Full Stack Cohort A",
            code="FSC-A",
        )
    )


def test_organizations_require_authentication(
    data_client: TestClient, fake_repository: FakeDataRepository
) -> None:
    response = data_client.get("/api/v1/organizations")

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "authentication_required"
    assert fake_repository.access_tokens == []


def test_list_organizations_returns_memberships(
    data_client: TestClient,
    fake_repository: FakeDataRepository,
    auth_headers: dict[str, str],
    access_token: str,
) -> None:
    add_membership(fake_repository, role="owner", organization_name="Alpha Academy")
    add_membership(
        fake_repository,
        role="teacher",
        organization_id=OTHER_ORGANIZATION_ID,
        organization_name="Beta Academy",
    )

    response = data_client.get("/api/v1/organizations", headers=auth_headers)

    assert response.status_code == 200
    assert response.json() == [
        {
            "id": str(ORGANIZATION_ID),
            "name": "Alpha Academy",
            "role": "owner",
        },
        {
            "id": str(OTHER_ORGANIZATION_ID),
            "name": "Beta Academy",
            "role": "teacher",
        },
    ]
    assert fake_repository.access_tokens == [access_token]
    assert access_token not in response.text


def test_list_organizations_returns_empty_list(
    data_client: TestClient, auth_headers: dict[str, str]
) -> None:
    response = data_client.get("/api/v1/organizations", headers=auth_headers)

    assert response.status_code == 200
    assert response.json() == []


@pytest.mark.parametrize("role", ["owner", "admin", "teacher", "staff"])
def test_list_batches_allows_read_roles(
    role: str,
    data_client: TestClient,
    fake_repository: FakeDataRepository,
    auth_headers: dict[str, str],
) -> None:
    add_membership(fake_repository, role=role)
    add_batch(fake_repository)

    response = data_client.get(
        "/api/v1/batches",
        params={"organization_id": str(ORGANIZATION_ID)},
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert response.json() == [
        {
            "id": str(BATCH_ID),
            "organization_id": str(ORGANIZATION_ID),
            "name": "Full Stack Cohort A",
            "code": "FSC-A",
        }
    ]


@pytest.mark.parametrize("role", ["student", "parent"])
def test_list_batches_denies_non_staff_roles(
    role: str,
    data_client: TestClient,
    fake_repository: FakeDataRepository,
    auth_headers: dict[str, str],
    access_token: str,
) -> None:
    add_membership(fake_repository, role=role)
    add_batch(fake_repository)

    response = data_client.get(
        "/api/v1/batches",
        params={"organization_id": str(ORGANIZATION_ID)},
        headers=auth_headers,
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "organization_access_denied"
    assert fake_repository.access_tokens == [access_token]


def test_list_batches_denies_non_member(
    data_client: TestClient, auth_headers: dict[str, str]
) -> None:
    response = data_client.get(
        "/api/v1/batches",
        params={"organization_id": str(ORGANIZATION_ID)},
        headers=auth_headers,
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "organization_access_denied"


def test_list_batches_requires_organization_id(
    data_client: TestClient, auth_headers: dict[str, str]
) -> None:
    response = data_client.get("/api/v1/batches", headers=auth_headers)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


def test_list_batches_rejects_malformed_organization_id(
    data_client: TestClient, auth_headers: dict[str, str]
) -> None:
    response = data_client.get(
        "/api/v1/batches",
        params={"organization_id": "not-a-uuid"},
        headers=auth_headers,
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


@pytest.mark.parametrize("role", ["owner", "admin", "teacher", "staff"])
def test_attendance_summary_allows_read_roles(
    role: str,
    data_client: TestClient,
    fake_repository: FakeDataRepository,
    auth_headers: dict[str, str],
) -> None:
    add_membership(fake_repository, role=role)
    add_batch(fake_repository)
    fake_repository.summary = AttendanceSummaryRecord(
        total_sessions=3,
        total_attendance_records=6,
        present_count=3,
        absent_count=1,
        late_count=1,
        excused_count=1,
    )

    response = data_client.get(
        "/api/v1/attendance/summary",
        params={
            "organization_id": str(ORGANIZATION_ID),
            "batch_id": str(BATCH_ID),
            "date_from": "2026-01-01",
            "date_to": "2026-01-31",
        },
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert response.json() == {
        "organization_id": str(ORGANIZATION_ID),
        "batch_id": str(BATCH_ID),
        "date_from": "2026-01-01",
        "date_to": "2026-01-31",
        "total_sessions": 3,
        "total_attendance_records": 6,
        "present_count": 3,
        "absent_count": 1,
        "late_count": 1,
        "excused_count": 1,
        "attendance_percentage": 80.0,
    }


@pytest.mark.parametrize("role", ["student", "parent"])
def test_attendance_summary_denies_non_staff_roles(
    role: str,
    data_client: TestClient,
    fake_repository: FakeDataRepository,
    auth_headers: dict[str, str],
) -> None:
    add_membership(fake_repository, role=role)
    add_batch(fake_repository)

    response = data_client.get(
        "/api/v1/attendance/summary",
        params={
            "organization_id": str(ORGANIZATION_ID),
            "batch_id": str(BATCH_ID),
        },
        headers=auth_headers,
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "organization_access_denied"


def test_attendance_summary_returns_not_found_for_other_organization_batch(
    data_client: TestClient,
    fake_repository: FakeDataRepository,
    auth_headers: dict[str, str],
) -> None:
    add_membership(fake_repository)
    add_batch(fake_repository)
    add_batch(
        fake_repository,
        organization_id=OTHER_ORGANIZATION_ID,
        batch_id=OTHER_BATCH_ID,
    )

    response = data_client.get(
        "/api/v1/attendance/summary",
        params={
            "organization_id": str(ORGANIZATION_ID),
            "batch_id": str(OTHER_BATCH_ID),
        },
        headers=auth_headers,
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "batch_not_found"


def test_attendance_summary_rejects_inverted_date_range(
    data_client: TestClient,
    fake_repository: FakeDataRepository,
    auth_headers: dict[str, str],
) -> None:
    add_membership(fake_repository)
    add_batch(fake_repository)

    response = data_client.get(
        "/api/v1/attendance/summary",
        params={
            "organization_id": str(ORGANIZATION_ID),
            "batch_id": str(BATCH_ID),
            "date_from": "2026-02-01",
            "date_to": "2026-01-01",
        },
        headers=auth_headers,
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_date_range"
    assert fake_repository.access_tokens == []


def test_attendance_summary_rejects_malformed_date(
    data_client: TestClient, auth_headers: dict[str, str]
) -> None:
    response = data_client.get(
        "/api/v1/attendance/summary",
        params={
            "organization_id": str(ORGANIZATION_ID),
            "batch_id": str(BATCH_ID),
            "date_from": "01-01-2026",
        },
        headers=auth_headers,
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


def test_attendance_summary_maps_database_failure_to_service_unavailable(
    data_client: TestClient,
    fake_repository: FakeDataRepository,
    auth_headers: dict[str, str],
    access_token: str,
) -> None:
    add_membership(fake_repository)
    fake_repository.error = DataAccessError("Simulated database outage.")

    response = data_client.get(
        "/api/v1/attendance/summary",
        params={
            "organization_id": str(ORGANIZATION_ID),
            "batch_id": str(BATCH_ID),
        },
        headers=auth_headers,
    )

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "data_unavailable"
    assert access_token not in response.text


def test_attendance_summary_reports_missing_database_configuration(
    data_client: TestClient,
    fake_repository: FakeDataRepository,
    auth_headers: dict[str, str],
) -> None:
    fake_repository.configured = False

    response = data_client.get(
        "/api/v1/attendance/summary",
        params={
            "organization_id": str(ORGANIZATION_ID),
            "batch_id": str(BATCH_ID),
        },
        headers=auth_headers,
    )

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "data_unavailable"


def test_attendance_percentage_excludes_excused_records() -> None:
    summary = AttendanceSummaryRecord(
        total_sessions=4,
        total_attendance_records=12,
        present_count=2,
        absent_count=0,
        late_count=0,
        excused_count=10,
    )

    assert calculate_attendance_percentage(summary) == 100.0


def test_attendance_percentage_rounds_to_two_decimals() -> None:
    summary = AttendanceSummaryRecord(
        total_sessions=1,
        total_attendance_records=3,
        present_count=2,
        absent_count=1,
        late_count=0,
        excused_count=0,
    )

    assert calculate_attendance_percentage(summary) == 66.67


def test_attendance_percentage_is_zero_without_counted_records() -> None:
    summary = AttendanceSummaryRecord(
        total_sessions=0,
        total_attendance_records=0,
        present_count=0,
        absent_count=0,
        late_count=0,
        excused_count=0,
    )

    assert calculate_attendance_percentage(summary) == 0.0


def test_attendance_percentage_does_not_treat_unmarked_as_absent() -> None:
    summary = AttendanceSummaryRecord(
        total_sessions=10,
        total_attendance_records=2,
        present_count=1,
        absent_count=1,
        late_count=0,
        excused_count=0,
    )

    assert calculate_attendance_percentage(summary) == 50.0

import logging
from datetime import date
from typing import Any, cast
from uuid import UUID

import httpx2

from app.core.config import Settings
from app.core.supabase_urls import (
    SupabaseURLValidationError,
    validate_supabase_project_url,
)
from app.db.errors import DataAccessError, DataAccessNotConfiguredError
from app.db.models import (
    MEMBERSHIP_ROLES,
    AttendanceSummaryRecord,
    BatchRecord,
    MembershipAccessRecord,
    MembershipRole,
    OrganizationMembershipRecord,
)

logger = logging.getLogger(__name__)

DEFAULT_TIMEOUT_SECONDS = 10.0


class PostgrestRepository:
    """Read-only PostgREST client that forwards the signed-in user's token.

    Supabase RLS is the final authorization boundary. The service-role key is
    never used here, so a bug in application authorization cannot bypass RLS.
    """

    def __init__(
        self,
        settings: Settings,
        *,
        transport: httpx2.AsyncBaseTransport | None = None,
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
    ) -> None:
        self._settings = settings
        self._transport = transport
        self._timeout = timeout
        self._client: httpx2.AsyncClient | None = None
        self._validate_effective_url()

    def _validate_effective_url(self) -> None:
        """Revalidate the effective Supabase base URL and fail closed if invalid.

        Environment policy is enforced: HTTPS for staging/production, HTTP only
        for explicit loopback development/test endpoints.  Skips validation
        when the URL is not configured.
        """
        if self._settings.supabase_url is None:
            return
        environment = self._settings.environment
        try:
            validate_supabase_project_url(self._settings.supabase_url, environment=environment)
        except SupabaseURLValidationError as exc:
            raise DataAccessNotConfiguredError(f"Supabase URL validation failed: {exc}") from None

    @property
    def is_configured(self) -> bool:
        return self._settings.database_configured

    async def list_memberships(
        self,
        *,
        user_id: str,
        access_token: str,
    ) -> list[OrganizationMembershipRecord]:
        payload = await self._request_json(
            "GET",
            "organization_memberships",
            access_token=access_token,
            params={
                "user_id": f"eq.{user_id}",
                "select": "organization_id,role,organizations(name)",
            },
        )

        records: list[OrganizationMembershipRecord] = []
        for row in self._expect_list(payload):
            organization = row.get("organizations")
            if not isinstance(organization, dict):
                raise DataAccessError("The data service returned an invalid membership.")
            records.append(
                OrganizationMembershipRecord(
                    organization_id=self._read_uuid(row.get("organization_id")),
                    organization_name=self._read_string(organization.get("name")),
                    role=self._read_role(row.get("role")),
                )
            )

        records.sort(
            key=lambda record: (
                record.organization_name.casefold(),
                str(record.organization_id),
            )
        )
        return records

    async def get_membership(
        self,
        *,
        user_id: str,
        organization_id: UUID,
        access_token: str,
    ) -> MembershipAccessRecord | None:
        payload = await self._request_json(
            "GET",
            "organization_memberships",
            access_token=access_token,
            params={
                "organization_id": f"eq.{organization_id}",
                "user_id": f"eq.{user_id}",
                "select": "organization_id,role",
                "limit": "1",
            },
        )
        rows = self._expect_list(payload)
        if not rows:
            return None

        row = rows[0]
        return MembershipAccessRecord(
            organization_id=self._read_uuid(row.get("organization_id")),
            role=self._read_role(row.get("role")),
        )

    async def list_batches(
        self,
        *,
        organization_id: UUID,
        access_token: str,
    ) -> list[BatchRecord]:
        payload = await self._request_json(
            "GET",
            "batches",
            access_token=access_token,
            params={
                "organization_id": f"eq.{organization_id}",
                "select": "id,organization_id,name,code",
                "order": "name.asc,id.asc",
            },
        )
        return [self._read_batch(row) for row in self._expect_list(payload)]

    async def get_batch(
        self,
        *,
        organization_id: UUID,
        batch_id: UUID,
        access_token: str,
    ) -> BatchRecord | None:
        payload = await self._request_json(
            "GET",
            "batches",
            access_token=access_token,
            params={
                "id": f"eq.{batch_id}",
                "organization_id": f"eq.{organization_id}",
                "select": "id,organization_id,name,code",
                "limit": "1",
            },
        )
        rows = self._expect_list(payload)
        if not rows:
            return None
        return self._read_batch(rows[0])

    async def get_attendance_summary(
        self,
        *,
        organization_id: UUID,
        batch_id: UUID,
        date_from: date | None,
        date_to: date | None,
        access_token: str,
    ) -> AttendanceSummaryRecord:
        payload = await self._request_json(
            "POST",
            "rpc/get_attendance_summary",
            access_token=access_token,
            json_body={
                "p_organization_id": str(organization_id),
                "p_batch_id": str(batch_id),
                "p_date_from": date_from.isoformat() if date_from else None,
                "p_date_to": date_to.isoformat() if date_to else None,
            },
        )
        rows = self._expect_list(payload)
        if len(rows) != 1:
            raise DataAccessError("The data service returned an invalid attendance summary.")

        row = rows[0]
        return AttendanceSummaryRecord(
            total_sessions=self._read_count(row.get("total_sessions")),
            total_attendance_records=self._read_count(row.get("total_attendance_records")),
            present_count=self._read_count(row.get("present_count")),
            absent_count=self._read_count(row.get("absent_count")),
            late_count=self._read_count(row.get("late_count")),
            excused_count=self._read_count(row.get("excused_count")),
        )

    async def aclose(self) -> None:
        client = self._client
        self._client = None
        if client is not None:
            await client.aclose()

    def _get_client(self) -> httpx2.AsyncClient:
        if self._client is None:
            self._client = httpx2.AsyncClient(
                timeout=self._timeout,
                transport=self._transport,
                headers={
                    "Accept": "application/json",
                    "User-Agent": "dinsii-backend",
                },
            )
        return self._client

    def _validate_rest_url(self, rest_url: str) -> None:
        """Validate that the resolved REST endpoint is derived from a valid base URL.

        Extracts the base Supabase URL from the REST endpoint and validates it
        with environment-specific HTTPS rules. Fail closed if the base URL is
        invalid or the REST endpoint is not properly derived.
        """
        environment = self._settings.environment
        # Extract base URL: rest_url is "{supabase_url}/rest/v1"
        base_url = rest_url.split("/rest/v1")[0]
        try:
            validate_supabase_project_url(base_url, environment=environment)
        except SupabaseURLValidationError as exc:
            raise DataAccessNotConfiguredError(
                f"Supabase REST endpoint validation failed: {exc}"
            ) from None

    async def _request_json(
        self,
        method: str,
        path: str,
        *,
        access_token: str,
        params: dict[str, str] | None = None,
        json_body: dict[str, Any] | None = None,
    ) -> Any:
        rest_url = self._settings.resolved_rest_url
        anon_key = self._settings.supabase_anon_key
        compact_token = access_token.strip()
        if not rest_url or not anon_key or not compact_token:
            raise DataAccessNotConfiguredError("Supabase data access is not configured.")

        self._validate_rest_url(rest_url)

        url = f"{rest_url}/{path.lstrip('/')}"
        try:
            response = await self._get_client().request(
                method,
                url,
                params=params,
                json=json_body,
                headers={
                    "apikey": anon_key.get_secret_value(),
                    "Authorization": f"Bearer {compact_token}",
                },
            )
        except httpx2.HTTPError as exc:
            logger.warning("PostgREST request failed for %s %s", method, path)
            raise DataAccessError("The data service is unavailable.") from exc

        if not 200 <= response.status_code < 300:
            logger.warning(
                "PostgREST request for %s %s returned status %s",
                method,
                path,
                response.status_code,
            )
            raise DataAccessError("The data service returned an error.")

        if response.status_code == 204:
            return None

        try:
            return response.json()
        except ValueError as exc:
            raise DataAccessError("The data service returned invalid JSON.") from exc

    @staticmethod
    def _expect_list(payload: Any) -> list[dict[str, Any]]:
        if not isinstance(payload, list) or not all(isinstance(row, dict) for row in payload):
            raise DataAccessError("The data service returned an invalid response.")
        return payload

    @staticmethod
    def _read_uuid(value: Any) -> UUID:
        if not isinstance(value, str):
            raise DataAccessError("The data service returned an invalid identifier.")
        try:
            return UUID(value)
        except ValueError as exc:
            raise DataAccessError("The data service returned an invalid identifier.") from exc

    @staticmethod
    def _read_string(value: Any) -> str:
        if not isinstance(value, str) or not value:
            raise DataAccessError("The data service returned an invalid string.")
        return value

    @staticmethod
    def _read_role(value: Any) -> MembershipRole:
        if not isinstance(value, str) or value not in MEMBERSHIP_ROLES:
            raise DataAccessError("The data service returned an invalid role.")
        return cast(MembershipRole, value)

    @staticmethod
    def _read_count(value: Any) -> int:
        if isinstance(value, bool) or not isinstance(value, int) or value < 0:
            raise DataAccessError("The data service returned an invalid count.")
        return value

    def _read_batch(self, row: dict[str, Any]) -> BatchRecord:
        return BatchRecord(
            id=self._read_uuid(row.get("id")),
            organization_id=self._read_uuid(row.get("organization_id")),
            name=self._read_string(row.get("name")),
            code=self._read_string(row.get("code")),
        )

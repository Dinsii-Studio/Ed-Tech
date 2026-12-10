"""A fake database for CMS service tests: answers SQL by statement and tracks the role."""

from __future__ import annotations

from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from typing import Any
from uuid import UUID, uuid4

from app.db.session import RequestContext, RoleGrant

ORG = uuid4()


class Result:
    def __init__(self, rows: list[dict[str, Any]] | None = None, scalar: Any = None) -> None:
        self._rows = rows or []
        self._scalar = scalar

    def mappings(self) -> Result:
        return self

    def all(self) -> list[dict[str, Any]]:
        return list(self._rows)

    def first(self) -> dict[str, Any] | None:
        return self._rows[0] if self._rows else None

    def one(self) -> dict[str, Any]:
        assert len(self._rows) == 1, self._rows
        return self._rows[0]

    def __iter__(self) -> Iterator[dict[str, Any]]:
        return iter(self._rows)

    def scalars(self) -> list[Any]:
        return [next(iter(row.values())) for row in self._rows]

    def scalar_one(self) -> Any:
        assert self._scalar is not None, "no scalar answer configured"
        return self._scalar

    def scalar_one_or_none(self) -> Any:
        return self._scalar


class FakeSession:
    """Statements not in ``answers`` return an empty result (writes, SET LOCAL...)."""

    def __init__(self, answers: dict[Any, Result]) -> None:
        self.answers = answers
        self.role = "dinsii_api"
        self.log: list[tuple[str, str]] = []  # (role, sql)
        self.params: list[dict[str, Any]] = []

    def in_transaction(self) -> bool:
        return True

    async def execute(self, statement: Any, params: dict[str, Any] | None = None) -> Result:
        sql = str(statement)
        self.log.append((self.role, sql))
        self.params.append(dict(params or {}))
        if sql.startswith("SET LOCAL ROLE dinsii_system"):
            self.role = "dinsii_system"
        elif sql.startswith("SET LOCAL ROLE NONE"):
            self.role = "dinsii_api"
        return self.answers.get(statement, Result())

    def statements(self) -> list[str]:
        return [sql for _, sql in self.log]


class FakeDatabase:
    def __init__(
        self, session: FakeSession, roles: tuple[str, ...], *, profile_exists: bool = True
    ) -> None:
        self.session = session
        self.roles = roles
        self.profile_exists = profile_exists

    @asynccontextmanager
    async def request(self, user_id: UUID) -> AsyncIterator[RequestContext]:
        yield RequestContext(
            session=self.session,  # type: ignore[arg-type]
            user_id=user_id,
            profile_exists=self.profile_exists,
            roles=tuple(RoleGrant(role, ORG) for role in self.roles),
        )

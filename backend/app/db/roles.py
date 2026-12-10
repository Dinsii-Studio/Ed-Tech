"""Entering the narrow dinsii_system role inside a request transaction.

Manual §6.3 step 7 and §8.2: dinsii_api is a member of dinsii_system with
INHERIT FALSE, SET TRUE. Service code switches with ``SET LOCAL ROLE`` for the
specific writes listed in Manual §8.5a, then switches back. ``SET LOCAL`` ends
with the transaction, so a pooled connection can never leak the role.

Role settings are not reloaded by SET ROLE, so the longer statement timeout is
set explicitly as well.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

SYSTEM_STATEMENT_TIMEOUT = "15s"


@asynccontextmanager
async def system_role(session: AsyncSession) -> AsyncIterator[None]:
    if not session.in_transaction():
        raise RuntimeError("system_role() must be used inside an open transaction.")
    await session.execute(text("SET LOCAL ROLE dinsii_system"))
    await session.execute(text(f"SET LOCAL statement_timeout = '{SYSTEM_STATEMENT_TIMEOUT}'"))
    # On an exception the transaction rolls back, which also undoes both SET
    # LOCALs; issuing SQL in an aborted transaction would only mask the error.
    yield
    await session.execute(text("SET LOCAL ROLE NONE"))
    await session.execute(text("SET LOCAL statement_timeout TO DEFAULT"))

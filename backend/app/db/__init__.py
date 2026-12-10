"""User-scoped Supabase PostgREST integration."""

from app.db.errors import DataAccessError, DataAccessNotConfiguredError
from app.db.postgrest import PostgrestRepository
from app.db.protocols import DataRepository

__all__ = [
    "DataAccessError",
    "DataAccessNotConfiguredError",
    "DataRepository",
    "PostgrestRepository",
]

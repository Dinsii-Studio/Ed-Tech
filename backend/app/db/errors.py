class DataAccessError(Exception):
    """The user-scoped data service could not complete a request."""


class DataAccessNotConfiguredError(DataAccessError):
    """The server is missing the settings required for data access."""

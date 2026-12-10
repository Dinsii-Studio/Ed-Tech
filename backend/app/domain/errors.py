"""Domain errors. Services raise these; the API layer maps them to HTTP.

Codes follow the Blueprint §13 / Manual §12 error vocabulary.
"""


class DomainError(Exception):
    code = "domain_error"
    status_code = 400

    def __init__(self, message: str, *, details: list[dict[str, str]] | None = None) -> None:
        super().__init__(message)
        self.message = message
        # Optional machine-readable items (for example failed completeness checks).
        # Never put personal data or database text here: it is returned to the client.
        self.details = details


class ProfileRequiredError(DomainError):
    code = "profile_required"
    status_code = 403


class ForbiddenError(DomainError):
    code = "forbidden"
    status_code = 403


class ConsentRequiredError(DomainError):
    code = "consent_required"
    status_code = 403


class NotFoundError(DomainError):
    code = "not_found"
    status_code = 404


class ConflictError(DomainError):
    code = "conflict"
    status_code = 409


class InvalidTransitionError(DomainError):
    """The content item is not in a state the requested transition starts from."""

    code = "invalid_transition"
    status_code = 409


class ApproverIsAuthorError(DomainError):
    """Four-eyes rule: whoever submitted an item cannot approve it."""

    code = "approver_is_author"
    status_code = 403


class CompletenessError(DomainError):
    """The item fails the checks required before review or publication."""

    code = "completeness_failed"
    status_code = 422

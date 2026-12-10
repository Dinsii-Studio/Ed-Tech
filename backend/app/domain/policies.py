"""Pure authorization rules (Manual §6.2: policies never touch the database).

These run in FastAPI before any data access, in addition to RLS (Blueprint
§14.1 layers 3 and 5). Only the roles in use at L1 are covered: parent,
student, content_editor, content_publisher, super_admin (Manual Day 8).
"""

from collections.abc import Iterable

CONTENT_STAFF_ROLES = frozenset({"content_editor", "content_publisher", "super_admin"})

# Blueprint §14.4 "Global curriculum and content": parent and student view
# published content; content staff view everything (through the CMS).
CURRICULUM_READER_ROLES = frozenset({"parent", "student"}) | CONTENT_STAFF_ROLES


def can_list_own_children(roles: Iterable[str]) -> bool:
    """Blueprint §14.4 "Students": parent views own children."""
    return "parent" in set(roles)


def can_read_curriculum(roles: Iterable[str]) -> bool:
    return bool(CURRICULUM_READER_ROLES & set(roles))


# Blueprint §14.4 "Global curriculum and content" and the API contract's
# transition rule: content staff draft and submit; only a publisher (or super
# admin) approves, rejects, publishes, archives or restores. RLS enforces the
# 'published' half of this independently (migration 004 STAFF_WRITE_CHECK).
CONTENT_PUBLISHER_ROLES = frozenset({"content_publisher", "super_admin"})


def can_manage_content(roles: Iterable[str]) -> bool:
    """Read every status in the CMS and submit drafts for review."""
    return bool(CONTENT_STAFF_ROLES & set(roles))


def can_publish_content(roles: Iterable[str]) -> bool:
    return bool(CONTENT_PUBLISHER_ROLES & set(roles))


# Roles that make a profile "staff" for the CMS staff list (user_roles CHECK in 001,
# minus parent and student).
STAFF_ROLES = frozenset(
    {"super_admin", "org_admin", "mentor", "content_editor", "content_publisher"}
)

# Roles scripts/provision_staff.py may grant. mentor opens the CMS Admin / Mentor
# workspace (sample data until mentor reads exist; it grants no data access: no RLS
# policy reads it yet). org_admin has no CMS or API use yet, so it is refused.
PROVISIONABLE_STAFF_ROLES = frozenset(
    {"super_admin", "content_publisher", "content_editor", "mentor"}
)


def can_view_people(roles: Iterable[str]) -> bool:
    """Blueprint §14.4 "Students"/"Staff": platform-wide lists are super_admin only."""
    return "super_admin" in set(roles)

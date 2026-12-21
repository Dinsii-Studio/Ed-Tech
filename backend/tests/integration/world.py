"""Synthetic fixture data for the database tests. No real people or children.

Seeded once per session by the superuser (setup only; RLS is validated as
dinsii_api). Emails use the reserved ``.test`` domain.

Families
--------
* Family A: parent_a with two children: student_a (has a login, active) and
  student_a2 (no login yet, pending_consent).
* Family B: parent_b with student_b (login, active) and student_p (login,
  pending_consent). parent_b also has a REVOKED link to student_a, which must
  grant nothing.

Others: content editor, content publisher, super admin, a "stranger" with a
profile and no roles, a suspended parent, and member_b (a parent in
institute organization B, for tenant-scoped content).

Content: subject english (published) and science (draft); board CBSE
(published) and STATE (draft); grade 8 (published) and 9 (draft). Chapters
ch_pub (published), ch_draft (draft), ch_state (published but under the draft
STATE board), ch_orgb (published, owned by organization B). Concepts k_pub and
k_pub2 (published), k_draft (draft), k_orgb (published, organization B).

Lesson content (migration 005): k_pub has a published lesson and k_draft a
complete draft one (title, video, 3 key points, 5 questions of 4 options with
option 2 correct); k_pub2 and k_orgb have none.
"""

from __future__ import annotations

from dataclasses import dataclass, fields
from uuid import UUID, uuid4

import asyncpg


@dataclass(frozen=True)
class World:
    platform_org: UUID
    org_b: UUID
    parent_a: UUID
    parent_b: UUID
    child_a_user: UUID
    child_b_user: UUID
    child_p_user: UUID
    editor: UUID
    publisher: UUID
    super_admin: UUID
    stranger: UUID
    suspended: UUID
    member_b: UUID
    student_a: UUID
    student_a2: UUID
    student_b: UUID
    student_p: UUID
    board_cbse: UUID
    board_state: UUID
    grade_8: UUID
    grade_9: UUID
    language_en: UUID
    subject_english: UUID
    subject_science: UUID
    ch_pub: UUID
    ch_draft: UUID
    ch_state: UUID
    ch_orgb: UUID
    k_pub: UUID
    k_pub2: UUID
    k_draft: UUID
    k_orgb: UUID
    terms_v1: UUID
    terms_v2_draft: UUID
    privacy_v1: UUID
    privacy_v2_future: UUID
    consent_a: UUID
    consent_b: UUID


PEOPLE = (
    "parent_a",
    "parent_b",
    "child_a_user",
    "child_b_user",
    "child_p_user",
    "editor",
    "publisher",
    "super_admin",
    "stranger",
    "suspended",
    "member_b",
)


LESSON_QUESTIONS = 5
LESSON_KEY_POINTS = 3


TEST_VIDEO = uuid4().hex[:11]


async def _seed_lesson(conn: asyncpg.Connection, concept_id: UUID, status: str) -> None:
    """A lesson that passes the publish check: title, video, 3 key points, 5 questions.

    In every question option 2 is the correct one.
    """
    await conn.execute(
        "UPDATE concepts SET title_en = 'Synthetic lesson', summary_en = 'Synthetic summary.' "
        "WHERE id = $1",
        concept_id,
    )
    await conn.execute(
        "INSERT INTO concept_videos (concept_id, provider, external_id, duration_s, status) "
        "VALUES ($1, 'youtube', $3, 300, $2)",
        concept_id,
        status,
        TEST_VIDEO,
    )
    await conn.executemany(
        "INSERT INTO concept_key_points (concept_id, order_no, text_en) VALUES ($1, $2, $3)",
        [(concept_id, n, f"Synthetic key point {n}") for n in range(1, LESSON_KEY_POINTS + 1)],
    )
    for n in range(1, LESSON_QUESTIONS + 1):
        question_id = await conn.fetchval(
            "INSERT INTO questions (concept_id, order_no, prompt_en, explanation_en, status) "
            "VALUES ($1, $2, $3, 'Synthetic explanation.', $4) RETURNING id",
            concept_id,
            n,
            f"Synthetic question {n}?",
            status,
        )
        await conn.executemany(
            "INSERT INTO question_options (question_id, order_no, text_en, is_correct) "
            "VALUES ($1, $2, $3, $4)",
            [(question_id, m, f"Option {m}", m == 2) for m in range(1, 5)],
        )


async def seed_world(admin_url: str, *, second_lesson: bool = False) -> World:
    ids = {f.name: uuid4() for f in fields(World)}
    conn = await asyncpg.connect(admin_url)
    try:
        async with conn.transaction():
            ids["platform_org"] = await conn.fetchval(
                "SELECT id FROM organizations WHERE type = 'platform'"
            )
            await conn.execute(
                "INSERT INTO organizations (id, name, slug, type) "
                "VALUES ($1, 'Synthetic Institute B', 'synthetic-b', 'institute')",
                ids["org_b"],
            )
            for person in PEOPLE:
                await conn.execute("INSERT INTO auth.users (id) VALUES ($1)", ids[person])
                await conn.execute(
                    "INSERT INTO identity_anchor.auth_users (id) VALUES ($1)", ids[person]
                )
                await conn.execute(
                    "INSERT INTO profiles (id, full_name, email, status) VALUES ($1, $2, $3, $4)",
                    ids[person],
                    f"Synthetic {person}",
                    f"{person}@example.test",
                    "suspended" if person == "suspended" else "active",
                )

            roles = [
                ("parent_a", "parent", "platform_org"),
                ("parent_b", "parent", "platform_org"),
                ("child_a_user", "student", "platform_org"),
                ("child_b_user", "student", "platform_org"),
                ("child_p_user", "student", "platform_org"),
                ("editor", "content_editor", "platform_org"),
                ("publisher", "content_publisher", "platform_org"),
                ("super_admin", "super_admin", "platform_org"),
                ("suspended", "parent", "platform_org"),
                ("member_b", "parent", "org_b"),
            ]
            for person, role, org in roles:
                await conn.execute(
                    "INSERT INTO user_roles (user_id, role, organization_id) VALUES ($1, $2, $3)",
                    ids[person],
                    role,
                    ids[org],
                )

            await conn.executemany(
                "INSERT INTO boards (id, code, name_en, status) VALUES ($1, $2, $3, $4)",
                [
                    (ids["board_cbse"], "CBSE", "CBSE", "published"),
                    (ids["board_state"], "STATE", "State board", "draft"),
                ],
            )
            await conn.executemany(
                "INSERT INTO grades (id, number, label, status) VALUES ($1, $2, $3, $4)",
                [
                    (ids["grade_8"], 8, "Class 8", "published"),
                    (ids["grade_9"], 9, "Class 9", "draft"),
                ],
            )
            await conn.execute(
                "INSERT INTO languages (id, code, name, script, available, status) "
                "VALUES ($1, 'en', 'English', 'Latn', true, 'published')",
                ids["language_en"],
            )

            students = [
                ("student_a", "child_a_user", "syn_child_a", "Kid A", "active"),
                ("student_a2", None, "syn_child_a2", "Kid A2", "pending_consent"),
                ("student_b", "child_b_user", "syn_child_b", "Kid B", "active"),
                ("student_p", "child_p_user", "syn_child_p", "Kid P", "pending_consent"),
            ]
            for key, user, username, display, status in students:
                await conn.execute(
                    "INSERT INTO students (id, organization_id, user_id, username, display_name, "
                    "grade_id, board_id, language_id, status) "
                    "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
                    ids[key],
                    ids["platform_org"],
                    ids[user] if user else None,
                    username,
                    display,
                    ids["grade_8"],
                    ids["board_cbse"],
                    ids["language_en"],
                    "pending_consent" if status == "active" else status,
                )

            links = [
                ("parent_a", "student_a", "mother", True, "active"),
                ("parent_a", "student_a2", "mother", True, "active"),
                ("parent_b", "student_b", "father", True, "active"),
                ("parent_b", "student_p", "father", True, "active"),
                ("parent_b", "student_a", "guardian", False, "revoked"),
            ]
            for parent, student, relation, primary, status in links:
                await conn.execute(
                    "INSERT INTO parent_student_links "
                    "(parent_user_id, student_id, relation, is_primary, status) "
                    "VALUES ($1, $2, $3, $4, $5)",
                    ids[parent],
                    ids[student],
                    relation,
                    primary,
                    status,
                )

            documents = [
                ("terms_v1", "terms", 1, "published", "now() - interval '30 days'"),
                ("terms_v2_draft", "terms", 2, "draft", "now() - interval '1 day'"),
                ("privacy_v1", "privacy", 1, "published", "now() - interval '30 days'"),
                ("privacy_v2_future", "privacy", 2, "published", "now() + interval '30 days'"),
            ]
            for key, kind, version, status, effective in documents:
                await conn.execute(
                    "INSERT INTO consent_documents "
                    "(id, kind, version, language, body_ref, effective_from, status) "
                    f"VALUES ($1, $2, $3, 'en', $4, {effective}, $5)",
                    ids[key],
                    kind,
                    version,
                    f"synthetic/{kind}-v{version}.md",
                    status,
                )

            for key, student, parent in (
                ("consent_a", "student_a", "parent_a"),
                ("consent_b", "student_b", "parent_b"),
            ):
                await conn.execute(
                    "INSERT INTO consents (id, student_id, consent_document_id, given_by, "
                    "verification_method, evidence_ref) "
                    "VALUES ($1, $2, $3, $4, 'staff_verified', 'synthetic-test')",
                    ids[key],
                    ids[student],
                    ids["terms_v1"],
                    ids[parent],
                )
                await conn.execute("UPDATE students SET status='active' WHERE id=$1", ids[student])

            await conn.execute(
                "INSERT INTO audit_log (actor_id, actor_role, action, entity_type, entity_id) "
                "VALUES ($1, 'super_admin', 'fixture.seed', 'world', 'synthetic')",
                ids["super_admin"],
            )
            await conn.executemany(
                "INSERT INTO activity_log (student_id, event_type, occurred_at) "
                "VALUES ($1, 'fixture.event', TIMESTAMPTZ '2026-12-15 10:00:00+00')",
                [(ids["student_a"],), (ids["student_b"],)],
            )

            await conn.executemany(
                "INSERT INTO subjects (id, code, name_en, status) VALUES ($1, $2, $3, $4)",
                [
                    (ids["subject_english"], "english", "English", "published"),
                    (ids["subject_science"], "science", "Science", "draft"),
                ],
            )
            chapters = [
                ("ch_pub", None, "board_cbse", 1, "published"),
                ("ch_draft", None, "board_cbse", 2, "draft"),
                ("ch_state", None, "board_state", 1, "published"),
                ("ch_orgb", "org_b", "board_cbse", 3, "published"),
            ]
            for key, org, board, order_no, status in chapters:
                await conn.execute(
                    "INSERT INTO chapters (id, organization_id, board_id, grade_id, subject_id, "
                    "order_no, status) VALUES ($1, $2, $3, $4, $5, $6, $7)",
                    ids[key],
                    ids[org] if org else None,
                    ids[board],
                    ids["grade_8"],
                    ids["subject_english"],
                    order_no,
                    status,
                )
            concepts = [
                ("k_pub", None, "syn-concept-pub", "published"),
                ("k_pub2", None, "syn-concept-pub2", "published"),
                ("k_draft", None, "syn-concept-draft", "draft"),
                ("k_orgb", "org_b", "syn-concept-orgb", "published"),
            ]
            for key, org, code, status in concepts:
                await conn.execute(
                    "INSERT INTO concepts (id, organization_id, code, difficulty, est_minutes, "
                    "status) VALUES ($1, $2, $3, 2, 10, $4)",
                    ids[key],
                    ids[org] if org else None,
                    code,
                    status,
                )
            await conn.executemany(
                "INSERT INTO chapter_concepts (chapter_id, concept_id, order_no) "
                "VALUES ($1, $2, $3)",
                [
                    (ids["ch_pub"], ids["k_pub"], 1),
                    (ids["ch_pub"], ids["k_draft"], 2),
                    (ids["ch_pub"], ids["k_pub2"], 3),
                    (ids["ch_draft"], ids["k_pub"], 1),
                ],
            )
            await conn.executemany(
                "INSERT INTO concept_prerequisites (concept_id, requires_concept_id, status) "
                "VALUES ($1, $2, 'published')",
                [
                    (ids["k_pub2"], ids["k_pub"]),
                    (ids["k_draft"], ids["k_pub"]),
                ],
            )

            # Lesson content (migration 005). k_pub: published, for learner reads.
            # k_draft: complete but draft, so the workflow tests can publish it.
            if second_lesson:
                await _seed_lesson(conn, ids["k_pub2"], "published")
            await _seed_lesson(conn, ids["k_pub"], "published")
            await _seed_lesson(conn, ids["k_draft"], "draft")

            item_id = await conn.fetchval(
                "INSERT INTO config_items (key, scope, value_type, description) "
                "VALUES ('consent.approved_methods', 'global', 'ApprovedMethods', "
                "'synthetic test item') RETURNING id"
            )
            await conn.execute(
                "INSERT INTO config_versions (config_item_id, version_no, value, status, "
                "change_reason, is_emergency, created_by) VALUES "
                "($1, 1, '[\"staff_verified\"]', 'active', 'initial seed', true, $2), "
                "($1, 2, '[\"staff_verified\", \"mobile_otp\"]', 'draft', 'proposal', false, $2)",
                item_id,
                ids["super_admin"],
            )
    finally:
        await conn.close()
    return World(**ids)


@dataclass(frozen=True)
class LearningWorld:
    """Additions for the 007 learning tests, seeded into their own database.

    Kept out of seed_world() so the counts other tests rely on do not change.

    * student_c: login child_c_user, active, in organization B (sees k_orgb).
    * student_s: login child_s_user, suspended, in the platform organization.
    * k_orgb gets a published lesson (5 questions, option 2 correct).
    * k_pub gets one extra draft question (order 6) with 4 options.
    """

    child_c_user: UUID
    child_s_user: UUID
    student_c: UUID
    student_s: UUID
    q_draft: UUID


async def seed_learning_world(admin_url: str, world: World) -> LearningWorld:
    ids = {f.name: uuid4() for f in fields(LearningWorld)}
    conn = await asyncpg.connect(admin_url)
    try:
        async with conn.transaction():
            for person, org, student, username, status in (
                ("child_c_user", world.org_b, "student_c", "syn_child_c", "active"),
                ("child_s_user", world.platform_org, "student_s", "syn_child_s", "suspended"),
            ):
                await conn.execute("INSERT INTO auth.users (id) VALUES ($1)", ids[person])
                await conn.execute(
                    "INSERT INTO identity_anchor.auth_users (id) VALUES ($1)", ids[person]
                )
                await conn.execute(
                    "INSERT INTO profiles (id, full_name, email) VALUES ($1, $2, $3)",
                    ids[person],
                    f"Synthetic {person}",
                    f"{person}@example.test",
                )
                await conn.execute(
                    "INSERT INTO user_roles (user_id, role, organization_id) "
                    "VALUES ($1, 'student', $2)",
                    ids[person],
                    org,
                )
                await conn.execute(
                    "INSERT INTO students (id, organization_id, user_id, username, display_name, "
                    "grade_id, board_id, language_id, status) "
                    "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
                    ids[student],
                    org,
                    ids[person],
                    username,
                    f"Kid {student[-1].upper()}",
                    world.grade_8,
                    world.board_cbse,
                    world.language_en,
                    "pending_consent" if status == "active" else status,
                )
            await conn.execute(
                """INSERT INTO consents(student_id,consent_document_id,given_by,verification_method)
               VALUES ($1,$2,$3,'staff_verified')""",
                ids["student_c"],
                world.terms_v1,
                world.parent_b,
            )
            await conn.execute("UPDATE students SET status='active' WHERE id=$1", ids["student_c"])
            await _seed_lesson(conn, world.k_orgb, "published")
            await conn.execute(
                "INSERT INTO questions (id, concept_id, order_no, prompt_en, status) "
                "VALUES ($1, $2, 6, 'Synthetic draft question?', 'draft')",
                ids["q_draft"],
                world.k_pub,
            )
            await conn.executemany(
                "INSERT INTO question_options (question_id, order_no, text_en, is_correct) "
                "VALUES ($1, $2, $3, $4)",
                [(ids["q_draft"], m, f"Option {m}", m == 2) for m in range(1, 5)],
            )
    finally:
        await conn.close()
    return LearningWorld(**ids)

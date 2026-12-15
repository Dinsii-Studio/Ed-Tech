# Quiz attempt integrity (migration 007)

How the database keeps a quiz attempt honest and final. This applies to the
local and CI databases today; 007 has not run on staging or production.

## The invariant

A committed attempt never changes. It cannot receive more answers, lose
answers, have an answer changed, or have its score changed, whoever the caller
is and whatever flags it sets. Every committed attempt has exactly one graded
answer per published question of its concept, and `correct_count` equals its
correct answers.

The application (B07) is not trusted to keep this. The database enforces it.

## The mechanisms

| Threat | Stopped by | When |
| --- | --- | --- |
| A wrong `is_correct` sent by the caller | `app.grade_answer()`, `BEFORE INSERT` on `quiz_attempt_answers`: sets `is_correct` from the answer key | at the insert |
| An answer for another student, a draft or invisible question, or an option of another question | `app.grade_answer()` refusals (`answer_not_own_student`, `answer_question_not_published`, `answer_option_mismatch`), and `grading_not_enabled` without the grading flag | at the insert |
| A second answer to the same question in an attempt | primary key `(attempt_id, question_id)` | at the insert (a concurrent duplicate waits, then fails) |
| A partial or inflated submission, or a `correct_count` that does not match | `quiz_attempts_check_totals`: `app.check_attempt_totals()` for the attempt row | at commit |
| An answer whose attempt does not exist, or belongs to another student or concept | the composite foreign key `quiz_attempt_answers_attempt_fkey`, `DEFERRABLE INITIALLY DEFERRED` | at commit |
| **An answer added to an attempt that was committed earlier** (commit `6157f4a`) | `quiz_attempt_answers_check_totals`: the same function, fired for every answer row | at commit |
| Any `UPDATE`, `DELETE` or `TRUNCATE` | no such privilege for `dinsii_api` or `dinsii_system`; `app.forbid_change()` triggers for everyone else (the owner, a superuser) | at the statement |

## Deferred constraint behaviour

Both totals triggers and the composite foreign key are `DEFERRABLE INITIALLY
DEFERRED`. Inside a transaction they only queue an event; the events run when
the transaction commits (or at `SET CONSTRAINTS ALL IMMEDIATE`, which the tests
use). This lets the submit flow insert the answers first, so the database can
grade them, and the attempt row with its totals second.

They run as the role that is current at `COMMIT`. In the submit flow that is
`dinsii_api`, after `SET LOCAL ROLE NONE`. The function reads only what that
role's RLS allows. If the attempt or its answers are not visible, the check
fails; it never passes because it could not see something.

## Execution order at commit

1. For each inserted answer row, its deferred `AFTER INSERT` triggers fire in
   name order (byte order): the foreign key's `RI_ConstraintTrigger_c_…`
   first, then `quiz_attempt_answers_check_totals`. A test asserts this order
   from the catalog.
2. For the attempt row, `quiz_attempts_check_totals` fires.

Events fire in the order they were queued: the answers' events first (they are
inserted first), then the attempt's. Any failure aborts the whole transaction,
so nothing from it is kept.

`app.check_attempt_totals()` reads `quiz_attempts`, `quiz_attempt_answers` and
`questions` with ordinary statements. In READ COMMITTED, each statement sees
every transaction committed before it started.

## Concurrent transactions

| Case | Outcome | Why |
| --- | --- | --- |
| A later transaction adds an answer to an attempt committed earlier | commit fails, `attempt_totals_mismatch` | the per-answer check counts the committed answers plus the new one, which exceeds `question_count` |
| A transaction adds an answer to an attempt that another transaction has inserted but not committed | commit fails, foreign key violation | the foreign key check does not see uncommitted rows and does not wait for them; it is checked before the totals |
| The same as above, but the attempt commits first | commit fails, `attempt_totals_mismatch` | the attempt's answers were committed with it and are now counted |
| A concurrent answer to a question the attempt also answers | waits, then a unique violation once the attempt commits | the primary key index waits for the other transaction |
| The attempt's own transaction while another transaction holds an uncommitted extra answer | the attempt commits; the extra answer then fails as in the rows above | uncommitted rows of the other transaction are not counted |

One timing case is accepted, not prevented: a question may be **published**
for the concept between the moment an attempt's own totals check reads the
published count and the moment that attempt commits. The attempt then commits
complete for the content it was checked against. This does not break the
invariant: the committed attempt still cannot change, and any answer added to
it afterwards fails the per-answer check.

## Tests

| Property | Test |
| --- | --- |
| Grading from the key, each refusal code | T08, T09 in `tests/integration/test_learning_grading.py` |
| Partial, inflated and mismatched submissions fail at a real `COMMIT` | T10 |
| A late answer to a committed attempt is refused (failed before `6157f4a`) | `test_an_answer_cannot_be_added_to_a_committed_attempt` |
| Concurrent attach to an uncommitted attempt; concurrent duplicate; trigger order | `test_concurrent_transactions_cannot_add_answers_to_an_attempt` |
| Answers and score cannot be changed, even with the flag or as the superuser; an attempt row cannot be replaced | `test_a_submitted_answer_cannot_be_changed_even_with_the_flag`, `test_a_submitted_score_cannot_be_changed_or_replaced`, T07 in `test_learning_rls.py` |
| The transaction-local grading flag does not survive commit or rollback; a session-level or forged value opens nothing (A1) | `test_the_grading_flag_does_not_outlive_its_transaction`, `test_learning_grading_flag.py` |
| The guards exist, are enabled and deferred | `quiz_attempt_guards_missing` in `docs/db-checks.sql`, with planted-fault tests in `tests/integration/test_catalog_checks.py` |

## The grading flag is bound to the transaction (A1)

The answer key opens to grading only while `app.grading` equals the current
top-level transaction ID: the grading policy and `app.grade_answer()` compare
it with `pg_current_xact_id_if_assigned()::text`. The submit flow sets it with
`SELECT set_config('app.grading', pg_current_xact_id()::text, true)` after the
role switch. A value that outlives its transaction (a session-level `SET` or
`set_config(..., false)`, left on a pooled connection) names a transaction that
has ended, and no later transaction can have the same 64-bit ID, so it opens
nothing. A transaction with no ID, a read-only one included, compares with
NULL and sees no key. `quiz_attempt_guards_missing` reports a policy or trigger
that does not compare with the transaction ID.

## Known limit

Code running inside the submit transaction itself can still set the flag, as
before; the T15 static guard (one accepted statement, in one function, after
the role switch) and code review cover that.

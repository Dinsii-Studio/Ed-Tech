-- Development-only sample data. Never run this against production.
--
-- This script is intentionally not a migration and is never executed by the
-- application at startup. It refuses to run unless the current SQL session
-- explicitly opts in with:
--
--   set dinsii.seed = 'development-only';
--
-- Run it only after migrations 001-003 have been applied.
--
-- Create synthetic Auth users in the disposable development Supabase project
-- first:
--   owner@example.test
--   teacher@example.test
--
-- The seed looks up their real Auth UUIDs and uses those IDs for all foreign
-- keys and RLS tests. Do not reuse production identities or real user IDs.

do $seed$
declare
    owner_id uuid;
    teacher_id uuid;
    seed_organization_id constant uuid := '11111111-1111-4111-8111-111111111111';
    seed_batch_id constant uuid := '22222222-2222-4222-8222-222222222222';
    student_one_id constant uuid := '33333333-3333-4333-8333-333333333331';
    student_two_id constant uuid := '33333333-3333-4333-8333-333333333332';
    session_one_id constant uuid := '44444444-4444-4444-8444-444444444441';
    session_two_id constant uuid := '44444444-4444-4444-8444-444444444442';
    session_three_id constant uuid := '44444444-4444-4444-8444-444444444443';
begin
    if current_setting('dinsii.seed', true) is distinct from 'development-only' then
        raise exception
            'Refusing to run development seed. Run SET dinsii.seed = ''development-only'' in this SQL session first.';
    end if;

    select auth_user.id
    into owner_id
    from auth.users as auth_user
    where lower(auth_user.email) = lower('owner@example.test');

    select auth_user.id
    into teacher_id
    from auth.users as auth_user
    where lower(auth_user.email) = lower('teacher@example.test');

    if owner_id is null or teacher_id is null then
        raise exception
            'Create auth users owner@example.test and teacher@example.test before seeding.';
    end if;

    insert into public.profiles (id, full_name)
    values
        (owner_id, 'Development Owner'),
        (teacher_id, 'Development Teacher')
    on conflict (id) do nothing;

    insert into public.organizations (id, name, slug)
    values (seed_organization_id, 'Dinsii Development Academy', 'dinsii-development')
    on conflict (id) do nothing;

    -- Never change an existing membership role. Running the seed repeatedly
    -- must not elevate an existing teacher or member to owner.
    insert into public.organization_memberships (organization_id, user_id, role)
    values
        (seed_organization_id, owner_id, 'owner'),
        (seed_organization_id, teacher_id, 'teacher')
    on conflict (organization_id, user_id) do nothing;

    insert into public.batches (id, organization_id, code, name)
    values (
        seed_batch_id,
        seed_organization_id,
        'FSC-A',
        'Full Stack Cohort A'
    )
    on conflict (id) do nothing;

    insert into public.students (
        id,
        organization_id,
        batch_id,
        admission_number,
        full_name
    )
    values
        (
            student_one_id,
            seed_organization_id,
            seed_batch_id,
            'DEV-001',
            'Development Student One'
        ),
        (
            student_two_id,
            seed_organization_id,
            seed_batch_id,
            'DEV-002',
            'Development Student Two'
        )
    on conflict (id) do nothing;

    insert into public.attendance_sessions (
        id,
        organization_id,
        batch_id,
        session_date,
        topic,
        created_by
    )
    values
        (
            session_one_id,
            seed_organization_id,
            seed_batch_id,
            date '2026-01-05',
            'Orientation',
            owner_id
        ),
        (
            session_two_id,
            seed_organization_id,
            seed_batch_id,
            date '2026-01-06',
            'Python fundamentals',
            teacher_id
        ),
        (
            session_three_id,
            seed_organization_id,
            seed_batch_id,
            date '2026-01-07',
            'FastAPI fundamentals',
            teacher_id
        )
    on conflict (id) do nothing;

    insert into public.attendance_records (
        id,
        organization_id,
        batch_id,
        session_id,
        student_id,
        status,
        recorded_by
    )
    values
        (
            '55555555-5555-4555-8555-555555555551',
            seed_organization_id,
            seed_batch_id,
            session_one_id,
            student_one_id,
            'present',
            teacher_id
        ),
        (
            '55555555-5555-4555-8555-555555555552',
            seed_organization_id,
            seed_batch_id,
            session_one_id,
            student_two_id,
            'present',
            teacher_id
        ),
        (
            '55555555-5555-4555-8555-555555555553',
            seed_organization_id,
            seed_batch_id,
            session_two_id,
            student_one_id,
            'present',
            teacher_id
        ),
        (
            '55555555-5555-4555-8555-555555555554',
            seed_organization_id,
            seed_batch_id,
            session_two_id,
            student_two_id,
            'absent',
            teacher_id
        ),
        (
            '55555555-5555-4555-8555-555555555555',
            seed_organization_id,
            seed_batch_id,
            session_three_id,
            student_one_id,
            'late',
            teacher_id
        ),
        (
            '55555555-5555-4555-8555-555555555556',
            seed_organization_id,
            seed_batch_id,
            session_three_id,
            student_two_id,
            'excused',
            teacher_id
        )
    on conflict (id) do nothing;
end;
$seed$;

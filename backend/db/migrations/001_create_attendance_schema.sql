begin;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

create table public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    full_name text not null check (char_length(btrim(full_name)) between 1 and 120),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table public.organizations (
    id uuid primary key default gen_random_uuid(),
    name text not null check (char_length(btrim(name)) between 2 and 120),
    slug text not null unique
        check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table public.organization_memberships (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null
        references public.organizations(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    role text not null check (
        role in ('owner', 'admin', 'teacher', 'staff', 'student', 'parent')
    ),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint organization_memberships_organization_user_key
        unique (organization_id, user_id)
);

create table public.batches (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null
        references public.organizations(id) on delete restrict,
    code text not null check (char_length(btrim(code)) between 1 and 40),
    name text not null check (char_length(btrim(name)) between 2 and 120),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint batches_organization_code_key unique (organization_id, code),
    constraint batches_id_organization_key unique (id, organization_id)
);

create table public.students (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null
        references public.organizations(id) on delete restrict,
    batch_id uuid not null,
    admission_number text not null
        check (char_length(btrim(admission_number)) between 1 and 40),
    full_name text not null check (char_length(btrim(full_name)) between 1 and 120),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint students_organization_admission_key
        unique (organization_id, admission_number),
    constraint students_id_organization_key unique (id, organization_id),
    constraint students_id_batch_organization_key
        unique (id, batch_id, organization_id),
    constraint students_batch_organization_fkey
        foreign key (batch_id, organization_id)
        references public.batches(id, organization_id)
        on delete restrict
);

create table public.attendance_sessions (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null
        references public.organizations(id) on delete restrict,
    batch_id uuid not null,
    session_date date not null,
    topic text check (topic is null or char_length(btrim(topic)) between 1 and 200),
    created_by uuid not null references auth.users(id) on delete restrict,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint attendance_sessions_id_organization_key
        unique (id, organization_id),
    constraint attendance_sessions_id_batch_organization_key
        unique (id, batch_id, organization_id),
    constraint attendance_sessions_batch_organization_fkey
        foreign key (batch_id, organization_id)
        references public.batches(id, organization_id)
        on delete restrict
);

create table public.attendance_records (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null
        references public.organizations(id) on delete restrict,
    batch_id uuid not null,
    session_id uuid not null,
    student_id uuid not null,
    status text not null check (
        status in ('present', 'absent', 'late', 'excused')
    ),
    recorded_by uuid not null references auth.users(id) on delete restrict,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint attendance_records_session_student_key
        unique (session_id, student_id),
    constraint attendance_records_session_batch_organization_fkey
        foreign key (session_id, batch_id, organization_id)
        references public.attendance_sessions(id, batch_id, organization_id)
        on delete cascade,
    constraint attendance_records_student_batch_organization_fkey
        foreign key (student_id, batch_id, organization_id)
        references public.students(id, batch_id, organization_id)
        on delete restrict
);

create index organization_memberships_user_id_idx
    on public.organization_memberships (user_id);

create index batches_organization_id_idx
    on public.batches (organization_id);

create index students_organization_id_idx
    on public.students (organization_id);

create index students_batch_id_idx
    on public.students (batch_id);

create index attendance_sessions_organization_id_idx
    on public.attendance_sessions (organization_id);

create index attendance_sessions_batch_date_idx
    on public.attendance_sessions (batch_id, session_date);

create index attendance_records_organization_id_idx
    on public.attendance_records (organization_id);

create index attendance_records_batch_id_idx
    on public.attendance_records (batch_id);

create index attendance_records_session_id_idx
    on public.attendance_records (session_id);

create index attendance_records_student_id_idx
    on public.attendance_records (student_id);

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create trigger organizations_set_updated_at
before update on public.organizations
for each row execute function public.set_updated_at();

create trigger organization_memberships_set_updated_at
before update on public.organization_memberships
for each row execute function public.set_updated_at();

create trigger batches_set_updated_at
before update on public.batches
for each row execute function public.set_updated_at();

create trigger students_set_updated_at
before update on public.students
for each row execute function public.set_updated_at();

create trigger attendance_sessions_set_updated_at
before update on public.attendance_sessions
for each row execute function public.set_updated_at();

create trigger attendance_records_set_updated_at
before update on public.attendance_records
for each row execute function public.set_updated_at();

create or replace function public.enforce_attendance_record_batch()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
    session_batch_id uuid;
    student_batch_id uuid;
begin
    select session.batch_id
    into session_batch_id
    from public.attendance_sessions as session
    where session.id = new.session_id
      and session.organization_id = new.organization_id;

    select student.batch_id
    into student_batch_id
    from public.students as student
    where student.id = new.student_id
      and student.organization_id = new.organization_id;

    if session_batch_id is null or student_batch_id is null then
        raise exception 'Attendance session and student must belong to the organization.'
            using errcode = '23503';
    end if;

    if new.batch_id <> session_batch_id
       or new.batch_id <> student_batch_id then
        raise exception 'Attendance record batch must match the session and student batch.'
            using errcode = '23514';
    end if;

    return new;
end;
$$;

create or replace function public.stamp_attendance_audit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
    if tg_op = 'INSERT' then
        new.created_at := now();

        if tg_table_name = 'attendance_sessions' then
            if auth.uid() is not null then
                new.created_by := auth.uid();
            end if;
            if new.created_by is null then
                raise exception 'Attendance session creator is required.'
                    using errcode = '23502';
            end if;
        elsif tg_table_name = 'attendance_records' then
            if auth.uid() is not null then
                new.recorded_by := auth.uid();
            end if;
            if new.recorded_by is null then
                raise exception 'Attendance record creator is required.'
                    using errcode = '23502';
            end if;
        end if;
    else
        new.created_at := old.created_at;

        if tg_table_name = 'attendance_sessions' then
            new.created_by := old.created_by;
        elsif tg_table_name = 'attendance_records' then
            new.recorded_by := old.recorded_by;
        end if;
    end if;

    return new;
end;
$$;

create trigger attendance_records_enforce_batch
before insert or update on public.attendance_records
for each row execute function public.enforce_attendance_record_batch();

create trigger attendance_sessions_stamp_audit
before insert or update on public.attendance_sessions
for each row execute function public.stamp_attendance_audit();

create trigger attendance_records_stamp_audit
before insert or update on public.attendance_records
for each row execute function public.stamp_attendance_audit();

-- Fail closed before this migration commits. Migration 002 only adds the
-- read-only grants and SELECT policies; it must never be the first line of
-- defense for tables created here.
do $$
declare
    table_name text;
begin
    foreach table_name in array array[
        'profiles',
        'organizations',
        'organization_memberships',
        'batches',
        'students',
        'attendance_sessions',
        'attendance_records'
    ] loop
        execute format(
            'alter table public.%I enable row level security',
            table_name
        );
        execute format(
            'revoke all on table public.%I from public, anon, authenticated, service_role',
            table_name
        );
    end loop;
end;
$$;

-- Supabase's bootstrap default privileges can grant ALL on new public tables
-- to service_role. This application never uses service_role for table access,
-- so remove that default for future tables created by the migration role.
-- Existing application tables were explicitly revoked above.
alter default privileges in schema public
    revoke all on tables from service_role;

-- Definer functions resolve their objects with a hardened search_path. Keep
-- untrusted roles from creating objects in the schema those functions use.
revoke create on schema public from public, anon, authenticated;

commit;

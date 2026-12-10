begin;

-- Phase 3.10 privilege hardening.
--
-- This migration must be applied by the same migration owner that owns the
-- application tables created by migrations 001-003. ALTER DEFAULT PRIVILEGES
-- without FOR ROLE applies to the role executing this file, so the guard below
-- prevents accidentally hardening a different role's future-object defaults.
--
-- The application reads data through PostgREST as `authenticated`. The anon key
-- is public, and service_role is not an application data-access role.

do $$
declare
    migration_role name;
begin
    select tableowner
    into migration_role
    from pg_catalog.pg_tables
    where schemaname = 'public'
      and tablename = 'attendance_records';

    if migration_role is null then
        raise exception
            'Apply migrations 001-003 before migration 004.';
    end if;

    if migration_role <> current_user then
        raise exception
            'Migration 004 must run as the migration owner role %, not %.',
            migration_role,
            current_user;
    end if;
end;
$$;

-- Supabase bootstrap default privileges commonly grant ALL on new public
-- objects to anon, authenticated, and service_role. PostgreSQL also grants
-- EXECUTE on new functions to PUBLIC by default. Remove all of those defaults
-- for objects created by the migration owner. Future objects must receive
-- explicit, reviewed grants in the migration that creates them.
alter default privileges in schema public
    revoke all on tables from public, anon, authenticated, service_role;
alter default privileges in schema public
    revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges in schema public
    revoke all on functions from public, anon, authenticated, service_role;

-- A per-schema REVOKE cannot remove a global default privilege. PostgreSQL
-- grants EXECUTE on new functions to PUBLIC globally, and Supabase may also
-- have global default grants. Apply the same revokes globally for objects
-- created by the migration owner. Future objects in any schema must receive
-- explicit, reviewed grants; this is intentional defense in depth.
alter default privileges
    revoke all on tables from public, anon, authenticated, service_role;
alter default privileges
    revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges
    revoke all on functions from public, anon, authenticated, service_role;

-- Trigger functions are executed by PostgreSQL's trigger mechanism. Application
-- roles do not need direct EXECUTE, and trigger return types are not callable as
-- ordinary RPCs. Revoke direct execution from every non-owner role.
revoke all on function public.set_updated_at()
    from public, anon, authenticated, service_role;
revoke all on function public.enforce_attendance_record_batch()
    from public, anon, authenticated, service_role;
revoke all on function public.stamp_attendance_audit()
    from public, anon, authenticated, service_role;

-- Preserve only the minimum existing grants required by RLS and the summary
-- RPC. Reassert them explicitly so drift cannot leave broader grants behind.
revoke all on function public.is_org_member(uuid)
    from public, anon, authenticated, service_role;
grant execute on function public.is_org_member(uuid) to authenticated;

revoke all on function public.has_org_role(uuid, text[])
    from public, anon, authenticated, service_role;
grant execute on function public.has_org_role(uuid, text[]) to authenticated;

revoke all on function public.get_attendance_summary(uuid, uuid, date, date)
    from public, anon, authenticated, service_role;
grant execute on function public.get_attendance_summary(uuid, uuid, date, date)
    to authenticated;

-- The migration owner needs CREATE on schema public for future migrations.
-- No application role needs it. Reassert the earlier revokes and add
-- service_role to the denied set.
revoke create on schema public
    from public, anon, authenticated, service_role;

do $$
begin
    if not pg_catalog.has_schema_privilege(current_user, 'public', 'CREATE') then
        raise exception
            'Migration owner role % must retain CREATE on schema public.',
            current_user;
    end if;
end;
$$;

commit;

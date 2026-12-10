begin;

-- Supabase's bootstrap default privileges can grant ALL on new public
-- functions to service_role. The application does not use service_role for
-- data access, so remove that default for functions created by this migration
-- role. Existing functions are explicitly revoked below.
alter default privileges in schema public
    revoke all on functions from service_role;

create or replace function public.is_org_member(target_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
    select exists (
        select 1
        from public.organization_memberships as membership
        where membership.organization_id = target_organization_id
          and membership.user_id = auth.uid()
    );
$$;

create or replace function public.has_org_role(
    target_organization_id uuid,
    allowed_roles text[]
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
    select exists (
        select 1
        from public.organization_memberships as membership
        where membership.organization_id = target_organization_id
          and membership.user_id = auth.uid()
          and membership.role = any (allowed_roles)
    );
$$;

revoke all on function public.is_org_member(uuid)
    from public, anon, authenticated, service_role;
revoke all on function public.has_org_role(uuid, text[])
    from public, anon, authenticated, service_role;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.has_org_role(uuid, text[]) to authenticated;

-- The helper functions use a hardened search path and fully qualify
-- public/auth objects. Revoke schema CREATE as defense in depth so an
-- untrusted role cannot plant objects that a future unqualified reference
-- might resolve.
revoke create on schema public from public, anon, authenticated;

alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_memberships enable row level security;
alter table public.batches enable row level security;
alter table public.students enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_records enable row level security;

revoke all on table public.profiles from public, anon, authenticated, service_role;
revoke all on table public.organizations
    from public, anon, authenticated, service_role;
revoke all on table public.organization_memberships
    from public, anon, authenticated, service_role;
revoke all on table public.batches
    from public, anon, authenticated, service_role;
revoke all on table public.students
    from public, anon, authenticated, service_role;
revoke all on table public.attendance_sessions
    from public, anon, authenticated, service_role;
revoke all on table public.attendance_records
    from public, anon, authenticated, service_role;

-- Phase 3 is read-only for authenticated clients. Do not add INSERT, UPDATE,
-- or DELETE grants here until the corresponding write API and validation are
-- reviewed.
grant select on table public.profiles to authenticated;
grant select on table public.organizations to authenticated;
grant select on table public.organization_memberships to authenticated;
grant select on table public.batches to authenticated;
grant select on table public.students to authenticated;
grant select on table public.attendance_sessions to authenticated;
grant select on table public.attendance_records to authenticated;

create policy profiles_select_self
on public.profiles
for select
to authenticated
using (id = auth.uid());

create policy organizations_select_member
on public.organizations
for select
to authenticated
using (public.is_org_member(id));

create policy organization_memberships_select_self_or_manager
on public.organization_memberships
for select
to authenticated
using (
    user_id = auth.uid()
    or public.has_org_role(organization_id, array['owner', 'admin']::text[])
);

create policy batches_select_read_roles
on public.batches
for select
to authenticated
using (
    public.has_org_role(
        organization_id,
        array['owner', 'admin', 'teacher', 'staff']::text[]
    )
);

create policy students_select_read_roles
on public.students
for select
to authenticated
using (
    public.has_org_role(
        organization_id,
        array['owner', 'admin', 'teacher', 'staff']::text[]
    )
);

create policy attendance_sessions_select_read_roles
on public.attendance_sessions
for select
to authenticated
using (
    public.has_org_role(
        organization_id,
        array['owner', 'admin', 'teacher', 'staff']::text[]
    )
);

create policy attendance_records_select_read_roles
on public.attendance_records
for select
to authenticated
using (
    public.has_org_role(
        organization_id,
        array['owner', 'admin', 'teacher', 'staff']::text[]
    )
);

commit;

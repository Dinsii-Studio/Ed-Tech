begin;

create or replace function public.get_attendance_summary(
    p_organization_id uuid,
    p_batch_id uuid,
    p_date_from date default null,
    p_date_to date default null
)
returns table (
    total_sessions bigint,
    total_attendance_records bigint,
    present_count bigint,
    absent_count bigint,
    late_count bigint,
    excused_count bigint
)
language plpgsql
stable
security invoker
set search_path = pg_catalog, pg_temp
as $$
begin
    if p_date_from is not null
       and p_date_to is not null
       and p_date_from > p_date_to then
        raise exception 'date_from must be on or before date_to'
            using errcode = '22023';
    end if;

    if not public.has_org_role(
        p_organization_id,
        array['owner', 'admin', 'teacher', 'staff']::text[]
    ) then
        raise exception 'insufficient organization role'
            using errcode = '42501';
    end if;

    -- Students with no attendance record are UNMARKED. They are not counted
    -- as absent and do not enter the attendance percentage denominator. A
    -- reliable unmarked count requires historical enrollment data that this
    -- schema does not yet track; see README "Unmarked attendance".
    return query
    with scoped_sessions as (
        select session.id, session.batch_id
        from public.attendance_sessions as session
        where session.organization_id = p_organization_id
          and session.batch_id = p_batch_id
          and (p_date_from is null or session.session_date >= p_date_from)
          and (p_date_to is null or session.session_date <= p_date_to)
    )
    select
        (select count(*) from scoped_sessions) as total_sessions,
        count(record.id) as total_attendance_records,
        count(*) filter (where record.status = 'present') as present_count,
        count(*) filter (where record.status = 'absent') as absent_count,
        count(*) filter (where record.status = 'late') as late_count,
        count(*) filter (where record.status = 'excused') as excused_count
    from scoped_sessions as session
    left join public.attendance_records as record
        on record.session_id = session.id
       and record.batch_id = session.batch_id
       and record.organization_id = p_organization_id;
end;
$$;

revoke all on function public.get_attendance_summary(uuid, uuid, date, date)
    from public, anon, authenticated, service_role;
grant execute on function public.get_attendance_summary(uuid, uuid, date, date)
    to authenticated;

commit;

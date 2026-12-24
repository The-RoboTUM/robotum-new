-- Requests, round 3: joining / leaving projects, changing membership, project
-- leads decide, overview with history (/admin/requests).
--
-- Run AFTER 0019_membership_cancellation (and 0008, 0015). Safe to re-run.
-- (Re-running 0018 or 0019 later would bring back older rules: run this file
-- again afterwards.)
--
-- Who decides:
--   project_join / project_update / project_leave
--       the lead of that project (projects.project_lead_id), Board, full admins
--   everything else (personal data, membership, cancellation)
--       Board, full admins
--   Nobody decides their own request.
-- Exception: projects and departments that are used in access_grants give
-- admin rights to whoever is put on them. Joining those (or switching to such
-- a department) is decided by Board / full admins only, otherwise a project
-- lead could hand out admin rights.
--
-- Board and full admins always see every request, including the ones project
-- leads get. Leads only see requests for the projects they lead.
--
-- Approving writes member_projects / member_memberships, which triggers the
-- usual Google / Slack / Notion access changes (member-access Edge Function).

-- ── 1. Table ───────────────────────────────────────────────────────────
alter table public.profile_change_requests
  add column if not exists project_id uuid
    references public.projects (id) on delete cascade,
  add column if not exists role text,
  add column if not exists department_slug text
    references public.departments (slug) on update cascade on delete set null;

alter table public.profile_change_requests
  drop constraint if exists profile_change_requests_field_check;
alter table public.profile_change_requests
  add constraint profile_change_requests_field_check
  check (field in ('full_name', 'personal_email', 'matriculation_number',
                   'assignments', 'cancellation', 'membership',
                   'project_join', 'project_update', 'project_leave'));

alter table public.profile_change_requests
  drop constraint if exists profile_change_requests_project;
alter table public.profile_change_requests
  add constraint profile_change_requests_project
  check ((field in ('project_join', 'project_update', 'project_leave'))
         = (project_id is not null));

-- One open request per field, and one per project.
drop index if exists public.profile_change_requests_one_pending;
create unique index profile_change_requests_one_pending
  on public.profile_change_requests (member_id, field)
  where status = 'pending' and project_id is null;
create unique index if not exists profile_change_requests_one_pending_project
  on public.profile_change_requests (member_id, project_id)
  where status = 'pending' and project_id is not null;

-- ── 2. Who decides ─────────────────────────────────────────────────────
create or replace function public.i_lead_project(p_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.projects p
    join public.members_personal m on m.id = p.project_lead_id
    where p.id = p_project
      and m.id = public.current_member_id()
      and m.status in ('active', 'inactive')
  );
$$;

-- Would being on this project / in this department give admin rights?
create or replace function public.assignment_gives_access(p_project uuid, p_department text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.access_grants g
    where g.project_id = p_project or g.department_slug = p_department
  );
$$;

create or replace function public.request_needs_board(r public.profile_change_requests)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select r.project_id is null
      or (r.field <> 'project_leave'
          and public.assignment_gives_access(r.project_id, r.department_slug));
$$;

create or replace function public.can_decide_request(r public.profile_change_requests)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select r.member_id is distinct from public.current_member_id()
     and (public.can_decide_profile_requests()
          or (not public.request_needs_board(r) and public.i_lead_project(r.project_id)));
$$;

-- ── 3. Reading ─────────────────────────────────────────────────────────
-- One request for the website, with the names the viewer may not be able to
-- read from the tables themselves.
create or replace function public.request_as_json(r public.profile_change_requests)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select to_jsonb(r) || jsonb_build_object(
    'member_name', (select m.full_name from public.members_personal m where m.id = r.member_id),
    'decided_by_name', (select m.full_name from public.members_personal m where m.id = r.decided_by),
    'project_name', p.name,
    -- The lead who can decide this; null = only the Board.
    'lead_name', case when not public.request_needs_board(r)
                       and l.id <> r.member_id
                       and l.status in ('active', 'inactive')
                      then l.full_name end,
    'can_decide', public.can_decide_request(r)
  )
  from (select 1) one
  left join public.projects p on p.id = r.project_id
  left join public.members_personal l on l.id = p.project_lead_id;
$$;

create or replace function public.my_requests()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(public.request_as_json(r) order by r.created_at desc), '[]'::jsonb)
  from public.profile_change_requests r
  where r.member_id = public.current_member_id();
$$;

-- Requests for deciders: all open ones plus the last 200 decided ones.
-- Null for people who neither are Board / admin nor lead a project.
create or replace function public.requests_inbox()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_all boolean := public.can_decide_profile_requests();
begin
  if not v_all and not exists (
       select 1 from public.projects p where public.i_lead_project(p.id)) then
    return null;
  end if;

  return jsonb_build_object(
    'sees_all', v_all,
    'open', (
      select coalesce(jsonb_agg(public.request_as_json(r) order by r.created_at), '[]'::jsonb)
      from public.profile_change_requests r
      where r.status = 'pending'
        and (v_all or (r.project_id is not null and public.i_lead_project(r.project_id)))
    ),
    'decided', (
      select coalesce(jsonb_agg(public.request_as_json(d) order by d.decided_at desc), '[]'::jsonb)
      from (
        select r.* from public.profile_change_requests r
        where r.status in ('approved', 'declined')
          and (v_all or (r.project_id is not null and public.i_lead_project(r.project_id)))
        order by r.decided_at desc
        limit 200
      ) d
    )
  );
end;
$$;

-- What the request forms offer: active projects the caller isn't on, and all
-- departments.
create or replace function public.project_request_options()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'projects', (
      select coalesce(jsonb_agg(
               jsonb_build_object('id', p.id, 'name', p.name) order by p.name), '[]'::jsonb)
      from public.projects p
      where coalesce(p.status::text, 'active') = 'active'
        and p.name is not null
        and not exists (
          select 1 from public.member_projects mp
          where mp.project_id = p.id and mp.member_id = public.current_member_id())
    ),
    'departments', (
      select coalesce(jsonb_agg(
               jsonb_build_object('slug', d.slug, 'name', d.name) order by d.name), '[]'::jsonb)
      from public.departments d
    )
  )
  where public.current_member_id() is not null;
$$;

-- ── 4. Sending ─────────────────────────────────────────────────────────
create or replace function public.request_project_change(
  p_kind       text,
  p_project    uuid,
  p_role       text default null,
  p_department text default null,
  p_note       text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me      uuid := public.require_my_member_id();
  v_role    text := nullif(trim(p_role), '');
  v_note    text := nullif(trim(p_note), '');
  v_dept    text;
  v_on_it   boolean;
  v_current text;
  v_project public.projects;
begin
  if p_kind is null or p_kind not in ('project_join', 'project_update', 'project_leave') then
    raise exception 'Unknown request type.';
  end if;
  if not exists (select 1 from public.members_personal m
                 where m.id = v_me and m.status in ('active', 'inactive')) then
    raise exception 'Your account is not active.';
  end if;
  select * into v_project from public.projects p where p.id = p_project;
  if not found then
    raise exception 'This project no longer exists.';
  end if;

  select concat_ws(' · ', nullif(trim(mp.role), ''), coalesce(d.name, mp.department_slug))
  into v_current
  from public.member_projects mp
  left join public.departments d on d.slug = mp.department_slug
  where mp.member_id = v_me and mp.project_id = p_project;
  v_on_it := found;

  if p_kind = 'project_join' then
    if v_on_it then
      raise exception 'You are already on this project.';
    end if;
    if coalesce(v_project.status::text, 'active') <> 'active' then
      raise exception 'This project is not active.';
    end if;
    if v_note is null then
      raise exception 'Please say why you want to join.';
    end if;
  elsif not v_on_it then
    raise exception 'You are not on this project.';
  end if;

  if p_kind = 'project_leave' then
    if v_project.project_lead_id = v_me then
      raise exception 'You lead this project. Ask the Board to hand it over first.';
    end if;
    v_role := null;
  else
    select d.name into v_dept from public.departments d where d.slug = p_department;
    if v_role is null or v_dept is null then
      raise exception 'Please enter a role and choose a department.';
    end if;
    if length(v_role) > 100 then
      raise exception 'The role is too long.';
    end if;
    if p_kind = 'project_update' and exists (
         select 1 from public.member_projects mp
         where mp.member_id = v_me and mp.project_id = p_project
           and mp.role = v_role and mp.department_slug = p_department) then
      raise exception 'This is already your current role.';
    end if;
  end if;

  insert into public.profile_change_requests
    (member_id, field, project_id, role, department_slug, old_value, new_value, note)
  values (
    v_me, p_kind, p_project, v_role,
    case when p_kind <> 'project_leave' then p_department end,
    nullif(v_current, ''),
    case when p_kind = 'project_leave' then 'Leave project'
         else v_role || ' · ' || v_dept end,
    v_note
  );
exception when unique_violation then
  raise exception 'You already have an open request for this project. Withdraw it first.';
end;
$$;

-- p_old = membership to replace, null = in addition to the current ones.
create or replace function public.request_membership_change(
  p_old  text,
  p_new  text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  uuid := public.require_my_member_id();
  v_old text := nullif(p_old, '');
begin
  if not exists (select 1 from public.members_personal m
                 where m.id = v_me and m.status in ('active', 'inactive')) then
    raise exception 'Your account is not active.';
  end if;
  if p_new is null
     or not p_new = any (enum_range(null::public.membership_type)::text[]) then
    raise exception 'Please choose a membership.';
  end if;
  -- Board membership gives the right to decide requests and sign certificates.
  if p_new = 'Board' then
    raise exception 'Board memberships cannot be requested here.';
  end if;
  if exists (select 1 from public.member_memberships mm
             where mm.member_id = v_me and mm.membership_type::text = p_new) then
    raise exception 'You already have this membership.';
  end if;
  if v_old is not null and not exists (
       select 1 from public.member_memberships mm
       where mm.member_id = v_me and mm.membership_type::text = v_old) then
    raise exception 'You do not have the membership you want to replace.';
  end if;

  insert into public.profile_change_requests (member_id, field, old_value, new_value, note)
  values (v_me, 'membership', v_old, p_new, nullif(trim(p_note), ''));
exception when unique_violation then
  raise exception 'You already have an open membership request. Withdraw it first.';
end;
$$;

-- ── 5. Decide (replaces the version from 0019) ─────────────────────────
create or replace function public.decide_profile_change(
  p_id      uuid,
  p_approve boolean,
  p_reason  text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.current_member_id();
  r    public.profile_change_requests;
begin
  select * into r from public.profile_change_requests
  where id = p_id and status = 'pending'
  for update;
  if not found then
    raise exception 'This request is no longer pending.';
  end if;
  if r.member_id = v_me then
    raise exception 'Someone else has to decide your own request.';
  end if;
  if not public.can_decide_request(r) then
    raise exception 'You cannot decide this request.';
  end if;
  if p_approve is null then
    raise exception 'Approve or decline?';
  end if;
  if not p_approve and coalesce(trim(p_reason), '') = '' then
    raise exception 'Please give a reason.';
  end if;

  if p_approve then
    -- New access only for people who are still in the club.
    if r.field in ('project_join', 'project_update', 'membership') and not exists (
         select 1 from public.members_personal m
         where m.id = r.member_id and m.status in ('active', 'inactive')) then
      raise exception 'This member is no longer active. Decline the request instead.';
    end if;

    if r.field = 'full_name' then
      update public.members_personal set full_name = r.new_value where id = r.member_id;
    elsif r.field = 'personal_email' then
      update public.members_personal set personal_email = r.new_value where id = r.member_id;
    elsif r.field = 'matriculation_number' then
      update public.members_personal set matriculation_number = r.new_value where id = r.member_id;
    elsif r.field = 'cancellation' then
      -- Only from active: never pull someone back from suspended/deleted.
      update public.members_personal set status = 'inactive'
      where id = r.member_id and status = 'active';

    elsif r.field = 'membership' then
      if r.old_value is not null then
        delete from public.member_memberships
        where member_id = r.member_id and membership_type::text = r.old_value;
        if not found then
          raise exception 'Their membership has changed since. Decline the request instead.';
        end if;
      end if;
      if not exists (select 1 from public.member_memberships mm
                     where mm.member_id = r.member_id and mm.membership_type::text = r.new_value) then
        insert into public.member_memberships (member_id, membership_type)
        values (r.member_id, r.new_value::public.membership_type);
      end if;

    elsif r.field in ('project_join', 'project_update') then
      if r.department_slug is null then
        raise exception 'The chosen department no longer exists. Decline the request instead.';
      end if;
      update public.member_projects
      set role = r.role, department_slug = r.department_slug
      where member_id = r.member_id and project_id = r.project_id;
      if not found then
        if r.field = 'project_update' then
          raise exception 'They are no longer on this project. Decline the request instead.';
        end if;
        insert into public.member_projects (member_id, project_id, role, department_slug)
        values (r.member_id, r.project_id, r.role, r.department_slug);
      end if;

    elsif r.field = 'project_leave' then
      if exists (select 1 from public.projects p
                 where p.id = r.project_id and p.project_lead_id = r.member_id) then
        raise exception 'They lead this project. Hand it over to someone else first.';
      end if;
      delete from public.member_projects
      where member_id = r.member_id and project_id = r.project_id;
    end if;
  end if;

  update public.profile_change_requests
  set status = case when p_approve then 'approved' else 'declined' end,
      decided_at = now(),
      decided_by = v_me,
      decline_reason = case when p_approve then null else trim(p_reason) end
  where id = p_id;
end;
$$;

-- ── 6. Permissions ─────────────────────────────────────────────────────
-- Helpers: only called by the functions here.
revoke all on function public.i_lead_project(uuid) from public, anon, authenticated;
revoke all on function public.assignment_gives_access(uuid, text) from public, anon, authenticated;
revoke all on function public.request_needs_board(public.profile_change_requests) from public, anon, authenticated;
revoke all on function public.can_decide_request(public.profile_change_requests) from public, anon, authenticated;
revoke all on function public.request_as_json(public.profile_change_requests) from public, anon, authenticated;

revoke all on function public.my_requests() from public, anon;
revoke all on function public.requests_inbox() from public, anon;
revoke all on function public.project_request_options() from public, anon;
revoke all on function public.request_project_change(text, uuid, text, text, text) from public, anon;
revoke all on function public.request_membership_change(text, text, text) from public, anon;
revoke all on function public.decide_profile_change(uuid, boolean, text) from public, anon;
grant execute on function public.my_requests() to authenticated;
grant execute on function public.requests_inbox() to authenticated;
grant execute on function public.project_request_options() to authenticated;
grant execute on function public.request_project_change(text, uuid, text, text, text) to authenticated;
grant execute on function public.request_membership_change(text, text, text) to authenticated;
grant execute on function public.decide_profile_change(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';

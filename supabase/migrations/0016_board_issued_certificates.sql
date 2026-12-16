-- Certificates, round 2. Run AFTER 0015_membership_certificates (needs
-- certificate_requests, is_board_member, certificate_project_names,
-- is_project_lead_of, is_notifiable_board_member). Safe to re-run.
-- Page: /admin/membership-certification.
--
-- 1. Role / title on the certificate (role_title): "contributing as
--    Treasurer since …". Prefilled from the member's membership title (Board
--    first). A certificate needs projects, a role, or both - board members
--    usually have a role and no project.
-- 2. Board members issue certificates themselves: fill in the details for
--    any member and sign right away, without a request (issue_certificate).
--    The browser picks a new uuid, builds the signed PDF, uploads it to
--    certificates/<uuid>/… (existing Board upload policy), then calls
--    issue_certificate(), which inserts the row already signed - nothing is
--    left pending; if the call fails the browser deletes the upload again.
--    Issued rows have requested_by = signed_by = the Board member and no
--    notify_board_member. The certificate-notifications Edge Function emails
--    the member on such an INSERT (redeploy it with this change).
-- 3. Board members request their own certificate like everyone else (Issue
--    tab → "For myself"); nobody may sign or decline a certificate about
--    themselves (section 6).
--
-- The old frontend keeps working after this runs: create_certificate_request
-- only gains an optional parameter.

-- ── 1. Role / title column ─────────────────────────────────────────────
alter table public.certificate_requests
  add column if not exists role_title text;

-- Projects may now be empty when there is a role.
alter table public.certificate_requests
  drop constraint if exists certificate_requests_projects_check;
alter table public.certificate_requests
  drop constraint if exists certificate_requests_content_check;
alter table public.certificate_requests
  add constraint certificate_requests_content_check
  check (cardinality(projects) > 0 or coalesce(trim(role_title), '') <> '');

-- The title to prefill: the Board membership's title, else any membership
-- title (member_memberships.title, migration 0003).
create or replace function public.certificate_member_title(p_member uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select mm.title
  from public.member_memberships mm
  where mm.member_id = p_member
    and coalesce(trim(mm.title), '') <> ''
  order by (mm.membership_type = 'Board') desc, mm.membership_type
  limit 1;
$$;

-- ── 2. Page context, now with each person's title ──────────────────────
create or replace function public.certificate_context()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select m.id, m.full_name, m.robotum_email
    from public.members_personal m
    where m.id = public.current_member_id()
  )
  select jsonb_build_object(
    'member', (
      select jsonb_build_object(
        'id', me.id,
        'full_name', me.full_name,
        'email', me.robotum_email,
        'title', public.certificate_member_title(me.id),
        'projects', to_jsonb(public.certificate_project_names(me.id))
      )
      from me
    ),
    'is_board', public.is_board_member(),
    -- Who can be notified: active Board members with a roboTUM email.
    'board_members', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'full_name', b.full_name)
                       order by b.full_name)
      from (
        select distinct m.id, m.full_name
        from public.members_personal m
        join public.member_memberships mm on mm.member_id = m.id
        where mm.membership_type = 'Board'
          and m.status = 'active'
          and m.robotum_email is not null
      ) b
    ), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(
        jsonb_build_object('name', p.name, 'status', p.status::text)
        order by p.name
      )
      from public.projects p
      where p.name is not null
    ), '[]'::jsonb),
    'lead_members', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', x.id,
          'full_name', x.full_name,
          'title', public.certificate_member_title(x.id),
          'projects', to_jsonb(public.certificate_project_names(x.id))
        )
        order by x.full_name
      )
      from (
        select distinct m.id, m.full_name
        from public.projects p
        join public.member_projects mp on mp.project_id = p.id
        join public.members_personal m on m.id = mp.member_id
        where p.project_lead_id = public.current_member_id()
          and m.id <> public.current_member_id()
          and m.status <> 'deleted'
      ) x
    ), '[]'::jsonb)
  );
$$;

-- ── 3. Request (0015) + optional role ──────────────────────────────────
drop function if exists public.create_certificate_request(uuid, text, text[], date, numeric, uuid, text);

create or replace function public.create_certificate_request(
  p_member_id      uuid,
  p_full_name      text,
  p_projects       text[],
  p_start_month    date,
  p_hours_per_week numeric,
  p_notify_board_member uuid,
  p_request_reason text default null,
  p_role_title     text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me      uuid := public.current_member_id();
  v_me_name text;
  v_board_name text;
  v_allowed text[];
  v_role    text := nullif(trim(coalesce(p_role_title, '')), '');
  v_id      uuid;
begin
  if v_me is null then
    raise exception 'Your login email does not match a roboTUM member.';
  end if;
  if not public.can_access('certificates', 'read') then
    raise exception 'You do not have access to membership certificates.';
  end if;
  if p_member_id <> v_me and not public.is_project_lead_of(p_member_id) then
    raise exception 'You can only request certificates for yourself or members of your projects.';
  end if;
  if coalesce(trim(p_full_name), '') = '' then
    raise exception 'Please enter a name.';
  end if;
  if coalesce(cardinality(p_projects), 0) = 0 and v_role is null then
    raise exception 'Please choose at least one project or enter a role.';
  end if;
  if length(coalesce(v_role, '')) > 120 then
    raise exception 'Please keep the role under 120 characters.';
  end if;
  select coalesce(array_agg(p.name), '{}') into v_allowed
  from public.projects p
  where p.name is not null;
  if not (coalesce(p_projects, '{}') <@ v_allowed) then
    raise exception 'Some of the chosen projects do not exist.';
  end if;
  if p_notify_board_member is null
     or not public.is_notifiable_board_member(p_notify_board_member) then
    raise exception 'Please choose a board member to notify.';
  end if;
  if p_notify_board_member = v_me and p_member_id = v_me then
    raise exception 'Please choose another board member - you cannot sign your own certificate.';
  end if;
  if length(coalesce(p_request_reason, '')) > 1000 then
    raise exception 'Please keep the reason under 1000 characters.';
  end if;
  if p_start_month is null or p_start_month > current_date then
    raise exception 'The start date cannot be in the future.';
  end if;

  select full_name into v_me_name from public.members_personal where id = v_me;
  select full_name into v_board_name
  from public.members_personal where id = p_notify_board_member;

  insert into public.certificate_requests
    (member_id, requested_by, requested_by_name, full_name, projects, role_title,
     start_month, hours_per_week, request_reason,
     notify_board_member, notify_board_member_name)
  values
    (p_member_id, v_me, coalesce(v_me_name, ''), trim(p_full_name),
     coalesce(p_projects, '{}'), v_role,
     date_trunc('month', p_start_month)::date, p_hours_per_week,
     nullif(trim(coalesce(p_request_reason, '')), ''),
     p_notify_board_member, v_board_name)
  returning id into v_id;

  return v_id;
end;
$$;

-- ── 4. Members a Board member can issue a certificate for ──────────────
-- Everyone but deleted members and the signer themselves (no self-signing).
create or replace function public.certificate_issue_members()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_board_member() then
    raise exception 'Only board members can issue certificates.';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'full_name', m.full_name,
        'status', m.status::text,
        'title', public.certificate_member_title(m.id),
        'projects', to_jsonb(public.certificate_project_names(m.id))
      )
      order by m.full_name
    )
    from public.members_personal m
    where m.status::text <> 'deleted'
      and m.id <> public.current_member_id()
      and coalesce(trim(m.full_name), '') <> ''
  ), '[]'::jsonb);
end;
$$;

-- ── 5. Issue = create + sign in one step ───────────────────────────────
-- Earlier draft of this file (without p_role_title).
drop function if exists public.issue_certificate(uuid, uuid, text, text[], date, numeric, text, date);

create or replace function public.issue_certificate(
  p_id             uuid,
  p_member_id      uuid,
  p_full_name      text,
  p_projects       text[],
  p_start_month    date,
  p_hours_per_week numeric,
  p_pdf_path       text,
  p_signed_on      date,
  p_role_title     text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me      uuid := public.current_member_id();
  v_me_name text;
  v_allowed text[];
  v_role    text := nullif(trim(coalesce(p_role_title, '')), '');
begin
  if v_me is null or not public.is_board_member() then
    raise exception 'Only board members can issue certificates.';
  end if;
  if p_id is null then
    raise exception 'Missing certificate id.';
  end if;
  if p_member_id is null or p_member_id = v_me then
    raise exception 'You cannot issue a certificate for yourself - ask another board member.';
  end if;
  if not exists (
    select 1 from public.members_personal m
    where m.id = p_member_id and m.status::text <> 'deleted'
  ) then
    raise exception 'This member does not exist.';
  end if;
  if coalesce(trim(p_full_name), '') = '' then
    raise exception 'Please enter a name.';
  end if;
  if coalesce(cardinality(p_projects), 0) = 0 and v_role is null then
    raise exception 'Please choose at least one project or enter a role.';
  end if;
  if length(coalesce(v_role, '')) > 120 then
    raise exception 'Please keep the role under 120 characters.';
  end if;
  select coalesce(array_agg(p.name), '{}') into v_allowed
  from public.projects p
  where p.name is not null;
  if not (coalesce(p_projects, '{}') <@ v_allowed) then
    raise exception 'Some of the chosen projects do not exist.';
  end if;
  if p_start_month is null or p_start_month > current_date then
    raise exception 'The start date cannot be in the future.';
  end if;
  if p_hours_per_week is null or p_hours_per_week <= 0 or p_hours_per_week > 60 then
    raise exception 'Please enter the hours per week.';
  end if;
  if p_pdf_path is null or p_pdf_path not like p_id::text || '/%' then
    raise exception 'Invalid certificate file.';
  end if;
  if p_signed_on is null or abs(p_signed_on - current_date) > 1 then
    raise exception 'Invalid signing date.';
  end if;

  select full_name into v_me_name from public.members_personal where id = v_me;

  insert into public.certificate_requests
    (id, member_id, requested_by, requested_by_name, full_name, projects, role_title,
     start_month, hours_per_week, status,
     signed_by, signer_name, signed_on, pdf_path)
  values
    (p_id, p_member_id, v_me, coalesce(v_me_name, ''), trim(p_full_name),
     coalesce(p_projects, '{}'), v_role,
     date_trunc('month', p_start_month)::date, p_hours_per_week, 'signed',
     v_me, v_me_name, p_signed_on, p_pdf_path);

  return p_id;
end;
$$;

-- ── 6. No signing / declining your own certificate ─────────────────────
-- Same as in 0015, plus the member_id <> current member check.
create or replace function public.decline_certificate_request(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_board_member() then
    raise exception 'Only board members can decline certificate requests.';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Please give a reason.';
  end if;
  if exists (
    select 1 from public.certificate_requests
    where id = p_id and member_id = public.current_member_id()
  ) then
    raise exception 'This is your own certificate - withdraw it instead.';
  end if;

  update public.certificate_requests
  set status = 'declined',
      declined_by = public.current_member_id(),
      declined_at = now(),
      decline_reason = trim(p_reason)
  where id = p_id and status = 'pending';

  if not found then
    raise exception 'This request is no longer pending.';
  end if;
end;
$$;

create or replace function public.sign_certificate_request(
  p_id        uuid,
  p_pdf_path  text,
  p_signed_on date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me   uuid := public.current_member_id();
  v_name text;
begin
  if not public.is_board_member() then
    raise exception 'Only board members can sign certificates.';
  end if;
  if p_pdf_path is null or p_pdf_path not like p_id::text || '/%' then
    raise exception 'Invalid certificate file.';
  end if;
  if p_signed_on is null or abs(p_signed_on - current_date) > 1 then
    raise exception 'Invalid signing date.';
  end if;
  if exists (
    select 1 from public.certificate_requests
    where id = p_id and member_id = v_me
  ) then
    raise exception 'You cannot sign your own certificate - another board member has to.';
  end if;

  select full_name into v_name from public.members_personal where id = v_me;

  update public.certificate_requests
  set status = 'signed',
      signed_by = v_me,
      signer_name = v_name,
      signed_on = p_signed_on,
      pdf_path = p_pdf_path
  where id = p_id and status = 'pending';

  if not found then
    raise exception 'This request is no longer pending (it may have been withdrawn).';
  end if;
end;
$$;

revoke all on function public.certificate_member_title(uuid) from public, anon;
revoke all on function public.certificate_context() from public, anon;
revoke all on function public.create_certificate_request(uuid, text, text[], date, numeric, uuid, text, text) from public, anon;
revoke all on function public.certificate_issue_members() from public, anon;
revoke all on function public.issue_certificate(uuid, uuid, text, text[], date, numeric, text, date, text) from public, anon;
grant execute on function public.certificate_member_title(uuid) to authenticated;
grant execute on function public.certificate_context() to authenticated;
grant execute on function public.create_certificate_request(uuid, text, text[], date, numeric, uuid, text, text) to authenticated;
grant execute on function public.certificate_issue_members() to authenticated;
grant execute on function public.issue_certificate(uuid, uuid, text, text[], date, numeric, text, date, text) to authenticated;
-- decline/sign keep their grants from 0015 (create or replace).

notify pgrst, 'reload schema';

-- Membership certificates: members request a "Certificate of Membership and
-- Contribution", a Board member e-signs it, the requester downloads the PDF.
-- Page: /admin/membership-certification (access area 'certificates').
--
-- Run AFTER 0014_certificates_access_area (in a separate run - the enum value
-- must already exist). Also needs 0006 (current_member_id, can_access) and
-- 0008 (access_grants.project_id). Safe to re-run.
--
-- Who does what:
--   * Request: anyone with read on 'certificates' (section 1 grants it to
--     Juniors + Seniors; the default "all areas" grants cover the rest), for
--     themselves, or - as projects.project_lead_id - for a member of a project
--     they lead. Only through create_certificate_request(), which fills in
--     who asked and checks that the projects exist. Any project may be
--     chosen (also paused/completed ones - people switch teams); the member's
--     current projects are only the form's preselection. An optional
--     request_reason is for the Board only and is not printed.
--   * Email: the requester picks one Board member to notify. The Edge
--     Function supabase/functions/certificate-notifications (called by a
--     Database Webhook on this table - setup in its README) emails that
--     Board member on a new request, and the requester (+ the member, if a
--     lead asked for them) once it is signed. It stamps board_notified_at /
--     requester_notified_at so retries don't send twice.
--   * Withdraw: the requester or the person on the certificate, while pending.
--   * Sign / decline: members with a 'Board' membership (is_board_member()).
--     The browser builds the PDF, uploads it to the private bucket
--     'certificates', then calls sign_certificate_request().
--   * Signatures: each Board member keeps one image in the private bucket
--     'signatures' under <member_id>/, readable only by themselves.
-- All status changes go through the RPCs below; there is no direct
-- update/delete on certificate_requests.

-- ── 1. Every member may open the certificates page ─────────────────────
insert into public.access_grants (area, level, membership_type, note)
select 'certificates', 'read', v.mt::public.membership_type, 'certificates: request'
from (values ('Juniors'), ('Seniors')) as v(mt)
where not exists (
  select 1 from public.access_grants g
  where g.area = 'certificates'
    and g.level = 'read'
    and g.membership_type = v.mt::public.membership_type
    and g.department_slug is null
    and g.member_id is null
    and g.project_id is null
);

-- ── 2. Tables ──────────────────────────────────────────────────────────
do $$
begin
  create type public.certificate_status as enum
    ('pending', 'signed', 'declined', 'withdrawn');
exception when duplicate_object then null;
end $$;

create table if not exists public.certificate_requests (
  id                uuid primary key default gen_random_uuid(),
  -- The person the certificate is about.
  member_id         uuid not null references public.members_personal (id) on delete cascade,
  -- Who asked (themselves, or their project lead).
  requested_by      uuid references public.members_personal (id) on delete set null,
  requested_by_name text not null,
  -- What the certificate says (snapshot at request time).
  full_name         text not null check (length(trim(full_name)) > 0),
  projects          text[] not null check (cardinality(projects) > 0),
  start_month       date not null,
  hours_per_week    numeric(4, 1) not null check (hours_per_week > 0 and hours_per_week <= 60),
  -- Why they need it (optional, for the Board only; not on the certificate).
  request_reason    text,
  -- Board member the requester chose to be emailed about it.
  notify_board_member      uuid references public.members_personal (id) on delete set null,
  notify_board_member_name text,
  -- Set by the certificate-notifications Edge Function once each email went out.
  board_notified_at        timestamptz,
  requester_notified_at    timestamptz,
  status            public.certificate_status not null default 'pending',
  created_at        timestamptz not null default now(),
  withdrawn_at      timestamptz,
  -- Set when signed.
  signed_by         uuid references public.members_personal (id) on delete set null,
  signer_name       text,
  signed_on         date,
  pdf_path          text,
  -- Set when declined.
  declined_by       uuid references public.members_personal (id) on delete set null,
  declined_at       timestamptz,
  decline_reason    text
);

-- Added after the first draft of this file: keeps re-runs working.
alter table public.certificate_requests
  add column if not exists request_reason text,
  add column if not exists notify_board_member uuid references public.members_personal (id) on delete set null,
  add column if not exists notify_board_member_name text,
  add column if not exists board_notified_at timestamptz,
  add column if not exists requester_notified_at timestamptz;

create index if not exists certificate_requests_member_idx
  on public.certificate_requests (member_id);
create index if not exists certificate_requests_requested_by_idx
  on public.certificate_requests (requested_by);
create index if not exists certificate_requests_status_idx
  on public.certificate_requests (status);

create table if not exists public.board_signatures (
  member_id  uuid primary key references public.members_personal (id) on delete cascade,
  image_path text not null,
  updated_at timestamptz not null default now()
);

alter table public.certificate_requests enable row level security;
alter table public.board_signatures enable row level security;

-- ── 3. Helpers ─────────────────────────────────────────────────────────
-- Is the signed-in user an active/inactive member with a Board membership?
create or replace function public.is_board_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.members_personal m
    join public.member_memberships mm on mm.member_id = m.id
    where m.id = public.current_member_id()
      and m.status in ('active', 'inactive')
      and mm.membership_type = 'Board'
  );
$$;

-- Is the signed-in user project lead of a project p_member is on?
create or replace function public.is_project_lead_of(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.projects p
    join public.member_projects mp on mp.project_id = p.id
    where p.project_lead_id = public.current_member_id()
      and mp.member_id = p_member
  );
$$;

-- Can p_member be notified as a Board member (active, Board, has an email)?
create or replace function public.is_notifiable_board_member(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.members_personal m
    join public.member_memberships mm on mm.member_id = m.id
    where m.id = p_member
      and m.status = 'active'
      and m.robotum_email is not null
      and mm.membership_type = 'Board'
  );
$$;

-- Names of the projects p_member is currently on (the form's preselection).
create or replace function public.certificate_project_names(p_member uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct p.name order by p.name), '{}')
  from public.member_projects mp
  join public.projects p on p.id = mp.project_id
  where mp.member_id = p_member
    and p.name is not null;
$$;

-- ── 4. Page context: who am I, am I Board, whom can I request for, ─────
--       and every project (any status) to pick from.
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

-- ── 5. Row access ──────────────────────────────────────────────────────
drop policy if exists "certificate requests read" on public.certificate_requests;
create policy "certificate requests read"
  on public.certificate_requests for select
  to authenticated
  using (
    requested_by = public.current_member_id()
    or member_id = public.current_member_id()
    or public.is_board_member()
    or public.is_current_user_admin()
  );

drop policy if exists "board signatures own" on public.board_signatures;
create policy "board signatures own"
  on public.board_signatures for all
  to authenticated
  using (member_id = public.current_member_id() and public.is_board_member())
  with check (member_id = public.current_member_id() and public.is_board_member());

-- ── 6. Status changes ──────────────────────────────────────────────────
-- Earlier drafts of this file (without reason / board member to notify).
drop function if exists public.create_certificate_request(uuid, text, text[], date, numeric);
drop function if exists public.create_certificate_request(uuid, text, text[], date, numeric, text);

create or replace function public.create_certificate_request(
  p_member_id      uuid,
  p_full_name      text,
  p_projects       text[],
  p_start_month    date,
  p_hours_per_week numeric,
  p_notify_board_member uuid,
  p_request_reason text default null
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
  if coalesce(cardinality(p_projects), 0) = 0 then
    raise exception 'Please choose at least one project.';
  end if;
  select coalesce(array_agg(p.name), '{}') into v_allowed
  from public.projects p
  where p.name is not null;
  if not (p_projects <@ v_allowed) then
    raise exception 'Some of the chosen projects do not exist.';
  end if;
  if p_notify_board_member is null
     or not public.is_notifiable_board_member(p_notify_board_member) then
    raise exception 'Please choose a board member to notify.';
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
    (member_id, requested_by, requested_by_name, full_name, projects,
     start_month, hours_per_week, request_reason,
     notify_board_member, notify_board_member_name)
  values
    (p_member_id, v_me, coalesce(v_me_name, ''), trim(p_full_name), p_projects,
     date_trunc('month', p_start_month)::date, p_hours_per_week,
     nullif(trim(coalesce(p_request_reason, '')), ''),
     p_notify_board_member, v_board_name)
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.withdraw_certificate_request(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.current_member_id();
begin
  update public.certificate_requests
  set status = 'withdrawn', withdrawn_at = now()
  where id = p_id
    and status = 'pending'
    and v_me is not null
    and (requested_by = v_me or member_id = v_me);

  if not found then
    raise exception 'This request can no longer be withdrawn.';
  end if;
end;
$$;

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

-- p_signed_on is the date printed on the PDF (the signer's local date);
-- it must be today give or take a day (time zones).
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

revoke all on function public.is_board_member() from public, anon;
revoke all on function public.is_project_lead_of(uuid) from public, anon;
revoke all on function public.is_notifiable_board_member(uuid) from public, anon, authenticated;
revoke all on function public.certificate_project_names(uuid) from public, anon;
revoke all on function public.certificate_context() from public, anon;
revoke all on function public.create_certificate_request(uuid, text, text[], date, numeric, uuid, text) from public, anon;
revoke all on function public.withdraw_certificate_request(uuid) from public, anon;
revoke all on function public.decline_certificate_request(uuid, text) from public, anon;
revoke all on function public.sign_certificate_request(uuid, text, date) from public, anon;
grant execute on function public.is_board_member() to authenticated;
grant execute on function public.is_project_lead_of(uuid) to authenticated;
grant execute on function public.certificate_project_names(uuid) to authenticated;
grant execute on function public.certificate_context() to authenticated;
grant execute on function public.create_certificate_request(uuid, text, text[], date, numeric, uuid, text) to authenticated;
grant execute on function public.withdraw_certificate_request(uuid) to authenticated;
grant execute on function public.decline_certificate_request(uuid, text) to authenticated;
grant execute on function public.sign_certificate_request(uuid, text, date) to authenticated;

-- ── 7. Storage (both private) ──────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('certificates', 'certificates', false, 5242880, array['application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('signatures', 'signatures', false, 2097152, array['image/png', 'image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Certificates: Board uploads; whoever may see the request may read its PDF
-- (the subquery runs under certificate_requests RLS). Board may delete a file
-- no request points to (cleanup after a failed sign).
drop policy if exists "certificates board upload" on storage.objects;
create policy "certificates board upload"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'certificates' and public.is_board_member());

drop policy if exists "certificates read" on storage.objects;
create policy "certificates read"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'certificates'
    and exists (
      select 1 from public.certificate_requests r
      where r.pdf_path = storage.objects.name
    )
  );

drop policy if exists "certificates board cleanup" on storage.objects;
create policy "certificates board cleanup"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'certificates'
    and public.is_board_member()
    and not exists (
      select 1 from public.certificate_requests r
      where r.pdf_path = storage.objects.name
    )
  );

-- Signatures: each Board member only in their own folder <member_id>/.
drop policy if exists "signatures own read" on storage.objects;
create policy "signatures own read"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'signatures'
    and public.is_board_member()
    and (storage.foldername(name))[1] = public.current_member_id()::text
  );

drop policy if exists "signatures own upload" on storage.objects;
create policy "signatures own upload"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'signatures'
    and public.is_board_member()
    and (storage.foldername(name))[1] = public.current_member_id()::text
  );

drop policy if exists "signatures own delete" on storage.objects;
create policy "signatures own delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'signatures'
    and public.is_board_member()
    and (storage.foldername(name))[1] = public.current_member_id()::text
  );

notify pgrst, 'reload schema';

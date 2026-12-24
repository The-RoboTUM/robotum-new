-- "My profile" editing (/admin/profile): what members change themselves, what
-- needs approval, and their CV.
--
-- Run AFTER 0006 (current_member_id, can_access), 0009, 0015 (is_board_member)
-- and 0017. Safe to re-run.
--
-- Directly (update_my_profile / set_my_avatar): phone, university, study
--   program, LinkedIn, photo. Photo + LinkedIn are public on the About page
--   for people shown in the team grid.
-- By request (profile_change_requests): full name, personal email,
--   matriculation number, projects/memberships. Someone else with write access
--   to the members area decides. Approving writes the first three to
--   members_personal; 'assignments' is free text that the approver carries out
--   in /admin/members, approving only marks it as done.
-- Never here: robotum_email (= login) and status (= offboarding automation).
--
-- Members still get no UPDATE policy on members_personal: everything goes
-- through the functions below, which only touch the caller's own row.

-- ── 1. Tables ──────────────────────────────────────────────────────────
create table if not exists public.profile_change_requests (
  id             uuid primary key default gen_random_uuid(),
  member_id      uuid not null references public.members_personal (id) on delete cascade,
  field          text not null
    check (field in ('full_name', 'personal_email', 'matriculation_number', 'assignments')),
  old_value      text,
  new_value      text not null check (length(trim(new_value)) between 1 and 1000),
  note           text check (length(note) <= 1000),
  status         text not null default 'pending'
    check (status in ('pending', 'approved', 'declined', 'withdrawn')),
  created_at     timestamptz not null default now(),
  decided_at     timestamptz,
  decided_by     uuid references public.members_personal (id) on delete set null,
  decline_reason text
);

create unique index if not exists profile_change_requests_one_pending
  on public.profile_change_requests (member_id, field)
  where status = 'pending';

create table if not exists public.member_cvs (
  member_id   uuid primary key references public.members_personal (id) on delete cascade,
  file_path   text not null,
  file_name   text not null,
  updated_at  timestamptz not null default now(),
  -- true = imported for them, not confirmed by the member yet
  needs_check boolean not null default false
);

alter table public.profile_change_requests enable row level security;
alter table public.member_cvs enable row level security;

-- Read-only for the website; writes only through the functions below.
revoke all on public.profile_change_requests from anon, authenticated;
revoke all on public.member_cvs from anon, authenticated;
grant select on public.profile_change_requests to authenticated;
grant select on public.member_cvs to authenticated;

drop policy if exists "profile requests read" on public.profile_change_requests;
create policy "profile requests read"
  on public.profile_change_requests for select to authenticated
  using (
    member_id = (select public.current_member_id())
    or (select public.can_access('members', 'write'))
  );

-- CVs: the member, Board and full admins. Not everyone with members access.
create or replace function public.can_see_all_cvs()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_board_member() or public.is_current_user_admin();
$$;

drop policy if exists "member cvs read" on public.member_cvs;
create policy "member cvs read"
  on public.member_cvs for select to authenticated
  using (
    member_id = (select public.current_member_id())
    or (select public.can_see_all_cvs())
  );

-- ── 2. Own data ────────────────────────────────────────────────────────
-- The caller's member id; fails for logins without a (non-deleted) member.
create or replace function public.require_my_member_id()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid;
begin
  select m.id into v_me
  from public.members_personal m
  where m.id = public.current_member_id() and m.status::text <> 'deleted';
  if v_me is null then
    raise exception 'Your login is not linked to a member record.';
  end if;
  return v_me;
end;
$$;

create or replace function public.update_my_profile(
  p_phone         text,
  p_university    text,
  p_study_program text,
  p_linkedin_url  text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me       uuid := public.require_my_member_id();
  v_linkedin text := nullif(trim(p_linkedin_url), '');
begin
  if length(p_phone) > 50 or length(p_university) > 200
     or length(p_study_program) > 200 or length(v_linkedin) > 300 then
    raise exception 'One of the values is too long.';
  end if;
  -- Shown as a link on the public site, so only real LinkedIn addresses.
  if v_linkedin is not null
     and v_linkedin !~* '^https://([a-z0-9-]+\.)?linkedin\.com/[^[:space:]]+$' then
    raise exception 'Please enter a LinkedIn link like https://www.linkedin.com/in/your-name.';
  end if;

  update public.members_personal
  set phone         = nullif(trim(p_phone), ''),
      university    = nullif(trim(p_university), ''),
      study_program = nullif(trim(p_study_program), ''),
      linkedin_url  = v_linkedin
  where id = v_me;
end;
$$;

-- p_path = file the member just uploaded to avatars/<member_id>/, or null to
-- remove the photo. The public URL is built here (project address from the
-- login token), so nobody can store a link to some other site.
create or replace function public.set_my_avatar(p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me   uuid := public.require_my_member_id();
  v_base text := regexp_replace((select auth.jwt()) ->> 'iss', '/auth/v1/?$', '');
begin
  if p_path is not null then
    if p_path not like v_me::text || '/%' or not exists (
         select 1 from storage.objects o
         where o.bucket_id = 'avatars' and o.name = p_path) then
      raise exception 'The uploaded photo was not found.';
    end if;
    if v_base is null or v_base !~ '^https?://' then
      raise exception 'Could not determine the photo address.';
    end if;
  end if;

  update public.members_personal
  set avatar_url = case when p_path is null then null
                        else v_base || '/storage/v1/object/public/avatars/' || p_path end
  where id = v_me;
end;
$$;

-- ── 3. CV ──────────────────────────────────────────────────────────────
create or replace function public.set_my_cv(p_path text, p_file_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.require_my_member_id();
begin
  if p_path is null or p_path not like v_me::text || '/%' or not exists (
       select 1 from storage.objects o
       where o.bucket_id = 'member-cvs' and o.name = p_path) then
    raise exception 'The uploaded CV was not found.';
  end if;

  insert into public.member_cvs (member_id, file_path, file_name, updated_at, needs_check)
  values (v_me, p_path, left(coalesce(nullif(trim(p_file_name), ''), 'CV.pdf'), 200), now(), false)
  on conflict (member_id) do update
    set file_path = excluded.file_path,
        file_name = excluded.file_name,
        updated_at = excluded.updated_at,
        needs_check = false;
end;
$$;

-- "My imported CV is still up to date."
create or replace function public.confirm_my_cv()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.member_cvs
  set needs_check = false, updated_at = now()
  where member_id = public.require_my_member_id() and needs_check;
$$;

-- Own CV, or anyone's for Board/admins (e.g. when someone has left).
create or replace function public.delete_member_cv(p_member uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_member is distinct from public.current_member_id()
     and not public.can_see_all_cvs() then
    raise exception 'You can only delete your own CV.';
  end if;
  delete from public.member_cvs where member_id = p_member;
end;
$$;

-- ── 4. Change requests ─────────────────────────────────────────────────
create or replace function public.request_profile_change(
  p_field     text,
  p_new_value text,
  p_note      text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  uuid := public.require_my_member_id();
  v_new text := trim(coalesce(p_new_value, ''));
  v_old text;
begin
  if v_new = '' then
    raise exception 'Please enter the new value.';
  end if;
  if p_field = 'personal_email' and v_new !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Please enter a valid email address.';
  end if;
  if p_field = 'matriculation_number' and v_new !~ '^[0-9]{5,12}$' then
    raise exception 'A matriculation number has digits only.';
  end if;
  if p_field in ('full_name', 'personal_email') and length(v_new) > 200 then
    raise exception 'The new value is too long.';
  end if;

  select case p_field
           when 'full_name' then m.full_name
           when 'personal_email' then m.personal_email
           when 'matriculation_number' then m.matriculation_number::text
         end
  into v_old
  from public.members_personal m where m.id = v_me;

  if v_new = v_old then
    raise exception 'This is already your current value.';
  end if;

  insert into public.profile_change_requests (member_id, field, old_value, new_value, note)
  values (v_me, p_field, v_old, v_new, nullif(trim(p_note), ''));
exception when unique_violation then
  raise exception 'You already have an open request for this. Withdraw it first.';
end;
$$;

create or replace function public.withdraw_profile_change(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profile_change_requests
  set status = 'withdrawn', decided_at = now()
  where id = p_id and status = 'pending' and member_id = public.current_member_id();
  if not found then
    raise exception 'This request is no longer pending.';
  end if;
end;
$$;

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
  if not public.can_access('members', 'write') then
    raise exception 'You need write access to Members to decide requests.';
  end if;

  select * into r from public.profile_change_requests
  where id = p_id and status = 'pending'
  for update;
  if not found then
    raise exception 'This request is no longer pending.';
  end if;
  if r.member_id = v_me then
    raise exception 'Someone else has to decide your own request.';
  end if;
  if p_approve is null then
    raise exception 'Approve or decline?';
  end if;
  if not p_approve and coalesce(trim(p_reason), '') = '' then
    raise exception 'Please give a reason.';
  end if;

  if p_approve then
    if r.field = 'full_name' then
      update public.members_personal set full_name = r.new_value where id = r.member_id;
    elsif r.field = 'personal_email' then
      update public.members_personal set personal_email = r.new_value where id = r.member_id;
    elsif r.field = 'matriculation_number' then
      update public.members_personal set matriculation_number = r.new_value where id = r.member_id;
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

revoke all on function public.can_see_all_cvs() from public, anon;
revoke all on function public.require_my_member_id() from public, anon, authenticated;
revoke all on function public.update_my_profile(text, text, text, text) from public, anon;
revoke all on function public.set_my_avatar(text) from public, anon;
revoke all on function public.set_my_cv(text, text) from public, anon;
revoke all on function public.confirm_my_cv() from public, anon;
revoke all on function public.delete_member_cv(uuid) from public, anon;
revoke all on function public.request_profile_change(text, text, text) from public, anon;
revoke all on function public.withdraw_profile_change(uuid) from public, anon;
revoke all on function public.decide_profile_change(uuid, boolean, text) from public, anon;
grant execute on function public.can_see_all_cvs() to authenticated;
grant execute on function public.update_my_profile(text, text, text, text) to authenticated;
grant execute on function public.set_my_avatar(text) to authenticated;
grant execute on function public.set_my_cv(text, text) to authenticated;
grant execute on function public.confirm_my_cv() to authenticated;
grant execute on function public.delete_member_cv(uuid) to authenticated;
grant execute on function public.request_profile_change(text, text, text) to authenticated;
grant execute on function public.withdraw_profile_change(uuid) to authenticated;
grant execute on function public.decide_profile_change(uuid, boolean, text) to authenticated;

-- ── 5. Storage: avatars (public) and member-cvs (private) ──────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', true, 2097152, array['image/jpeg']),
  ('member-cvs', 'member-cvs', false, 10485760, array['application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Everyone only in their own folder <member_id>/.
drop policy if exists "profile files own upload" on storage.objects;
create policy "profile files own upload"
  on storage.objects for insert to authenticated
  with check (
    bucket_id in ('avatars', 'member-cvs')
    and (storage.foldername(name))[1] = public.current_member_id()::text
  );

drop policy if exists "profile files own read" on storage.objects;
create policy "profile files own read"
  on storage.objects for select to authenticated
  using (
    bucket_id in ('avatars', 'member-cvs')
    and (storage.foldername(name))[1] = public.current_member_id()::text
  );

drop policy if exists "profile files own delete" on storage.objects;
create policy "profile files own delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id in ('avatars', 'member-cvs')
    and (storage.foldername(name))[1] = public.current_member_id()::text
  );

drop policy if exists "member cvs board read" on storage.objects;
create policy "member cvs board read"
  on storage.objects for select to authenticated
  using (bucket_id = 'member-cvs' and public.can_see_all_cvs());

drop policy if exists "member cvs board delete" on storage.objects;
create policy "member cvs board delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'member-cvs' and public.can_see_all_cvs());

notify pgrst, 'reload schema';

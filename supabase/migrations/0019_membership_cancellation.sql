-- Profile requests, round 2 (/admin/profile + requests on the /admin dashboard).
--
-- Run AFTER 0018_profile_editing. Safe to re-run. (Re-running 0018 later would
-- bring back its older rules: run this file again afterwards.)
--
-- 1. Only Board members and full admins see and decide requests (0018: anyone
--    with write access to members). Change can_decide_profile_requests() to
--    open this up later.
-- 2. submit_profile_edit(): saves the directly editable fields and sends
--    requests for the protected ones in one step (all or nothing).
-- 3. Cancelling the NEXT Prototypes membership: the member sends a signed PDF
--    as a request (field 'cancellation'). Approving sets the member to
--    status 'inactive'.
--    NOTE: 'inactive' is handled by the member-deactivation-lifecycle Edge
--    Function: warning email, then suspension and deletion of the Google
--    account - or back to 'active' if the person signs in to Google again.

-- ── 1. Who decides ─────────────────────────────────────────────────────
create or replace function public.can_decide_profile_requests()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_board_member() or public.is_current_user_admin();
$$;

drop policy if exists "profile requests read" on public.profile_change_requests;
create policy "profile requests read"
  on public.profile_change_requests for select to authenticated
  using (
    member_id = (select public.current_member_id())
    or (select public.can_decide_profile_requests())
  );

-- ── 2. New request type with a PDF ─────────────────────────────────────
alter table public.profile_change_requests
  add column if not exists file_path text;

alter table public.profile_change_requests
  drop constraint if exists profile_change_requests_field_check;
alter table public.profile_change_requests
  add constraint profile_change_requests_field_check
  check (field in ('full_name', 'personal_email', 'matriculation_number',
                   'assignments', 'cancellation'));

alter table public.profile_change_requests
  drop constraint if exists profile_change_requests_cancellation_file;
alter table public.profile_change_requests
  add constraint profile_change_requests_cancellation_file
  check (field <> 'cancellation' or file_path is not null);

-- ── 3. Edit form: direct changes + requests together ───────────────────
-- p_requests: { "<field>": "<new value>", … }, only the protected fields the
-- member changed.
create or replace function public.submit_profile_edit(
  p_phone         text,
  p_university    text,
  p_study_program text,
  p_linkedin_url  text,
  p_requests      jsonb default '{}'::jsonb,
  p_note          text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  perform public.update_my_profile(p_phone, p_university, p_study_program, p_linkedin_url);

  for r in select key, value from jsonb_each_text(coalesce(p_requests, '{}'::jsonb)) loop
    -- Cancellations need a PDF: request_membership_cancellation().
    if r.key not in ('full_name', 'personal_email', 'matriculation_number', 'assignments') then
      raise exception 'This field cannot be requested.';
    end if;
    perform public.request_profile_change(r.key, r.value, p_note);
  end loop;
end;
$$;

-- ── 4. Cancellation request ────────────────────────────────────────────
create or replace function public.request_membership_cancellation(
  p_path text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me     uuid := public.require_my_member_id();
  v_status text;
begin
  select m.status::text into v_status from public.members_personal m where m.id = v_me;
  if v_status <> 'active' then
    raise exception 'Your account is not active, so there is nothing to cancel here.';
  end if;
  if p_path is null or p_path not like v_me::text || '/%' or not exists (
       select 1 from storage.objects o
       where o.bucket_id = 'membership-cancellations' and o.name = p_path) then
    raise exception 'The cancellation PDF was not found.';
  end if;

  insert into public.profile_change_requests
    (member_id, field, old_value, new_value, note, file_path)
  values (v_me, 'cancellation', v_status, 'inactive', nullif(trim(p_note), ''), p_path);
exception when unique_violation then
  raise exception 'You already have an open cancellation request.';
end;
$$;

-- ── 5. Decide (replaces the version from 0018) ─────────────────────────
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
  if not public.can_decide_profile_requests() then
    raise exception 'Only board members and admins can decide requests.';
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
    elsif r.field = 'cancellation' then
      -- Only from active: never pull someone back from suspended/deleted.
      update public.members_personal set status = 'inactive'
      where id = r.member_id and status = 'active';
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

revoke all on function public.can_decide_profile_requests() from public, anon;
revoke all on function public.submit_profile_edit(text, text, text, text, jsonb, text) from public, anon;
revoke all on function public.request_membership_cancellation(text, text) from public, anon;
revoke all on function public.decide_profile_change(uuid, boolean, text) from public, anon;
grant execute on function public.can_decide_profile_requests() to authenticated;
grant execute on function public.submit_profile_edit(text, text, text, text, jsonb, text) to authenticated;
grant execute on function public.request_membership_cancellation(text, text) to authenticated;
grant execute on function public.decide_profile_change(uuid, boolean, text) to authenticated;
-- Only called by submit_profile_edit() now.
revoke execute on function public.update_my_profile(text, text, text, text) from authenticated;
revoke execute on function public.request_profile_change(text, text, text) from authenticated;

-- ── 6. Storage (private): cancellations/<member_id>/<uuid>.pdf ─────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('membership-cancellations', 'membership-cancellations', false, 5242880, array['application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "cancellations own upload" on storage.objects;
create policy "cancellations own upload"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'membership-cancellations'
    and (storage.foldername(name))[1] = public.current_member_id()::text
  );

drop policy if exists "cancellations read" on storage.objects;
create policy "cancellations read"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'membership-cancellations'
    and ((storage.foldername(name))[1] = public.current_member_id()::text
         or public.can_decide_profile_requests())
  );

-- Members may remove a file again unless an open or approved request needs it.
drop policy if exists "cancellations own cleanup" on storage.objects;
create policy "cancellations own cleanup"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'membership-cancellations'
    and (storage.foldername(name))[1] = public.current_member_id()::text
    and not exists (
      select 1 from public.profile_change_requests r
      where r.file_path = storage.objects.name
        and r.status in ('pending', 'approved')
    )
  );

notify pgrst, 'reload schema';

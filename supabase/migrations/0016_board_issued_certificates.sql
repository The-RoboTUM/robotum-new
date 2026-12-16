-- Board members issue certificates themselves: they fill in the details for
-- any member and sign right away, without a request from that member.
-- Page: /admin/membership-certification → "Issue certificate" (Board view).
--
-- Run AFTER 0015_membership_certificates (needs certificate_requests,
-- is_board_member, certificate_project_names). Safe to re-run.
--
-- Flow (browser): pick a new uuid, build the signed PDF, upload it to
-- certificates/<uuid>/… (existing Board upload policy), then call
-- issue_certificate(). The row is inserted already signed, so nothing is ever
-- left pending; if the call fails, the browser deletes the upload again
-- (existing "certificates board cleanup" policy).
-- An issued certificate has requested_by = signed_by = the Board member and no
-- notify_board_member. The certificate-notifications Edge Function emails the
-- member on such an INSERT (redeploy it with this change).
--
-- Board members can also request their own certificate (Issue tab → "For
-- myself"; create_certificate_request already allows requests for yourself).
-- Section 3 makes sure nobody signs or declines a certificate about
-- themselves: another board member has to.

-- ── 1. Members a Board member can issue a certificate for ──────────────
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

-- ── 2. Issue = create + sign in one step ───────────────────────────────
create or replace function public.issue_certificate(
  p_id             uuid,
  p_member_id      uuid,
  p_full_name      text,
  p_projects       text[],
  p_start_month    date,
  p_hours_per_week numeric,
  p_pdf_path       text,
  p_signed_on      date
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
  if coalesce(cardinality(p_projects), 0) = 0 then
    raise exception 'Please choose at least one project.';
  end if;
  select coalesce(array_agg(p.name), '{}') into v_allowed
  from public.projects p
  where p.name is not null;
  if not (p_projects <@ v_allowed) then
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
    (id, member_id, requested_by, requested_by_name, full_name, projects,
     start_month, hours_per_week, status,
     signed_by, signer_name, signed_on, pdf_path)
  values
    (p_id, p_member_id, v_me, coalesce(v_me_name, ''), trim(p_full_name), p_projects,
     date_trunc('month', p_start_month)::date, p_hours_per_week, 'signed',
     v_me, v_me_name, p_signed_on, p_pdf_path);

  return p_id;
end;
$$;

-- ── 3. No signing / declining your own certificate ─────────────────────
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

revoke all on function public.certificate_issue_members() from public, anon;
revoke all on function public.issue_certificate(uuid, uuid, text, text[], date, numeric, text, date) from public, anon;
grant execute on function public.certificate_issue_members() to authenticated;
grant execute on function public.issue_certificate(uuid, uuid, text, text[], date, numeric, text, date) to authenticated;

notify pgrst, 'reload schema';

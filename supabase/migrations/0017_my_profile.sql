-- "My profile" page (/admin/profile): the signed-in user's own data in one call.
--
-- Run AFTER 0004_inventory, 0004_project_show_on_website, 0006_access_control
-- (current_member_id) and 0007_member_graduated_at. Safe to re-run.
--
-- Why a function: since 0009 member_projects and inventory_loans are only
-- readable with access to the members / inventory area, so most people could
-- not see their own projects or loans. my_profile() takes no parameters and
-- only ever returns the row of the caller (confirmed login email =
-- members_personal.robotum_email), so no table policy has to be opened up.
-- Read-only: it changes no data and no existing policies.
--
-- Returns null when the login has no member record.

create or replace function public.my_profile()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', m.id,
    'created_at', m.created_at,
    'full_name', m.full_name,
    'avatar_url', m.avatar_url,
    'personal_email', m.personal_email,
    'robotum_email', m.robotum_email,
    'matriculation_number', m.matriculation_number,
    'phone', m.phone,
    'university', m.university,
    'study_program', m.study_program,
    'linkedin_url', m.linkedin_url,
    'status', m.status,
    'inactive_since', m.inactive_since,
    'suspended_at', m.suspended_at,
    'graduated_at', m.graduated_at,
    'deleted_at', m.deleted_at,
    'lifecycle_exempt', m.lifecycle_exempt,
    'last_sign_in', m.last_sign_in,
    'google_created_at', m.google_created_at,
    'reactivated_at', m.reactivated_at,

    'memberships', coalesce((
      select jsonb_agg(
        jsonb_build_object('type', mm.membership_type, 'title', mm.title)
        order by mm.membership_type
      )
      from public.member_memberships mm
      where mm.member_id = m.id
    ), '[]'::jsonb),

    -- Projects they are assigned to, plus projects they lead without a
    -- member_projects row.
    'projects', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'name', p.name,
          'slug', p.slug,
          'status', p.status,
          'category', p.category,
          'show_on_website', p.show_on_website,
          'role', mp.role,
          'department', coalesce(d.name, mp.department_slug),
          'is_lead', p.project_lead_id is not distinct from m.id
        )
        order by p.name
      )
      from public.projects p
      left join public.member_projects mp
        on mp.project_id = p.id and mp.member_id = m.id
      left join public.departments d on d.slug = mp.department_slug
      where mp.member_id is not null or p.project_lead_id = m.id
    ), '[]'::jsonb),

    -- Inventory items they still have (loans only store the borrower's email).
    'loans', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', l.id,
          'item_name', i.name,
          'inventory_number', i.inventory_number,
          'borrowed_at', l.borrowed_at,
          'due_at', l.due_at
        )
        order by l.due_at
      )
      from public.inventory_loans l
      join public.inventory_items i on i.id = l.item_id
      where l.returned_at is null
        and lower(trim(l.borrower_email))
            in (lower(m.robotum_email), lower(m.personal_email))
    ), '[]'::jsonb)
  )
  from public.members_personal m
  where m.id = public.current_member_id();
$$;

revoke all on function public.my_profile() from public, anon;
grant execute on function public.my_profile() to authenticated;

notify pgrst, 'reload schema';

-- Access grants for everyone on a PROJECT (member_projects.project_id).
--
-- Adds a fourth subject to public.access_grants (see 0006):
--   project_id  e.g. everyone on the Operations project gets read/write
-- Like the other subjects it combines with AND, so
--   (project_id = X, membership_type = Seniors) = only the Seniors on project X.
-- Only members with status active/inactive count, as before; the sign-up hook
-- uses the same check, so project members can then sign up themselves.
--
-- Run after 0006. Safe to re-run.

alter table public.access_grants
  add column if not exists project_id uuid
    references public.projects (id) on delete cascade;

alter table public.access_grants
  drop constraint if exists access_grants_has_subject;
alter table public.access_grants
  add constraint access_grants_has_subject
    check (num_nonnulls(membership_type, department_slug, member_id, project_id) >= 1);

-- Same as in 0006, plus the project_id condition.
create or replace function public.member_has_access(
  p_member_id uuid,
  p_area      public.access_area default null,
  p_level     public.access_level default 'read'
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.members_personal m
    join public.access_grants g on true
    where m.id = p_member_id
      and m.status in ('active', 'inactive')
      and (p_area is null or g.area is null or g.area = p_area)
      and (p_level = 'read' or g.level = 'write')
      and (g.member_id is null or g.member_id = m.id)
      and (g.membership_type is null or exists (
            select 1 from public.member_memberships mm
            where mm.member_id = m.id and mm.membership_type = g.membership_type))
      and (g.department_slug is null or exists (
            select 1 from public.member_projects mp
            where mp.member_id = m.id and mp.department_slug = g.department_slug))
      and (g.project_id is null or exists (
            select 1 from public.member_projects mp
            where mp.member_id = m.id and mp.project_id = g.project_id))
  );
$$;

revoke all on function public.member_has_access(uuid, public.access_area, public.access_level)
  from public, anon, authenticated;

notify pgrst, 'reload schema';

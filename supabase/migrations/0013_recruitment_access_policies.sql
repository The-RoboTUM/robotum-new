-- Recruitment (applications + CV screening) uses the per-area access grants
-- instead of a hard-coded is_admin check.
--
-- Run AFTER 0012_recruitment_access_area (in a separate run - the enum value
-- must already exist), 0008_access_grants_by_project, 0010_applications and
-- 0011_cv_screening.
-- Safe to re-run: create or replace / drop+create.
--
-- Levels on area 'recruitment':
--   read  = screener: sees ONLY the applications (and CVs) assigned to them,
--           and writes their own reviews.
--   write = manages recruitment: sees and edits all applications, CVs,
--           screeners, assignments and reviews; runs auto-assign.
-- profiles.is_admin keeps full access (can_access includes it).
--
-- Applicant data is sensitive, so "all areas" grants (access_grants.area is
-- null, e.g. the default Board / Department Heads / Project Leads / Seniors
-- grants) do NOT cover recruitment: only a grant with area = 'recruitment'
-- does (section 0, member_has_access from 0008 + that one exception).
--
-- Who gets in after this migration: admins + the department 'operational'
-- (write, section 4) - the same people who could see recruitment before via
-- their "all areas" grant. Give more access later with a row in
-- public.access_grants, e.g. screeners on a project:
--   insert into public.access_grants (area, level, project_id)
--   values ('recruitment', 'read', '<project uuid>');

-- ── 0. "All areas" grants do not include recruitment ───────────────────
-- Same as 0008, except the area condition: a grant with area = null still
-- matches every area EXCEPT 'recruitment'. p_area = null (the sign-up hook:
-- "any access at all?") is unchanged. my_access() and the admin nav follow
-- automatically, since they go through can_access -> member_has_access.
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
      and (
        p_area is null
        or g.area = p_area
        or (g.area is null and p_area <> 'recruitment')
      )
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

-- ── 1. The two permission checks from 0011 ──────────────────────────────
create or replace function public.screening_can_screen()
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.can_access('recruitment', 'read');
$$;

create or replace function public.screening_can_manage()
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.can_access('recruitment', 'write');
$$;

-- ── 2. Applications ─────────────────────────────────────────────────────
-- Managers see all; screeners only applications assigned to them.
drop policy if exists "applications admin read" on public.applications;
drop policy if exists "applications recruitment read" on public.applications;
create policy "applications recruitment read"
  on public.applications for select
  to authenticated
  using (
    public.screening_can_manage()
    or (
      public.screening_can_screen()
      and exists (
        select 1 from public.screening_assignments s
        where s.application_id = applications.id
          and s.reviewer_id = auth.uid()
      )
    )
  );

drop policy if exists "applications admin update" on public.applications;
drop policy if exists "applications recruitment update" on public.applications;
create policy "applications recruitment update"
  on public.applications for update
  to authenticated
  using (public.screening_can_manage())
  with check (public.screening_can_manage());

drop policy if exists "applications admin delete" on public.applications;
drop policy if exists "applications recruitment delete" on public.applications;
create policy "applications recruitment delete"
  on public.applications for delete
  to authenticated
  using (public.screening_can_manage());

-- ── 3. CVs (private bucket applications-cv) ─────────────────────────────
-- Same rule: managers all CVs, screeners only CVs of their assigned applications.
drop policy if exists "applications cv admin read" on storage.objects;
drop policy if exists "applications cv recruitment read" on storage.objects;
create policy "applications cv recruitment read"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'applications-cv'
    and (
      public.screening_can_manage()
      or (
        public.screening_can_screen()
        and exists (
          select 1
          from public.applications a
          join public.screening_assignments s on s.application_id = a.id
          where a.cv_path = storage.objects.name
            and s.reviewer_id = auth.uid()
        )
      )
    )
  );

-- ── 4. Grant: department operational manages recruitment ───────────────
insert into public.access_grants (area, level, department_slug, note)
select 'recruitment', 'write', 'operational', 'recruitment: operational department'
where not exists (
  select 1 from public.access_grants
  where area = 'recruitment'
    and level = 'write'
    and department_slug = 'operational'
    and membership_type is null
    and member_id is null
    and project_id is null
);

notify pgrst, 'reload schema';

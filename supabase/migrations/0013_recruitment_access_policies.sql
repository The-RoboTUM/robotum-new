-- Recruitment (applications + CV screening) uses the per-area access grants
-- instead of a hard-coded is_admin check.
--
-- Run AFTER 0012_recruitment_access_area (in a separate run - the enum value
-- must already exist), 0010_applications and 0011_cv_screening.
-- Safe to re-run: create or replace / drop+create.
--
-- Levels on area 'recruitment':
--   read  = screener: sees ONLY the applications (and CVs) assigned to them,
--           and writes their own reviews.
--   write = manages recruitment: sees and edits all applications, CVs,
--           screeners, assignments and reviews; runs auto-assign.
-- profiles.is_admin keeps full access (can_access includes it).
--
-- Without any grant on 'recruitment' (and none with area = null) this changes
-- nothing: only admins get in, exactly as before. Give access later with a
-- row in public.access_grants, e.g.
--   insert into public.access_grants (area, level, project_id)
--   values ('recruitment', 'read', '<project uuid>');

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

notify pgrst, 'reload schema';

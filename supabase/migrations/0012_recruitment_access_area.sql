-- Adds 'recruitment' to public.access_area, so /admin/recruitment can be
-- granted like the other admin areas (access_grants, see 0006 / 0008).
--
-- Run after 0006_access_control. Safe to re-run.
--
-- Its own file on purpose: Postgres cannot use a new enum value in the same
-- transaction that adds it, so run this file on its own FIRST, then
-- 0013_recruitment_access_policies.sql.
--
-- IMPORTANT: run 0013 right after. Between 0012 and 0013 "all areas" grants
-- (area = null: the default Board / Department Heads / Project Leads / Seniors
-- grants) would show the Recruitment page in the admin nav; 0013 excludes
-- recruitment from them. (Applicant data itself stays admin-only until 0013,
-- since applications RLS still checks is_admin.)

alter type public.access_area add value if not exists 'recruitment';

notify pgrst, 'reload schema';

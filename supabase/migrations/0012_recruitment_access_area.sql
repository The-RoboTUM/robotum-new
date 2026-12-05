-- Adds 'recruitment' to public.access_area, so /admin/recruitment can be
-- granted like the other admin areas (access_grants, see 0006 / 0008).
--
-- Run after 0006_access_control. Safe to re-run.
--
-- Its own file on purpose: Postgres cannot use a new enum value in the same
-- transaction that adds it, so run this file on its own FIRST, then
-- 0013_recruitment_access_policies.sql.
--
-- Effect on its own: none for normal users until a grant matches. BUT a grant
-- with area = null ("all areas") now also covers recruitment - check before
-- applying:
--   select * from public.access_grants where area is null;

alter type public.access_area add value if not exists 'recruitment';

notify pgrst, 'reload schema';

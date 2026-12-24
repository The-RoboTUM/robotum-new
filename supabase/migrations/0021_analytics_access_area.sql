-- Adds 'analytics' to public.access_area, so /admin/analytics can be granted
-- like the other admin areas (access_grants, see 0006 / 0008).
--
-- Run after 0014_certificates_access_area. Does not depend on 0015-0020.
-- Safe to re-run.
--
-- Its own file on purpose: Postgres cannot use a new enum value in the same
-- transaction that adds it, so run this file on its own FIRST, then
-- 0022_page_views.sql.
--
-- "All areas" grants (default: Board / Department Heads / Project Leads /
-- Seniors) cover this area automatically. Others need a grant in /admin/access.

alter type public.access_area add value if not exists 'analytics';

notify pgrst, 'reload schema';

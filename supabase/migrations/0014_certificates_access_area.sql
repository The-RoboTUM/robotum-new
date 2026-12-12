-- Adds 'certificates' to public.access_area, so /admin/membership-certification
-- can be granted like the other admin areas (access_grants, see 0006 / 0008).
--
-- Run after 0013_recruitment_access_policies. Safe to re-run.
--
-- Its own file on purpose: Postgres cannot use a new enum value in the same
-- transaction that adds it, so run this file on its own FIRST, then
-- 0015_membership_certificates.sql.
--
-- "All areas" grants (area = null: the default Board / Department Heads /
-- Project Leads / Seniors grants) cover this area automatically. 0015 adds
-- read grants for Juniors and Seniors so every member can request a certificate.

alter type public.access_area add value if not exists 'certificates';

notify pgrst, 'reload schema';

// src/config/memberAccess.js
// Who sees what in /admin/members.
//
// Applies on top of the area grants (can_access('members', ...), migration
// 0006/0009): it only narrows what someone who may open /admin/members sees.
// The signed-in user is matched to a member by login email = robotum_email
// (same as current_member_id()). Then:
// - profiles.is_admin -> full access.
// - on at least one project whose category is listed below (e.g. TechOps,
//   Finance & Legal, Visibility) -> full access: every team, Memberships and
//   Directory tabs.
// - otherwise (technical-only, or no member match) -> only their own team(s)
//   and people without a team, Teams tab only.
//
// Values are project_category enum values. If the "operations" value is ever
// renamed in Postgres (ALTER TYPE ... RENAME VALUE), rename it here too.
export const FULL_ACCESS_PROJECT_CATEGORIES = ["operations"];

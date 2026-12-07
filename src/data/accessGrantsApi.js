// src/data/accessGrantsApi.js
// Admin CRUD for public.access_grants (migrations 0006 / 0008 / 0013).
//
// A grant gives `read` or `write` on one admin area (or on every area when
// `area` is null) to everyone matching ALL of its non-null subjects:
// membership_type, department_slug, member_id, project_id. At least one
// subject is required (DB check constraint access_grants_has_subject).
//
// RLS on access_grants only lets profiles.is_admin read/write it, so non-admins
// get an error (or nothing) here even if they reach the page.
import { supabase } from "@lib/supabaseClient";
import { logger } from "@utils/logger";

const GRANT_SELECT =
  "id, area, level, membership_type, department_slug, member_id, project_id, note, created_at";

function toGrant(row) {
  return {
    id: row.id,
    area: row.area ?? null, // null = all areas
    level: row.level,
    membershipType: row.membership_type ?? null,
    departmentSlug: row.department_slug ?? null,
    memberId: row.member_id ?? null,
    projectId: row.project_id ?? null,
    note: row.note ?? "",
    createdAt: row.created_at ?? null,
  };
}

/**
 * Admin: every access grant, plus the members / departments / projects the
 * grant editor needs for its dropdowns and to show names instead of ids.
 * Deleted members are left out of the picker (grants for them cascade away
 * only on a hard delete, so existing grants still show their name).
 */
export async function adminFetchAccessGrants() {
  const [grantsRes, membersRes, deptsRes, projectsRes] = await Promise.all([
    supabase
      .from("access_grants")
      .select(GRANT_SELECT)
      .order("created_at", { ascending: true }),
    supabase
      .from("members_personal")
      .select("id, full_name, status")
      .order("full_name", { ascending: true }),
    supabase
      .from("departments")
      .select("slug, name")
      .order("name", { ascending: true }),
    supabase
      .from("projects")
      .select("id, name")
      .order("name", { ascending: true }),
  ]);

  for (const res of [grantsRes, membersRes, deptsRes, projectsRes]) {
    if (res.error) {
      logger.error("Error loading access grants:", res.error);
      throw res.error;
    }
  }

  return {
    grants: (grantsRes.data ?? []).map(toGrant),
    members: (membersRes.data ?? []).map((m) => ({
      id: m.id,
      name: m.full_name || "(no name)",
      status: m.status ?? "",
    })),
    departments: (deptsRes.data ?? []).map((d) => ({
      slug: d.slug,
      name: d.name || d.slug,
    })),
    projects: (projectsRes.data ?? []).map((p) => ({
      id: p.id,
      name: p.name || "(unnamed project)",
    })),
  };
}

// "" / undefined -> null, so "Any" in the form stores NULL.
const orNull = (value) => (value ? value : null);

/**
 * Admin: create (no id) or update (with id) one grant.
 * Throws a readable Error when no subject is set (mirrors the DB check).
 */
export async function adminUpsertAccessGrant(grant) {
  const payload = {
    area: orNull(grant.area),
    level: grant.level,
    membership_type: orNull(grant.membershipType),
    department_slug: orNull(grant.departmentSlug),
    member_id: orNull(grant.memberId),
    project_id: orNull(grant.projectId),
    note: (grant.note ?? "").trim() || null,
  };

  if (
    !payload.membership_type &&
    !payload.department_slug &&
    !payload.member_id &&
    !payload.project_id
  ) {
    throw new Error(
      "Pick at least one of: person, membership type, department or project.",
    );
  }

  const query = grant.id
    ? supabase.from("access_grants").update(payload).eq("id", grant.id)
    : supabase.from("access_grants").insert(payload);

  const { error } = await query;
  if (error) {
    logger.error("Error saving access grant:", error);
    throw error;
  }
}

/** Admin: delete one grant. */
export async function adminDeleteAccessGrant(id) {
  const { error } = await supabase.from("access_grants").delete().eq("id", id);
  if (error) {
    logger.error("Error deleting access grant:", error);
    throw error;
  }
}

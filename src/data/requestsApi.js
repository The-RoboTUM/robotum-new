// src/data/requestsApi.js
// Member requests (public.profile_change_requests, migrations 0018-0020):
// sending, withdrawing, deciding. Who may see and decide what is enforced by
// the RPCs in 0020; texts per request type live in src/config/requestTypes.js.
import { supabase } from "@lib/supabaseClient";
import { logger } from "@utils/logger";
import { CANCELLATIONS_BUCKET, removeStoredFile } from "./profileApi";

// PostgREST: "function not found" = migration 0020 hasn't been run yet.
const FUNCTION_NOT_FOUND = "PGRST202";

export const PROFILE_REQUEST_STATUS = {
  PENDING: "pending",
  APPROVED: "approved",
  DECLINED: "declined",
  WITHDRAWN: "withdrawn",
};

/** Request types (check constraint in 0020). */
export const PROFILE_REQUEST_FIELDS = {
  FULL_NAME: "full_name",
  PERSONAL_EMAIL: "personal_email",
  MATRICULATION_NUMBER: "matriculation_number",
  PROJECT_JOIN: "project_join",
  PROJECT_UPDATE: "project_update",
  PROJECT_LEAVE: "project_leave",
  MEMBERSHIP: "membership",
  // Comes with a signed PDF; approving sets the member to inactive.
  CANCELLATION: "cancellation",
  // Old free-text requests; the site no longer sends these.
  ASSIGNMENTS: "assignments",
};

function normalizeRequest(row) {
  return {
    id: row.id,
    memberId: row.member_id,
    memberName: row.member_name ?? "",
    field: row.field,
    oldValue: row.old_value ?? "",
    newValue: row.new_value ?? "",
    note: row.note ?? "",
    status: row.status,
    createdAt: row.created_at,
    decidedAt: row.decided_at ?? null,
    decidedByName: row.decided_by_name ?? "",
    declineReason: row.decline_reason ?? "",
    filePath: row.file_path ?? "",
    projectId: row.project_id ?? null,
    projectName: row.project_name ?? "",
    // Project lead who can decide this; "" = only the Board (and admins).
    leadName: row.lead_name ?? "",
    canDecide: Boolean(row.can_decide),
  };
}

/** Own requests, newest first; null before migration 0020. */
export async function fetchMyRequests() {
  const { data, error } = await supabase.rpc("my_requests");
  if (error?.code === FUNCTION_NOT_FOUND) {
    logger.warn("my_requests() missing - run migration 0020.");
    return null;
  }
  if (error) throw error;
  return (data ?? []).map(normalizeRequest);
}

/**
 * Requests this user gets to see as a decider: Board and admins all of them,
 * project leads those for their projects. Null for everyone else (and before
 * migration 0020).
 * @returns {Promise<{ seesAll: boolean, open: object[], decided: object[] } | null>}
 */
export async function fetchRequestsInbox() {
  const { data, error } = await supabase.rpc("requests_inbox");
  if (error?.code === FUNCTION_NOT_FOUND) return null;
  if (error) throw error;
  if (!data) return null;
  return {
    seesAll: Boolean(data.sees_all),
    open: (data.open ?? []).map(normalizeRequest),
    decided: (data.decided ?? []).map(normalizeRequest),
  };
}

/** Projects the user can ask to join + departments, for the request form. */
export async function fetchProjectRequestOptions() {
  const { data, error } = await supabase.rpc("project_request_options");
  if (error) throw error;
  return {
    projects: data?.projects ?? [],
    departments: data?.departments ?? [],
  };
}

/** @param {string} args.type PROJECT_JOIN | PROJECT_UPDATE | PROJECT_LEAVE */
export async function requestProjectChange({
  type,
  projectId,
  role,
  departmentSlug,
  note,
}) {
  const { error } = await supabase.rpc("request_project_change", {
    p_kind: type,
    p_project: projectId,
    p_role: role || null,
    p_department: departmentSlug || null,
    p_note: note || null,
  });
  if (error) throw error;
}

/** `replaces` = current membership to swap out, "" = keep all current ones. */
export async function requestMembershipChange({ replaces, membership, note }) {
  const { error } = await supabase.rpc("request_membership_change", {
    p_old: replaces || null,
    p_new: membership,
    p_note: note || null,
  });
  if (error) throw error;
}

export async function withdrawRequest(request) {
  const { error } = await supabase.rpc("withdraw_profile_change", {
    p_id: request.id,
  });
  if (error) throw error;
  if (request.filePath) {
    await removeStoredFile(CANCELLATIONS_BUCKET, request.filePath);
  }
}

export async function decideRequest(requestId, { approve, reason }) {
  const { error } = await supabase.rpc("decide_profile_change", {
    p_id: requestId,
    p_approve: approve,
    p_reason: reason || null,
  });
  if (error) throw error;
}

// src/data/profileApi.js
// The signed-in user's own member record for /admin/profile (migration 0017),
// editing it and CVs (0018); requests: requestsApi.js. All writes are RPCs that only
// touch the caller's own row; the database enforces every rule.
import { supabase } from "@lib/supabaseClient";
import { logger } from "@utils/logger";

// PostgREST: "function not found" = migration 0017 hasn't been run yet.
const FUNCTION_NOT_FOUND = "PGRST202";

function normalizeProfile(row) {
  return {
    id: row.id,
    createdAt: row.created_at ?? null,
    fullName: row.full_name ?? "",
    avatarUrl: row.avatar_url ?? "",
    personalEmail: row.personal_email ?? "",
    robotumEmail: row.robotum_email ?? "",
    matriculationNumber: row.matriculation_number ?? "",
    phone: row.phone ?? "",
    university: row.university ?? "",
    studyProgram: row.study_program ?? "",
    linkedinUrl: row.linkedin_url ?? "",
    status: row.status ?? "",
    // Same shape as adminFetchMembersRegistry, so MemberStatusTiming works.
    statusDates: {
      inactiveSince: row.inactive_since ?? null,
      suspendedAt: row.suspended_at ?? null,
      graduatedAt: row.graduated_at ?? null,
      deletedAt: row.deleted_at ?? null,
    },
    lifecycleExempt: Boolean(row.lifecycle_exempt),
    signIn: {
      lastSignIn: row.last_sign_in ?? null,
      accountCreated: row.google_created_at ?? row.created_at ?? null,
      reactivatedAt: row.reactivated_at ?? null,
    },
    memberships: (row.memberships ?? []).map((m) => ({
      type: m.type,
      title: m.title ?? "",
    })),
    projects: (row.projects ?? []).map((p) => ({
      id: p.id,
      name: p.name ?? "Unnamed project",
      // Only projects shown on the website have a public page to link to.
      slug: p.show_on_website ? (p.slug ?? "") : "",
      status: p.status ?? "",
      category: p.category ?? "",
      role: p.role ?? "",
      department: p.department ?? "",
      isLead: Boolean(p.is_lead),
    })),
    loans: (row.loans ?? []).map((l) => ({
      id: l.id,
      itemName: l.item_name ?? "",
      inventoryNumber: l.inventory_number ?? "",
      borrowedAt: l.borrowed_at ?? null,
      dueAt: l.due_at ?? null,
    })),
  };
}

// Name + photo of the last loaded profile, for the admin navigation
// (useMyIdentity). Every fetchMyProfile() updates it.
let myIdentity = null;
const identityListeners = new Set();

export const getMyIdentity = () => myIdentity;

export function subscribeToMyIdentity(listener) {
  identityListeners.add(listener);
  return () => identityListeners.delete(listener);
}

function setMyIdentity(profile) {
  myIdentity = profile && {
    email: profile.robotumEmail,
    fullName: profile.fullName,
    avatarUrl: profile.avatarUrl,
  };
  identityListeners.forEach((listener) => listener());
}

/**
 * The signed-in user's own profile.
 * @returns {Promise<{ profile: object|null, setupMissing: boolean }>}
 *   profile = null when the login has no member record;
 *   setupMissing = migration 0017 hasn't been run in Supabase yet.
 */
export async function fetchMyProfile() {
  const { data, error } = await supabase.rpc("my_profile");
  if (error?.code === FUNCTION_NOT_FOUND) {
    logger.warn("my_profile() missing - run migration 0017.");
    return { profile: null, setupMissing: true };
  }
  if (error) throw error;
  const profile = data ? normalizeProfile(data) : null;
  setMyIdentity(profile);
  return { profile, setupMissing: false };
}

/* ------------------------------------------------------------------------- */
/* Editing (migration 0018)                                                   */
/* ------------------------------------------------------------------------- */

export const AVATARS_BUCKET = "avatars";
export const MEMBER_CVS_BUCKET = "member-cvs";
export const CANCELLATIONS_BUCKET = "membership-cancellations";
export const MAX_CV_FILE_SIZE_BYTES = 10 * 1024 * 1024;

// Missing table (0018).
const SETUP_ERRORS = ["PGRST205", "42P01"];
const isSetupMissing = (error) => SETUP_ERRORS.includes(error?.code);

const CV_SELECT = "member_id, file_path, file_name, updated_at, needs_check";

function normalizeCv(row) {
  return {
    memberId: row.member_id,
    memberName: row.member?.full_name ?? "",
    filePath: row.file_path,
    fileName: row.file_name,
    updatedAt: row.updated_at,
    needsCheck: Boolean(row.needs_check),
  };
}

/**
 * Own CV.
 * @returns {Promise<{ cv: object|null, setupMissing: boolean }>}
 *   setupMissing = migration 0018 hasn't been run: show the profile read-only.
 */
export async function fetchMyCv(memberId) {
  const { data, error } = await supabase
    .from("member_cvs")
    .select(CV_SELECT)
    .eq("member_id", memberId)
    .maybeSingle();
  if (isSetupMissing(error)) {
    logger.warn("member_cvs missing - run migration 0018.");
    return { cv: null, setupMissing: true };
  }
  if (error) throw error;
  return { cv: data ? normalizeCv(data) : null, setupMissing: false };
}

// "linkedin.com/in/x" / "http://…" -> "https://linkedin.com/in/x"
function normalizeLinkedinUrl(value) {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return "";
  return `https://${trimmed.replace(/^https?:\/\//i, "")}`;
}

/**
 * Save the edit form: the open fields change right away, `requests`
 * ({ [PROFILE_REQUEST_FIELDS.X]: newValue }) are sent to the Board. All or
 * nothing.
 */
export async function submitProfileEdit({
  phone,
  university,
  studyProgram,
  linkedinUrl,
  requests = {},
  note = "",
}) {
  const { error } = await supabase.rpc("submit_profile_edit", {
    p_phone: phone,
    p_university: university,
    p_study_program: studyProgram,
    p_linkedin_url: normalizeLinkedinUrl(linkedinUrl),
    p_requests: requests,
    p_note: note || null,
  });
  if (error) throw error;
}

// Cleanup only: the profile is already correct if this fails.
export async function removeStoredFile(bucket, path) {
  if (!path) return;
  const { error } = await supabase.storage.from(bucket).remove([path]);
  if (error) logger.warn(`Could not remove old file from ${bucket}:`, error);
}

/** Path inside the avatars bucket, or null for photos stored elsewhere. */
function avatarPathFromUrl(url) {
  const marker = `/object/public/${AVATARS_BUCKET}/`;
  const index = (url ?? "").indexOf(marker);
  return index === -1 ? null : url.slice(index + marker.length).split("?")[0];
}

/**
 * Upload to a new path (the CDN caches by URL), point the profile at it, then
 * drop the previous file. If saving fails the new upload is removed again.
 */
async function replaceFile({ bucket, memberId, file, extension, save, oldPath }) {
  const path = `${memberId}/${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await supabase.storage
    .from(bucket)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) throw uploadError;

  const { error } = await save(path);
  if (error) {
    await removeStoredFile(bucket, path);
    throw error;
  }
  await removeStoredFile(bucket, oldPath);
}

/** @param {File} file JPEG from prepareAvatarImage() */
export async function uploadMyAvatar({ memberId, file, currentUrl }) {
  await replaceFile({
    bucket: AVATARS_BUCKET,
    memberId,
    file,
    extension: "jpg",
    save: (path) => supabase.rpc("set_my_avatar", { p_path: path }),
    oldPath: avatarPathFromUrl(currentUrl),
  });
}

export async function removeMyAvatar(currentUrl) {
  const { error } = await supabase.rpc("set_my_avatar", { p_path: null });
  if (error) throw error;
  await removeStoredFile(AVATARS_BUCKET, avatarPathFromUrl(currentUrl));
}

export async function uploadMyCv({ memberId, file, currentPath }) {
  if (file?.type !== "application/pdf") {
    throw new Error("Please choose a PDF file.");
  }
  if (file.size > MAX_CV_FILE_SIZE_BYTES) {
    throw new Error("The PDF is larger than 10 MB.");
  }
  await replaceFile({
    bucket: MEMBER_CVS_BUCKET,
    memberId,
    file,
    extension: "pdf",
    save: (path) =>
      supabase.rpc("set_my_cv", { p_path: path, p_file_name: file.name }),
    oldPath: currentPath,
  });
}

/** Mark an imported CV as still up to date. */
export async function confirmMyCv() {
  const { error } = await supabase.rpc("confirm_my_cv");
  if (error) throw error;
}

/** Own CV, or anyone's for Board/admins. */
export async function deleteMemberCv(cv) {
  const { error } = await supabase.rpc("delete_member_cv", {
    p_member: cv.memberId,
  });
  if (error) throw error;
  await removeStoredFile(MEMBER_CVS_BUCKET, cv.filePath);
}

/* ---- Skills and job interests (migration 0021) --------------------------- */

const SKILLS_SELECT = "member_id, skill_areas, skills, roles";

const normalizeSkills = (row) => ({
  skillAreas: row?.skill_areas ?? [],
  skills: row?.skills ?? [],
  roles: row?.roles ?? [],
});

/**
 * One member's skills, empty lists if they haven't added any.
 * Null = migration 0021 hasn't been run yet.
 * @returns {Promise<{ skillAreas: string[], skills: string[], roles: string[] } | null>}
 */
export async function fetchMySkills(memberId) {
  const { data, error } = await supabase
    .from("member_skills")
    .select(SKILLS_SELECT)
    .eq("member_id", memberId)
    .maybeSingle();
  if (isSetupMissing(error)) {
    logger.warn("member_skills missing - run migration 0021.");
    return null;
  }
  if (error) throw error;
  return normalizeSkills(data);
}

/** fetchMySkills() for pages that don't know the member id. */
export async function fetchMyOwnSkills() {
  const { data: memberId, error } = await supabase.rpc("current_member_id");
  if (error) throw error;
  return memberId ? fetchMySkills(memberId) : null;
}

export async function saveMySkills({ skillAreas, skills, roles }) {
  const { error } = await supabase.rpc("save_my_skills", {
    p_skill_areas: skillAreas,
    p_skills: skills,
    p_roles: roles,
  });
  if (error) throw error;
}

/** Short-lived link to a PDF in one of the private buckets above. */
export async function getProfileFileUrl(bucket, filePath, expiresInSeconds = 300) {
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(filePath, expiresInSeconds);
  if (error) throw error;
  return data.signedUrl;
}

/** Send the signed NEXT Prototypes cancellation to the Board. */
export async function requestMembershipCancellation({ memberId, pdfBytes, note }) {
  await replaceFile({
    bucket: CANCELLATIONS_BUCKET,
    memberId,
    file: new Blob([pdfBytes], { type: "application/pdf" }),
    extension: "pdf",
    save: (path) =>
      supabase.rpc("request_membership_cancellation", {
        p_path: path,
        p_note: note || null,
      }),
  });
}

/* ---- Board / admins: viewing CVs ----------------------------------------- */

/** May the user see everyone's CV (Board + full admins)? False before 0018. */
export async function fetchCanSeeAllCvs() {
  const { data, error } = await supabase.rpc("can_see_all_cvs");
  if (error?.code === FUNCTION_NOT_FOUND) return false;
  if (error) throw error;
  return Boolean(data);
}

/** Every CV with its owner's skills and job interests, for filtering. */
export async function adminFetchMemberCvs() {
  const [cvsRes, skillsRes] = await Promise.all([
    supabase
      .from("member_cvs")
      .select(`${CV_SELECT}, member:members_personal (full_name)`),
    supabase.from("member_skills").select(SKILLS_SELECT),
  ]);
  if (cvsRes.error) throw cvsRes.error;
  // The CVs are still useful without tags (e.g. before migration 0021).
  if (skillsRes.error) logger.warn("Could not load member skills:", skillsRes.error);
  const skillsById = new Map(
    (skillsRes.data ?? []).map((row) => [row.member_id, row]),
  );
  return (cvsRes.data ?? [])
    .map((row) => ({
      ...normalizeCv(row),
      ...normalizeSkills(skillsById.get(row.member_id)),
    }))
    .sort((a, b) => a.memberName.localeCompare(b.memberName));
}

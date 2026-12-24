import { supabase } from "@lib/supabaseClient";
import { logger } from "@utils/logger";

// CV screening for /admin/recruitment?tab=screening.
// Database setup: supabase/migrations/0011_cv_screening.sql.
// Who may do what is decided in the database (screening_can_screen /
// screening_can_manage, today: admins only).

/** True when the error means migration 0011 hasn't been applied yet. */
export function isScreeningSetupMissing(error) {
  const msg = String(error?.message ?? "");
  return (
    error?.code === "PGRST205" ||
    error?.code === "42P01" ||
    /could not find the (table|function)|does not exist/i.test(msg)
  );
}

async function currentUserId() {
  const { data } = await supabase.auth.getSession();
  return data?.session?.user?.id ?? "";
}

const SCREENER_SELECT = `
  user_id,
  display_name,
  skill_areas,
  capacity,
  active,
  updated_at
`;

const REVIEW_SELECT = `
  id,
  assignment_id,
  application_id,
  reviewer_id,
  kind,
  scores,
  skill_tags,
  project_fits,
  hidden_gem,
  comment,
  submitted_at,
  updated_at
`;

// Only what the review board shows. Name/email are needed for the
// "blind screening off" case and the CV file name; the board hides them.
const BOARD_APPLICATION_SELECT = `
  id,
  created_at,
  round,
  status,
  first_name,
  last_name,
  degree,
  field_of_study,
  semester_of_study,
  main_skill_area,
  answers,
  cv_path
`;

/** One review per assignment; PostgREST may return it as an object or array. */
const singleReview = (value) =>
  (Array.isArray(value) ? value[0] : value) ?? null;

/* -------------------------------------------------------
   SCREENER PROFILE
------------------------------------------------------- */

/** The current user's screener profile, or null if they haven't made one. */
export async function fetchMyScreenerProfile() {
  const userId = await currentUserId();
  if (!userId) return null;

  const { data, error } = await supabase
    .from("screening_screeners")
    .select(SCREENER_SELECT)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    logger.error("Error loading screener profile:", error);
    throw error;
  }
  return data ?? null;
}

/**
 * Create or update the current user's screener profile.
 * @param {{ skillAreas: string[], capacity: number, active: boolean }} profile
 */
export async function saveMyScreenerProfile({ skillAreas, capacity, active }) {
  const userId = await currentUserId();
  const { data, error } = await supabase
    .from("screening_screeners")
    .upsert(
      {
        user_id: userId,
        skill_areas: skillAreas ?? [],
        capacity: Number(capacity) || 0,
        active: Boolean(active),
      },
      { onConflict: "user_id" },
    )
    .select(SCREENER_SELECT)
    .single();

  if (error) {
    logger.error("Error saving screener profile:", error);
    throw error;
  }
  return data;
}

/**
 * Profile -> CV screening: set the areas of my screener profile. Does nothing
 * for people who aren't screeners (any more).
 */
export async function updateMyScreenerAreas(skillAreas) {
  const userId = await currentUserId();
  const { error } = await supabase
    .from("screening_screeners")
    .update({ skill_areas: skillAreas })
    .eq("user_id", userId);

  // 42501 = no screening rights any more; the areas are not used then.
  if (error && error.code !== "42501") {
    logger.error("Error updating screener areas:", error);
    throw error;
  }
}

/* -------------------------------------------------------
   MY HARD-SKILL QUEUE
------------------------------------------------------- */

/**
 * My hard-skill assignments (oldest application first), each with its
 * application and my review (or null).
 */
export async function fetchMyHardSkillQueue() {
  const userId = await currentUserId();
  if (!userId) return [];

  const { data, error } = await supabase
    .from("screening_assignments")
    .select(
      `id, kind, matched_areas, created_at,
       application:applications (${BOARD_APPLICATION_SELECT}),
       review:screening_reviews (${REVIEW_SELECT})`,
    )
    .eq("reviewer_id", userId)
    .eq("kind", "hard");

  if (error) {
    logger.error("Error loading my screening queue:", error);
    throw error;
  }

  return (data ?? [])
    .filter((row) => row.application)
    .map((row) => ({ ...row, review: singleReview(row.review) }))
    .sort((a, b) =>
      String(a.application.created_at).localeCompare(
        String(b.application.created_at),
      ),
    );
}

/**
 * Save my hard-skill review for one assignment.
 * @param {string} assignmentId
 * @param {{ scores: object, skillTags: string[], projectFits: string[],
 *           hiddenGem: boolean, comment: string, submit: boolean }} review
 */
export async function saveMyHardSkillReview(
  assignmentId,
  { scores, skillTags, projectFits, hiddenGem, comment, submit },
) {
  const userId = await currentUserId();
  const { data, error } = await supabase
    .from("screening_reviews")
    .upsert(
      {
        assignment_id: assignmentId,
        // The database overwrites these from the assignment; sent so the
        // insert passes the row-level checks.
        reviewer_id: userId,
        scores: scores ?? {},
        skill_tags: skillTags ?? [],
        project_fits: projectFits ?? [],
        hidden_gem: Boolean(hiddenGem),
        comment: comment?.trim() || null,
        submitted_at: submit ? new Date().toISOString() : null,
      },
      { onConflict: "assignment_id" },
    )
    .select(REVIEW_SELECT)
    .single();

  if (error) {
    logger.error("Error saving screening review:", error);
    throw error;
  }
  return data;
}

/* -------------------------------------------------------
   MANAGE (distribute + overview)
------------------------------------------------------- */

/**
 * Everything the manage view needs for one round: screeners, hard-skill
 * assignments (with review status) and the round's applications.
 */
export async function adminFetchScreeningOverview(round) {
  const [screeners, assignments, applications] = await Promise.all([
    supabase.from("screening_screeners").select(SCREENER_SELECT),
    supabase
      .from("screening_assignments")
      .select(
        `id, application_id, reviewer_id, kind, matched_areas, source, created_at,
         review:screening_reviews (id, submitted_at)`,
      )
      .eq("kind", "hard"),
    supabase
      .from("applications")
      .select("id, created_at, round, status, first_name, last_name, main_skill_area, answers")
      .eq("round", round)
      .order("created_at", { ascending: true }),
  ]);

  const error = screeners.error || assignments.error || applications.error;
  if (error) {
    logger.error("Error loading screening overview:", error);
    throw error;
  }

  const apps = applications.data ?? [];
  const appIds = new Set(apps.map((a) => a.id));

  return {
    screeners: screeners.data ?? [],
    applications: apps,
    assignments: (assignments.data ?? [])
      .filter((a) => appIds.has(a.application_id))
      .map((a) => ({ ...a, review: singleReview(a.review) })),
  };
}

/** Distinct application rounds, newest first. */
export async function adminFetchApplicationRounds() {
  const { data, error } = await supabase
    .from("applications")
    .select("round, created_at")
    .order("created_at", { ascending: false });

  if (error) {
    logger.error("Error loading application rounds:", error);
    throw error;
  }
  return [...new Set((data ?? []).map((r) => r.round).filter(Boolean))];
}

/**
 * Hand out hard-skill reviews for a round (see screening_auto_assign).
 * @returns {Promise<{ assigned: number, unmatched: number }>}
 */
export async function adminAutoAssignHardSkill(round) {
  const { data, error } = await supabase.rpc("screening_auto_assign", {
    p_round: round,
  });

  if (error) {
    logger.error("Error assigning screeners:", error);
    throw error;
  }
  return { assigned: data?.assigned ?? 0, unmatched: data?.unmatched ?? 0 };
}

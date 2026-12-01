// ─────────────────────────────────────────────────────────────────────────
// CV SCREENING - settings for /admin/recruitment?tab=screening.
// Rubric texts are placeholders until the final rubric is decided.
// Changing a criterion's `key` orphans scores already saved under the old
// key, so only change keys before real screening starts.
// ─────────────────────────────────────────────────────────────────────────
import { SKILL_AREAS } from "@config/applicationForm";

/** Skill areas that get a hard-skill (tech) review. */
const NON_TECH_AREAS = ["Business", "Other"];
export const TECH_SKILL_AREAS = SKILL_AREAS.filter(
  (area) => !NON_TECH_AREAS.includes(area),
);

/** Hard-skill rubric: every criterion is scored 1, 2 or 3. */
export const HARD_SKILL_RUBRIC = [
  {
    key: "relevant_experience",
    label: "Relevant experience",
    levels: ["none yet", "coursework or small projects", "real projects"],
  },
  {
    key: "depth",
    label: "Depth in skill area",
    levels: ["surface level", "solid basics", "explains trade-offs"],
  },
  {
    key: "problem_solving",
    label: "Problem solving",
    levels: ["no problem named", "described", "explains how they solved it"],
  },
];

/** Hide name, email and university on the review board. */
export const BLIND_SCREENING = true;

/** Default number of reviews a new screener agrees to. */
export const DEFAULT_SCREENER_CAPACITY = 10;

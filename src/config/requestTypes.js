// src/config/requestTypes.js
// What members can request, in the order the overview on /admin/requests shows
// it. Texts only: who may decide is enforced in migration 0020
// (can_decide_request). Keep `decidedBy` in step with it.
import { PROFILE_REQUEST_FIELDS as F } from "@data";

const LEAD_OR_BOARD = "Project lead or Board";
const BOARD = "Board";

export const REQUEST_TYPES = [
  {
    field: F.PROJECT_JOIN,
    label: "Join a project",
    description:
      "You are added to the project and get its Google, Slack and Notion access.",
    decidedBy: LEAD_OR_BOARD,
    anchor: "profile-projects",
  },
  {
    field: F.PROJECT_UPDATE,
    label: "Change project role",
    description: "A new role or department in a project you are on.",
    decidedBy: LEAD_OR_BOARD,
    anchor: "profile-projects",
  },
  {
    field: F.PROJECT_LEAVE,
    label: "Leave a project",
    description: "You are taken off the project and lose its access.",
    decidedBy: LEAD_OR_BOARD,
    anchor: "profile-projects",
  },
  {
    field: F.MEMBERSHIP,
    label: "Change membership",
    description: "For example from Juniors to Seniors.",
    decidedBy: BOARD,
    anchor: "profile-membership",
  },
  {
    field: F.FULL_NAME,
    label: "Full name",
    description: "Correct or change your name.",
    decidedBy: BOARD,
    anchor: "profile-personal",
  },
  {
    field: F.PERSONAL_EMAIL,
    label: "Personal email",
    description: "Change your private email address.",
    decidedBy: BOARD,
    anchor: "profile-personal",
  },
  {
    field: F.MATRICULATION_NUMBER,
    label: "Matriculation number",
    description: "Add or correct your matriculation number.",
    decidedBy: BOARD,
    anchor: "profile-personal",
  },
  {
    field: F.CANCELLATION,
    label: "Membership cancellation",
    description:
      "Leave NEXT Prototypes with a signed form. Your account becomes inactive.",
    decidedBy: BOARD,
    anchor: "profile-membership",
  },
];

/** Label for a request type, also for old types no longer offered. */
export function requestTypeLabel(field) {
  if (field === F.ASSIGNMENTS) return "Projects, role or membership";
  return REQUEST_TYPES.find((t) => t.field === field)?.label ?? field;
}

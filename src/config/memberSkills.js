// src/config/memberSkills.js
// Suggestions for "Skills and interests" on /admin/profile. Members can add
// their own skills and roles; edit the lists here to suggest more.
// Fields and the first skills come from the application form, so members,
// applicants and CV screeners all use the same words.
import { SKILL_AREAS, SKILL_TAGS } from "@config/applicationForm";

export const MEMBER_SKILL_AREAS = SKILL_AREAS.filter((area) => area !== "Other");

export const MEMBER_SKILLS = [
  ...SKILL_TAGS,
  "Simulation",
  "MATLAB / Simulink",
  "FEM / CFD",
  "SLAM",
  "Motion planning",
  "Reinforcement learning",
  "Linux",
  "Git",
  "Fundraising",
  "Finance & accounting",
  "Event organisation",
];

/** Jobs as companies advertise them. */
export const JOB_ROLES = [
  "Robotics Engineer",
  "Simulation Engineer",
  "Mechanical Design Engineer",
  "Electronics Engineer",
  "Embedded Software Engineer",
  "Software Engineer",
  "Machine Learning Engineer",
  "Computer Vision Engineer",
  "Controls Engineer",
  "Systems Engineer",
  "Test Engineer",
  "Manufacturing Engineer",
  "Data Scientist",
  "Research",
  "Project Manager",
  "Product Manager",
  "Business Development",
  "Consulting",
  "Marketing",
  "Founder / start-up",
];

/** The three lists, in display order; `key` = property from profileApi. */
export const SKILL_GROUPS = [
  {
    key: "skillAreas",
    label: "Fields",
    hint: "If you screen CVs, you get applications from these fields (except Business).",
    suggestions: MEMBER_SKILL_AREAS,
  },
  { key: "skills", label: "Skills", suggestions: MEMBER_SKILLS, custom: "Add another skill" },
  {
    key: "roles",
    label: "Jobs I’m interested in",
    suggestions: JOB_ROLES,
    custom: "Add another job",
  },
];

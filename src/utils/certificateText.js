// src/utils/certificateText.js
// Wording of the membership certificate, shared by the on-screen preview and
// the PDF (src/utils/certificatePdf.js) so both always say the same thing.

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export const CERTIFICATE_TITLE_LINES = [
  "Certificate of Membership",
  "and Contribution",
];
export const CERTIFICATE_INTRO = "We hereby certify that";
export const CERTIFICATE_RECOGNITION =
  "This certificate is issued in recognition of their membership and active contribution in roboTUM.";
export const CERTIFICATE_PLACE = "Munich";
export const CERTIFICATE_SIGNER_ROLE = "roboTUM Board Member";
export const CERTIFICATE_FOOTER = {
  heading: "roboTUM | Robotics Student Initiative",
  address: [
    "NEXT Prototypes e.V.",
    "Lichtenbergstr. 4a",
    "85748 Garching bei München",
    "Germany",
  ],
  website: "Visit our website: www.robotum.info",
};

// "YYYY-MM-DD" / "YYYY-MM" -> [year, monthIndex, day] without time-zone shifts.
function parseDateParts(value) {
  const [y, m, d] = String(value ?? "").split("-").map(Number);
  if (!y || !m) return null;
  return [y, m - 1, d || 1];
}

/** "2026-04-01" or "2026-04" -> "April 2026". */
export function formatMonthYear(value) {
  const parts = parseDateParts(value);
  if (!parts) return "";
  return `${MONTHS[parts[1]]} ${parts[0]}`;
}

/** "2026-09-08" -> "08. September 2026" (the certificate's date style). */
export function formatSignDate(value) {
  const parts = parseDateParts(value);
  if (!parts) return "";
  return `${String(parts[2]).padStart(2, "0")}. ${MONTHS[parts[1]]} ${parts[0]}`;
}

/** Today in local time as "YYYY-MM-DD". */
export function todayIsoDate() {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${mm}-${dd}`;
}

/** Current month as "YYYY-MM" (max for the start-month input). */
export function currentMonthValue() {
  return todayIsoDate().slice(0, 7);
}

/** ["Humanoid"] -> "the Humanoid project"; 2+ -> "the A and B projects". */
export function formatProjectPhrase(projects) {
  const names = (projects ?? []).map((p) => String(p).trim()).filter(Boolean);
  if (names.length === 0) return "";
  if (names.length === 1) return `the ${names[0]} project`;
  const list =
    names.length === 2
      ? `${names[0]} and ${names[1]}`
      : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `the ${list} projects`;
}

/** 20 -> "20", 7.5 -> "7.5". */
export function formatHours(hours) {
  const n = Number(hours);
  if (!Number.isFinite(n) || n <= 0) return "";
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

/**
 * The main paragraph, split into plain and highlighted (variable) segments so
 * the preview can mark what the requester filled in. The contribution is the
 * role ("as Treasurer"), the projects ("as a participant in the X project")
 * or both.
 * @returns {{ text: string, variable?: boolean }[]}
 */
export function certificateBodySegments({ projects, roleTitle, startMonth, hoursPerWeek }) {
  const role = String(roleTitle ?? "").trim();
  const projectPhrase = formatProjectPhrase(projects);
  const contribution = [];
  if (role) contribution.push({ text: "as " }, { text: role, variable: true });
  if (role && projectPhrase) contribution.push({ text: " and " });
  if (projectPhrase || !role) {
    contribution.push(
      { text: "as a participant in " },
      { text: projectPhrase || "…", variable: true },
    );
  }
  return [
    {
      text: "has been an active member of roboTUM and its supporting legal entity, NEXT Prototypes e.V., contributing ",
    },
    ...contribution,
    { text: " since " },
    { text: formatMonthYear(startMonth) || "…", variable: true },
    { text: ", with an average commitment of " },
    { text: formatHours(hoursPerWeek) || "…", variable: true },
    { text: " hours per week." },
  ];
}

/** "Treasurer · Humanoid, Drone" for lists (either part may be missing). */
export function formatContribution({ roleTitle, projects }) {
  return [String(roleTitle ?? "").trim(), (projects ?? []).join(", ")]
    .filter(Boolean)
    .join(" · ");
}

/** Safe file name for the downloaded PDF. */
export function certificateFileName(fullName) {
  const slug = String(fullName ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `roboTUM-membership-certificate${slug ? `-${slug}` : ""}.pdf`;
}

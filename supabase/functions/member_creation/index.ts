// supabase/functions/member_creation/index.ts
// Triggered by a Database Webhook on INSERT into public.members_personal.
// 1. Creates a Google Workspace user <first.last>@robotum.info
// 2. Writes robotum_email back to the row
// 3. Sends login info (temporary password) to personal_email
// 4. Adds the new account to the team Google Group (team@robotum.info)
//    If this step fails, the account and mail are still fine; the sync mode below
//    picks the member up on its next run.
//
// FC Isar members (members_personal.fc_isar = true):
//   - get ONLY <first.last>@fcisar.de (no @robotum.info account); it is stored in robotum_email
//     like every other member's address, so all other automations keep working
//   - get the Slack invite only (no Notion), see send-workspace-invite
//   - the welcome mail only mentions Slack
//   - the FC Isar row in member_projects is added by the trigger in supabase/fc_isar.sql
//   fcisar.de must be a domain of the same Google Workspace (Admin → Account → Domains).
//
// Google calls are retried with backoff when Google answers 429 ("too many
// concurrent requests"), which happens when several members are added at once.
//
// One-off resend mode (for members whose welcome mail failed):
//   POST with header x-webhook-secret and body
//   { "mode": "resend_welcome", "personal_emails": ["a@gmx.de", ...], "dry_run": true }
//   For each member: sets a new temporary password and sends the welcome mail again,
//   one after another. Skips anyone who has already signed in to Google.
//   Dry run is the default; send "dry_run": false to actually reset and send.
//
// Team group sync (one-off backfill, and safe to run any time / daily):
//   POST with header x-webhook-secret and body
//   { "mode": "sync_team_group", "dry_run": true, "remove_not_active": false }
//   Adds every member with status "active" and a robotum_email who is not yet in
//   team@robotum.info.
//   With "remove_not_active": true it also removes addresses (robotum or personal)
//   of members whose status is anything other than "active" (except "paused": never touched). Addresses without a
//   row in members_personal (admin@, operations@, ...) and group owners are never
//   removed; they are listed in the result so you can check them.
//   Dry run is the default; send "dry_run": false to actually change the group.
//   SQL helper for this: supabase/team_group.sql
//
// Needs this scope in the service account's domain-wide delegation
// (already there if project-access works):
//   https://www.googleapis.com/auth/admin.directory.group.member
//
// TEMPORARY: secrets are hardcoded as fallbacks below. Once the admin has created
// the Supabase secrets, delete the hardcoded fallback values — Deno.env takes
// precedence already, so nothing else needs to change.

import { createClient } from "npm:@supabase/supabase-js@2";
import { importPKCS8, SignJWT } from "npm:jose@5.9.6";

const env = (name: string, fallback: string) => Deno.env.get(name) ?? fallback;

const DOMAIN = "robotum.info";
const FC_ISAR_DOMAIN = "fcisar.de";
const DIRECTORY_SCOPE = "https://www.googleapis.com/auth/admin.directory.user";
const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const GROUP_MEMBER_SCOPE = "https://www.googleapis.com/auth/admin.directory.group.member";
const TEAM_GROUP = env("TEAM_GROUP_EMAIL", "team@robotum.info");

const SA_EMAIL = Deno.env.get("GOOGLE_SA_EMAIL");
const SA_KEY = Deno.env.get("GOOGLE_SA_PRIVATE_KEY").replace(/\\n/g, "\n"); // secrets store "\n" literally
const ADMIN_SUBJECT = Deno.env.get("GOOGLE_ADMIN_SUBJECT"); // admin to impersonate
const MAIL_SENDER = Deno.env.get("MAIL_SENDER"); // mailbox that sends
const WEBHOOK_SECRET = Deno.env.get("WEBHOOK_SECRET");
const NOTION_INVITE_LINK = Deno.env.get("NOTION_INVITE_LINK");
const SLACK_JOIN_URL = env(
  "SLACK_JOIN_URL",
  "https://join.slack.com/t/robotumworkspace/shared_invite/zt-4e96vsntf-oiwsCo26PwUxF~KSIdyTaw",
);

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

// ---------- Retry ----------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Retries when Google says "slow down" (429) and, where safe, on temporary 5xx errors.
// Waits ~1s, 2s, 4s, 8s, 16s (+ random jitter so parallel runs don't retry in lockstep).
async function fetchWithRetry(
  url: string,
  init: RequestInit,
  retryOn: number[] = [429, 500, 502, 503, 504],
  maxAttempts = 6,
): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, init);
    if (!retryOn.includes(res.status) || attempt === maxAttempts) return res;

    const retryAfter = Number(res.headers.get("retry-after"));
    const wait = retryAfter > 0
      ? retryAfter * 1000
      : 1000 * 2 ** (attempt - 1) + Math.random() * 1000;
    await res.body?.cancel();
    console.log(`${res.status} from ${new URL(url).pathname}, retry ${attempt} in ${Math.round(wait)}ms`);
    await sleep(wait);
  }
}

// ---------- Google auth (service account + domain-wide delegation) ----------

async function getAccessToken(subject: string, scopes: string[]): Promise<string> {
  const key = await importPKCS8(SA_KEY, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: scopes.join(" ") })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(SA_EMAIL)
    .setSubject(subject)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);

  const res = await fetchWithRetry("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!res.ok) throw new Error(`Token request failed: ${await res.text()}`);
  return (await res.json()).access_token;
}

// ---------- Helpers ----------

// "Jörg  Weiß-Müller" -> "joerg.weiss-mueller"
function toLocalPart(fullName: string): string {
  return fullName
    .trim()
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[̀-ͯ]/g, "") // strip other accents (é -> e)
    .replace(/\s+/g, ".")
    .replace(/[^a-z0-9.\-]/g, "")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.|\.$/g, "");
}

function generatePassword(length = 16): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

function base64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function base64url(str: string): string {
  return base64(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!
  );

const firstNameOf = (fullName: string) => fullName.trim().split(/\s+/)[0];

// ---------- Google Directory ----------

const directoryUrl = (email: string) =>
  `https://admin.googleapis.com/admin/directory/v1/users/${encodeURIComponent(email)}`;

// Returns the Google user, or null if it doesn't exist.
async function getUser(token: string, email: string): Promise<Record<string, unknown> | null> {
  const res = await fetchWithRetry(directoryUrl(email), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`User lookup failed: ${await res.text()}`);
  return await res.json();
}

async function userExists(token: string, email: string): Promise<boolean> {
  return (await getUser(token, email)) !== null;
}

async function createUser(
  token: string,
  email: string,
  fullName: string,
  password: string,
  recoveryEmail: string,
) {
  const [givenName, ...rest] = fullName.trim().split(/\s+/);
  const familyName = rest.join(" ") || givenName;

  // Only retry on 429: after a 5xx the user may already have been created.
  const res = await fetchWithRetry(
    "https://admin.googleapis.com/admin/directory/v1/users",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        primaryEmail: email,
        name: { givenName, familyName },
        password,
        changePasswordAtNextLogin: true,
        recoveryEmail,
        orgUnitPath: "/",
      }),
    },
    [429],
  );
  if (!res.ok) throw new Error(`User creation failed: ${await res.text()}`);
}

async function setTemporaryPassword(token: string, email: string, password: string) {
  const res = await fetchWithRetry(directoryUrl(email), {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ password, changePasswordAtNextLogin: true }),
  });
  if (!res.ok) throw new Error(`Password reset failed: ${await res.text()}`);
}

// ---------- Google Groups (team@) ----------

const groupMembersUrl = (group: string) =>
  `https://admin.googleapis.com/admin/directory/v1/groups/${encodeURIComponent(group)}/members`;

// Adds one address to a group. "already" = was a member before.
// A brand-new account can take a few seconds before Groups knows about it,
// so "memberKey not found" is retried for ~15s. A missing group is not retried.
async function addToGroup(token: string, group: string, email: string): Promise<"added" | "already"> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetchWithRetry(groupMembersUrl(group), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email, role: "MEMBER" }),
    });
    if (res.ok) return "added";
    const text = await res.text();
    if (res.status === 409) return "already"; // "Member already exists"

    const memberNotKnownYet = (res.status === 404 || res.status === 400) && /memberKey/i.test(text);
    if (memberNotKnownYet && attempt < 5) {
      await sleep(1000 * 2 ** (attempt - 1));
      continue;
    }
    throw new Error(`Adding ${email} to ${group} failed: ${res.status} ${text}`);
  }
}

// All addresses currently in the group (lowercase) → role (MEMBER / MANAGER / OWNER).
async function listGroupMembers(token: string, group: string): Promise<Map<string, string>> {
  const emails = new Map<string, string>();
  let pageToken = "";
  do {
    const url = new URL(groupMembersUrl(group));
    url.searchParams.set("maxResults", "200");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const res = await fetchWithRetry(url.toString(), { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Listing ${group} failed: ${res.status} ${await res.text()}`);
    const data = await res.json();
    for (const m of data.members ?? []) {
      if (m.email) emails.set(String(m.email).toLowerCase(), String(m.role ?? "MEMBER"));
    }
    pageToken = data.nextPageToken ?? "";
  } while (pageToken);
  return emails;
}

// "removed", or "not in group" if it was already gone.
async function removeFromGroup(token: string, group: string, email: string): Promise<string> {
  const res = await fetchWithRetry(`${groupMembersUrl(group)}/${encodeURIComponent(email)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.ok) return "removed";
  const text = await res.text();
  if (res.status === 404 && /memberKey/i.test(text)) return "not in group";
  throw new Error(`Removing ${email} from ${group} failed: ${res.status} ${text}`);
}

// ---------- Gmail ----------

async function sendMail(
  token: string,
  to: string,
  subject: string,
  body: string,
  contentType: "text/plain" | "text/html",
) {
  const message = [
    `From: roboTUM <${MAIL_SENDER}>`,
    `To: ${to}`,
    `Subject: =?UTF-8?B?${base64(subject)}?=`,
    `MIME-Version: 1.0`,
    `Content-Type: ${contentType}; charset="UTF-8"`,
    `Content-Transfer-Encoding: base64`,
    ``,
    base64(body),
  ].join("\r\n");

  const res = await fetchWithRetry("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: base64url(message) }),
  });
  if (!res.ok) throw new Error(`Sending mail to ${to} failed: ${await res.text()}`);
}

function welcomeMail(fullName: string, email: string, password: string, fcIsar = false): string {
  return [
    `Hi ${firstNameOf(fullName)},`,
    ``,
    `Congratulations! We are excited that you are joining roboTUM!`,
    ``,
    `Your roboTUM Google account has been created.`,
    ``,
    `Email:              ${email}`,
    `Temporary password: ${password}`,
    ``,
    `Sign in at https://accounts.google.com with these credentials.`,
    `You'll be asked to set your own password on first login.`,
    ``,
    `If sign-in doesn't work right away, give it a few minutes and try again.`,
    fcIsar
      ? `Your invite to our Slack will arrive in your new inbox within the next hour.`
      : `Your invites to our Notion and Slack will arrive in your new roboTUM inbox within the next hour.`,
    ``,
    `Welcome aboard!`,
    `Your roboTUM team`,
  ].join("\r\n");
}

// ---------- Resend mode ----------

async function resendWelcome(personalEmails: string[], dryRun: boolean) {
  const wanted = [...new Set(personalEmails.map((e) => String(e).trim().toLowerCase()).filter(Boolean))];

  const { data: rows, error } = await supabase
    .from("members_personal")
    .select("id, full_name, personal_email, robotum_email, status, fc_isar");
  if (error) throw new Error(`DB read failed: ${error.message}`);

  const dirToken = await getAccessToken(ADMIN_SUBJECT, [DIRECTORY_SCOPE]);
  const mailToken = dryRun ? "" : await getAccessToken(MAIL_SENDER, [GMAIL_SCOPE]);

  const results: Record<string, string> = {};

  // One after another on purpose, so Gmail never sees parallel sends.
  for (const pe of wanted) {
    const m = (rows ?? []).find((r) => String(r.personal_email ?? "").trim().toLowerCase() === pe);
    try {
      if (!m) { results[pe] = "skipped: no member with this personal_email"; continue; }
      if (!m.robotum_email) { results[pe] = "skipped: no Google account yet (robotum_email empty)"; continue; }
      if (m.status !== "active") { results[pe] = `skipped: status is ${m.status}`; continue; }

      const user = await getUser(dirToken, m.robotum_email);
      if (!user) { results[pe] = `skipped: ${m.robotum_email} not found in Google`; continue; }

      const lastLogin = String(user.lastLoginTime ?? "");
      if (lastLogin && !lastLogin.startsWith("1970")) {
        results[pe] = `skipped: ${m.robotum_email} already signed in (${lastLogin})`;
        continue;
      }

      if (dryRun) { results[pe] = `would reset + resend for ${m.robotum_email}`; continue; }

      const password = generatePassword();
      await setTemporaryPassword(dirToken, m.robotum_email, password);
      await sendMail(
        mailToken,
        m.personal_email,
        "Your roboTUM account is ready",
        welcomeMail(m.full_name, m.robotum_email, password, m.fc_isar === true),
        "text/plain",
      );
      results[pe] = `sent (${m.robotum_email})`;
    } catch (err) {
      console.error(err);
      results[pe] = `FAILED: ${String(err)}`;
    }
  }

  return results;
}

// ---------- Team group sync ----------

async function syncTeamGroup(dryRun: boolean, removeNotActive: boolean) {
  const { data: rows, error } = await supabase
    .from("members_personal")
    .select("robotum_email, personal_email, status");
  if (error) throw new Error(`DB read failed: ${error.message}`);

  const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();

  // Who should be in the group: active members with a Google account.
  const shouldBeIn = new Set<string>();
  // Every address that belongs to an active member (never removed, even a personal one).
  const activeAddresses = new Set<string>();
  // Addresses of members that are not active (candidates for removal).
  const notActive = new Map<string, string>(); // email → status

  for (const r of rows ?? []) {
    const addresses = [norm(r.robotum_email), norm(r.personal_email)].filter(Boolean);
    if (r.status === "active") {
      if (norm(r.robotum_email)) shouldBeIn.add(norm(r.robotum_email));
      for (const a of addresses) activeAddresses.add(a);
    } else if (r.status === "paused") {
      for (const a of addresses) activeAddresses.add(a); // paused: never added, never removed
    } else {
      for (const a of addresses) notActive.set(a, String(r.status));
    }
  }

  const token = await getAccessToken(ADMIN_SUBJECT, [GROUP_MEMBER_SCOPE]);
  const inGroup = await listGroupMembers(token, TEAM_GROUP);

  const toAdd = [...shouldBeIn].filter((e) => !inGroup.has(e));

  const toRemove: string[] = [];
  const leftAlone: Record<string, string> = {};
  for (const [email, role] of inGroup) {
    if (activeAddresses.has(email)) continue;
    const status = notActive.get(email);
    if (!status) { leftAlone[email] = "no member row"; continue; }
    if (role === "OWNER") { leftAlone[email] = `group owner (status ${status})`; continue; }
    toRemove.push(email);
  }

  const added: Record<string, string> = {};
  const removed: Record<string, string> = {};

  // One after another on purpose, to stay clear of Google's rate limits.
  for (const email of toAdd) {
    if (dryRun) { added[email] = "would add"; continue; }
    try {
      added[email] = await addToGroup(token, TEAM_GROUP, email);
    } catch (err) {
      console.error(err);
      added[email] = `FAILED: ${String(err)}`;
    }
  }

  if (removeNotActive) {
    for (const email of toRemove) {
      const why = `status ${notActive.get(email)}`;
      if (dryRun) { removed[email] = `would remove (${why})`; continue; }
      try {
        removed[email] = `${await removeFromGroup(token, TEAM_GROUP, email)} (${why})`;
      } catch (err) {
        console.error(err);
        removed[email] = `FAILED: ${String(err)}`;
      }
    }
  }

  return {
    group: TEAM_GROUP,
    in_group_before: inGroup.size,
    active_with_account: shouldBeIn.size,
    to_add: toAdd.length,
    added,
    ...(removeNotActive
      ? { to_remove: toRemove.length, removed }
      : { not_active_still_in_group: toRemove.length }),
    left_alone: leftAlone,
  };
}

// ---------- Handler ----------

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.headers.get("x-webhook-secret") !== WEBHOOK_SECRET) {
    return json({ error: "Unauthorized" }, 401);
  }

  const payload = await req.json();

  if (payload.mode === "resend_welcome") {
    if (!Array.isArray(payload.personal_emails) || payload.personal_emails.length === 0) {
      return json({ error: "personal_emails (array) is required" }, 400);
    }
    try {
      const dryRun = payload.dry_run !== false; // default: dry run
      return json({ dry_run: dryRun, results: await resendWelcome(payload.personal_emails, dryRun) });
    } catch (err) {
      console.error(err);
      return json({ error: String(err) }, 500);
    }
  }

  if (payload.mode === "sync_team_group") {
    try {
      const dryRun = payload.dry_run !== false; // default: dry run
      const removeNotActive = payload.remove_not_active === true; // default: only add
      return json({ dry_run: dryRun, ...(await syncTeamGroup(dryRun, removeNotActive)) });
    } catch (err) {
      console.error(err);
      return json({ error: String(err) }, 500);
    }
  }

  if (payload.type !== "INSERT" || payload.table !== "members_personal") {
    return json({ skipped: "not an insert on members_personal" });
  }

  const record = payload.record;
  if (record.status !== "active") return json({ skipped: "status is not active" });
  if (record.robotum_email) return json({ skipped: "already provisioned" });
  if (!record.full_name || !record.personal_email) {
    return json({ error: "full_name and personal_email are required" }, 400);
  }

  const fcIsar = record.fc_isar === true;
  const domain = fcIsar ? FC_ISAR_DOMAIN : DOMAIN;

  let email = "";
  let password = "";

  // --- Step 1: Google account + DB update (must succeed) ---
  try {
    const dirToken = await getAccessToken(ADMIN_SUBJECT, [DIRECTORY_SCOPE]);

    const base = toLocalPart(record.full_name);
    if (!base) throw new Error(`Cannot build email from name "${record.full_name}"`);

    // Resolve collisions: max.mustermann, max.mustermann2, max.mustermann3, ...
    email = `${base}@${domain}`;
    for (let n = 2; await userExists(dirToken, email); n++) {
      email = `${base}${n}@${domain}`;
    }

    password = generatePassword();
    await createUser(dirToken, email, record.full_name, password, record.personal_email);

    // Persist before mailing, so the row reflects reality even if a mail fails
    const { error } = await supabase
      .from("members_personal")
      .update({ robotum_email: email })
      .eq("id", record.id);
    if (error) throw new Error(`DB update failed: ${error.message}`);
  } catch (err) {
    console.error(err);
    return json({ error: String(err) }, 500);
  }

  // --- Step 2: mails (account exists at this point, so report each result) ---
  const result: Record<string, unknown> = { ok: true, robotum_email: email };
  let mailToken = "";
  try {
    mailToken = await getAccessToken(MAIL_SENDER, [GMAIL_SCOPE]);
  } catch (err) {
    console.error(err);
    return json({ ...result, ok: false, mail_error: String(err) }, 500);
  }

  try {
    await sendMail(
      mailToken,
      record.personal_email,
      "Your roboTUM account is ready",
      welcomeMail(record.full_name, email, password, fcIsar),
      "text/plain",
    );
    result.welcome_mail = "sent";
  } catch (err) {
    console.error(err);
    result.ok = false;
    result.welcome_mail = String(err);
  }

  // --- Step 3: team Google Group (separate token, so a missing scope can't break steps 1-2) ---
  try {
    const groupToken = await getAccessToken(ADMIN_SUBJECT, [GROUP_MEMBER_SCOPE]);
    result.team_group = `${await addToGroup(groupToken, TEAM_GROUP, email)} (${TEAM_GROUP})`;
  } catch (err) {
    console.error(err);
    result.ok = false;
    result.team_group = `FAILED: ${String(err)}`; // the sync mode adds them later
  }

  return json(result, result.ok ? 200 : 500);
});

// supabase/functions/member-deactivation-lifecycle/index.ts
// Daily lifecycle for roboTUM Google accounts, driven by members_personal.
// Called once a day by pg_cron (see account_lifecycle.sql) and by hand for tests.
//
// "Last seen" = the later of: last Google sign-in (or account creation, if they
// never signed in) and reactivated_at (set when you switch a row back to active).
//
//   Signed in before (last_sign_in is set):
//   active    -> inactive   last seen > 60 days ago
//                           warning email to the robotum and the personal address
//   inactive  -> active     signed in again after inactive_since
//   inactive  -> suspended  30 days after inactive_since
//                           suspension email to the personal address
//   suspended -> deleted    14 days after suspended_at
//
//   Never signed in (last_sign_in is null):
//   active    -> inactive   7 days after creation (or after being switched back to active)
//                           warning email to the robotum and the personal address
//   inactive  -> active     signs in within the week
//   inactive  -> deleted    7 days after inactive_since, no suspension step
//
// Deleting = suspend (if needed), move the Drive files to GOOGLE_ADMIN_SUBJECT (contact@robotum.info),
// then delete the Google account once the transfer is done. The row stays,
// with status "deleted" and deleted_at. Slack and Notion can't be done by script
// on our plans, so the report lists who to remove there by hand.
//
// The table is the control panel:
//   status -> active     on a suspended/inactive row: fresh start (unsuspends in Google,
//                        cancels a pending deletion, emails them to sign in).
//                        The reset is done by the trigger in account_lifecycle.sql.
//   status -> suspended  by hand: suspends in Google, deleted 14 days later.
//   graduated / deleted / paused  never touched.
//   status -> active     on a paused row: counting starts from that day (no instant warning).
//   lifecycle_exempt = true  never touched (last_sign_in is still filled in).
// Google admins, operations@ and contact@ are never touched either, and neither is
// any Google account without a row in members_personal.
//
// Request body (all optional):
//   dry_run: true           only reports what would happen. Writes nothing except
//                           last_sign_in / google_created_at.
//   test_member_id: "<id>"  only this member, and no Google sync, so the dates you set
//                           by hand in the table are used. Everything else is real.
//   import_suspended: true  one-off before the first real run: rows whose Google account
//                           is already suspended become "suspended" from today, get the
//                           suspension email and are deleted 14 days later, like everyone else.
//   max_actions: 25         max suspensions + deletions in one run (safety net).
//
// Deploy with JWT verification OFF (auth is the x-cron-secret header):
//   supabase functions deploy member-deactivation-lifecycle --no-verify-jwt
//
// Needs these scopes added to the service account's domain-wide delegation
// (Google Admin → Security → API controls → Domain-wide delegation):
//   https://www.googleapis.com/auth/admin.directory.user
//   https://www.googleapis.com/auth/admin.datatransfer
//   https://www.googleapis.com/auth/gmail.send   (already there)
//
// Needs these Supabase secrets (Edge Functions → Secrets):
//   LIFECYCLE_CRON_SECRET   same value as x-cron-secret in account_lifecycle.sql
//   GOOGLE_SA_EMAIL         service account email  (same secrets as member_creation)
//   GOOGLE_SA_PRIVATE_KEY   service account private key
// Optional: GOOGLE_ADMIN_SUBJECT, LIFECYCLE_REPORT_TO, LIFECYCLE_REPLY_TO (defaults below).

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { importPKCS8, SignJWT } from "npm:jose@5.9.6";
import { encodeBase64, encodeBase64Url } from "jsr:@std/encoding@1";

const env = (name: string, fallback: string) => Deno.env.get(name) ?? fallback;
function secret(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing Supabase secret ${name}`);
  return value;
}

// Must match the x-cron-secret value in account_lifecycle.sql
const CRON_SECRET = secret("LIFECYCLE_CRON_SECRET");
const SA_CLIENT_EMAIL = secret("GOOGLE_SA_EMAIL").trim();
const SA_PRIVATE_KEY = secret("GOOGLE_SA_PRIVATE_KEY").replace(/\\n/g, "\n");

// Super admin the service account acts as for the Admin APIs. Also receives the Drive files.
const ADMIN = env("GOOGLE_ADMIN_SUBJECT", "contact@robotum.info").toLowerCase();
const SENDER = "operations@robotum.info"; // sends the emails
// Gets the daily report (only this address).
const REPORT_TO = env("LIFECYCLE_REPORT_TO", "amelie.kleber@robotum.info");
const PROTECTED = new Set([ADMIN, SENDER]);
// Replies to the warning/suspension/reactivation emails go to all of these.
const REPLY_TO = env("LIFECYCLE_REPLY_TO", `${SENDER}, amelie.kleber@robotum.info`);

const RULES = {
  warnAfterDays: 60,
  warnNeverSignedInDays: 7,
  deleteNeverSignedInAfterWarningDays: 7, // never signed in: deleted this long after the warning
  suspendAfterWarningDays: 30,
  deleteAfterSuspensionDays: 14,
};
const DEFAULT_MAX_ACTIONS = 25;

const SCOPE_SEND = "https://www.googleapis.com/auth/gmail.send";
const SCOPE_DIRECTORY = "https://www.googleapis.com/auth/admin.directory.user";
const SCOPE_TRANSFER = "https://www.googleapis.com/auth/admin.datatransfer";
const DIRECTORY = "https://admin.googleapis.com/admin/directory/v1";
const TRANSFER = "https://admin.googleapis.com/admin/datatransfer/v1";

const DAY = 86_400_000;

// ---------- small helpers ----------

type Row = Record<string, any>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { "Content-Type": "application/json" } });

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!
  );

// Timestamp in ms, or null. Google uses 1970-01-01 for "never signed in".
const ts = (v: unknown): number | null => {
  if (!v) return null;
  const t = new Date(String(v)).getTime();
  return Number.isNaN(t) || t < Date.UTC(2000, 0, 1) ? null : t;
};
const iso = (t: number | null) => (t === null ? null : new Date(t).toISOString());
const fmtDate = (t: number) =>
  new Date(t).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Berlin",
  });

function firstName(m: Row): string {
  if (typeof m.first_name === "string" && m.first_name.trim()) return esc(m.first_name.trim());
  if (typeof m.full_name === "string" && m.full_name.trim()) return esc(m.full_name.trim().split(/\s+/)[0]);
  return "";
}

// ---------- Google ----------

const tokenCache = new Map<string, { token: string; exp: number }>();

async function googleToken(subject: string, scope: string): Promise<string> {
  const cacheKey = `${subject} ${scope}`;
  const hit = tokenCache.get(cacheKey);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;

  const key = await importPKCS8(SA_PRIVATE_KEY, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(SA_CLIENT_EMAIL)
    .setSubject(subject)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Google token error (${scope}): ${JSON.stringify(data)}`);
  tokenCache.set(cacheKey, { token: data.access_token, exp: Date.now() + data.expires_in * 1000 });
  return data.access_token;
}

class GoogleError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function google(scope: string, method: string, url: string, body?: unknown): Promise<any> {
  const token = await googleToken(ADMIN, scope);
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new GoogleError(`${method} ${url} → ${res.status} ${text}`, res.status);
  return text ? JSON.parse(text) : null;
}

type GUser = {
  id: string;
  primaryEmail: string;
  suspended?: boolean;
  isAdmin?: boolean;
  isDelegatedAdmin?: boolean;
  lastLoginTime?: string;
  creationTime?: string;
};

async function listGoogleUsers(): Promise<Map<string, GUser>> {
  const users = new Map<string, GUser>();
  let pageToken = "";
  do {
    const url = new URL(`${DIRECTORY}/users`);
    url.searchParams.set("customer", "my_customer");
    url.searchParams.set("maxResults", "500");
    url.searchParams.set("projection", "basic");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const page = await google(SCOPE_DIRECTORY, "GET", url.toString());
    for (const u of (page.users ?? []) as GUser[]) users.set(u.primaryEmail.toLowerCase(), u);
    pageToken = page.nextPageToken ?? "";
  } while (pageToken);
  return users;
}

// null = the account doesn't exist (anymore)
async function getGoogleUser(email: string): Promise<GUser | null> {
  try {
    return await google(SCOPE_DIRECTORY, "GET", `${DIRECTORY}/users/${encodeURIComponent(email)}`);
  } catch (e) {
    if (e instanceof GoogleError && e.status === 404) return null;
    throw e;
  }
}

const setSuspended = (userId: string, suspended: boolean) =>
  google(SCOPE_DIRECTORY, "PATCH", `${DIRECTORY}/users/${userId}`, { suspended });

const deleteGoogleUser = (userId: string) => google(SCOPE_DIRECTORY, "DELETE", `${DIRECTORY}/users/${userId}`);

let driveAppIdCache: string | null = null;
async function driveAppId(): Promise<string> {
  if (driveAppIdCache) return driveAppIdCache;
  const data = await google(SCOPE_TRANSFER, "GET", `${TRANSFER}/applications?customerId=my_customer`);
  const app = (data.applications ?? []).find((a: Row) => a.name === "Drive and Docs");
  if (!app) throw new Error(`"Drive and Docs" not found in the data transfer applications`);
  driveAppIdCache = String(app.id);
  return driveAppIdCache;
}

let adminIdCache: string | null = null;
async function adminUserId(): Promise<string> {
  if (adminIdCache) return adminIdCache;
  const u = await getGoogleUser(ADMIN);
  if (!u) throw new Error(`${ADMIN} not found in Google`);
  adminIdCache = u.id;
  return adminIdCache;
}

async function startDriveTransfer(fromUserId: string): Promise<string> {
  const data = await google(SCOPE_TRANSFER, "POST", `${TRANSFER}/transfers`, {
    oldOwnerUserId: fromUserId,
    newOwnerUserId: await adminUserId(),
    applicationDataTransfers: [{
      applicationId: await driveAppId(),
      applicationTransferParams: [{ key: "PRIVACY_LEVEL", value: ["PRIVATE", "SHARED"] }],
    }],
  });
  return String(data.id);
}

// "completed", "inProgress", "failed", ...
async function driveTransferStatus(transferId: string): Promise<string> {
  const data = await google(SCOPE_TRANSFER, "GET", `${TRANSFER}/transfers/${transferId}`);
  return String(data.overallTransferStatusCode ?? "unknown");
}

async function sendMail(to: string[], subject: string, html: string, replyTo?: string) {
  const mime = [
    `From: roboTUM <${SENDER}>`,
    `To: ${to.join(", ")}`,
    ...(replyTo ? [`Reply-To: ${replyTo}`] : []),
    `Subject: =?UTF-8?B?${encodeBase64(new TextEncoder().encode(subject))}?=`,
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=UTF-8",
    "",
    html,
  ].join("\r\n");

  const token = await googleToken(SENDER, SCOPE_SEND);
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/${SENDER}/messages/send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: encodeBase64Url(new TextEncoder().encode(mime)) }),
  });
  if (!res.ok) throw new Error(`Gmail send error: ${await res.text()}`);
}

// ---------- emails ----------

function warningEmail(m: Row, signedIn: boolean, lastSeen: number, now: number) {
  const name = firstName(m);
  const email = esc(m.robotum_email);
  const deadline = fmtDate(now + (signedIn ? RULES.suspendAfterWarningDays : RULES.deleteNeverSignedInAfterWarningDays) * DAY);
  const consequence = signedIn
    ? "we'll suspend the account and delete it 2 weeks later"
    : "we'll delete the account";
  const first = signedIn
    ? `<p>you haven't signed in to your roboTUM Google account (<b>${email}</b>) for more than 2 months.</p>`
    : `<p>your roboTUM Google account (<b>${email}</b>) was created on ${fmtDate(lastSeen)}, but you haven't signed in yet.</p>`;
  return {
    subject: "Are you still active at roboTUM?",
    html: `
    <p>Hi${name ? " " + name : ""},</p>
    ${first}
    <p>If you're still active at roboTUM, please sign in by <b>${deadline}</b>.
    The easiest way: open a private/incognito window, go to
    <a href="https://accounts.google.com">accounts.google.com</a> and sign in with ${email}.</p>
    <p>Just opening Gmail or Drive doesn't count if you're already signed in there. It has to be a fresh sign-in.</p>
    <p>If you don't sign in by then, ${consequence}.
    If you've left roboTUM, you don't need to do anything.</p>
    <p>Questions or lost your login? Just reply to this email.</p>
    <p>Your roboTUM operations team</p>`,
  };
}

function suspensionEmail(m: Row, signedIn: boolean, lastSeen: number, now: number) {
  const name = firstName(m);
  const email = esc(m.robotum_email);
  const deleteOn = fmtDate(now + RULES.deleteAfterSuspensionDays * DAY);
  const why = signedIn ? `hasn't been signed in to since ${fmtDate(lastSeen)}` : `was never signed in to`;
  return {
    subject: "Your roboTUM account has been suspended",
    html: `
    <p>Hi${name ? " " + name : ""},</p>
    <p>we've suspended your roboTUM Google account (<b>${email}</b>) because it ${why}.</p>
    <p>Signing in won't work while the account is suspended. If you'd like to keep it,
    just reply to this email by <b>${deleteOn}</b> and we'll turn it back on.
    After that date, the account and its data will be deleted.</p>
    <p>If you've left roboTUM, you don't need to do anything.</p>
    <p>Your roboTUM operations team</p>`,
  };
}

function reactivatedEmail(m: Row) {
  const name = firstName(m);
  const email = esc(m.robotum_email);
  return {
    subject: "Your roboTUM account is active again",
    html: `
    <p>Hi${name ? " " + name : ""},</p>
    <p>your roboTUM Google account (<b>${email}</b>) is active again.</p>
    <p>Please sign in now, so it stays that way: open a private/incognito window, go to
    <a href="https://accounts.google.com">accounts.google.com</a> and sign in with ${email}.</p>
    <p>Your roboTUM operations team</p>`,
  };
}

// ---------- one run ----------

type Entry = { email: string; action: string; detail?: string; kind: "change" | "info" | "error" };

class Run {
  report: Entry[] = [];
  actions = 0;
  startedDeletions: { m: Row; g: GUser }[] = [];
  offboard: { name: string; email: string }[] = []; // to remove from Slack/Notion by hand
  now = Date.now();

  constructor(
    private db: SupabaseClient<any, "public", any>,
    public dryRun: boolean,
    private maxActions: number,
  ) {}

  log(m: Row, action: string, kind: Entry["kind"] = "change", detail?: string) {
    this.report.push({ email: m.robotum_email, action: this.dryRun && kind === "change" ? `[would] ${action}` : action, kind, detail });
  }

  async update(m: Row, patch: Row) {
    const { error } = await this.db.from("members_personal").update(patch).eq("id", m.id);
    if (error) throw new Error(`Supabase update failed: ${error.message}`);
    Object.assign(m, patch);
  }

  // Google account is gone: Slack and Notion have to be cleaned up by hand.
  addOffboarding(m: Row) {
    const name = [m.first_name, m.last_name].filter((x) => typeof x === "string" && x.trim()).join(" ") ||
      (typeof m.full_name === "string" ? m.full_name : "");
    this.offboard.push({ name, email: m.robotum_email });
  }

  // Counts a suspension/deletion against max_actions.
  take(m: Row, action: string): boolean {
    if (this.actions >= this.maxActions) {
      this.log(m, `skipped: ${action}`, "info", `max_actions (${this.maxActions}) reached for this run`);
      return false;
    }
    this.actions++;
    return true;
  }

  async warn(m: Row, signedIn: boolean, lastSeen: number) {
    const to = [m.robotum_email, m.personal_email].filter((x) => typeof x === "string" && x.includes("@"));
    if (this.dryRun) return this.log(m, "set to inactive + warning email", "change", to.join(", "));
    const mail = warningEmail(m, signedIn, lastSeen, this.now);
    await sendMail(to, mail.subject, mail.html, REPLY_TO); // email first: if it fails, we retry tomorrow
    await this.update(m, { status: "inactive", inactive_since: iso(this.now) });
    this.log(m, "set to inactive + warning email", "change", to.join(", "));
  }

  async suspend(m: Row, g: GUser, reason: string, signedIn: boolean, lastSeen: number) {
    if (!this.take(m, "suspend")) return;
    const firstTime = !m.suspended_at;
    if (this.dryRun) return this.log(m, "suspend", "change", reason);
    if (!g.suspended) await setSuspended(g.id, true);
    await this.update(m, { status: "suspended", suspended_at: m.suspended_at ?? iso(this.now) });
    this.log(m, "suspended", "change", reason);
    if (!firstTime) return;
    if (!m.personal_email) {
      this.log(m, "no suspension email sent", "error", "personal_email is empty");
      return;
    }
    try {
      const mail = suspensionEmail(m, signedIn, lastSeen, this.now);
      await sendMail([m.personal_email], mail.subject, mail.html, REPLY_TO);
    } catch (e) {
      this.log(m, "suspension email failed", "error", String(e));
    }
  }

  async startDeletion(m: Row, g: GUser, reason: string) {
    if (!this.take(m, "delete")) return;
    if (this.dryRun) return this.log(m, `delete (Drive files to ${ADMIN} first)`, "change", reason);
    await adminUserId(); // fail here, before anything changed, if the transfer can't work
    await driveAppId();
    if (!g.suspended) {
      await setSuspended(g.id, true);
      g.suspended = true;
    }
    await this.update(m, { status: "suspended", suspended_at: m.suspended_at ?? iso(this.now) });
    // If the transfer fails now, the row is "suspended" and the next run tries again.
    const transferId = await startDriveTransfer(g.id);
    await this.update(m, { drive_transfer_id: transferId });
    this.startedDeletions.push({ m, g });
    this.log(m, `deletion started: moving Drive files to ${ADMIN}`, "change", reason);
  }

  // Deletes the account once its Drive transfer is done.
  async finishDeletion(m: Row, g: GUser) {
    const status = await driveTransferStatus(m.drive_transfer_id);
    if (status === "failed") {
      return this.log(m, "Drive transfer failed, account NOT deleted", "error", `transfer ${m.drive_transfer_id}`);
    }
    if (status !== "completed") return this.log(m, "waiting for Drive transfer", "info", status);
    if (this.dryRun) return this.log(m, "delete Google account (Drive transfer done)");
    await deleteGoogleUser(g.id);
    await this.update(m, { status: "deleted", deleted_at: iso(this.now) });
    this.log(m, `deleted (Drive files are with ${ADMIN})`);
    this.addOffboarding(m);
  }

  async processMember(m: Row, g: GUser) {
    const now = this.now;
    const days = (t: number) => (now - t) / DAY;

    if (m.drive_transfer_id) return this.finishDeletion(m, g);

    const lastSignIn = ts(m.last_sign_in);
    const signedIn = lastSignIn !== null;
    const created = ts(m.google_created_at) ?? ts(m.created_at) ?? now;
    const reactivated = ts(m.reactivated_at);
    const lastSeen = Math.max(signedIn ? lastSignIn : created, reactivated ?? 0);
    const idle = days(lastSeen);
    const shown = signedIn ? lastSignIn : created; // date mentioned in the emails

    if (m.status === "active" || m.status === "inactive") {
      if (g.suspended) {
        const justReactivated = reactivated !== null && (!signedIn || lastSignIn < reactivated);
        if (!justReactivated) {
          return this.log(
            m,
            `left alone: suspended in Google but "${m.status}" in the table`,
            "info",
            `Set the row to "suspended" (deleted in 2 weeks) or switch it to "active" again to unsuspend. Before the first real run, use import_suspended.`,
          );
        }
        if (this.dryRun) this.log(m, "unsuspend (switched back to active)");
        else {
          await setSuspended(g.id, false);
          g.suspended = false;
          this.log(m, "unsuspended (switched back to active)");
          const to = [m.robotum_email, m.personal_email].filter((x) => typeof x === "string" && x.includes("@"));
          try {
            const mail = reactivatedEmail(m);
            await sendMail(to, mail.subject, mail.html, REPLY_TO);
          } catch (e) {
            this.log(m, "reactivation email failed", "error", String(e));
          }
        }
      }

      if (m.status === "inactive") {
        const since = ts(m.inactive_since);
        if (signedIn && since !== null && lastSignIn > since) {
          if (this.dryRun) return this.log(m, "back to active (signed in again)");
          await this.update(m, { status: "active", inactive_since: null });
          return this.log(m, "back to active (signed in again)");
        }
        if (since === null) return this.warn(m, signedIn, shown); // set to inactive by hand
        if (!signedIn) {
          // Never signed in: no suspension step, straight to deletion after a week.
          if (days(since) >= RULES.deleteNeverSignedInAfterWarningDays) {
            return this.startDeletion(m, g, "never signed in, no sign-in within a week of the warning");
          }
          return;
        }
        if (days(since) >= RULES.suspendAfterWarningDays) {
          return this.suspend(m, g, "no sign-in within a month of the warning", signedIn, shown);
        }
        return;
      }

      // active
      if (idle >= (signedIn ? RULES.warnAfterDays : RULES.warnNeverSignedInDays)) {
        return this.warn(m, signedIn, shown);
      }
      return;
    }

    if (m.status === "suspended") {
      if (!g.suspended || !m.suspended_at) {
        // set to suspended by hand in the table
        return this.suspend(m, g, "set to suspended in the table", signedIn, shown);
      }
      if (days(ts(m.suspended_at)!) >= RULES.deleteAfterSuspensionDays) {
        return this.startDeletion(m, g, "suspended for 2 weeks");
      }
    }
  }
}

// ---------- handler ----------

const HANDLED = ["active", "inactive", "suspended"];

Deno.serve(async (req) => {
  if (req.headers.get("x-cron-secret") !== CRON_SECRET) return json({ error: "unauthorized" }, 401);

  const body = await req.json().catch(() => ({}));
  const dryRun = body.dry_run === true;
  const testId = body.test_member_id ? String(body.test_member_id) : null;
  const importSuspended = body.import_suspended === true;
  const maxActions = Number.isInteger(body.max_actions) ? body.max_actions : DEFAULT_MAX_ACTIONS;

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const run = new Run(db, dryRun, maxActions);

  let query = db.from("members_personal").select("*").in("status", HANDLED).not("robotum_email", "is", null);
  if (testId) query = query.eq("id", testId);
  const { data: members, error } = await query;
  if (error) return json({ error: `Supabase: ${error.message}` }, 500);
  if (testId && !members?.length) {
    return json({ error: "test member not found (needs status active/inactive/suspended and a robotum_email)" }, 404);
  }

  // One list call for everyone. In test mode, only the test account.
  let googleUsers: Map<string, GUser>;
  try {
    if (testId) {
      const g = await getGoogleUser(members![0].robotum_email);
      googleUsers = new Map(g ? [[g.primaryEmail.toLowerCase(), g]] : []);
    } else {
      googleUsers = await listGoogleUsers();
    }
  } catch (e) {
    return json({ error: `Google user list failed, nothing changed: ${e}` }, 500);
  }

  for (const m of members!) {
    const email = String(m.robotum_email).toLowerCase();
    try {
      if (PROTECTED.has(email)) continue;
      let g = googleUsers.get(email) ?? null;

      if (!g) {
        g = await getGoogleUser(email); // double-check before calling it gone
        if (!g) {
          if (!dryRun) {
            await run.update(m, { status: "deleted", deleted_at: iso(run.now) });
            run.addOffboarding(m);
          }
          run.log(m, "marked as deleted", "change", "Google account doesn't exist anymore");
          continue;
        }
      }
      if (g.isAdmin || g.isDelegatedAdmin) continue;

      // Sync the sign-in data (skipped in test mode so your manual dates stick)
      if (!testId) {
        const patch: Row = {};
        const lastLogin = iso(ts(g.lastLoginTime));
        const created = iso(ts(g.creationTime));
        if (lastLogin !== iso(ts(m.last_sign_in))) patch.last_sign_in = lastLogin;
        if (created !== iso(ts(m.google_created_at))) patch.google_created_at = created;
        if (Object.keys(patch).length) await run.update(m, patch);
      }

      if (m.lifecycle_exempt === true) continue;

      if (importSuspended) {
        if (g.suspended && m.status !== "suspended" && !m.reactivated_at) {
          // The 14 days start today, and they get the suspension email.
          const lastSignIn = ts(m.last_sign_in);
          const shown = lastSignIn ?? ts(m.google_created_at) ?? ts(m.created_at) ?? run.now;
          await run.suspend(m, g, "imported: already suspended in Google", lastSignIn !== null, shown);
        }
        continue;
      }

      await run.processMember(m, g);
    } catch (e) {
      run.log(m, "error", "error", String(e));
    }
  }

  // Small Drive transfers finish within seconds: try to delete those in this run already.
  if (run.startedDeletions.length) {
    await new Promise((r) => setTimeout(r, 20_000));
    for (const { m, g } of run.startedDeletions) {
      try {
        await run.finishDeletion(m, g);
      } catch (e) {
        run.log(m, "error", "error", String(e));
      }
    }
  }

  const summary = {
    dry_run: dryRun,
    test_member_id: testId,
    import_suspended: importSuspended,
    members_checked: members!.length,
    actions_used: `${run.actions}/${maxActions}`,
    remove_from_slack_and_notion: run.offboard,
    report: run.report,
  };

  // Report whenever something happened (always for dry runs and tests).
  let reportEmail = "not needed (nothing happened)";
  if (run.report.length || run.offboard.length || dryRun || testId) {
    try {
      await sendMail([REPORT_TO], reportSubject(summary), reportHtml(summary));
      reportEmail = `sent to ${REPORT_TO}`;
    } catch (e) {
      reportEmail = `FAILED: ${e}`;
      console.error(`Report email failed: ${e}`);
    }
  }

  return json({ report_email: reportEmail, ...summary });
});

// ---------- report email ----------

type Summary = {
  dry_run: boolean;
  test_member_id: string | null;
  import_suspended: boolean;
  members_checked: number;
  actions_used: string;
  remove_from_slack_and_notion: { name: string; email: string }[];
  report: Entry[];
};

function reportSubject(s: Summary) {
  const tags = [s.dry_run && "DRY RUN", s.test_member_id && "TEST", s.import_suspended && "IMPORT"].filter(Boolean);
  const errors = s.report.filter((e) => e.kind === "error").length;
  const changes = s.report.filter((e) => e.kind === "change").length;
  const todo = s.remove_from_slack_and_notion.length;
  return `${tags.length ? `[${tags.join(", ")}] ` : ""}Account lifecycle: ${changes} change(s)${
    errors ? `, ${errors} error(s)` : ""
  }${todo ? `, ${todo} to remove from Slack/Notion` : ""}`;
}

function reportHtml(s: Summary) {
  const order: Entry["kind"][] = ["error", "change", "info"];
  const rows = [...s.report]
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
    .map((e) =>
      `<tr><td>${e.kind === "error" ? "⚠️" : ""}</td><td>${esc(e.email)}</td><td>${esc(e.action)}</td><td>${
        esc(e.detail ?? "")
      }</td></tr>`
    )
    .join("");
  const todo = s.remove_from_slack_and_notion
    .map((p) => `<li>${p.name ? esc(p.name) + " – " : ""}${esc(p.email)}</li>`)
    .join("");
  const todoHtml = todo
    ? `<h3>To do: remove from Slack and Notion</h3>
       <p>These Google accounts were deleted. Their Slack and Notion accounts still exist:</p>
       <ul>${todo}</ul>
       <p>Slack: Admin → Manage members → ⋮ → Deactivate account.<br>
       Notion: Settings → Members → role dropdown → Remove from workspace.</p>`
    : "";
  return `
    ${todoHtml}
    <p>Checked ${s.members_checked} members. Suspensions/deletions used: ${s.actions_used}.</p>
    ${
    rows
      ? `<table border="1" cellpadding="4" style="border-collapse:collapse">
           <tr><th></th><th>Account</th><th>Action</th><th>Details</th></tr>${rows}</table>`
      : "<p>Nothing to do.</p>"
  }`;
}

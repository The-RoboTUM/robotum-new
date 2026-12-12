// supabase/functions/member-access/index.ts
// Keeps Google Groups, Slack channels and Notion groups in line with two tables:
//   member_projects    (member_id, project_id)      → projects.group_email / slack_channel_ids
//   member_memberships (member_id, membership_type) → membership_types.group_email / slack_channel_ids
//   The Notion group is named like the project (projects.name) or the membership type.
//
// Grants   = rows in those tables with google_done / slack_done / notion_done = false
// Removals = rows in access_removals (written by the triggers in member_access.sql when a row
//            is deleted, its project/type changes, or the member's status becomes 'deleted')
//
// A removal never takes away access that another of the member's rows still gives
// (e.g. a Slack channel shared by Board and Seniors).
// Notion has no group API below the Enterprise plan, so Notion adds/removals become ONE
// to-do mail per daily run to operations@. Deleted members: "remove from the workspace".
//
// FC Isar members (members_personal.fc_isar = true) get Google Groups and Slack, but no Notion:
// Notion is skipped and marked done (no to-dos, also not when they are removed or deleted).
//
// Status: everyone except 'deleted' and 'paused' gets access. 'paused' is skipped completely
// (no adds, no removals, no alerts) until the status changes.
//
// Called with { "member_id": "...", "immediate": true } by the triggers → that member, Google + Slack only
//         with {} by the daily pg_cron job → everything open, Notion to-do mail,
//                and after 24 hours: stop retrying + alert to operations@ and Amelie.
// Add "dry_run": true to see what would happen without changing anything.
//
// Channels for ALL members (e.g. #announcements_internal, secret ALL_MEMBERS_SLACK_CHANNEL):
// every daily run compares the channel with members_personal. Everyone with status 'active'
// who is in Slack gets invited, everyone with status 'deleted' gets removed. Anyone else in the
// channel (graduated, inactive, alumni without a row, bots) is left alone.
//
// Deploy with JWT verification OFF (auth is the x-cron-secret header):
//   supabase functions deploy member-access --no-verify-jwt
//
// Secrets (Supabase → Edge Functions → Secrets):
//   SLACK_BOT_TOKEN       xoxb-...  Optional at first: without it Slack just waits (no alerts) and
//                         catches up once it's set. Bot scopes: users:read, users:read.email, channels:read, groups:read,
//                         channels:manage, channels:join, groups:write
//   ALL_MEMBERS_SLACK_CHANNEL  channel IDs for every active member, comma-separated (e.g. C0ABC123).
//                         Private channels: add the bot to them first.
//   NOTION_TOKEN          optional. Internal integration with "Read user information including email
//                         addresses". If set, Notion to-dos only list people who are actually in Notion.
//   GOOGLE_SA_EMAIL, GOOGLE_SA_PRIVATE_KEY, GOOGLE_ADMIN_SUBJECT   (same as member_creation)
//   MEMBER_ACCESS_SECRET  must match x-cron-secret in member_access.sql
//
// TEMPORARY: the cron secret is hardcoded as a fallback, like in the other functions.

import { createClient } from "npm:@supabase/supabase-js@2";
import { importPKCS8, SignJWT } from "npm:jose@5.9.6";
import { encodeBase64, encodeBase64Url } from "jsr:@std/encoding@1";

const env = (name: string, fallback = "") => Deno.env.get(name) ?? fallback;

const CRON_SECRET = env("MEMBER_ACCESS_SECRET", "c607a4c7bed11f6fc1d04b59b28f1ac480db5e855ea6feb2");
const SA_EMAIL = env("GOOGLE_SA_EMAIL", env("GOOGLE_SA_CLIENT_EMAIL"));
const SA_KEY = env("GOOGLE_SA_PRIVATE_KEY").replace(/\\n/g, "\n");
const ADMIN_SUBJECT = env("GOOGLE_ADMIN_SUBJECT");
const SLACK_TOKEN = env("SLACK_BOT_TOKEN");
const NOTION_TOKEN = env("NOTION_TOKEN");
const ALL_MEMBERS_CHANNELS = env("ALL_MEMBERS_SLACK_CHANNEL").split(",").map((c) => c.trim()).filter(Boolean);

const SENDER = "operations@robotum.info";
const TODO_TO = [SENDER, "amelie.kleber@robotum.info"];      // Notion to-dos
const ALERT_TO = [SENDER, "amelie.kleber@robotum.info"];      // "gave up after 24h"
const GIVE_UP_AFTER_HOURS = 24;

const SCOPE_GROUPS = "https://www.googleapis.com/auth/admin.directory.group.member";
const SCOPE_SEND = "https://www.googleapis.com/auth/gmail.send";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

// ---------- types ----------

type SourceTable = "member_projects" | "member_memberships";
const SOURCES: { table: SourceTable; key: string }[] = [
  { table: "member_projects", key: "project_id" },
  { table: "member_memberships", key: "membership_type" },
];

type Grant = {
  table: SourceTable;
  key: string;            // value of project_id / membership_type
  member_id: string;
  google_done: boolean;
  slack_done: boolean;
  notion_done: boolean;
  access_requested_at: string;
};

type Removal = {
  id: number;
  member_id: string;
  reason: SourceTable | "member_deleted";
  label: string | null;
  group_emails: string[];
  slack_channel_ids: string[];
  notion_groups: string[];
  google_done: boolean;
  slack_done: boolean;
  notion_done: boolean;
  created_at: string;
};

type Member = {
  id: string;
  full_name?: string | null;
  robotum_email?: string | null;
  personal_email?: string | null;
  status?: string | null;
  fc_isar?: boolean | null;
};

type Access = { label: string; groups: string[]; channels: string[]; notion: string[] };

// done = finished; open = retry (and alert after 24h); later = wait without alert (Slack app not set up yet)
type Step = { state: "done" | "open" | "later"; msg?: string };

// ---------- helpers ----------

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { "Content-Type": "application/json" } });

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const list = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const memberName = (m: Member) => str(m.full_name) || str(m.robotum_email) || String(m.id);
const minus = (a: string[], b: Set<string>) => a.filter((x) => !b.has(x.toLowerCase()));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function safe(fn: () => Promise<Step>): Promise<Step> {
  try {
    return await fn();
  } catch (e) {
    console.error(e);
    return { state: "open", msg: String(e) };
  }
}

// Retries on 429 and temporary 5xx errors.
async function fetchWithRetry(url: string, init: RequestInit = {}, maxAttempts = 5): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, init);
    if (![429, 500, 502, 503, 504].includes(res.status) || attempt === maxAttempts) return res;
    const retryAfter = Number(res.headers.get("retry-after"));
    const wait = retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** (attempt - 1) + Math.random() * 1000;
    await res.body?.cancel();
    console.log(`${res.status} from ${new URL(url).host}, retry ${attempt} in ${Math.round(wait)}ms`);
    await sleep(wait);
  }
}

// ---------- Google ----------

const tokenCache = new Map<string, string>();

async function googleToken(subject: string, scope: string): Promise<string> {
  const cacheKey = `${subject}|${scope}`;
  const cached = tokenCache.get(cacheKey);
  if (cached) return cached;

  const key = await importPKCS8(SA_KEY, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope })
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
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Google token error (${scope}): ${JSON.stringify(data)}`);
  tokenCache.set(cacheKey, data.access_token);
  return data.access_token;
}

const groupMembersUrl = (group: string) =>
  `https://admin.googleapis.com/admin/directory/v1/groups/${encodeURIComponent(group)}/members`;

async function googleAdd(groups: string[], m: Member, dryRun: boolean): Promise<Step> {
  if (groups.length === 0) return { state: "done" };
  if (!m.robotum_email) return { state: "open", msg: "no Google account yet" };
  if (dryRun) return { state: "open", msg: `would add to ${groups.join(", ")}` };

  const token = await googleToken(ADMIN_SUBJECT, SCOPE_GROUPS);
  const problems: string[] = [];
  for (const group of groups) {
    const res = await fetchWithRetry(groupMembersUrl(group), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email: m.robotum_email, role: "MEMBER" }),
    });
    if (res.ok || res.status === 409) { await res.body?.cancel(); continue; } // 409 = already a member
    problems.push(res.status === 404 ? `${group} not found` : `${group}: ${res.status} ${await res.text()}`);
  }
  return problems.length ? { state: "open", msg: problems.join("; ") } : { state: "done", msg: `added to ${groups.join(", ")}` };
}

async function googleRemove(groups: string[], m: Member, dryRun: boolean): Promise<Step> {
  if (groups.length === 0) return { state: "done" };
  if (!m.robotum_email) return { state: "done", msg: "no Google account" };
  if (dryRun) return { state: "open", msg: `would remove from ${groups.join(", ")}` };

  const token = await googleToken(ADMIN_SUBJECT, SCOPE_GROUPS);
  const problems: string[] = [];
  for (const group of groups) {
    const res = await fetchWithRetry(`${groupMembersUrl(group)}/${encodeURIComponent(m.robotum_email)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    // 404 = not in the group (anymore), or the account/group is already gone
    if (res.ok || res.status === 404) { await res.body?.cancel(); continue; }
    problems.push(`${group}: ${res.status} ${await res.text()}`);
  }
  return problems.length ? { state: "open", msg: problems.join("; ") } : { state: "done", msg: `removed from ${groups.join(", ")}` };
}

async function sendMail(to: string[], subject: string, html: string) {
  const mime = [
    `From: roboTUM <${SENDER}>`,
    `To: ${to.join(", ")}`,
    `Subject: =?UTF-8?B?${encodeBase64(new TextEncoder().encode(subject))}?=`,
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=UTF-8",
    "",
    html,
  ].join("\r\n");

  const token = await googleToken(SENDER, SCOPE_SEND);
  const res = await fetchWithRetry(`https://gmail.googleapis.com/gmail/v1/users/${SENDER}/messages/send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: encodeBase64Url(new TextEncoder().encode(mime)) }),
  });
  if (!res.ok) throw new Error(`Gmail send error: ${await res.text()}`);
}

// ---------- Slack ----------

// deno-lint-ignore no-explicit-any
async function slack(method: string, params: Record<string, string>): Promise<any> {
  const res = await fetchWithRetry(`https://slack.com/api/${method}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${SLACK_TOKEN}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  return await res.json();
}

const slackIdCache = new Map<string, string | null>();

// Looks the person up by their roboTUM address, then their private one. null = not in Slack.
async function slackUserId(m: Member): Promise<string | null> {
  for (const email of [m.robotum_email, m.personal_email].map(str).filter(Boolean)) {
    const key = email.toLowerCase();
    if (!slackIdCache.has(key)) {
      const r = await slack("users.lookupByEmail", { email: key });
      if (r.ok) slackIdCache.set(key, r.user.id);
      else if (r.error === "users_not_found") slackIdCache.set(key, null);
      else throw new Error(`Slack users.lookupByEmail: ${r.error}`);
    }
    const id = slackIdCache.get(key);
    if (id) return id;
  }
  return null;
}

// The bot can only invite to / remove from channels it's in. Public channels it joins itself.
// Returns null if the bot is in the channel, otherwise what's wrong.
const botChannelCache = new Map<string, Promise<string | null>>();
function ensureBotInChannel(channel: string): Promise<string | null> {
  if (!botChannelCache.has(channel)) {
    botChannelCache.set(channel, (async () => {
      const info = await slack("conversations.info", { channel });
      if (!info.ok) return `${channel}: ${info.error}`;
      if (info.channel.is_member) return null;
      if (info.channel.is_archived) return `${channel}: channel is archived`;
      if (info.channel.is_private) return `${channel}: bot isn't in this private channel (add it in Slack)`;
      const joined = await slack("conversations.join", { channel });
      return joined.ok ? null : `${channel}: bot couldn't join (${joined.error})`;
    })());
  }
  return botChannelCache.get(channel)!;
}

async function slackInvite(channels: string[], m: Member, dryRun: boolean): Promise<Step> {
  if (channels.length === 0) return { state: "done" };
  if (!SLACK_TOKEN) return { state: "later", msg: "Slack app not set up yet" };
  const uid = await slackUserId(m);
  if (!uid) return { state: "open", msg: "hasn't joined Slack yet" };
  if (dryRun) return { state: "open", msg: `would invite to ${channels.join(", ")}` };

  const problems: string[] = [];
  for (const channel of channels) {
    const botProblem = await ensureBotInChannel(channel);
    if (botProblem) { problems.push(botProblem); continue; }
    const r = await slack("conversations.invite", { channel, users: uid });
    if (r.ok || r.error === "already_in_channel") continue; // already in it = fine, nothing happens
    problems.push(`${channel}: ${r.error}`);
  }
  return problems.length ? { state: "open", msg: problems.join("; ") } : { state: "done", msg: `invited to ${channels.join(", ")}` };
}

async function slackRemove(channels: string[], m: Member, dryRun: boolean): Promise<Step> {
  if (channels.length === 0) return { state: "done" };
  if (!SLACK_TOKEN) return { state: "later", msg: "Slack app not set up yet" };
  const uid = await slackUserId(m);
  if (!uid) return { state: "done", msg: "not in Slack" };
  if (dryRun) return { state: "open", msg: `would remove from ${channels.join(", ")}` };

  const problems: string[] = [];
  for (const channel of channels) {
    const botProblem = await ensureBotInChannel(channel);
    if (botProblem) { problems.push(botProblem); continue; }
    const r = await slack("conversations.kick", { channel, user: uid });
    // not_in_channel = they already left (the bot is in the channel, checked above)
    if (r.ok || r.error === "not_in_channel") continue;
    if (r.error === "cant_kick_from_general") continue; // nobody can be removed from #general
    problems.push(`${channel}: ${r.error}`);
  }
  return problems.length ? { state: "open", msg: problems.join("; ") } : { state: "done", msg: `removed from ${channels.join(", ")}` };
}

// ---------- Slack: channels for all members ----------

// email (lowercase) → Slack user ID, for everyone in the workspace (one paginated call).
async function slackUsersByEmail(): Promise<Map<string, string>> {
  const byEmail = new Map<string, string>();
  let cursor = "";
  do {
    const r = await slack("users.list", { limit: "200", ...(cursor ? { cursor } : {}) });
    if (!r.ok) throw new Error(`Slack users.list: ${r.error}`);
    for (const u of r.members) {
      if (u.deleted || u.is_bot || !u.profile?.email) continue;
      byEmail.set(String(u.profile.email).toLowerCase(), u.id);
    }
    cursor = r.response_metadata?.next_cursor ?? "";
  } while (cursor);
  return byEmail;
}

async function channelMembers(channel: string): Promise<Set<string>> {
  const ids = new Set<string>();
  let cursor = "";
  do {
    const r = await slack("conversations.members", { channel, limit: "200", ...(cursor ? { cursor } : {}) });
    if (!r.ok) throw new Error(`Slack conversations.members ${channel}: ${r.error}`);
    for (const id of r.members) ids.add(id);
    cursor = r.response_metadata?.next_cursor ?? "";
  } while (cursor);
  return ids;
}

async function syncAllMembersChannels(dryRun: boolean): Promise<Record<string, unknown>> {
  if (ALL_MEMBERS_CHANNELS.length === 0) return { skipped: "ALL_MEMBERS_SLACK_CHANNEL not set" };
  if (!SLACK_TOKEN) return { skipped: "Slack app not set up yet" };

  const { data, error } = await supabase.from("members_personal")
    .select("id, full_name, robotum_email, personal_email, status")
    .in("status", ["active", "deleted"]);
  if (error) throw new Error(`DB read members_personal: ${error.message}`);

  const byEmail = await slackUsersByEmail();
  const slackIdOf = (m: Member) =>
    [m.robotum_email, m.personal_email].map(str).filter(Boolean)
      .map((e) => byEmail.get(e.toLowerCase())).find(Boolean);

  const active = new Map<string, Member>();   // Slack ID → member
  const deleted = new Map<string, Member>();
  for (const m of (data ?? []) as Member[]) {
    const id = slackIdOf(m);
    if (id) (m.status === "active" ? active : deleted).set(id, m);
  }
  for (const id of active.keys()) deleted.delete(id); // same Slack account on an active row wins

  const result: Record<string, unknown> = {};
  for (const channel of ALL_MEMBERS_CHANNELS) {
    try {
      const botProblem = await ensureBotInChannel(channel);
      if (botProblem) { result[channel] = `FAILED: ${botProblem}`; continue; }

      const current = await channelMembers(channel);
      const toAdd = [...active.keys()].filter((id) => !current.has(id));
      const toRemove = [...deleted.keys()].filter((id) => current.has(id));
      const names = (ids: string[], from: Map<string, Member>) => ids.map((id) => memberName(from.get(id)!));

      if (dryRun) {
        result[channel] = { would_add: names(toAdd, active), would_remove: names(toRemove, deleted) };
        continue;
      }

      const problems: string[] = [];
      // up to 100 per call; force = skip single invalid users instead of failing the whole batch
      for (let i = 0; i < toAdd.length; i += 100) {
        const r = await slack("conversations.invite", { channel, users: toAdd.slice(i, i + 100).join(","), force: "true" });
        if (!r.ok && r.error !== "already_in_channel") problems.push(`invite: ${r.error}`);
      }
      for (const id of toRemove) {
        const r = await slack("conversations.kick", { channel, user: id });
        if (!r.ok && r.error !== "not_in_channel") problems.push(`remove ${memberName(deleted.get(id)!)}: ${r.error}`);
      }
      result[channel] = {
        added: names(toAdd, active),
        removed: names(toRemove, deleted),
        ...(problems.length ? { problems } : {}),
      };
    } catch (e) {
      console.error(e);
      result[channel] = `FAILED: ${String(e)}`;
    }
  }
  return result;
}

// ---------- Notion ----------

let notionEmailsPromise: Promise<Set<string>> | null = null;

// Everyone in the Notion workspace (this endpoint works on every plan).
function notionEmails(): Promise<Set<string>> {
  notionEmailsPromise ??= (async () => {
    const emails = new Set<string>();
    let cursor: string | undefined;
    do {
      const url = new URL("https://api.notion.com/v1/users");
      url.searchParams.set("page_size", "100");
      if (cursor) url.searchParams.set("start_cursor", cursor);
      const res = await fetchWithRetry(url.toString(), {
        headers: { Authorization: `Bearer ${NOTION_TOKEN}`, "Notion-Version": "2022-06-28" },
      });
      if (!res.ok) throw new Error(`Notion users: ${res.status} ${await res.text()}`);
      const data = await res.json();
      for (const u of data.results) {
        if (u.type === "person" && u.person?.email) emails.add(String(u.person.email).toLowerCase());
      }
      cursor = data.has_more ? data.next_cursor : undefined;
    } while (cursor);
    return emails;
  })();
  return notionEmailsPromise;
}

// true / false, or null when there's no NOTION_TOKEN to check with
async function inNotion(m: Member): Promise<boolean | null> {
  if (!NOTION_TOKEN) return null;
  const emails = await notionEmails();
  return [m.robotum_email, m.personal_email].map(str).some((e) => e && emails.has(e.toLowerCase()));
}

type NotionTodo =
  | { kind: "add"; m: Member; groups: string[]; label: string; mark: () => Promise<void> }
  | { kind: "remove"; m: Member; groups: string[]; label: string; mark: () => Promise<void> }
  | { kind: "workspace"; m: Member; groups: string[]; label: string; mark: () => Promise<void> };

function notionTodoHtml(todos: NotionTodo[]): string {
  const who = (m: Member) => `${esc(memberName(m))} (${esc(str(m.robotum_email) || str(m.personal_email))})`;
  const section = (title: string, items: string[]) =>
    items.length ? `<p><b>${title}</b></p><ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>` : "";

  return `
    <p>Notion to-dos (Notion → Settings → People):</p>
    ${section("Add to group", todos.filter((t) => t.kind === "add")
      .map((t) => `${who(t.m)} → ${esc(t.groups.join(", "))} <i>(${esc(t.label)})</i>`))}
    ${section("Remove from group", todos.filter((t) => t.kind === "remove")
      .map((t) => `${who(t.m)} ✕ ${esc(t.groups.join(", "))} <i>(${esc(t.label)})</i>`))}
    ${section("Remove from the workspace (member deleted)", todos.filter((t) => t.kind === "workspace")
      .map((t) => who(t.m)))}
    <p>Google Groups and Slack are handled automatically.</p>`;
}

function giveUpHtml(items: { what: string; note: string; restart: string }[]): string {
  return `
    <p>These are still not done after ${GIVE_UP_AFTER_HOURS} hours, so the automatic retries have stopped:</p>
    <ul>${items.map((i) => `
      <li><b>${esc(i.what)}</b><br>${esc(i.note)}<br><code>${esc(i.restart)}</code></li>`).join("")}</ul>
    <p>Fix the cause, then run the line under it in the Supabase SQL Editor to start the retries again.</p>`;
}

// ---------- data ----------

async function loadAll(memberId?: string) {
  const grants: Grant[] = [];
  for (const { table, key } of SOURCES) {
    let q = supabase.from(table)
      .select(`member_id, ${key}, google_done, slack_done, notion_done, access_requested_at`)
      .eq("access_gave_up", false)
      .or("google_done.eq.false,slack_done.eq.false,notion_done.eq.false");
    if (memberId) q = q.eq("member_id", memberId);
    const { data, error } = await q;
    if (error) throw new Error(`DB read ${table}: ${error.message}`);
    // deno-lint-ignore no-explicit-any
    for (const r of (data ?? []) as any[]) grants.push({ ...r, table, key: String(r[key]) });
  }

  let rq = supabase.from("access_removals").select("*")
    .eq("gave_up", false)
    .or("google_done.eq.false,slack_done.eq.false,notion_done.eq.false")
    .order("id");
  if (memberId) rq = rq.eq("member_id", memberId);
  const { data: removalData, error: rErr } = await rq;
  if (rErr) throw new Error(`DB read access_removals: ${rErr.message}`);
  const removals = (removalData ?? []) as Removal[];

  const memberIds = [...new Set([...grants.map((g) => String(g.member_id)), ...removals.map((r) => String(r.member_id))])];

  const [membersRes, projectsRes, typesRes] = await Promise.all([
    memberIds.length
      ? supabase.from("members_personal").select("id, full_name, robotum_email, personal_email, status, fc_isar").in("id", memberIds)
      : Promise.resolve({ data: [], error: null }),
    supabase.from("projects").select("*"),
    supabase.from("membership_types").select("*"),
  ]);
  if (membersRes.error) throw new Error(`DB read members_personal: ${membersRes.error.message}`);
  if (projectsRes.error) throw new Error(`DB read projects: ${projectsRes.error.message}`);
  if (typesRes.error) throw new Error(`DB read membership_types: ${typesRes.error.message}`);

  // Everything the members with a pending removal still have (so shared access isn't removed)
  const currentRows = new Map<string, { table: SourceTable; key: string }[]>();
  const removalMembers = [...new Set(removals.map((r) => String(r.member_id)))];
  if (removalMembers.length) {
    for (const { table, key } of SOURCES) {
      const { data, error } = await supabase.from(table).select(`member_id, ${key}`).in("member_id", removalMembers);
      if (error) throw new Error(`DB read ${table}: ${error.message}`);
      // deno-lint-ignore no-explicit-any
      for (const r of (data ?? []) as any[]) {
        const id = String(r.member_id);
        currentRows.set(id, [...(currentRows.get(id) ?? []), { table, key: String(r[key]) }]);
      }
    }
  }

  return {
    grants,
    removals,
    // deno-lint-ignore no-explicit-any
    members: new Map(((membersRes.data ?? []) as Member[]).map((m: any) => [String(m.id), m as Member])),
    // deno-lint-ignore no-explicit-any
    projects: new Map(((projectsRes.data ?? []) as any[]).map((p) => [String(p.id), p])),
    // deno-lint-ignore no-explicit-any
    types: new Map(((typesRes.data ?? []) as any[]).map((t) => [String(t.membership_type), t])),
    currentRows,
  };
}

type Ctx = Awaited<ReturnType<typeof loadAll>>;

// What a project / membership type gives. null = project not found.
function accessFor(ctx: Ctx, table: SourceTable, key: string): Access | null {
  if (table === "member_projects") {
    const p = ctx.projects.get(key);
    if (!p) return null;
    const name = str(p.name) || str(p.title);
    return {
      label: name || key,
      groups: str(p.group_email) ? [str(p.group_email)] : [],
      channels: list(p.slack_channel_ids),
      notion: name ? [name] : [], // Notion group = project name
    };
  }
  const t = ctx.types.get(key);
  if (!t) return { label: key, groups: [], channels: [], notion: [] }; // type without access
  return {
    label: key,
    groups: str(t.group_email) ? [str(t.group_email)] : [],
    channels: list(t.slack_channel_ids),
    notion: [key], // Notion group = membership type
  };
}

function stillHas(ctx: Ctx, memberId: string) {
  const groups = new Set<string>(), channels = new Set<string>(), notion = new Set<string>();
  for (const r of ctx.currentRows.get(memberId) ?? []) {
    const a = accessFor(ctx, r.table, r.key);
    a?.groups.forEach((x) => groups.add(x.toLowerCase()));
    a?.channels.forEach((x) => channels.add(x.toLowerCase()));
    a?.notion.forEach((x) => notion.add(x.toLowerCase()));
  }
  return { groups, channels, notion };
}

async function updateGrant(g: Grant, fields: Record<string, unknown>) {
  const { error } = await supabase.from(g.table).update(fields).eq("member_id", g.member_id).eq(sourceKey(g.table), g.key);
  if (error) throw new Error(`DB update ${g.table}: ${error.message}`);
}

async function updateRemoval(r: Removal, fields: Record<string, unknown>) {
  const { error } = await supabase.from("access_removals").update(fields).eq("id", r.id);
  if (error) throw new Error(`DB update access_removals: ${error.message}`);
}

const sourceKey = (table: SourceTable) => SOURCES.find((s) => s.table === table)!.key;

// ---------- main ----------

async function run(opts: { memberId?: string; immediate: boolean; dryRun: boolean }) {
  const ctx = await loadAll(opts.memberId);
  const cutoff = Date.now() - GIVE_UP_AFTER_HOURS * 3600 * 1000;
  const canGiveUp = !opts.immediate;
  const now = new Date().toISOString();

  const report: Record<string, unknown>[] = [];
  const todos: NotionTodo[] = [];
  const gaveUp: { what: string; note: string; restart: string }[] = [];

  // --- grants ---
  for (const g of ctx.grants) {
    const m = ctx.members.get(String(g.member_id));
    const access = accessFor(ctx, g.table, g.key);
    const entry: Record<string, unknown> = { grant: `${g.table} ${g.key}`, member: m?.robotum_email ?? g.member_id };
    report.push(entry);

    const fields: Record<string, unknown> = { access_last_try: now };
    const notes: string[] = [];
    let open = false;

    if (!m) { notes.push("member not found"); open = true; }
    // Everyone except deleted/paused gets access (graduated → Alumni, inactive, suspended, ...).
    // Paused: skipped without alert, picked up again once the status changes.
    else if (m.status === "paused") { notes.push("member is paused: skipped"); }
    else if (m.status === "deleted") { notes.push("member is deleted"); open = true; }
    else if (!access) { notes.push("project not found"); open = true; }
    else {
      if (!g.google_done) {
        const s = await safe(() => googleAdd(access.groups, m, opts.dryRun));
        entry.google = s.msg;
        if (s.state === "done") fields.google_done = true; else { open = true; notes.push(`Google: ${s.msg}`); }
      }
      const fcIsar = m.fc_isar === true; // FC Isar: no Notion
      if (!g.slack_done) {
        const s = await safe(() => slackInvite(access.channels, m, opts.dryRun));
        entry.slack = s.msg;
        if (s.state === "done") fields.slack_done = true;
        else if (s.state === "later") notes.push(`Slack: ${s.msg}`);
        else { open = true; notes.push(`Slack: ${s.msg}`); }
      }
      if (!g.notion_done && fcIsar) {
        fields.notion_done = true;
        entry.notion = "skipped (FC Isar)";
      } else if (!g.notion_done && !opts.immediate) {
        if (access.notion.length === 0) fields.notion_done = true;
        else if (!m.robotum_email) { open = true; notes.push("Notion: no Google account yet"); }
        else {
          const joined = await inNotion(m).catch((e) => { notes.push(`Notion: ${e}`); return false; });
          if (joined === false) { open = true; notes.push("Notion: hasn't joined Notion yet"); }
          else {
            entry.notion = `to-do: add to ${access.notion.join(", ")}`;
            todos.push({ kind: "add", m, groups: access.notion, label: access.label, mark: () => updateGrant(g, { notion_done: true }) });
          }
        }
      } else if (!g.notion_done) open = true;
    }

    fields.access_note = notes.join(" | ") || null;
    entry.result = open ? `open: ${notes.join(" | ") || "waiting"}` : notes.length ? notes.join(" | ") : "done";
    if (open && canGiveUp && new Date(g.access_requested_at).getTime() < cutoff) {
      fields.access_gave_up = true;
      entry.gave_up = true;
      gaveUp.push({
        what: `Add ${m ? memberName(m) : g.member_id} – ${access?.label ?? g.key}`,
        note: notes.join(" | ") || "still open",
        restart: `update public.${g.table} set access_gave_up = false, access_requested_at = now() ` +
          `where member_id = '${g.member_id}' and ${sourceKey(g.table)} = '${g.key}';`,
      });
    }
    if (!opts.dryRun) await updateGrant(g, fields);
  }

  // --- removals ---
  for (const r of ctx.removals) {
    const m = ctx.members.get(String(r.member_id));
    const entry: Record<string, unknown> = { removal: `${r.reason} ${r.label ?? ""}`.trim(), member: m?.robotum_email ?? r.member_id };
    report.push(entry);

    const fields: Record<string, unknown> = { last_try: now };
    const notes: string[] = [];
    let open = false;

    if (!m) {
      Object.assign(fields, { google_done: true, slack_done: true, notion_done: true, note: "member not found" });
      if (!opts.dryRun) await updateRemoval(r, fields);
      continue;
    }

    if (m.status === "paused" && r.reason !== "member_deleted") {
      entry.result = "member is paused: skipped";
      if (!opts.dryRun) await updateRemoval(r, { last_try: now, note: "member is paused: skipped" });
      continue;
    }

    const deleted = r.reason === "member_deleted" || m.status === "deleted";
    const keep = deleted
      ? { groups: new Set<string>(), channels: new Set<string>(), notion: new Set<string>() }
      : stillHas(ctx, String(r.member_id));
    const groups = minus(r.group_emails ?? [], keep.groups);
    const channels = minus(r.slack_channel_ids ?? [], keep.channels);
    const notionGroups = minus(r.notion_groups ?? [], keep.notion);

    if (!r.google_done) {
      const s = await safe(() => googleRemove(groups, m, opts.dryRun));
      entry.google = s.msg;
      if (s.state === "done") fields.google_done = true; else { open = true; notes.push(`Google: ${s.msg}`); }
    }
    const fcIsar = m.fc_isar === true; // FC Isar: never added to Notion by us, nothing to remove
    if (!r.slack_done) {
      const s = await safe(() => slackRemove(channels, m, opts.dryRun));
      entry.slack = s.msg;
      if (s.state === "done") fields.slack_done = true;
      else if (s.state === "later") notes.push(`Slack: ${s.msg}`);
      else { open = true; notes.push(`Slack: ${s.msg}`); }
    }
    if (!r.notion_done && fcIsar) {
      fields.notion_done = true;
      entry.notion = "skipped (FC Isar)";
    } else if (!r.notion_done && !opts.immediate) {
      if (!deleted && notionGroups.length === 0) fields.notion_done = true;
      else {
        const joined = await inNotion(m).catch((e) => { notes.push(`Notion: ${e}`); return null; });
        if (joined === false) fields.notion_done = true; // not in Notion: nothing to remove
        else {
          const kind = deleted ? "workspace" : "remove";
          entry.notion = deleted ? "to-do: remove from workspace" : `to-do: remove from ${notionGroups.join(", ")}`;
          todos.push({ kind, m, groups: notionGroups, label: r.label ?? "", mark: () => updateRemoval(r, { notion_done: true }) });
        }
      }
    } else if (!r.notion_done) open = true;

    fields.note = notes.join(" | ") || null;
    entry.result = open ? `open: ${notes.join(" | ") || "waiting"}` : notes.length ? notes.join(" | ") : "done";
    if (open && canGiveUp && new Date(r.created_at).getTime() < cutoff) {
      fields.gave_up = true;
      entry.gave_up = true;
      gaveUp.push({
        what: `Remove ${memberName(m)} – ${r.reason === "member_deleted" ? "member deleted" : r.label ?? ""}`,
        note: notes.join(" | ") || "still open",
        restart: `update public.access_removals set gave_up = false, created_at = now() where id = ${r.id};`,
      });
    }
    if (!opts.dryRun) await updateRemoval(r, fields);
  }

  // --- one Notion to-do mail ---
  if (todos.length) {
    if (opts.dryRun) report.push({ notion_todo_mail: `would list ${todos.length} item(s)` });
    else {
      try {
        await sendMail(TODO_TO, `Notion: ${todos.length} to-do(s)`, notionTodoHtml(todos));
        for (const t of todos) await t.mark();
        report.push({ notion_todo_mail: `sent (${todos.length})` });
      } catch (e) {
        console.error(e);
        report.push({ notion_todo_mail: `FAILED: ${String(e)}` }); // stays open, next run tries again
      }
    }
  }

  // --- channels for all members (full daily run only) ---
  if (!opts.immediate && !opts.memberId) {
    try {
      report.push({ all_members_channels: await syncAllMembersChannels(opts.dryRun) });
    } catch (e) {
      console.error(e);
      report.push({ all_members_channels: `FAILED: ${String(e)}` });
    }
  }

  // --- alert after 24h ---
  if (gaveUp.length && !opts.dryRun) {
    try {
      await sendMail(ALERT_TO, `Member access: ${gaveUp.length} item(s) not done after ${GIVE_UP_AFTER_HOURS}h`, giveUpHtml(gaveUp));
    } catch (e) {
      console.error(e);
      report.push({ alert_mail: `FAILED: ${String(e)}` });
    }
  }

  return report;
}

Deno.serve(async (req) => {
  if (req.headers.get("x-cron-secret") !== CRON_SECRET) return json({ error: "unauthorized" }, 401);

  const body = await req.json().catch(() => ({}));
  const opts = {
    memberId: body.member_id ? String(body.member_id) : undefined,
    immediate: body.immediate === true,
    dryRun: body.dry_run === true,
  };

  try {
    const report = await run(opts);
    return json({ ...opts, items: report.length, report });
  } catch (e) {
    console.error(e);
    return json({ error: String(e) }, 500);
  }
});

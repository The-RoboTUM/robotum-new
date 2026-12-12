// supabase/functions/send-workspace-invite/index.ts
// Called every 10 minutes per waiting member by the pg_cron job "invite-<id>".
// 1. Checks whether the member's @robotum.info mailbox is ready
// 2. If yes: sends the Notion + Slack invite mail and sets invite_sent = true
// 3. mode "give_up" (after 24h): tries once more, otherwise alerts operations@
// FC Isar members (fc_isar = true, address @fcisar.de) get the Slack link only, no Notion.
//
// Deploy with JWT verification OFF (auth is the x-cron-secret header):
//   supabase functions deploy send-workspace-invite --no-verify-jwt
// or in the dashboard: function → Settings → turn off "Verify JWT".
//
// TEMPORARY: secrets are hardcoded as fallbacks. Once the admin has created the
// Supabase secrets, delete the fallback values. Deno.env already takes precedence.

import { createClient } from "npm:@supabase/supabase-js@2";
import { importPKCS8, SignJWT } from "npm:jose@5.9.6";
import { encodeBase64, encodeBase64Url } from "jsr:@std/encoding@1";

const env = (name: string, fallback: string) => Deno.env.get(name) ?? fallback;

// Must match the x-cron-secret value in invite_job.sql
const CRON_SECRET = env("INVITE_CRON_SECRET", "cceb1d932c0df8b9ffc3d11dd63049dc7c15adb0241c4285");

// Same service account as provision-workspace-user. Copy the private key over from there.
const SA_CLIENT_EMAIL = env(
  "GOOGLE_SA_CLIENT_EMAIL",
  "robotum-operations@supabase-connect-511816.iam.gserviceaccount.com",
);
const SA_PRIVATE_KEY = env(
  "GOOGLE_SA_PRIVATE_KEY",
  "-----BEGIN PRIVATE KEY-----\nPASTE_FROM_provision-workspace-user\n-----END PRIVATE KEY-----\n",
).replace(/\\n/g, "\n");

const SENDER = "operations@robotum.info";
const NOTION_INVITE_LINK = env(
  "NOTION_INVITE_LINK",
  "https://app.notion.com/team/78647078-6181-4d27-adbc-dbad3fd77b91/join",
);
const SLACK_JOIN_URL = env(
  "SLACK_JOIN_URL",
  "https://join.slack.com/t/robotumworkspace/shared_invite/zt-4e96vsntf-oiwsCo26PwUxF~KSIdyTaw",
);

const SCOPE_SEND = "https://www.googleapis.com/auth/gmail.send";
const SCOPE_METADATA = "https://www.googleapis.com/auth/gmail.metadata"; // new: needs domain-wide delegation

// ---------- helpers ----------

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!
  );

async function googleToken(subject: string, scope: string): Promise<string> {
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
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Google token error: ${JSON.stringify(data)}`);
  return data.access_token;
}

// Ready = Gmail returns the mailbox profile when we act as the new user.
// Any error (token refused, "mail service not enabled", 4xx/5xx) = not ready yet.
async function mailboxReady(email: string): Promise<{ ready: boolean; reason?: string }> {
  try {
    const token = await googleToken(email, SCOPE_METADATA);
    const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) return { ready: true };
    return { ready: false, reason: `${res.status} ${await res.text()}` };
  } catch (e) {
    return { ready: false, reason: String(e) };
  }
}

async function sendMail(to: string, subject: string, html: string) {
  const mime = [
    `From: roboTUM <${SENDER}>`,
    `To: ${to}`,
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

function firstName(m: Record<string, unknown>): string {
  if (typeof m.first_name === "string" && m.first_name.trim()) return esc(m.first_name.trim());
  if (typeof m.full_name === "string" && m.full_name.trim()) return esc(m.full_name.trim().split(/\s+/)[0]);
  return "";
}

function inviteHtml(m: Record<string, unknown>): string {
  const name = firstName(m);
  if (m.fc_isar === true) {
    return `
    <p>Hi${name ? " " + name : ""},</p>
    <p>your account is ready. Here is the link to join our Slack:</p>
    <p><a href="${SLACK_JOIN_URL}">Join the roboTUM Slack</a></p>
    <p>Please use your @fcisar.de address, and don't forward the link.</p>
    <p>See you soon!</p>`;
  }
  return `
    <p>Hi${name ? " " + name : ""},</p>
    <p>your roboTUM account is ready. Here are the links to join our Notion and Slack:</p>
    <p><a href="${NOTION_INVITE_LINK}">Join the roboTUM Notion</a></p>
    <p><a href="${SLACK_JOIN_URL}">Join the roboTUM Slack</a></p>
    <p>Please use your @robotum.info address for both, and don't forward the links.</p>
    <p>See you soon!</p>`;
}

// ---------- handler ----------

Deno.serve(async (req) => {
  if (req.headers.get("x-cron-secret") !== CRON_SECRET) return json({ error: "unauthorized" }, 401);

  const { member_id, mode } = await req.json();
  if (!member_id) return json({ error: "member_id missing" }, 400);

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data: m, error } = await supabase
    .from("members_personal")
    .select("*")
    .eq("id", member_id)
    .single();
  if (error || !m) return json({ error: "member not found" }, 404);
  if (m.invite_sent) return json({ skipped: "already sent" });
  if (!m.robotum_email) return json({ skipped: "no robotum_email yet" });

  const check = await mailboxReady(m.robotum_email);

  if (!check.ready) {
    console.log(`Mailbox ${m.robotum_email} not ready: ${check.reason}`);

    if (mode === "give_up") {
      await sendMail(
        SENDER,
        `Invite not sent: ${m.robotum_email}`,
        `<p>The mailbox <b>${esc(m.robotum_email)}</b> still wasn't ready 24 hours after the account was created,
         so the ${m.fc_isar === true ? "Slack" : "Notion/Slack"} invite was not sent.</p>
         <p>Most likely the user has no Google Workspace license. Check in Google Admin.</p>
         <p>Last error: <code>${esc(check.reason ?? "")}</code></p>
         <p>Once fixed, restart the check in the Supabase SQL Editor:<br>
         <code>select public.schedule_invite_job('${esc(String(member_id))}');</code></p>`,
      );
      return json({ gave_up: true, reason: check.reason });
    }

    return json({ waiting: true, reason: check.reason });
  }

  const subject = m.fc_isar === true
    ? "Your invite to the roboTUM Slack"
    : "Your invites to the roboTUM Notion and Slack";
  await sendMail(m.robotum_email, subject, inviteHtml(m));

  const { error: updErr } = await supabase
    .from("members_personal")
    .update({ invite_sent: true })
    .eq("id", member_id);
  if (updErr) {
    // Mail went out but the flag didn't save: the next run would send it again.
    console.error(`Invite sent to ${m.robotum_email}, but invite_sent update failed: ${updErr.message}`);
    return json({ sent: true, flag_saved: false, error: updErr.message }, 500);
  }

  return json({ sent: true });
});

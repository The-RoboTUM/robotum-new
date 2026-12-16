// supabase/functions/certificate-notifications/index.ts
// Emails for membership certificates (migration 0015). Called by a Supabase
// Database Webhook on public.certificate_requests (INSERT + UPDATE):
//   * INSERT (pending)            -> the Board member the requester chose
//   * UPDATE to status 'signed'   -> the requester, and the member on the
//                                    certificate if a project lead asked for them
//   * INSERT (signed)             -> the member: a Board member issued and
//                                    signed it directly (migration 0016)
// Each email is sent at most once: the row is stamped (board_notified_at /
// requester_notified_at) before sending and un-stamped if sending fails, so a
// duplicate delivery never sends twice and a failed one can be sent again.
// Setup: see README.md next to this file.
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
// Google Workspace service account (same secrets the other functions use).
// Mail is sent through the Gmail API as MAIL_SENDER via domain-wide delegation.
const GOOGLE_SA_EMAIL = Deno.env.get("GOOGLE_SA_EMAIL") ?? "";
const GOOGLE_SA_PRIVATE_KEY = (Deno.env.get("GOOGLE_SA_PRIVATE_KEY") ?? "").replace(/\\n/g, "\n");
const MAIL_SENDER = Deno.env.get("MAIL_SENDER") ?? "";
const WEBHOOK_SECRET = Deno.env.get("CERTIFICATE_WEBHOOK_SECRET") ?? "";
// "roboTUM <noreply@robotum.info>" or a bare address. The address part is the
// mailbox the service account impersonates.
const SENDER_ADDRESS = (MAIL_SENDER.match(/<([^>]+)>/)?.[1] ?? MAIL_SENDER).trim();
const EMAIL_FROM = MAIL_SENDER.includes("<") ? MAIL_SENDER : `roboTUM <${SENDER_ADDRESS}>`;
const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://robotum.info").replace(/\/+$/, "");
const PAGE_URL = `${SITE_URL}/admin/membership-certification`;

type CertificateRow = {
  id: string;
  member_id: string;
  requested_by: string | null;
  requested_by_name: string | null;
  full_name: string;
  projects: string[] | null;
  role_title: string | null;
  start_month: string;
  hours_per_week: number | string;
  request_reason: string | null;
  status: string;
  signed_by: string | null;
  signer_name: string | null;
  signed_on: string | null;
  notify_board_member: string | null;
  board_notified_at: string | null;
  requester_notified_at: string | null;
};

type Member = { id: string; full_name: string | null; robotum_email: string | null };

type WebhookPayload = {
  type: "INSERT" | "UPDATE" | "DELETE";
  table: string;
  schema: string;
  record: CertificateRow | null;
  old_record: CertificateRow | null;
};

const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function monthYear(value: string | null) {
  const [y, m] = String(value ?? "").split("-").map(Number);
  return y && m ? `${MONTHS[m - 1]} ${y}` : "";
}

function longDate(value: string | null) {
  const [y, m, d] = String(value ?? "").split("-").map(Number);
  return y && m && d ? `${d} ${MONTHS[m - 1]} ${y}` : "";
}

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function membersById(ids: (string | null)[]): Promise<Map<string, Member>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const { data, error } = await db
    .from("members_personal")
    .select("id, full_name, robotum_email")
    .in("id", unique);
  if (error) throw error;
  return new Map(((data ?? []) as Member[]).map((m) => [m.id, m]));
}

// ── Gmail API via service account ────────────────────────────────────

/** Standard, padded Base64 (MIME bodies, encoded headers). */
function base64FromBytes(bytes: Uint8Array) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

/** Base64url without padding (JWT parts, Gmail `raw`). */
const base64UrlFromBytes = (bytes: Uint8Array) =>
  base64FromBytes(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const utf8 = (value: string) => new TextEncoder().encode(value);
const base64Utf8 = (value: string) => base64FromBytes(utf8(value));

async function importPrivateKey(pem: string) {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey(
    "pkcs8",
    der,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

let cachedToken: { value: string; expiresAt: number } | null = null;

/** OAuth access token for gmail.send, acting as SENDER_ADDRESS. */
async function gmailAccessToken() {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;

  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlFromBytes(utf8(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claims = base64UrlFromBytes(utf8(JSON.stringify({
    iss: GOOGLE_SA_EMAIL,
    sub: SENDER_ADDRESS,
    scope: GMAIL_SCOPE,
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })));
  const key = await importPrivateKey(GOOGLE_SA_PRIVATE_KEY);
  const signature = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, utf8(`${header}.${claims}`)),
  );
  const assertion = `${header}.${claims}.${base64UrlFromBytes(signature)}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!res.ok) throw new Error(`Google token ${res.status}: ${await res.text()}`);
  const data = await res.json();
  cachedToken = { value: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return cachedToken.value;
}

/** RFC 2047 encoded header value (for non-ASCII subjects/names). */
function encodeHeader(value: string) {
  return /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${base64Utf8(value)}?=`;
}

/** Base64 body wrapped at 76 characters, as MIME requires. */
function mimeBase64(value: string) {
  return base64Utf8(value).replace(/.{1,76}/g, "$&\r\n").trimEnd();
}

async function sendEmail({ to, subject, html, text }: {
  to: string[]; subject: string; html: string; text: string;
}) {
  const boundary = `cert-${crypto.randomUUID()}`;
  const fromName = EMAIL_FROM.match(/^(.*?)\s*</)?.[1]?.replace(/^"|"$/g, "") ?? "";
  const mime = [
    `From: ${fromName ? `${encodeHeader(fromName)} <${SENDER_ADDRESS}>` : SENDER_ADDRESS}`,
    `To: ${to.join(", ")}`,
    `Subject: ${encodeHeader(subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    mimeBase64(text),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    mimeBase64(html),
    `--${boundary}--`,
    "",
  ].join("\r\n");

  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await gmailAccessToken()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ raw: base64UrlFromBytes(utf8(mime)) }),
  });
  if (!res.ok) {
    throw new Error(`Gmail ${res.status}: ${await res.text()}`);
  }
}

/**
 * Stamp `column` (only if still empty), run `send`, un-stamp on failure.
 * Returns false when another delivery already claimed it.
 */
async function sendOnce(
  id: string,
  column: "board_notified_at" | "requester_notified_at",
  send: () => Promise<void>,
) {
  const { data, error } = await db
    .from("certificate_requests")
    .update({ [column]: new Date().toISOString() })
    .eq("id", id)
    .is(column, null)
    .select("id");
  if (error) throw error;
  if (!data?.length) return false;

  try {
    await send();
    return true;
  } catch (err) {
    await db.from("certificate_requests").update({ [column]: null }).eq("id", id);
    throw err;
  }
}

function layout(title: string, paragraphs: string[], cta: string) {
  const body = paragraphs.map((p) => `<p style="margin:0 0 14px">${p}</p>`).join("");
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f6fa;font-family:Helvetica,Arial,sans-serif;color:#111">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;padding:28px">
<h1 style="font-size:18px;margin:0 0 18px">${escapeHtml(title)}</h1>
${body}
<p style="margin:22px 0 0"><a href="${PAGE_URL}" style="display:inline-block;background:#0065bc;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-size:14px">${escapeHtml(cta)}</a></p>
<p style="margin:22px 0 0;font-size:12px;color:#666">roboTUM | Robotics Student Initiative</p>
</div></body></html>`;
}

function detailsHtml(r: CertificateRow) {
  return [
    `<strong>Name:</strong> ${escapeHtml(r.full_name)}`,
    ...(r.role_title ? [`<strong>Role:</strong> ${escapeHtml(r.role_title)}`] : []),
    ...(r.projects?.length ? [`<strong>Projects:</strong> ${escapeHtml(r.projects.join(", "))}`] : []),
    `<strong>Since:</strong> ${escapeHtml(monthYear(r.start_month))}`,
    `<strong>Hours per week:</strong> ${escapeHtml(r.hours_per_week)}`,
  ].join("<br>");
}

async function notifyBoard(r: CertificateRow) {
  const people = await membersById([r.notify_board_member]);
  const board = r.notify_board_member ? people.get(r.notify_board_member) : undefined;
  const boardEmail = board?.robotum_email;
  if (!board || !boardEmail) return "skipped: board member has no email";

  const requester = r.requested_by_name || r.full_name;
  const forSomeoneElse = r.requested_by && r.requested_by !== r.member_id;
  const subject = `Certificate request from ${requester}`;
  const intro = forSomeoneElse
    ? `${escapeHtml(requester)} requested a membership certificate for ${escapeHtml(r.full_name)} and asked you to take a look.`
    : `${escapeHtml(requester)} requested a membership certificate and asked you to take a look.`;
  const reason = r.request_reason
    ? [`<strong>Reason:</strong> ${escapeHtml(r.request_reason).replace(/\n/g, "<br>")}`]
    : [];

  const sent = await sendOnce(r.id, "board_notified_at", () =>
    sendEmail({
      to: [boardEmail],
      subject,
      html: layout(
        subject,
        [`Hi ${escapeHtml(board.full_name)},`, intro, detailsHtml(r), ...reason,
          "Any board member can review and sign it in the admin area."],
        "Review and sign",
      ),
      text: [
        `Hi ${board.full_name},`,
        "",
        forSomeoneElse
          ? `${requester} requested a membership certificate for ${r.full_name}.`
          : `${requester} requested a membership certificate.`,
        `Name: ${r.full_name}`,
        ...(r.role_title ? [`Role: ${r.role_title}`] : []),
        ...(r.projects?.length ? [`Projects: ${r.projects.join(", ")}`] : []),
        `Since: ${monthYear(r.start_month)}`,
        `Hours per week: ${r.hours_per_week}`,
        ...(r.request_reason ? [`Reason: ${r.request_reason}`] : []),
        "",
        `Review and sign: ${PAGE_URL}`,
      ].join("\n"),
    }));
  return sent ? "sent: board" : "skipped: already sent";
}

async function notifySigned(r: CertificateRow) {
  // Issued by a Board member (0016): they signed it themselves, so only the
  // member needs the email.
  const issued = Boolean(r.signed_by && r.requested_by === r.signed_by);
  const recipients = issued ? [r.member_id] : [r.requested_by, r.member_id];
  const people = await membersById(recipients);
  const to = [
    ...new Set(
      recipients
        .map((id) => (id ? people.get(id)?.robotum_email : null))
        .filter((email): email is string => Boolean(email)),
    ),
  ];
  if (to.length === 0) return "skipped: no recipient email";

  const subject = `Your roboTUM certificate for ${r.full_name} is signed`;
  const signed = [r.signer_name && `by ${r.signer_name}`, r.signed_on && `on ${longDate(r.signed_on)}`]
    .filter(Boolean)
    .join(" ");

  const sent = await sendOnce(r.id, "requester_notified_at", () =>
    sendEmail({
      to,
      subject,
      html: layout(
        subject,
        [
          "Hi,",
          `the Certificate of Membership and Contribution for ${escapeHtml(r.full_name)} has been ${issued ? "issued and " : ""}signed${signed ? ` ${escapeHtml(signed)}` : ""}.`,
          "You can download the PDF under “My requests”.",
        ],
        "Download certificate",
      ),
      text: [
        "Hi,",
        "",
        `the Certificate of Membership and Contribution for ${r.full_name} has been ${issued ? "issued and " : ""}signed${signed ? ` ${signed}` : ""}.`,
        `Download it under "My requests": ${PAGE_URL}`,
      ].join("\n"),
    }));
  return sent ? `sent: ${to.length} recipient(s)` : "skipped: already sent";
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  if (!WEBHOOK_SECRET || req.headers.get("x-webhook-secret") !== WEBHOOK_SECRET) {
    return json({ error: "unauthorized" }, 401);
  }
  if (!GOOGLE_SA_EMAIL || !GOOGLE_SA_PRIVATE_KEY || !SENDER_ADDRESS || !SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return json({ error: "function not configured" }, 500);
  }

  let payload: WebhookPayload;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "invalid json" }, 400);
  }
  if (payload.schema !== "public" || payload.table !== "certificate_requests" || !payload.record) {
    return json({ result: "ignored" });
  }

  const r = payload.record;
  try {
    if (payload.type === "INSERT" && r.status === "pending" && r.notify_board_member && !r.board_notified_at) {
      return json({ result: await notifyBoard(r) });
    }
    const becameSigned =
      (payload.type === "UPDATE" && payload.old_record?.status !== "signed") ||
      payload.type === "INSERT"; // issued by a Board member (0016)
    if (becameSigned && r.status === "signed" && !r.requester_notified_at) {
      return json({ result: await notifySigned(r) });
    }
    return json({ result: "ignored" });
  } catch (err) {
    console.error("certificate-notifications failed:", err);
    // sendOnce has released its stamp; the error shows in the webhook /
    // function logs.
    return json({ error: "sending failed" }, 500);
  }
});

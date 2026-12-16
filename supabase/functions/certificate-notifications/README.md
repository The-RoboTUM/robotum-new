# certificate-notifications

Sends the membership certificate emails (migration `0015_membership_certificates.sql`):

| When | To |
| --- | --- |
| A request is created | the Board member the requester picked (`notify_board_member`) |
| A request is signed | the requester, plus the member on the certificate if a project lead asked for them |
| A Board member issues a certificate directly (migration `0016`) | the member on the certificate |

All emails go to `members_personal.robotum_email`. They are sent through the **Gmail API** by the Google Workspace service account the other Supabase functions already use, acting as the `MAIL_SENDER` mailbox through domain-wide delegation.
Each email is sent at most once: the function stamps `board_notified_at` / `requester_notified_at` before sending, and clears the stamp again if sending fails.
The requester's "My requests" list shows these stamps.

## One-time setup

Apply migrations `0014` and then `0015` first.

### 1. Google Workspace (probably already done)
These secrets already exist in the project because other functions send mail with them:

| Secret | Used for |
| --- | --- |
| `GOOGLE_SA_EMAIL` | the service account's client email (JWT issuer) |
| `GOOGLE_SA_PRIVATE_KEY` | its private key (PEM; `\n`-escaped is fine) |
| `MAIL_SENDER` | the sender, either `noreply@robotum.info` or `roboTUM <noreply@robotum.info>`. The address part is the mailbox it sends as. |
| `GOOGLE_ADMIN_SUBJECT` | not used here (it is for the Admin SDK calls of other functions) |

The service account's domain-wide delegation, under Google Admin → Security → API controls → Domain-wide delegation, must include the scope
`https://www.googleapis.com/auth/gmail.send`. If the other mail-sending functions work, it is already there.

### 2. Secrets
Only one new secret is needed. In the Supabase dashboard, go to **Edge Functions → Secrets** and add:

| Name | Value |
| --- | --- |
| `CERTIFICATE_WEBHOOK_SECRET` | a long random string, e.g. from `openssl rand -hex 32` |
| `SITE_URL` | optional, default `https://robotum.info` (used for the link in the emails) |

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided to Edge Functions automatically.

### 3. Deploy the function
- **In the dashboard:** go to **Edge Functions → Deploy a new function → Via editor**, name it `certificate-notifications`, paste `index.ts` and deploy.
  Then, in the function's settings, turn **"Enforce JWT verification" OFF**. The function checks `x-webhook-secret` instead.
- **With the CLI:**
  ```bash
  supabase functions deploy certificate-notifications --no-verify-jwt
  ```

### 4. Database webhook
In **Database → Webhooks → Create a new hook**:
- Name: `certificate_notifications`
- Table: `public.certificate_requests`
- Events: **Insert** and **Update**
- Type: **Supabase Edge Functions**, function `certificate-notifications`, method `POST`
- HTTP header: `x-webhook-secret` = the same value as `CERTIFICATE_WEBHOOK_SECRET`

## Testing
1. Request a certificate and pick yourself (as a Board test account) or a colleague as the Board member to notify.
   The email should arrive, and the request shows "emailed" in "My requests".
2. Sign it. The requester receives the "signed" email.
3. Logs are under **Edge Functions → certificate-notifications → Logs**. Webhook calls are in the `net._http_response` table.
   A `Google token 401` / `unauthorized_client` error means the gmail.send scope is missing from the domain-wide delegation.

If the function isn't set up, everything else still works. Requests just show "email not sent yet", and board members still see every pending request on the page.

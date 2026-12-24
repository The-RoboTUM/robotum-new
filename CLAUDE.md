# CLAUDE.md - roboTUM Website

Marketing + content site for the roboTUM student robotics club (TUM). Public pages are content-driven from Supabase; a protected `/admin` area does CRUD.

## Tech stack
- **React 19** + **Vite 5** (`npm run dev | build | preview`)
- **Tailwind CSS v4** (config-light; design tokens live in `src/styles/globals.css` `@theme`)
- **React Router 7** (`react-router-dom`)
- **Supabase** (Postgres + Auth + Storage) via `@supabase/supabase-js`
- **EmailJS** (contact/partner form), **Heroicons**, **clsx**
- Hosting: **Vercel** (`vercel.json`); DNS in Wix; prod = `robotum.info`
- Tooling: **ESLint** (`npm run lint`, `lint:fix`), Prettier, Playwright + Vitest installed (no specs yet)

## Commands
```bash
npm run dev      # local dev server
npm run build    # production build - primary safety net (fails on bad @theme/@apply/imports)
npm run lint     # eslint . (no-unused-vars = warn; unused-imports = error)
```
Always run `build` + `lint` after changes. Verify mobile + desktop; verify behavior on prod (CDN caching differs from local).

## Environment
Env vars are `VITE_*` (see `.env.example`). `.env.local` is gitignored - never commit it, never hardcode keys/URLs. Supabase client: `src/lib/supabaseClient.js`.

## Directory map
```
src/
  main.jsx              # boots; Hash vs Browser router by env (subpath deploys)
  App.jsx               # all routes (lazy) + admin guard + Suspense
  styles/globals.css    # @theme tokens, surfaces, buttons, utilities, animations - design SoT
  lib/supabaseClient.js # the ONLY place Supabase is constructed
  data/                 # API layer: *Api.js + index.js barrel (import from "@data")
  hooks/                # useAsyncData (shared fetch state), useEnumOptions (DB enums), usePageTitle (title + scroll-to-top per page)
  utils/                # formatCategory, logger, date-range, scrollToSection
  components/
    ui/                 # Button, ImageFrame, ProjectCard, PartnerLogo, LinkifiedText, ScrollToHashElement
    admin/              # AdminLayout, AdminRoute, AdminListHeader, AdminPagination, AdminBanner, AdminSideCard
    sections/
      common-sections/  # Navbar, FooterSection, PageLoader, SectionLoader, NewsTicker
      <page>-sections/  # homepage-, about-us-, events-, join-us-, partners-, faqs- sections
  pages/                # one file per route (+ pages/admin/*)
supabase/migrations/    # SQL applied by hand in the Supabase SQL editor (no CLI)
```
Path aliases (`vite.config.js` + `jsconfig.json`): `@ @assets @components @pages @styles @utils @data @lib @hooks @config`. Use `@components/...` (not `@/components/...`).

**Fundraising number** (Home "Support our mission" section): hardcoded in `src/config/fundraising.js`. To update the amount raised, edit `raisedAmount` and redeploy - not stored in Supabase.

**About page history** ("Our History" timeline): chapters and hand-written milestones live in `src/config/history.js` (edit and redeploy). Founders, non-active projects (dated at `created_at` unless `HISTORY_PROJECT_DATES` overrides it; shown with a green "Completed" badge), and featured past events are merged in from Supabase by `src/utils/historyTimeline.js`.

## Data & API rules (IMPORTANT)
- **All** data access goes through `src/data/*Api.js`. **UI never calls Supabase directly** - including auth (`src/data/authApi.js` wraps `supabase.auth.*` + `profiles`).
- Normalize/shape data inside the API layer; select only needed fields (e.g. `FAQ_SELECT`), not `*`.
- Always handle `null`/`undefined`/empty defensively (`data ?? []`). Never blank UI on error.
- Use the `useAsyncData(asyncFn, deps, { errorMessage })` hook for fetch+loading+error in components.
- **Never hardcode Postgres enum values** (categories, statuses, formats). They load at runtime from the `get_enum_values` RPC - use `useEnumOptions(ENUM_TYPES.X)` for `[{value,label}]`. Labels are derived by `formatEnumLabel`, so a new DB value needs no code change. `src/data/enumsApi.js` holds the enum names, the fallbacks used before/if the fetch fails, and `ENUM_ALLOWLIST`.
- Supabase Storage is CDN-cached: upload via `storageApi.js` (unique filenames), never overwrite same URL.
- Before debugging "missing data", check the query shape **and** RLS policies (public read must be explicitly allowed).

## Routing constraints (don't break)
- Projects use query params: `/projects?type=<project_category value>` (+ `?q=`, `?tag=`), currently `technical|operations|innovation-and-entrepreneurship` but driven by the DB enum. The Navbar projects dropdown depends on this - preserve it.
- `/robocast` is a **separate page**, NOT a projects tab, and not in the navigation (the route still works for direct links).
- `/projects` lists only active (or status-less) projects, and a category with no such project is hidden from both the page tabs and the Navbar dropdown (`fetchCurrentProjectCategories`, cached per page load). Paused/completed ones appear on the About page history timeline (`/about#history`); their `/projects/:slug` pages still work.
- All routes must work on direct nav AND reload (deep links: `/events/:slug`, `/projects/:slug`).
- Use `<Link>` for internal nav, not `<a>`.
- `vercel.json` rewrites every path to `/index.html` (SPA fallback) - required for deep links and reloads; keep it.

## Design language - "refined futuristic" (dark + deliberate light accents)
Tokens + reusable classes live in `src/styles/globals.css`. **Use them; don't hardcode.**
- **Color tokens** (`@theme`): `primary secondary accent light surface-light` + elevated surfaces `base elevated-1 elevated-2 inset elevated-border`. Use `bg-elevated-1/80` etc. - do NOT paste raw navy hexes (`#0B1530`, `#0F1C3A`, …).
- **Type scale**: `--text-hero/h1/h2/text1/text2`; headings use `.heading .heading-h1/-h2`. Text color levels: heading `text-white`, body `text-white/70`, muted `text-white/50`.
- **Section surfaces**: `.section-dark-primary`, `.section-dark-secondary`, `.section-light`; wrap content in `.section-container`; heroes use `.hero-offset` / `.hero-orbit-bg`.
- **Cards**: `.card-surface` (+ `.card-surface-hover`), `.card-inset`; inputs `.field-input`; labels `.chip`; deliberate bright section `.feature-panel`. Standard card padding `p-6 sm:p-8`.
- **Buttons**: only via `Button.jsx` (variants `primary | primary-light | secondary | secondaryStatic`, sizes `sm | md | lg`) + the `.btn-*` classes. Don't invent button styles.
- **Gradients**: `.text-gradient*` for accent words/headings + `.btn-primary`. Keep brand blue→purple→cyan; use sparingly.
- **Motion**: tasteful; hero orbs + marquee + ticker kept. All animation respects the global `prefers-reduced-motion` block - don't add motion that ignores it.
- **a11y**: every interactive element needs hover + `focus-visible` (cards use `focus-within`). Mobile-first; test 320 / 768 / 1280.

## Conventions
- Reuse existing components/utilities before adding new ones; don't introduce new UI patterns without clear justification.
- Keep components small/focused; extract shared logic to `utils/` or `hooks/`.
- Log via `utils/logger.js` (silent in prod), not raw `console.*`.
- For multi-file/architectural features: plan first, implement in small verifiable steps.

## Watch-outs
- `.surface-1/.surface-2/.surface-light` are hand-written gradient classes - don't create `@theme` colors with those names (collision).
- Prettier is installed but there is no config file, no `format` script, and the repo is not uniformly formatted (several `pages/admin/*` files aren't). Don't run a blanket `prettier --write` - it reformats untouched code and buries the real diff.
- Admin auth bugs lock people out: after touching `authApi.js` / `AdminRoute` / `AdminLogin` / `AdminLayout`, manually verify login (admin in, non-admin bounced+signed-out, authed reload, logout).
- Migrations (`supabase/migrations/`) are applied by hand, so Supabase keeps no record of which ran. Several people write them in parallel:
  - **New number:** fetch the club repo's `main` first and take the next number after the highest one there *and* on your branch. Never reuse a number (0004 is already doubled).
  - **Before merging:** a PR that needs a migration says so in its description (which file, already applied or not). Apply it to Supabase **before** the code reaches `main` - prod deploys from `main`, and code that queries a missing column breaks the live site (happened with `projects.show_on_website`).
  - Write migrations to be safe to re-run (`if not exists`, `create or replace`, drop+create policies), and say in the header which migrations must run first.
  - Never rename or renumber a migration file in `main` that others may already have applied without telling them.
- Postgres cannot delete an enum value, only add and rename. `ADD VALUE ... BEFORE/AFTER` controls the order the site renders tabs/dropdowns in; `RENAME VALUE` updates existing rows automatically.
- `membership_type` is filtered by `ENUM_ALLOWLIST` (enumsApi.js): the enum contains Juniors/Seniors, but the About team grid deliberately shows only Board / Department Heads / Project Leads (allowlist order = tab order). Founders are shown in the About history timeline instead (`fetchFounders`). Adding a value there will NOT appear until the allowlist is changed. Tile subtitles come from `member_memberships.title` (Project Leads without a title fall back to project names).
- Members: `/admin/members` (Teams / Memberships / Directory tabs, `?tab=`; Directory filters by status and shows status age + lifecycle countdowns from `src/config/memberLifecycle.js`, which must mirror RULES in the `member-deactivation-lifecycle` Edge Function). "Delete" sets `members_personal.status = 'deleted'`, which DB triggers turn into a full offboarding (projects + memberships removed, Google/Slack/Notion access revoked - not reversible by changing status back); `graduated` runs `make_alumni`. Inserting a member fires the `member_creation` webhook. Public member queries exclude deleted rows. Admin write policies: migration `0005`. Admin reads the full `membership_type` list via `useEnumOptions(type, { includeAll: true })`, bypassing `ENUM_ALLOWLIST`.
- Admin access (migration `0006`): who may sign up / enter `/admin` / write is data in `public.access_grants` (area or all areas × read|write × membership_type / department_slug / member_id / project_id (0008); non-null subjects combine with AND), checked by `can_access(area, level)`; only members with status active/inactive count; `profiles.is_admin` overrides everything. Identity = confirmed login email = `members_personal.robotum_email`. Sign-up is gated server-side by the Auth hook `hook_before_user_created` - never rely on the client-side checks in `AdminSignup`. Frontend reads permissions via `fetchMyAccess()` (`my_access()` RPC; falls back to is_admin-only if the RPC is missing). Table RLS still uses `is_current_user_admin()` until per-area policies land. Grants are edited in `/admin/access` (admin-only page: `ADMIN_ONLY_PAGES` in `src/config/adminAreas.js`, data in `src/data/accessGrantsApi.js`).
- Membership certificates (`/admin/membership-certification`, migrations `0014` + `0015` + `0016`): area `certificates` (read granted to Juniors + Seniors so every member can log in and request). Board view vs requester view is decided by a `Board` membership (`is_board_member()`), **not** by grant level. All status changes go through RPCs (`create_/withdraw_/decline_/sign_certificate_request`), never direct table writes. A certificate names projects, a role, or both (0016). The role (`role_title`, "contributing as Treasurer") exists only for board members and is set server-side from their Board `member_memberships.title` ("Board Member" if empty) - never typed in; board members usually have no project. Any existing project (any status) may go on a certificate - people switch teams - and current `member_projects` are only the form's preselection; `request_reason` is optional, Board-only and never printed. Emails (requester picks a Board member to notify; requester + member are emailed once signed) are sent server-side by the Edge Function `supabase/functions/certificate-notifications` via a Database Webhook, sending through the Gmail API with the Google Workspace service account (`GOOGLE_SA_EMAIL` / `GOOGLE_SA_PRIVATE_KEY`, as `MAIL_SENDER`, scope gmail.send) - setup steps in its README; the page works without it, emails just don't go out. The PDF is built in the signer's browser (`src/utils/certificatePdf.js`, pdf-lib, Helvetica = WinAnsi only; other letters are transliterated) and stored in the private `certificates` bucket; signatures live in the private `signatures` bucket under `<member_id>/` (uploaded, or drawn on the `SignaturePad` and saved as a transparent PNG - the bucket only takes PNG/JPEG). Board members can also issue a certificate directly (migration `0016`, `issue_certificate()`): the browser picks the uuid, uploads the signed PDF, then the RPC inserts the row already `signed` with `requested_by = signed_by` (= `issued` in the API); not for themselves - a Board member's own certificate is requested via Issue tab → "For myself" (`RequesterView`, other board members only) and 0016 blocks signing/declining your own. The Edge Function emails only the member on such an INSERT. Wording lives in `src/utils/certificateText.js`, shared by the preview and the PDF - change it there only.
- Website analytics (`/admin/analytics`, migrations `0021` + `0022`): area `analytics`, own counting without cookies. `PublicPageTracking` is the layout route around all public pages in `App.jsx` - **put new public routes inside it**, admin routes and the 404 page outside. It calls the `track_page_view()` RPC, only on `TRACKED_HOSTS` (`src/config/analytics.js`), so local dev and previews never count. Visitors = hash of IP + browser + a daily salt that is deleted the next day; never store the IP, set cookies or use localStorage for this - the privacy policy ("Analytics") promises it, so change both together. The tables are closed; reading goes through `analytics_summary()`. Signed-in accounts and bots are skipped in SQL.
- Admin form defaults use `options[0]` (the enum's first value). `event_format` is declared Online-then-Offline, so new events default to Online.

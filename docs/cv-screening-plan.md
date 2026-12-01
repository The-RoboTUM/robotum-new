# CV screening: build plan

**Status:** draft for the team. **Last updated:** 2026-11-28
**Applies to:** the SS2027 round (applications open March/April 2027, ~300 expected).

This plan turns the CV screening design (hard-skill + soft-skill review,
capacity-based assignment, rubric) into concrete build steps. It replaces the
assignment and rating parts of the earlier "Phase 2" plan. The parts of that
plan that still apply are listed under "Kept from the Phase 2 plan".

Related: [applications-roadmap.md](applications-roadmap.md) (everything else,
including the GDPR questions for the legal team).

**Who does what**
- **Sophia G:** builds the screening tool (this plan), plus the rubric, tag
  lists and form questions.
- **Amelie:** access & roles (sign-up, `access_grants`, who may screen / rate /
  see results). Owns the body of `can_application` (section 7) and reviews the
  data model in section 3.
- **Helena:** builds the interview tool: deciding who interviews whom, and
  how applicants book their interview. Agree with her on the hand-over
  (which applications go to interviews, and when).
- **Sophia S & Alicia:** GDPR check on comments, retention and consent wording.

---

## 1. The idea in one paragraph

Every application gets **two reviews by two different people**: a **hard-skill
review** by a screener whose skill tags match the applicant, and a
**soft-skill review** by a soft-skill screener. Each review scores a
**rubric** (several criteria, each 1-3) plus a comment. Reviews are handed out
to whoever is least busy relative to the number of reviews they agreed to do.
Applications nobody fits go to an **unmatched pool** that ops handles.

## 2. Open decisions and what they block

| Decision | Owner | Blocks | Default we build with until decided |
|---|---|---|---|
| Rubric criteria + what 1/2/3 means | Sophia G | Real content of the review form | Two placeholder criteria per review type, editable in the DB |
| Final tag lists (skills, projects) | Sophia G | Matching quality | Applicant tags = main + second skill area (`SKILL_AREAS`) |
| Who reviews soft skills besides ops, how many volunteers | Ops | Capacity planning | Anyone marked as soft-skill screener |
| Screening deadline, when ratings lock | Ops | Locking date | A lock date per round, empty = not locked |
| Blind screening for April? | Team leads | Reviewer view | Built as a switch, off by default |
| GDPR: comments, retention, consent | Sophia S & Alicia | Go-live, not the build | - |

**Rule for the build:** rubric criteria, tag lists and the blind-screening switch
are **data, not code**. Then the build can start now, and the content can be
changed until the round opens without a code change.

### Capacity check
300 applications × 2 reviews = **600 reviews** (≈300 hard, ≈300 soft).
At 15 reviews per person that is ≈20 hard-skill and ≈20 soft-skill screeners.
At 25 per person, ≈12 + 12. Use this to decide how many volunteers to ask for.

## 3. Data model (Supabase)

One new migration (next free number). All access goes through
`can_application(permission)` (see section 7). Amelie reviews it before it is
applied, because her access work plugs into it.

- **`application_screeners`**: who screens and how much.
  `user_id`, `round`, `does_hard` (bool), `does_soft` (bool), `tags` (text[]),
  `capacity` (int, reviews they agreed to), `active` (bool).
  One row per person per round, so capacity can differ between rounds.
- **`application_assignments`**: who reviews what.
  `application_id`, `reviewer_id`, `kind` (`hard` | `soft`),
  `source` (`auto` | `manual`), `status` (`open` | `done` | `released`),
  `assigned_at`. At most one open/done assignment per application and kind,
  and the hard and soft reviewer of one application must differ.
- **`application_rubric_criteria`**: the rubric.
  `round`, `kind` (`hard` | `soft`), `label`, `description_1`,
  `description_2`, `description_3`, `sort_order`, `active`.
- **`application_reviews`** + **`application_review_scores`**: the reviews.
  A review = `application_id`, `reviewer_id`, `kind`, `comment`,
  `submitted_at`. Scores = `review_id`, `criterion_id`, `score` (1-3).
  One review per application, reviewer and kind.
- **`application_round_state`**: per round `ratings_locked_at`,
  `decisions_released_at`, `blind_screening` (bool).

The existing `application_ratings` table (migration 0009, soft/hard 1-5) only
holds test data. It stays in place, but the new UI stops using it. Remove it
once the new reviews are live.

## 4. Assignment logic

Notation: applicant *i* has tags Sᵢ. Screener *j* has tags Tⱼ, capacity cⱼ,
load Lⱼ (open + done assignments in this round). Utilization uⱼ = Lⱼ / cⱼ.

A screener is **eligible** only if: active, cⱼ > 0, Lⱼ < cⱼ (not full), and
able to do that kind of review. This also avoids dividing by zero.

For each application without a complete set of reviewers:

1. **Hard-skill review first** (the more constrained one): eligible = hard-skill
   screeners with Tⱼ ∩ Sᵢ ≠ ∅. Pick the lowest uⱼ.
2. **Soft-skill review**: eligible = soft-skill screeners, minus the hard-skill
   reviewer of *i*. Pick the lowest uⱼ.
3. **Ties:** more matching tags first, then random.
4. **Nobody eligible** (no matching tag, everyone full, applicant without
   tags): the application goes to the **unmatched pool** for that review kind.

How it runs:

- **As a batch, not at submit time.** A database function
  `auto_assign_reviews(round)` assigns everything that is missing. It runs from
  an "Assign now" button (and can later run on a schedule, e.g. daily). This
  lets screeners sign up after the first applications arrive, and an
  assignment error can never break the application form.
- **Safe to re-run:** it only fills gaps and never touches manual assignments
  or finished reviews.
- **Order:** oldest applications first, so early applicants don't wait.
- **Manual override:** ops can assign, move or remove a reviewer by hand
  (`source = manual`).
- **A screener drops out:** set them inactive. Their open assignments become
  `released` and go back into the next run. Finished reviews stay.

Optional later (not for April):
- Count a hard-skill review as 1.5 in Lⱼ if it takes longer (a setting, default 1).
- Fit vs. load score |Tⱼ ∩ Sᵢ| / |Sᵢ| − λ · uⱼ. Choose λ only with data from
  April.

## 5. Screens

All in `/admin/applications` (new tabs/views), using the existing admin
components and design tokens.

- **Screeners** (manage): list of screeners for the round with hard/soft,
  tags, capacity, current load and a progress bar. Add, edit, deactivate.
- **Rubric** (manage): edit criteria and the 1/2/3 descriptions per review
  kind. Locked once the first review of the round exists, to keep scores
  comparable.
- **My queue** (rate): the applications assigned to me, open first, with
  "Review & next". This is the default view for people who only rate.
- **Review form**: the criteria from the DB with their 1/2/3 descriptions,
  plus a comment. Read-only after `ratings_locked_at`. With blind screening on,
  name, university and email are hidden and the CV is shown as-is (blind
  screening only covers the form fields, not the PDF; check whether that is
  good enough).
- **Assignment overview** (manage): per application its hard/soft reviewer
  and status, filters "Unmatched", "Missing review", "Done", the
  "Assign now" button with a preview ("will create 42 assignments, 3 go to
  unmatched").
- **Results** (see_results): scores per criterion and totals per
  application, sortable. Hidden from people who may only rate.

## 6. Steps

Each step is one commit, `npm run build` + `npm run lint` after each.

**Before Christmas**
1. Migration: tables from section 3 + RLS through `can_application`. Amelie
   reviews before it is applied. Apply in a test project first if there is one.
2. Data layer in `src/data/applicationsApi.js` for screeners, rubric,
   assignments, reviews.
3. `auto_assign_reviews(round)` + tests in the SQL editor (see section 8).
4. Screeners + Rubric screens (manage).
5. My queue + review form.
6. Assignment overview + unmatched pool.

**January** (after the rubric and tag lists are final)
7. Enter the real rubric and tags. Dry run with ~30 fake applications and the
   real screeners, and adjust.
8. Results view, CV ZIP download, ratings lock.

**March**
9. Screener onboarding (who does what, capacity), final check, go.

## 7. Permissions and security

The repo is open source and anyone can sign up for the admin area, so every
rule is enforced in Postgres (RLS + security-definer functions). Hiding things
in the UI is only cosmetic.

- One function `can_application(permission)` with `screen`, `rate`,
  `see_results`, `manage`. For now it returns `is_current_user_admin()`. Amelie
  later replaces only its body with her grant logic; none of the screening
  policies or functions change.
- Note for Amelie: today there are no real applications and only the core
  team has `/admin` accounts, so it is fine if Seniors can see everything for
  now. But migration 0006 gives Seniors read access to all areas by default,
  and that grant stays in place. **Deadline: before the round opens
  (March 2027)**, applications must be taken out of the "all areas" grants and
  limited to the people allowed to screen / rate / see results.
- People who only **rate** see **only the applications assigned to them**, not
  all applications.
- Reviewers see only their own reviews. Other people's scores need
  `see_results`.
- Only `manage` can change screeners, the rubric and assignments.

## 8. How we check it works

- Assignment: no duplicates on a re-run; manual assignments kept; hard and
  soft reviewer always different; nobody above capacity; load evenly spread;
  applicants without tags and tags nobody covers end up unmatched; a
  deactivated screener's open reviews get reassigned.
- Permissions (SQL editor, as different users): admin sees everything; a
  self-signed-up non-admin sees nothing and every function refuses them;
  anon sees nothing; a rater sees only their assigned applications.
- Locking: after `ratings_locked_at` no review can be changed, not even through
  a direct API call.
- Admin login check from CLAUDE.md; screens at 320 / 768 / 1280 px.

## 9. Kept from the Phase 2 plan

- `can_application` as the single permission check (section 7).
- Audit log of status and assignment changes (`application_events`).
- CV ZIP download (step 8).
- Releasing decisions per round, and converting accepted applicants to
  members. Ships **disabled**: creating a member triggers the account creation
  for Google/Slack, so check with whoever owns that first.

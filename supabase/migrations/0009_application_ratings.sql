-- CV screening: ratings for applications (from /admin/applications).
--
-- Run once in the Supabase SQL editor, AFTER 0008. Safe to re-run.
--
-- What it sets up:
--   public.application_ratings - one row per reviewer per application:
--     soft_skill_score  1-5  ("How you work" answers)
--     hard_skill_score  1-5  ("Skills & experience" answers)
--     comment           optional
--   Who wrote a rating is filled in by the database (reviewer_id = the
--   logged-in user, reviewer_name from profiles) - the browser can't fake it.
--
-- Access today: admins only (profiles.is_admin), same as applications.
-- Everyone may only create/change/delete their OWN rating.
-- Later (per-area permissions via access_grants, 0006): swap
-- is_current_user_admin() below for can_access(...) checks, e.g.
--   rate        -> insert/update/delete own rating
--   see results -> select every rating (others only see their own)

-- ── 1. Table ────────────────────────────────────────────────────────────
create table if not exists public.application_ratings (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  application_id uuid not null
    references public.applications (id) on delete cascade,
  reviewer_id uuid not null default auth.uid()
    references auth.users (id) on delete cascade,
  reviewer_name text,

  soft_skill_score smallint check (soft_skill_score between 1 and 5),
  hard_skill_score smallint check (hard_skill_score between 1 and 5),
  comment text check (char_length(comment) <= 4000),

  constraint application_ratings_one_per_reviewer
    unique (application_id, reviewer_id),
  constraint application_ratings_has_score
    check (num_nonnulls(soft_skill_score, hard_skill_score) >= 1)
);

create index if not exists application_ratings_application_idx
  on public.application_ratings (application_id);

-- Fill in who rated (and keep it from being changed), bump updated_at.
create or replace function public.set_application_rating_reviewer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.reviewer_id := auth.uid();
    select coalesce(nullif(trim(p.full_name), ''), u.email)
      into new.reviewer_name
      from auth.users u
      left join public.profiles p on p.id = u.id
     where u.id = auth.uid();
  else
    new.reviewer_id := old.reviewer_id;
    new.reviewer_name := old.reviewer_name;
    new.application_id := old.application_id;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists application_ratings_set_reviewer on public.application_ratings;
create trigger application_ratings_set_reviewer
  before insert or update on public.application_ratings
  for each row execute function public.set_application_rating_reviewer();

-- ── 2. Row level security ───────────────────────────────────────────────
alter table public.application_ratings enable row level security;

drop policy if exists "application ratings admin read" on public.application_ratings;
create policy "application ratings admin read"
  on public.application_ratings for select
  to authenticated
  using (public.is_current_user_admin());

drop policy if exists "application ratings own insert" on public.application_ratings;
create policy "application ratings own insert"
  on public.application_ratings for insert
  to authenticated
  with check (public.is_current_user_admin() and reviewer_id = (select auth.uid()));

drop policy if exists "application ratings own update" on public.application_ratings;
create policy "application ratings own update"
  on public.application_ratings for update
  to authenticated
  using (public.is_current_user_admin() and reviewer_id = (select auth.uid()))
  with check (public.is_current_user_admin() and reviewer_id = (select auth.uid()));

drop policy if exists "application ratings own delete" on public.application_ratings;
create policy "application ratings own delete"
  on public.application_ratings for delete
  to authenticated
  using (public.is_current_user_admin() and reviewer_id = (select auth.uid()));

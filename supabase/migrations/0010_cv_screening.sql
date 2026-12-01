-- CV screening (hard-skill review) for /admin/recruitment?tab=screening.
--
-- Run once in the Supabase SQL editor, after 0008. Safe to re-run:
-- everything is "if not exists" / "create or replace" / drop+create.
-- Adds NEW tables and functions only. Existing tables and their access rules
-- (applications, application_ratings, the CV bucket) are not touched.
--
-- What it sets up:
--   1. screening_can_screen() / screening_can_manage() - the ONLY permission
--      checks used below. Today both = "is admin". The access & roles work
--      later replaces just their bodies; nothing else needs to change.
--   2. screening_screeners   - a screener's profile: skill areas + capacity.
--   3. screening_assignments - which screener reviews which application.
--   4. screening_reviews     - the review: rubric scores (1-3), tags,
--                              project fits, hidden gem, comment.
--   5. screening_auto_assign(round) - hands out hard-skill reviews: the
--      eligible screener (matching skill area, not full) with the lowest
--      load / capacity gets the next application. Ties: more matching areas,
--      then random. No match -> stays unassigned ("unmatched" in the UI).
--
-- Soft-skill reviews are not assigned by an algorithm; kind 'soft' exists so
-- they can be added later without a new table.

-- ── 1. Permission checks ────────────────────────────────────────────────
create or replace function public.screening_can_screen()
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.is_current_user_admin();
$$;

create or replace function public.screening_can_manage()
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.is_current_user_admin();
$$;

-- ── 2. Screeners ────────────────────────────────────────────────────────
create table if not exists public.screening_screeners (
  user_id uuid primary key default auth.uid()
    references auth.users (id) on delete cascade,
  display_name text,
  skill_areas text[] not null default '{}',
  capacity integer not null default 10 check (capacity between 0 and 500),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Fill in the display name on insert, bump updated_at.
create or replace function public.set_screening_screener_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    select coalesce(nullif(trim(p.full_name), ''), u.email)
      into new.display_name
      from auth.users u
      left join public.profiles p on p.id = u.id
     where u.id = new.user_id;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists screening_screeners_set_fields on public.screening_screeners;
create trigger screening_screeners_set_fields
  before insert or update on public.screening_screeners
  for each row execute function public.set_screening_screener_fields();

alter table public.screening_screeners enable row level security;

drop policy if exists "screeners read" on public.screening_screeners;
create policy "screeners read"
  on public.screening_screeners for select
  to authenticated
  using (user_id = auth.uid() or public.screening_can_manage());

drop policy if exists "screeners insert own" on public.screening_screeners;
create policy "screeners insert own"
  on public.screening_screeners for insert
  to authenticated
  with check (
    public.screening_can_screen()
    and (user_id = auth.uid() or public.screening_can_manage())
  );

drop policy if exists "screeners update own" on public.screening_screeners;
create policy "screeners update own"
  on public.screening_screeners for update
  to authenticated
  using (user_id = auth.uid() or public.screening_can_manage())
  with check (
    public.screening_can_screen()
    and (user_id = auth.uid() or public.screening_can_manage())
  );

drop policy if exists "screeners manage delete" on public.screening_screeners;
create policy "screeners manage delete"
  on public.screening_screeners for delete
  to authenticated
  using (public.screening_can_manage());

-- ── 3. Assignments ──────────────────────────────────────────────────────
create table if not exists public.screening_assignments (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null
    references public.applications (id) on delete cascade,
  reviewer_id uuid not null
    references auth.users (id) on delete cascade,
  kind text not null default 'hard' check (kind in ('hard', 'soft')),
  matched_areas text[] not null default '{}',
  source text not null default 'auto' check (source in ('auto', 'manual')),
  assigned_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint screening_assignments_one_per_kind unique (application_id, kind)
);

create index if not exists screening_assignments_reviewer_idx
  on public.screening_assignments (reviewer_id);

alter table public.screening_assignments enable row level security;

drop policy if exists "assignments read" on public.screening_assignments;
create policy "assignments read"
  on public.screening_assignments for select
  to authenticated
  using (
    (reviewer_id = auth.uid() and public.screening_can_screen())
    or public.screening_can_manage()
  );

drop policy if exists "assignments manage write" on public.screening_assignments;
create policy "assignments manage write"
  on public.screening_assignments for all
  to authenticated
  using (public.screening_can_manage())
  with check (public.screening_can_manage());

-- ── 4. Reviews ──────────────────────────────────────────────────────────
create table if not exists public.screening_reviews (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null unique
    references public.screening_assignments (id) on delete cascade,
  application_id uuid not null
    references public.applications (id) on delete cascade,
  reviewer_id uuid not null default auth.uid()
    references auth.users (id) on delete cascade,
  kind text not null default 'hard' check (kind in ('hard', 'soft')),
  -- {"criterion_key": 1|2|3, ...}; keys come from src/config/screening.js.
  scores jsonb not null default '{}'::jsonb,
  skill_tags text[] not null default '{}',
  project_fits text[] not null default '{}',
  hidden_gem boolean not null default false,
  comment text check (char_length(comment) <= 4000),
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists screening_reviews_application_idx
  on public.screening_reviews (application_id);

-- Only the assigned reviewer may write a review; application, kind and
-- reviewer always come from the assignment. Scores must be 1-3.
create or replace function public.check_screening_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_assignment public.screening_assignments%rowtype;
  v_bad integer;
begin
  select * into v_assignment
    from public.screening_assignments
   where id = new.assignment_id;

  if v_assignment.id is null then
    raise exception 'Assignment not found';
  end if;
  if v_assignment.reviewer_id is distinct from auth.uid() then
    raise exception 'Only the assigned screener can review this application'
      using errcode = '42501';
  end if;

  select count(*) into v_bad
    from jsonb_each(coalesce(new.scores, '{}'::jsonb)) s
   where jsonb_typeof(s.value) <> 'number'
      or (s.value)::text not in ('1', '2', '3');
  if jsonb_typeof(coalesce(new.scores, '{}'::jsonb)) <> 'object' or v_bad > 0 then
    raise exception 'Scores must be 1, 2 or 3';
  end if;

  new.reviewer_id := v_assignment.reviewer_id;
  new.application_id := v_assignment.application_id;
  new.kind := v_assignment.kind;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists screening_reviews_check on public.screening_reviews;
create trigger screening_reviews_check
  before insert or update on public.screening_reviews
  for each row execute function public.check_screening_review();

alter table public.screening_reviews enable row level security;

drop policy if exists "reviews read" on public.screening_reviews;
create policy "reviews read"
  on public.screening_reviews for select
  to authenticated
  using (
    (reviewer_id = auth.uid() and public.screening_can_screen())
    or public.screening_can_manage()
  );

drop policy if exists "reviews write own" on public.screening_reviews;
create policy "reviews write own"
  on public.screening_reviews for insert
  to authenticated
  with check (reviewer_id = auth.uid() and public.screening_can_screen());

drop policy if exists "reviews update own" on public.screening_reviews;
create policy "reviews update own"
  on public.screening_reviews for update
  to authenticated
  using (reviewer_id = auth.uid() and public.screening_can_screen())
  with check (reviewer_id = auth.uid() and public.screening_can_screen());

-- ── 5. Auto-assign hard-skill reviews ───────────────────────────────────
create or replace function public.screening_auto_assign(p_round text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app record;
  v_pick uuid;
  v_matched text[];
  v_assigned integer := 0;
  v_unmatched integer := 0;
begin
  if not public.screening_can_manage() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  -- Two people clicking at once must not push anyone over capacity.
  perform pg_advisory_xact_lock(hashtext('screening_auto_assign'));

  for v_app in
    select a.id,
           array_remove(array[
             nullif(trim(a.main_skill_area), ''),
             nullif(trim(a.answers ->> 'secondSkillArea'), '')
           ], null) as areas
      from public.applications a
     where a.round is not distinct from p_round
       and a.status not in ('rejected', 'withdrawn')
       and not exists (
         select 1 from public.screening_assignments s
          where s.application_id = a.id and s.kind = 'hard'
       )
     order by a.created_at
  loop
    v_pick := null;

    select s.user_id into v_pick
      from public.screening_screeners s
      cross join lateral (
        select count(*)::integer as n
          from public.screening_assignments x
          join public.applications xa on xa.id = x.application_id
         where x.reviewer_id = s.user_id
           and x.kind = 'hard'
           and xa.round is not distinct from p_round
      ) load
     where s.active
       and s.capacity > 0
       and load.n < s.capacity
       and s.skill_areas && v_app.areas
     order by load.n::numeric / s.capacity,
              cardinality(array(
                select unnest(s.skill_areas)
                intersect
                select unnest(v_app.areas)
              )) desc,
              random()
     limit 1;

    if v_pick is null then
      v_unmatched := v_unmatched + 1;
    else
      select array(
        select unnest(s.skill_areas) intersect select unnest(v_app.areas)
      ) into v_matched
        from public.screening_screeners s
       where s.user_id = v_pick;

      insert into public.screening_assignments
        (application_id, reviewer_id, kind, matched_areas, source, assigned_by)
      values
        (v_app.id, v_pick, 'hard', v_matched, 'auto', auth.uid());
      v_assigned := v_assigned + 1;
    end if;
  end loop;

  return jsonb_build_object('assigned', v_assigned, 'unmatched', v_unmatched);
end;
$$;

-- ── 6. Function permissions ─────────────────────────────────────────────
revoke all on function public.screening_auto_assign(text) from public, anon;
grant execute on function public.screening_auto_assign(text) to authenticated;
revoke all on function public.set_screening_screener_fields() from public, anon, authenticated;
revoke all on function public.check_screening_review() from public, anon, authenticated;

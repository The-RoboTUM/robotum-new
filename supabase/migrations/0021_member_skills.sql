-- Skills and job interests on /admin/profile.
--
-- Run AFTER 0018 (require_my_member_id, can_see_all_cvs). Safe to re-run.
-- New table + function only; nothing existing (also not the recruitment
-- tables) is changed.
--
--   skill_areas  same values as SKILL_AREAS in src/config/applicationForm.js,
--                so they can be matched with applications and screeners
--   skills       tags; suggestions in src/config/memberSkills.js + own ones
--   roles        jobs the member is interested in, same idea
--
-- Members edit their own. Reading everyone's: Board + full admins, like CVs.

create table if not exists public.member_skills (
  member_id   uuid primary key references public.members_personal (id) on delete cascade,
  skill_areas text[] not null default '{}',
  skills      text[] not null default '{}',
  roles       text[] not null default '{}',
  updated_at  timestamptz not null default now()
);

alter table public.member_skills enable row level security;
revoke all on public.member_skills from anon, authenticated;
grant select on public.member_skills to authenticated;

drop policy if exists "member skills read" on public.member_skills;
create policy "member skills read"
  on public.member_skills for select to authenticated
  using (
    member_id = (select public.current_member_id())
    or (select public.can_see_all_cvs())
  );

-- Trimmed, without blanks and without doubles that differ only in case.
create or replace function public.clean_tags(p_tags text[], p_max integer)
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_tags text[];
begin
  select coalesce(array_agg(tag order by pos), '{}') into v_tags
  from (
    select distinct on (lower(trim(t))) trim(t) as tag, pos
    from unnest(p_tags) with ordinality as x (t, pos)
    where trim(t) <> ''
    order by lower(trim(t)), pos
  ) d;
  if cardinality(v_tags) > p_max then
    raise exception 'Please choose at most % per list.', p_max;
  end if;
  if exists (select 1 from unnest(v_tags) t where length(t) > 50) then
    raise exception 'A tag can have at most 50 characters.';
  end if;
  return v_tags;
end;
$$;

create or replace function public.save_my_skills(
  p_skill_areas text[],
  p_skills      text[],
  p_roles       text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.member_skills (member_id, skill_areas, skills, roles, updated_at)
  values (
    public.require_my_member_id(),
    public.clean_tags(p_skill_areas, 30),
    public.clean_tags(p_skills, 30),
    public.clean_tags(p_roles, 30),
    now()
  )
  on conflict (member_id) do update
    set skill_areas = excluded.skill_areas,
        skills      = excluded.skills,
        roles       = excluded.roles,
        updated_at  = excluded.updated_at;
end;
$$;

revoke all on function public.clean_tags(text[], integer) from public, anon, authenticated;
revoke all on function public.save_my_skills(text[], text[], text[]) from public, anon;
grant execute on function public.save_my_skills(text[], text[], text[]) to authenticated;

notify pgrst, 'reload schema';

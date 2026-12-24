-- Website analytics without cookies (/admin/analytics).
--
-- Run AFTER 0021_analytics_access_area (separately, see there). Safe to re-run.
--
-- * The public site calls track_page_view() once per opened page. Nothing is
--   stored on or read from the visitor's device for this.
-- * Visitors are told apart by a hash of IP + browser + a random salt. The IP
--   itself is never stored. The salt changes every day and the old one is
--   deleted with the first view of the next day, so nobody can be recognised
--   across days. "Visitors" of a period is therefore the SUM of daily
--   visitors: one person on two days counts twice.
-- * Not counted: admin pages, signed-in accounts, known bots.
-- * Rows are deleted after 25 months (12 months + the 12 before to compare).
-- * Tables are closed to everyone; reading goes through analytics_summary(),
--   which needs read access to the 'analytics' area.

-- ── 1. Tables ──────────────────────────────────────────────────────────
create table if not exists public.page_views (
  id           bigint generated always as identity primary key,
  viewed_at    timestamptz not null default now(),
  day          date not null,          -- Europe/Berlin
  path         text not null,          -- without query string
  is_entry     boolean not null,       -- first page of a visit
  source       text,                   -- utm_source or referring host; null = unknown/direct
  device       text not null check (device in ('mobile', 'desktop')),
  visitor_hash text not null
);

create index if not exists page_views_day_idx on public.page_views (day);
create index if not exists page_views_visitor_idx
  on public.page_views (visitor_hash, viewed_at);

create table if not exists public.page_view_salts (
  day  date primary key,
  salt text not null
);

alter table public.page_views enable row level security;
alter table public.page_view_salts enable row level security;
revoke all on public.page_views from public, anon, authenticated;
revoke all on public.page_view_salts from public, anon, authenticated;

-- ── 2. Counting (called by the public site) ────────────────────────────
create or replace function public.track_page_view(
  p_path     text,
  p_is_entry boolean default false,
  p_source   text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  v_agent   text := coalesce(v_headers ->> 'user-agent', '');
  v_ip      text := coalesce(
    v_headers ->> 'cf-connecting-ip',
    split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1));
  v_day     date := (now() at time zone 'Europe/Berlin')::date;
  v_path    text := coalesce(nullif(rtrim(p_path, '/'), ''), '/');
  v_source  text := left(nullif(lower(trim(p_source)), ''), 100);
  v_salt    text;
  v_hash    text;
begin
  -- Our own signed-in people would distort the numbers.
  if (select auth.uid()) is not null then return; end if;

  if v_path !~ '^/[A-Za-z0-9/_.%~-]*$' or length(v_path) > 200
     or v_path ~ '^/admin(/|$)' then
    return;
  end if;

  if v_agent = ''
     or v_agent ~* '(bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|curl|wget|python)' then
    return;
  end if;

  if v_source !~ '^[a-z0-9._-]+$' then v_source := null; end if;

  select s.salt into v_salt from public.page_view_salts s where s.day = v_day;
  if v_salt is null then
    -- First view of the day: new salt, and clean up.
    insert into public.page_view_salts (day, salt)
    values (v_day, gen_random_uuid()::text || gen_random_uuid()::text)
    on conflict (day) do nothing;
    select s.salt into v_salt from public.page_view_salts s where s.day = v_day;
    delete from public.page_view_salts where day < v_day;
    delete from public.page_views where day < v_day - interval '25 months';
  end if;

  v_hash := encode(sha256(convert_to(v_salt || '|' || v_ip || '|' || v_agent, 'UTF8')), 'hex');

  -- Brake for scripts. High enough for many phones behind one campus IP.
  if (select count(*) from public.page_views v
      where v.visitor_hash = v_hash and v.viewed_at > now() - interval '1 hour') >= 300 then
    return;
  end if;

  insert into public.page_views (day, path, is_entry, source, device, visitor_hash)
  values (
    v_day, v_path, coalesce(p_is_entry, false),
    case when p_is_entry then v_source end,
    case when v_agent ~* '(mobi|android|iphone|ipad)' then 'mobile' else 'desktop' end,
    v_hash
  );
end;
$$;

revoke all on function public.track_page_view(text, boolean, text) from public;
grant execute on function public.track_page_view(text, boolean, text) to anon, authenticated;

-- ── 3. Reading (/admin/analytics) ──────────────────────────────────────
-- The last p_days days including today, plus totals of the p_days before.
create or replace function public.analytics_summary(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_days  integer := least(greatest(coalesce(p_days, 30), 1), 366);
  v_today date := (now() at time zone 'Europe/Berlin')::date;
  v_from  date := v_today - (v_days - 1);
  v_prev  date := v_from - v_days;
begin
  if not public.can_access('analytics', 'read') then
    raise exception 'No access to analytics' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'tracking_since', (select min(day) from public.page_views),
    'previous_from', v_prev,
    'views', (select count(*) from public.page_views where day >= v_from),
    'visitors', (select count(distinct visitor_hash) from public.page_views where day >= v_from),
    'previous_views', (select count(*) from public.page_views
                       where day >= v_prev and day < v_from),
    'previous_visitors', (select count(distinct visitor_hash) from public.page_views
                          where day >= v_prev and day < v_from),
    'daily', (
      select jsonb_agg(jsonb_build_object(
               'day', d.day, 'views', coalesce(c.views, 0), 'visitors', coalesce(c.visitors, 0))
             order by d.day)
      from (select v_from + i as day from generate_series(0, v_days - 1) as i) d
      left join (select day, count(*) as views, count(distinct visitor_hash) as visitors
                 from public.page_views where day >= v_from group by day) c using (day)),
    'pages', (
      select coalesce(jsonb_agg(to_jsonb(p) order by p.views desc, p.path), '[]'::jsonb)
      from (select path, count(*) as views, count(distinct visitor_hash) as visitors
            from public.page_views where day >= v_from
            group by path order by count(*) desc, path limit 100) p),
    'sources', (
      select coalesce(jsonb_agg(to_jsonb(s) order by s.visits desc), '[]'::jsonb)
      from (select source, count(*) as visits
            from public.page_views where day >= v_from and is_entry
            group by source order by count(*) desc limit 100) s),
    'devices', (
      select coalesce(jsonb_agg(to_jsonb(v) order by v.visitors desc), '[]'::jsonb)
      from (select device, count(distinct visitor_hash) as visitors
            from public.page_views where day >= v_from group by device) v)
  );
end;
$$;

revoke all on function public.analytics_summary(integer) from public, anon;
grant execute on function public.analytics_summary(integer) to authenticated;

notify pgrst, 'reload schema';

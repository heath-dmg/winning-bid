-- ============================================================================
--  WinningBid — public-record competitor enrichment (multi-org)
--  Run AFTER schema.sql. Adds a table for AWARD records sourced from government
--  portals (who won, for how much, which agency) and a unified view that merges
--  each org's own bid history with those public awards, so the competitor
--  drill-down shows a rival's wins even on jobs the org never bid.
-- ============================================================================

create table if not exists public.competitor_awards (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.orgs (id) on delete cascade,
  competitor    text not null,        -- the winning firm, normalized to the org's competitor list
  -- 'competitor' = a rival won; 'self' = the org ITSELF is the awardee.
  -- Sourcing jobs classify the awardee against orgs.name + orgs.aliases.
  -- 'self' rows power win VERIFICATION (does the public record confirm the
  -- outcome we recorded?) and never appear in competitor analytics.
  awardee_type  text not null default 'competitor' check (awardee_type in ('competitor','self')),
  raw_awardee   text,                 -- exact name as printed on the notice (for auditing)
  state         text,
  municipality  text,
  agency        text,
  project       text,
  naics         text,
  award_amount  bigint,
  award_date    date,
  source        text not null,        -- 'SAM.gov' | 'TN-Edison' | ...
  source_url    text,
  created_at    timestamptz default now(),
  unique (org_id, source, project, award_date)
);

alter table public.competitor_awards add column if not exists awardee_type text not null default 'competitor';

create index if not exists idx_awards_org        on public.competitor_awards (org_id);
create index if not exists idx_awards_competitor on public.competitor_awards (competitor);

alter table public.competitor_awards enable row level security;
drop policy if exists "operator all awards"   on public.competitor_awards;
drop policy if exists "member read awards"    on public.competitor_awards;
drop policy if exists "writer write awards"   on public.competitor_awards;
drop policy if exists "admin delete awards"   on public.competitor_awards;
create policy "member read awards"  on public.competitor_awards for select using (public.is_member(org_id));
create policy "writer write awards" on public.competitor_awards for insert
  with check (public.can_write(org_id));
create policy "admin delete awards" on public.competitor_awards for delete using (public.is_admin(org_id));
-- bulk inserts come from the sourcing Edge Functions (service role, bypasses RLS)

-- ---------------------------------------------------------------------------
-- Unified competitor-wins view: internal losses + public award records.
-- security_invoker = on is REQUIRED — without it the view bypasses RLS.
-- ---------------------------------------------------------------------------
create or replace view public.competitor_wins_all
with (security_invoker = on) as
  select
    org_id, competitor, state, municipality, material, project,
    gc            as agency,
    sqft,
    value         as our_bid,
    winning_bid   as their_bid,
    loss_reason,
    bid_date      as event_date,
    'internal'    as source
  from public.jobs
  where status = 'Awarded - Competitor' and competitor is not null and competitor <> ''
union all
  select
    org_id, competitor, state, municipality,
    null          as material,
    project,
    agency,
    null::integer as sqft,
    null::bigint  as our_bid,
    award_amount  as their_bid,
    null          as loss_reason,
    award_date    as event_date,
    'public-record' as source
  from public.competitor_awards
  where awardee_type = 'competitor';   -- our own wins are NOT competitor wins

-- ---------------------------------------------------------------------------
-- WIN VERIFICATION — candidate public-record matches for decided jobs.
-- A match = an award notice for the same org, same state + municipality,
-- dated within 240 days of the bid. The UI shows these in the job drawer:
--   · job marked "Awarded - Us"  + a 'self' match        → confirmed
--   · job marked "Awarded - Us"  + a 'competitor' match  → CONFLICT (flag it)
--   · job marked "Awarded - Competitor" + match          → loss corroborated
-- Confirmation is persisted on jobs.verify_status / verify_url by the user
-- (one click in the drawer), so the pipeline records WHICH notice proved it.
-- ---------------------------------------------------------------------------
create or replace view public.award_verification_matches
with (security_invoker = on) as
select
  j.id            as job_id,
  j.org_id,
  j.status        as job_status,
  a.id            as award_id,
  a.awardee_type,
  a.competitor    as awardee,
  a.raw_awardee,
  a.agency,
  a.project       as award_project,
  a.award_amount,
  a.award_date,
  a.source,
  a.source_url
from public.jobs j
join public.competitor_awards a
  on a.org_id = j.org_id
 and lower(coalesce(a.state, ''))        = lower(j.state)
 and lower(coalesce(a.municipality, '')) = lower(j.municipality)
 and a.award_date is not null
 and abs(a.award_date - j.bid_date) <= 240
where j.status in ('Awarded - Us', 'Awarded - Competitor');

-- Jurisdiction leaderboard across BOTH sources — "where is X dominating?"
create or replace view public.competitor_footprint
with (security_invoker = on) as
select org_id, competitor, state, municipality,
       count(*) as wins,
       round(avg(nullif(their_bid,0))) as avg_winning_bid,
       min(event_date) as first_seen,
       max(event_date) as last_seen
from public.competitor_wins_all
group by org_id, competitor, state, municipality;

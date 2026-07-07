-- ============================================================================
--  WinningBid — Supabase schema (multi-org, multi-seat)
--  Run this in the Supabase SQL Editor (Dashboard → SQL → New query → Run).
--  Safe to re-run on a fresh project: IF NOT EXISTS / CREATE OR REPLACE.
--
--  MODEL
--    orgs         a company using the app
--    profiles     one row per auth user (auto-created on signup)
--    org_members  who belongs to which org, with a role:
--                   admin   full control incl. deletes, team, integrations
--                   super   sees everything, can add/edit; can delete ONLY
--                           rows they created themselves
--                   member  read-only: sees the data and job list
--    org_invites  email invites; auto-accepted at signup or next login
--    All data tables carry org_id (+ created_by) and are RLS-scoped to the
--    caller's membership and role. Anonymous users see nothing.
--
--  AUTH SETTINGS (Dashboard → Authentication):
--    • Sign-ups may stay ENABLED — a brand-new user sees no data until they
--      create their own org or are invited into one. Disable sign-ups only if
--      you want an invite-only instance (admins then create users manually).
--    • Email confirmation: your choice; the app handles both.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. ORGS / PROFILES / MEMBERSHIP / INVITES
-- ---------------------------------------------------------------------------
create table if not exists public.orgs (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  -- comma-separated legal names / DBAs. The award-capture jobs use these to
  -- classify a public award notice as OUR win ('self') vs a competitor's.
  aliases     text,
  created_at  timestamptz default now()
);
alter table public.orgs add column if not exists aliases text;  -- safe re-run on older installs

create table if not exists public.profiles (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  email        text not null unique,
  display_name text,
  created_at   timestamptz default now()
);

create table if not exists public.org_members (
  org_id     uuid not null references public.orgs (id) on delete cascade,
  user_id    uuid not null references public.profiles (user_id) on delete cascade,
  role       text not null check (role in ('admin','super','member')),
  created_at timestamptz default now(),
  primary key (org_id, user_id)
);

create table if not exists public.org_invites (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.orgs (id) on delete cascade,
  email       text not null,
  role        text not null default 'member' check (role in ('admin','super','member')),
  invited_by  uuid references public.profiles (user_id),
  accepted_at timestamptz,
  created_at  timestamptz default now(),
  unique (org_id, email)
);

-- Platform operators: the ONLY accounts allowed to create companies. Seed via
-- SQL (service role): insert into platform_admins select user_id from profiles
-- where email = 'operator@yourdomain.com';
create table if not exists public.platform_admins (
  user_id    uuid primary key references public.profiles (user_id) on delete cascade,
  created_at timestamptz default now()
);
alter table public.platform_admins enable row level security;
-- no policies on purpose: only service role / security-definer functions read it

-- ---------------------------------------------------------------------------
-- 2. HELPERS (security definer so RLS policies can use them without recursion)
-- ---------------------------------------------------------------------------
create or replace function public.role_in_org(p_org uuid)
returns text language sql stable security definer set search_path = public as $$
  select role from org_members where org_id = p_org and user_id = auth.uid()
$$;

create or replace function public.is_member(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from org_members where org_id = p_org and user_id = auth.uid())
$$;

create or replace function public.can_write(p_org uuid)   -- admin or super
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.role_in_org(p_org) in ('admin','super'), false)
$$;

create or replace function public.is_admin(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.role_in_org(p_org) = 'admin', false)
$$;

-- shares an org with the caller (for profile visibility in member lists)
create or replace function public.shares_org_with(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from org_members a join org_members b on a.org_id = b.org_id
    where a.user_id = auth.uid() and b.user_id = p_user)
$$;

-- ---------------------------------------------------------------------------
-- 3. SIGNUP TRIGGER — create profile + auto-accept any pending invites
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (user_id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)))
  on conflict (user_id) do nothing;

  -- 1. Invited? Join the inviting company with the invited role. The invite is
  --    keyed to the email, so the user lands in exactly the org that asked for
  --    them — never anyone else's.
  insert into org_members (org_id, user_id, role)
  select org_id, new.id, role from org_invites
  where lower(email) = lower(new.email) and accepted_at is null
  on conflict do nothing;

  update org_invites set accepted_at = now()
  where lower(email) = lower(new.email) and accepted_at is null;

  -- No self-serve company creation: uninvited signups land org-less and see
  -- nothing until the platform operator creates their company or an admin
  -- invites them.
  return new;
end; $$;

-- Pre-signup check used by the sign-up screen: does this email have a pending
-- invite, and to which company / role? SECURITY DEFINER + anon-callable by
-- design — it only ever reveals (org name, role) for an email that an admin
-- deliberately invited, which the invitee needs to see to sign up confidently.
create or replace function public.pending_invite_for(p_email text)
returns table (org_name text, invited_role text)
language sql stable security definer set search_path = public as $$
  select o.name, i.role
  from org_invites i join orgs o on o.id = i.org_id
  where lower(i.email) = lower(trim(p_email)) and i.accepted_at is null
$$;

-- trigger-only: not callable through the API
revoke execute on function public.handle_new_user() from anon, authenticated, public;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

-- Invites created AFTER a user already exists: the app calls this on login.
create or replace function public.accept_pending_invites()
returns integer language plpgsql security definer set search_path = public as $$
declare my_email text; n integer;
begin
  select email into my_email from profiles where user_id = auth.uid();
  if my_email is null then
    insert into profiles (user_id, email)
    select id, email from auth.users where id = auth.uid()
    on conflict (user_id) do nothing;
    select email into my_email from profiles where user_id = auth.uid();
  end if;

  insert into org_members (org_id, user_id, role)
  select org_id, auth.uid(), role from org_invites
  where lower(email) = lower(my_email) and accepted_at is null
  on conflict do nothing;

  get diagnostics n = row_count;
  update org_invites set accepted_at = now()
  where lower(email) = lower(my_email) and accepted_at is null;
  return n;
end; $$;

-- Per-org signup flow: any signed-in user can create an org and becomes its admin.
create or replace function public.create_org(org_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare new_org uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  -- INVITE-ONLY: companies are created by the platform operator, never
  -- self-served. This is the guardrail against joining outside an invite.
  if not exists (select 1 from platform_admins where user_id = auth.uid()) then
    raise exception 'Companies are set up by the WinningBid operator. Ask your company''s admin for an invite instead.';
  end if;
  if coalesce(trim(org_name), '') = '' then raise exception 'org name required'; end if;
  insert into orgs (name) values (trim(org_name)) returning id into new_org;
  insert into org_members (org_id, user_id, role) values (new_org, auth.uid(), 'admin');
  return new_org;
end; $$;

-- ---------------------------------------------------------------------------
-- 4. RLS for the org tables
-- ---------------------------------------------------------------------------
alter table public.orgs        enable row level security;
alter table public.profiles    enable row level security;
alter table public.org_members enable row level security;
alter table public.org_invites enable row level security;

drop policy if exists "member read org"    on public.orgs;
drop policy if exists "admin update org"   on public.orgs;
create policy "member read org"  on public.orgs for select using (public.is_member(id));
create policy "admin update org" on public.orgs for update using (public.is_admin(id));
-- org INSERT happens only through create_org() (security definer) — no policy on purpose.

drop policy if exists "read own or colleagues" on public.profiles;
drop policy if exists "update own profile"     on public.profiles;
create policy "read own or colleagues" on public.profiles for select
  using (user_id = auth.uid() or public.shares_org_with(user_id));
create policy "update own profile" on public.profiles for update using (user_id = auth.uid());

drop policy if exists "member read members"   on public.org_members;
drop policy if exists "admin insert members"  on public.org_members;
drop policy if exists "admin update members"  on public.org_members;
drop policy if exists "admin delete members"  on public.org_members;
create policy "member read members"  on public.org_members for select using (public.is_member(org_id));
create policy "admin insert members" on public.org_members for insert with check (public.is_admin(org_id));
create policy "admin update members" on public.org_members for update using (public.is_admin(org_id));
create policy "admin delete members" on public.org_members for delete
  using (public.is_admin(org_id) or user_id = auth.uid());  -- admins remove anyone; anyone may leave

drop policy if exists "admin all invites" on public.org_invites;
create policy "admin all invites" on public.org_invites
  for all using (public.is_admin(org_id)) with check (public.is_admin(org_id));

-- ---------------------------------------------------------------------------
-- 5. JOBS — one row per bid, scoped to an org
--    Roles: member = read; super = add/edit anything, delete OWN rows only;
--    admin = everything.
-- ---------------------------------------------------------------------------
create table if not exists public.jobs (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.orgs (id) on delete cascade,
  created_by    uuid default auth.uid() references public.profiles (user_id),
  project       text not null,
  state         text not null,
  municipality  text not null,
  gc            text,                       -- general contractor / owner the bid went to
  estimator     text,                       -- who priced it
  project_type  text default 'Re-roof',     -- Re-roof | New Construction | Repair
  sqft          integer not null check (sqft >= 10000),
  material      text,
  referral_type text default 'Vendor',      -- Vendor | Customer
  vendor        text,
  customer_ref  text,
  status        text default 'Bidding',     -- Bidding | Awarded - Us | Awarded - Competitor | Lost - No Award | Withdrawn
  competitor    text,
  loss_reason   text,                       -- Price | Relationship | Schedule | Scope | Bonding | Other
  value         bigint default 0,
  winning_bid   bigint default 0,
  bid_date      date not null,
  due_date      date,
  cc            text default 'none',        -- CompanyCam: linked | none
  cc_project_id text,                       -- the linked CompanyCam project (photos shown in the job drawer)
  cc_photos     integer default 0,
  qb            text default 'none',
  df            text default 'none',        -- Dataforma: synced | pending | error | none
  df_id         text,                       -- Dataforma record id from the last push
  df_error      text,                       -- last push error, if any
  df_pushed_at  timestamptz,
  -- public-record verification of the outcome (see enrichment.sql):
  --   unverified | confirmed (award notice matches our recorded outcome)
  --   | conflict (public record disagrees — e.g. we marked it won, notice
  --     names another awardee)
  verify_status text default 'unverified' check (verify_status in ('unverified','confirmed','conflict')),
  verify_url    text,          -- the award notice that confirmed/conflicted
  verify_note   text,
  created_at    timestamptz default now(),
  updated_at    timestamptz default now()
);
alter table public.jobs add column if not exists verify_status text default 'unverified';
alter table public.jobs add column if not exists verify_url  text;
alter table public.jobs add column if not exists verify_note text;
alter table public.jobs add column if not exists cc_project_id text;
alter table public.jobs add column if not exists df_id text;
alter table public.jobs add column if not exists df_error text;
alter table public.jobs add column if not exists df_pushed_at timestamptz;

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end; $$;

drop trigger if exists trg_jobs_touch on public.jobs;
create trigger trg_jobs_touch before update on public.jobs
  for each row execute function public.touch_updated_at();

create index if not exists idx_jobs_org        on public.jobs (org_id);
create index if not exists idx_jobs_competitor on public.jobs (competitor);
create index if not exists idx_jobs_state      on public.jobs (state);
create index if not exists idx_jobs_status     on public.jobs (status);

alter table public.jobs enable row level security;
drop policy if exists "member read jobs"  on public.jobs;
drop policy if exists "writer insert jobs" on public.jobs;
drop policy if exists "writer update jobs" on public.jobs;
drop policy if exists "delete jobs"        on public.jobs;
create policy "member read jobs"   on public.jobs for select using (public.is_member(org_id));
create policy "writer insert jobs" on public.jobs for insert
  with check (public.can_write(org_id) and created_by = auth.uid());
create policy "writer update jobs" on public.jobs for update using (public.can_write(org_id));
create policy "delete jobs"        on public.jobs for delete
  using (public.is_admin(org_id) or (public.role_in_org(org_id) = 'super' and created_by = auth.uid()));

-- ---------------------------------------------------------------------------
-- 6. COMPETITOR VIEWS (security_invoker = on is REQUIRED — without it a view
--    runs as its owner and bypasses the RLS above)
-- ---------------------------------------------------------------------------
create or replace view public.competitor_wins
with (security_invoker = on) as
select
  org_id, competitor, state, municipality, material, project_type, project, gc,
  sqft, value as our_bid, winning_bid, loss_reason, bid_date,
  'internal' as source
from public.jobs
where status = 'Awarded - Competitor' and competitor is not null and competitor <> '';

create or replace view public.competitor_jurisdiction_summary
with (security_invoker = on) as
select
  org_id, competitor, state, municipality,
  count(*)                          as wins,
  round(avg(nullif(winning_bid,0))) as avg_winning_bid,
  round(avg(sqft))                  as avg_sqft,
  mode() within group (order by material) as top_material
from public.jobs
where status = 'Awarded - Competitor' and competitor is not null and competitor <> ''
group by org_id, competitor, state, municipality;

-- ---------------------------------------------------------------------------
-- 7. DISCOVERED BIDS (Discover tab) — per org
-- ---------------------------------------------------------------------------
create table if not exists public.discovered_bids (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.orgs (id) on delete cascade,
  source       text not null,
  source_id    text,
  title        text not null,
  agency       text,
  state        text,
  municipality text,
  naics        text,
  est_sqft     integer,
  due_date     date,
  url          text,
  raw          jsonb,
  status       text default 'new',    -- new | reviewed | imported | dismissed
  found_at     timestamptz default now(),
  unique (org_id, source, source_id)
);

create index if not exists idx_discovered_org on public.discovered_bids (org_id);

alter table public.discovered_bids enable row level security;
drop policy if exists "member read discovered"  on public.discovered_bids;
drop policy if exists "writer write discovered" on public.discovered_bids;
drop policy if exists "admin delete discovered" on public.discovered_bids;
create policy "member read discovered" on public.discovered_bids for select using (public.is_member(org_id));
create policy "writer write discovered" on public.discovered_bids for update using (public.can_write(org_id));
create policy "admin delete discovered" on public.discovered_bids for delete using (public.is_admin(org_id));
-- inserts come from the sourcing Edge Functions (service role, bypasses RLS)

-- ---------------------------------------------------------------------------
-- 8. INTEGRATIONS (Integrations tab) — per org; admins edit, supers can view
-- ---------------------------------------------------------------------------
create table if not exists public.integrations (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.orgs (id) on delete cascade,
  created_by  uuid default auth.uid() references public.profiles (user_id),
  kind        text not null,                   -- 'bid-board' | 'companycam' | 'quickbooks' | 'dataforma'
  name        text not null,
  base_url    text,
  api_key     text,
  auth_type   text default 'header-x-api-key', -- header-x-api-key | header-bearer | query-api_key | none
  states      text,
  field_map   jsonb,
  notes       text,
  enabled     boolean default true,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

create index if not exists idx_integrations_org on public.integrations (org_id);

drop trigger if exists trg_integrations_touch on public.integrations;
create trigger trg_integrations_touch before update on public.integrations
  for each row execute function public.touch_updated_at();

alter table public.integrations enable row level security;
drop policy if exists "staff read integrations" on public.integrations;
drop policy if exists "admin write integrations" on public.integrations;
create policy "staff read integrations" on public.integrations for select using (public.can_write(org_id));
create policy "admin write integrations" on public.integrations for all
  using (public.is_admin(org_id)) with check (public.is_admin(org_id));
-- ⚠ keys here are readable by every admin/super in the org. Portal usernames/
-- passwords do NOT go here — keep those in Edge Function secrets.

-- ---------------------------------------------------------------------------
-- 9. SERVICE AREAS — where each org operates
--    Drives which states/municipalities the app shows in filters and forms,
--    and which regions the sourcing jobs pull bids for. First client
--    (Midwestern Commercial Roofing) covers seven states; every org sets its
--    own coverage on the Team tab. kind lets coverage tighten over time:
--    whole state → county → municipality → zip.
-- ---------------------------------------------------------------------------
create table if not exists public.service_areas (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.orgs (id) on delete cascade,
  kind        text not null default 'state' check (kind in ('state','county','municipality','zip')),
  state       text not null,     -- full name, matching jobs.state (e.g. 'Tennessee')
  state_code  char(2) not null,  -- USPS code for APIs like SAM.gov (e.g. 'TN')
  name        text,              -- county / municipality / zip when kind ≠ 'state'
  created_at  timestamptz default now(),
  unique (org_id, kind, state, name)
);

create index if not exists idx_service_areas_org on public.service_areas (org_id);

alter table public.service_areas enable row level security;
drop policy if exists "member read areas" on public.service_areas;
drop policy if exists "admin write areas" on public.service_areas;
create policy "member read areas" on public.service_areas for select using (public.is_member(org_id));
create policy "admin write areas" on public.service_areas for all
  using (public.is_admin(org_id)) with check (public.is_admin(org_id));

-- ---------------------------------------------------------------------------
-- 10. MIGRATING FROM THE 2-USER BUILD?
--    The old schema had no orgs. On an existing project: create your org in
--    the app (or: select public.create_org('Dauphin Roofing') while signed in),
--    then adopt the orphaned rows, e.g.:
--      update public.jobs set org_id = '<your-org-uuid>' where org_id is null;
--    (First: alter table jobs add column org_id uuid, etc. — or export CSV from
--    the old project and import into a fresh one, which is simpler at 2 users.)
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 11. API-SURFACE HARDENING (advisor findings)
-- ---------------------------------------------------------------------------
revoke execute on function public.create_org(text) from anon;
revoke execute on function public.accept_pending_invites() from anon;

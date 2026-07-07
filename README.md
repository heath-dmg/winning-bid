# WinningBid — Vite + React + Supabase build

Commercial roofing bid intelligence — **multi-seat and multi-org**: each
company (org) has its own siloed pipeline, any number of seats, and three
roles (admin / super view / member). Real database, real auth, competitor
drill-down with public-record enrichment, and bring-your-own-API integrations.

---

## 1. What's in here

```
winning-bid-app/
├── index.html                 Vite entry
├── package.json               deps + scripts (incl. verify:auth)
├── vite.config.js
├── .env.example               copy to .env.local and fill in
├── supabase/
│   ├── schema.sql             orgs, roles, tables, RLS, views  ← run first
│   ├── enrichment.sql         public-record awards + unified drill-down view
│   ├── seed.sql               sample bids (optional; run after creating your org)
│   ├── seed_users.sql         how seats & orgs work (nothing to run)
│   └── functions/
│       ├── source-sam-gov/          daily SAM.gov pull → discovered_bids (all orgs)
│       └── source-custom-boards/    polls each org's bid-board APIs (Integrations tab)
├── scripts/
│   └── verify-auth.mjs        env sanity + optional live sign-in (npm run verify:auth)
└── src/
    ├── main.jsx · App.jsx · styles.css
    ├── supabaseClient.js       Supabase connection
    ├── auth.js                 email + password sign-in / sign-up
    ├── lib/  constants.js · format.js · csv.js
    ├── data/ jobs.js · discover.js · integrations.js · orgs.js
    └── components/
        ├── CompetitorDrillDown.jsx   analytics drill-down (+ public records)
        ├── IntegrationsView.jsx      bring-your-own-API management (admin)
        └── TeamView.jsx              seats, roles & invites (admin)
```

---

## 2. Setup (about 30 minutes, mostly waiting on Supabase)

1. **Install** — `npm install`
2. **Create a Supabase project** at supabase.com (free tier). Copy the Project
   URL and the `anon` public key from Project Settings → API.
3. **Run the schema** — Supabase Dashboard → SQL Editor → paste `supabase/schema.sql` → Run.
   Then run `supabase/enrichment.sql` (public-record awards).
4. **Configure env** — `cp .env.example .env.local`, fill in the URL + anon key.
   That's all the env there is; people and roles live in the database.
5. **Run** — `npm run dev` → open the printed localhost URL.
6. **Create your account & org** — in the app: *Create an account* → sign in →
   *Create organization*. You're the org's **admin**.
7. **Seed sample data (optional)** — now run `supabase/seed.sql` (it attaches
   rows to your org).
8. **Invite the team** — Team tab → *Invite someone* (email + role). They join
   automatically when they sign up with that email. Roles in §3.
9. **Deploy** — push to GitHub, import the repo at vercel.com, paste the same
   env vars into Vercel → Settings → Environment Variables. Auto-deploys on push.

> **Sign-ups & security.** Sign-ups can stay ENABLED: all data is scoped by org
> membership (RLS), so a stranger who signs up sees nothing of yours — they can
> only create their own empty org. Prefer an invite-only instance? Turn off
> sign-ups in Authentication settings and create users from the Dashboard; the
> Team-tab invite still assigns their org and role.
>
> **Why the SQL views say `security_invoker = on`:** Postgres views otherwise
> run with their owner's privileges and silently bypass Row Level Security on
> the tables beneath them. Don't remove that setting.

---

## 3. Accounts, orgs & roles

Sign-in is standard **email + password** (Supabase Auth). Seats are managed on
the **Team tab**, not in env files. (The old two-person access-code scheme is
gone — codes lived in the client bundle and couldn't scale.)

**Orgs — delineated from the first step of sign-up.** The sign-up screen makes
every new user choose their company path explicitly:

- **Join my company (invited)** — the screen verifies a pending Team-tab invite
  for that email *before* the account is created and names the company and role
  they're joining. The DB trigger then binds them to exactly that org. No
  invite → no account via this path.
- **Set up a new company** — the company name travels with the sign-up; the
  trigger creates that org fresh and empty with the user as admin.

An invite always outranks the company-name field, so an invited user can't
accidentally spawn a duplicate org. Either way, a user only ever sees the data
of orgs they belong to — Row Level Security enforces it on every table, so a
representative of one company can never receive another company's data, even
with a modified client. Users in multiple orgs get a switcher in the header.

**Roles** (per org, enforced in the database, mirrored in the UI):

| Role | Can see | Can add / edit | Can delete | Team & Integrations |
|------|---------|----------------|------------|---------------------|
| **Admin** | everything | yes | anything | manage both |
| **Super view** | everything | yes | only rows they created | view integrations |
| **Member** | job list + analytics | no | no | no |

### Verifying auth

`npm run verify:auth` checks the env shape offline; give it credentials and it
does a real round-trip — signs in, accepts pending invites, and lists that
account's orgs and roles:

```bash
SUPABASE_URL=https://yourref.supabase.co \
SUPABASE_ANON_KEY=your-anon-key \
TEST_EMAIL=you@company.com TEST_PW='...' \
node scripts/verify-auth.mjs
```

---

## 4. Cost estimate

This app is tiny in data terms (a few thousand bid rows, a couple of daily
logins). It sits **comfortably inside every relevant free tier**, so the
honest answer is **$0/month** to start.

| Service | Free tier covers | Your 2-user usage | Monthly cost |
|---------|------------------|-------------------|--------------|
| **Vercel** (Hobby) | personal/non-commercial hosting, 100 GB bandwidth | one small app, trivial traffic | **$0** |
| **Supabase** (Free) | 500 MB Postgres, 50K monthly active users, 5 GB egress, social/email auth | 2 users, <100 MB data | **$0** |
| Domain name (optional) | — | e.g. winningbid.app | ~$1–2/mo ($12–20/yr) |

**$0–2/month** realistically.

Two caveats worth knowing:

- **Vercel Hobby is for non-commercial use.** A two-person internal business
  tool is a gray area Vercel generally tolerates, but if you want to be clean
  about it, **Vercel Pro is $20/seat/month** — and for a 2-person internal app
  you typically need only **one** paid member (the deployer); the other just
  logs into the app, not Vercel. So **$20/month** if you go Pro.
- **Supabase Free pauses a project after ~7 days of zero activity.** Daily use
  keeps it awake; if you ever go quiet, the first visit wakes it (a few
  seconds). **Supabase Pro removes that and adds daily backups for $25/month** —
  worth it once the bid history is your system of record, not before.

**Bottom line for two users:**

| Phase | Setup | Cost/month |
|-------|-------|-----------|
| Get going | Vercel Hobby + Supabase Free | **$0** |
| "Don't make me think about it" | Vercel Pro (1 seat) + Supabase Pro | **~$45** |

The integrations (CompanyCam, Dataforma, the Discover sourcing jobs) don't
change hosting cost — they cost only whatever those vendors charge for API
access, plus possibly a Bright Data plan for scraping (see §6).

---

## 5. The new feature — competitor drill-down (Analytics)

On **Analytics → "Competitors Winning Our Bids,"** click any competitor (the
pie slice, the legend, or the list beneath it). A panel opens showing
**every bid that competitor took from you**, with:

- a **jurisdiction breakdown** — where they win (city, state, count), so you can
  see, e.g., "Apex owns Jackson and Southaven, MS,"
- **their winning price vs. your bid** on each job, with the % gap,
- the **material** and **why you lost**, and
- a **Source** column (`Internal` today; `Public record` once enrichment lands).

The intent you described — *"if we know someone is doing very well in a
jurisdiction, find out exactly how"* — is exactly this view. The panel now reads
the unified `competitor_wins_all` view (internal losses UNION public award
records from `enrichment.sql`), so once a sourcing job writes into
`competitor_awards`, a rival's wins appear here **even on jobs you never bid**,
marked `Public record`. If `enrichment.sql` hasn't been run yet, the panel
falls back to your internal history and says so.

The SQL behind it: `competitor_wins` / `competitor_jurisdiction_summary` in
`schema.sql`, and `competitor_awards` / `competitor_wins_all` /
`competitor_footprint` in `enrichment.sql`.

---

## 5a. Outcome verification & service areas

**Did we really win it?** Award notices captured from public sources are
classified against the org's legal names (**Team tab → Company names on public
records**): a notice naming the org is stored as a `self` award; anyone else is
a `competitor` award. For every decided bid, the job drawer shows a
**Public-record verification** panel with any notice from the same
state + municipality within ±240 days of the bid:

- marked *Awarded - Us* + a `self` notice → **confirms the win** (one click
  persists `verify_status = confirmed` with the notice URL; a ✓ appears in the
  pipeline)
- marked *Awarded - Us* + a notice naming someone else → **conflict** ⚠ —
  the public record disagrees with what was recorded; review the job
- marked *Awarded - Competitor* + a competitor notice → loss corroborated

First client: **Mid-Western Commercial Roofers, Inc.**
(mid-westerncommercialroofers.com, verified 2026-07) — since 1973, HQ Mobile AL
with offices in Clinton MS and Little Rock AR; installs Duro-Last (Golden Eagle
award contractor), Elevate, GAF, and Carlisle systems; officially serves nine
states: AL, AR, GA, KY, LA, MS, MO, NC, TN. `seed.sql` seeds its aliases and
that nine-state service area. (Older listings mention Pine Bluff AR and
Paducah KY offices — the current site does not.)

**MCR on the public record (verified 2026-07).** Everything below is a real,
sourced record and is seeded by `seed.sql`:

- **SAM.gov registration**: UEI `G3R7V7DZJFV6`, CAGE `6DAR8`, registered since
  May 2011, current registration active through **2027-06-12**. No *prime*
  federal contract awards appear under this UEI in FPDS/USASpending — their
  Army/Coast Guard work was likely subcontracted or pre-dates the UEI — so
  expect SAM award notices naming MCR to be rare until they win federal primes.
  (Note: the SAM record's website field points at an old domain,
  midwesternroofers.com — worth having them update it at sam.gov.)
- **TIPS (The Interlocal Purchasing System)**: MCR competed in the June-2024
  sealed-proposal round and was **awarded two cooperative roofing contracts** —
  `24060401` Roofing (through 2027-08-31) and `24060402` Roofing JOC (through
  2026-08-31). The bid request, advertisement, responder list, and signed
  contracts are all public on their TIPS vendor profile. Seeded as `self`
  award records. TIPS lists MCR serving **AL, AR, TX, OK, MS, LA, TN, KY, FL,
  GA** — TX, OK, FL are beyond the website's nine states (and MO/NC aren't on
  the TIPS list); adjust the service area on the Team tab if the bidding
  footprint should follow TIPS.
- **API correspondence**: the `source-sam-gov` function's parameters and field
  mapping were checked against GSA's published Get Opportunities v2 spec
  (`postedFrom/postedTo` in MM/dd/yyyy, `ncode`, two-letter `state`,
  `opportunitiesData` response). The function now also routes SAM **award
  notices** (`award.awardee`) straight into `competitor_awards`, classified
  self/competitor against each org's aliases — so verification records accrue
  automatically instead of cluttering the Discover queue.

**Service areas.** Each org declares where it works (**Team tab → Service
area**) — whole states now, with county / municipality / zip granularity in the
same table for later. The list drives the state pickers in filters, the bid
form, Analytics scope, *and* which regions the sourcing jobs query (SAM.gov is
polled once per unique state across all orgs, and rows fan out only to orgs
covering that state). An org with no service area gets the default nine-state
fallback list in the UI and no sourced bids.

---

## 5b. The Integrations tab — bring your own APIs

**Integrations** lets you plug in your own data sources without touching code:

- **Bid boards & sourcing APIs** — an editable list of any bid-board or
  procurement API you have access to (municipal bid boards, school-district RFP
  feeds, aggregator APIs like Dodge/ConstructConnect/BidNet). For each board you
  enter a name, the API URL, an optional key, and how the key is sent (X-API-Key
  header, Bearer token, or query param). The `source-custom-boards` Edge
  Function polls every **enabled** board daily and drops new rows into the
  Discover queue. Boards can be paused, edited, or removed anytime. APIs that
  don't return a simple JSON list can set a small `field_map` (see the comments
  at the top of `supabase/functions/source-custom-boards/index.ts`) or get a
  dedicated scraper.
- **Vendor integrations** — credentials for the systems behind the QB/DF/CC
  badges on each bid:
  - **CompanyCam**: with a token saved, the job drawer shows the crew's live
    site photos — search & link a CompanyCam project per job, thumbnails load
    from the linked project (proxied by the `companycam` Edge Function so the
    token never reaches the browser), with an "Open in CompanyCam" link.
  - **Dataforma**: "Push to Dataforma" in the job drawer sends the job's data
    (project, size, system, value, dates, customer) via the `dataforma-push`
    Edge Function and records synced/error + the Dataforma record id on the job.
  - **QuickBooks — Desktop AND Online**: two separate cards. MCR is on
    **Desktop** (Web Connector on the office machine); other companies can use
    **Online** (Intuit OAuth). Full client setup directions:
    `docs/quickbooks-setup.md`.

Configs live in the `integrations` table, protected by the same operator-only
RLS as everything else. **Don't store portal usernames/passwords here** — keys
saved on this tab are visible to both operators. Login-gated portals are
scraped from Edge Functions with credentials in Supabase secrets (§6).

**Promoting discovered bids** now opens the normal bid form prefilled with what
the source actually knows (title, agency, location, due date). You fill in the
real sqft, material, and value before it enters the pipeline — nothing is
guessed, so analytics stay honest.

---

## 6. Sourcing government bids (the Discover tab) — MCPs, portals & logins

Goal: automatically pull public roofing projects (10,000+ sf) across your seven
states into the `discovered_bids` table, *and* enrich the competitor drill-down
with public **award** data (who won, for how much) even on jobs you never bid.

There are two clean data paths and one "needs your login" path.

### A. Federal — free API, no scraping, no login

**SAM.gov** is the U.S. government's contract-opportunity system and it has a
**free public API**. Get a key in ~3 minutes at
`open.gsa.gov/api/get-opportunities-public-api`. Filter by **NAICS 238160
(Roofing Contractors)** plus state. This is the single best starting source —
clean JSON, award notices included, no login, no scraping. A Supabase Edge
Function on a daily cron writes results into `discovered_bids`.

- Opportunities: https://sam.gov/opportunities
- API docs: https://open.gsa.gov/api/get-opportunities-public-api/
- NAICS reference (Roofing): https://www.highergov.com/naics/238160-roofing-contractors/

### B. State & local — mostly need your registered vendor login

Each state runs its own procurement portal. Browsing open solicitations is
often public, but **full notices, plan rooms, and award results usually require
your registered vendor account.** That's the case you flagged — and it's fine:
the sourcing job signs in with *your* stored credentials (kept in Supabase
secrets / Edge Function env, never in the client) via a headless browser
session, then reads the pages you're entitled to see.

| State | Portal | Vendor registration / login |
|-------|--------|------------------------------|
| Alabama | STAARS Vendor Self Service | https://procurement.staars.alabama.gov/ · https://purchasing.alabama.gov/ |
| Mississippi | MAGIC supplier portal | https://sus.magic.ms.gov/ |
| Arkansas | ARBuy / Transform AR | state procurement site |
| Tennessee | **Edison** Supplier Portal | https://supplier.edison.tn.gov (Register as a Supplier) |
| Kentucky | eProcurement / VSS | https://vss.ky.gov/ |
| Missouri | MissouriBUYS | https://missouribuys.mo.gov/registration |
| Illinois | BidBuy / Illinois Procurement Gateway | state procurement site |

Beyond states, the richest local roofing volume is in **municipal & county bid
boards and school-district RFPs** — those are scattered, which is why aggregators
exist (below).

### C. The MCP / tooling to make B work

You have **Bright Data** already installed in this workspace — it's the right
tool for the login-required and scattered-local sources. It handles headless
browser sessions, logins, CAPTCHAs, and returns clean structured data, which is
exactly what portal scraping needs. Relevant Bright Data skills already
available to you: `scraper-builder`, `scrape`, `search`, `data-feeds`,
`competitive-intel`. Architecture:

1. **SAM.gov API** → federal opportunities + awards (no login). 
2. **Bright Data** scrapers → state portals (using your vendor logins) and
   municipal/school bid boards → normalized rows.
3. Both write into `public.discovered_bids`; you review and promote into the
   pipeline with one click.
4. For competitor enrichment, the same scrapers capture **award notices**
   (winner + amount) and tag them `source = 'public-record'` so they surface in
   the competitor drill-down.

Commercial aggregators can shortcut a lot of B if you'd rather buy than scrape:
**Dodge Construction Network**, **ConstructConnect**, and **BidNet Direct** all
cover public roofing solicitations across these states (subscription, and several
offer data feeds/APIs). Worth pricing against the build-it cost.

> **What needs a login, restated plainly:** SAM.gov (federal) does **not**.
> Most **state** portals do, for anything past the public teaser — the sourcing
> job uses your vendor accounts. Award *results* are sometimes public, sometimes
> login-gated; where they're public we can capture competitor pricing directly.

### Legal note

Pulling **public** solicitations and **public award** records is standard
competitive practice. When a portal requires your login, you're using access
you're entitled to — but check each portal's Terms of Use for automated-access
clauses, and keep request rates polite. Bright Data operates within site terms;
still, treat any login-gated source as "your account, your responsibility."

---

## 7. Next steps I can take when you're ready

- Deploy the **SAM.gov** and **source-custom-boards** Edge Functions, then run
  `supabase/cron.sql` (fill in the two placeholders) to schedule the **nightly
  end-of-day sweep** of every board. The Discover tab's **"Check boards now"**
  button runs the same sweep on demand for midday updates, and the tab shows
  when the boards were last checked.
- Build the first **Bright Data scraper** against one state portal (Tennessee
  Edison is a clean place to start) end-to-end into `discovered_bids`, and have
  it capture **award notices** into `competitor_awards` — the drill-down is
  already wired to show them.
```

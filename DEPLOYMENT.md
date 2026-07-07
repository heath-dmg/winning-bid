# WinningBid — production deployment runbook

Front end: Vite + React on **Vercel**. Back end: **Supabase** (Postgres + Auth +
Edge Functions + nightly cron). Total time: roughly an hour, mostly waiting.

## 0. Accounts you need

| What | Where | Cost |
|------|-------|------|
| Supabase project | supabase.com | free tier to start; Pro $25/mo for backups |
| Vercel account | vercel.com | Hobby free (non-commercial gray area); Pro $20/mo to be clean |
| SAM.gov API key | open.gsa.gov/api/get-opportunities-public-api | free |
| GitHub repo | github.com | free |

## 1. Back end (Supabase)

1. **Create the project** at supabase.com → note the Project URL, `anon` key,
   and `service_role` key (Project Settings → API), and the project ref
   (Project Settings → General).
2. **Run the SQL, in order** (Dashboard → SQL Editor):
   1. `supabase/schema.sql` — orgs, roles, tables, RLS, views
   2. `supabase/enrichment.sql` — award records + verification views
   3. `supabase/cron.sql` — nightly board sweep (fill in the ref + anon key
      placeholders first)
3. **Deploy the Edge Functions** — from the repo root:
   ```bash
   SUPABASE_PROJECT_REF=<ref> SAM_API_KEY=<key> \
   SB_URL=https://<ref>.supabase.co SB_SERVICE_ROLE=<service-role-key> \
   ./deploy.sh
   ```
   (Deploys source-sam-gov, source-custom-boards, companycam, dataforma-push
   and sets their secrets.)
4. **Auth settings** (Dashboard → Authentication):
   - Sign-ups may stay ON (data is org-siloed; see README §2). Turn OFF for an
     invite-only instance.
   - Email confirmation: your choice; the app handles both.

## 2. Front end (Vercel)

1. Push this repo to GitHub.
2. vercel.com → **Add New Project** → import the repo. `vercel.json` already
   sets the framework, SPA rewrites, and cache/security headers.
3. **Environment variables** (Settings → Environment Variables):
   - `VITE_SUPABASE_URL` = the Project URL
   - `VITE_SUPABASE_ANON_KEY` = the anon public key
4. Deploy. Add a custom domain if desired (Settings → Domains).

## 3. First-run (the client's admin)

1. Open the deployed URL → **Create an account** → *Set up a new company* →
   "Mid-Western Commercial Roofers, Inc."
2. SQL Editor → run `supabase/seed.sql` (optional sample data + the real MCR
   aliases, nine-state service area, and TIPS award records).
3. Team tab → invite the team (email + role).
4. Integrations tab → paste CompanyCam token, Dataforma URL + key, QuickBooks
   per `docs/quickbooks-setup.md`.
5. Jobs tab → **Import CSV** of historical bids.
6. Phones: open the site in Safari → Share → **Add to Home Screen** — the app
   runs full-screen with its own icon (manifest + icons ship in `public/`).

## 4. Post-deploy smoke checklist

- [ ] Sign-up (new company) lands in an empty workspace as admin
- [ ] Invited email joins the RIGHT company with the invited role
- [ ] Discover → **Check boards now** returns a SAM.gov summary
- [ ] `cron.job_run_details` shows the nightly sweep after its first night
- [ ] Job drawer: CompanyCam search works; Dataforma push flips the badge
- [ ] Second test company sees none of the first company's data
- [ ] `npm run verify:auth` passes with live creds (see README §3)

## 5. Costs at steady state (one client)

Supabase Free + Vercel Hobby run $0; the "don't think about it" setup is
Supabase Pro ($25) + Vercel Pro ($20) ≈ **$45/month**, unchanged from the
original estimate. Each additional client company adds ~0 marginal hosting
cost until well past 500 MB of data.

## 6. Later: App Store build

Approved separately. Plan: wrap this same codebase with Capacitor (5–7 day
timeline to TestFlight; Apple Developer account $99/yr required), plus a small
`devices` table for push tokens. Nothing in this deployment blocks it.

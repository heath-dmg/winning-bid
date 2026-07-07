-- ============================================================================
--  WinningBid — nightly board sweep (run once in the SQL Editor)
--
--  Schedules BOTH sourcing Edge Functions to run automatically once per day
--  at end of day, so the Discover queue is fresh every morning:
--    · source-sam-gov        (federal notices + award capture)
--    · source-custom-boards  (every enabled board on the Integrations tab)
--  The "Check boards now" button in the app runs the same sweep on demand.
--
--  SETUP (once):
--  1. Dashboard → Database → Extensions → enable  pg_cron  and  pg_net.
--  2. Replace the two placeholders below:
--       YOUR-PROJECT-ref  → your project ref (Project Settings → General)
--       YOUR-ANON-KEY     → the anon public key (Project Settings → API)
--  3. Deploy the functions with:  supabase functions deploy source-sam-gov
--                                 supabase functions deploy source-custom-boards
--     If your functions enforce JWT verification (the default), the anon key
--     below satisfies it. Nothing sensitive is exposed: the anon key already
--     ships in the client bundle, and the functions do their writes with the
--     service role from THEIR OWN environment.
--
--  TIMEZONE: pg_cron runs in UTC. '0 4 * * *' = 04:00 UTC
--    = 11:00 PM Central during daylight saving (10:00 PM CST in winter).
--  Adjust the hour if you want a strict local 11 PM year-round.
-- ============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net schema extensions;

-- Safe re-run: drop existing schedules first (ignore "not found" notices).
do $$ begin
  perform cron.unschedule('winningbid-sweep-sam');
exception when others then null; end $$;
do $$ begin
  perform cron.unschedule('winningbid-sweep-boards');
exception when others then null; end $$;

select cron.schedule(
  'winningbid-sweep-sam',
  '0 4 * * *',   -- end of day US Central (see timezone note above)
  $$
  select net.http_post(
    url     := 'https://YOUR-PROJECT-ref.supabase.co/functions/v1/source-sam-gov',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer YOUR-ANON-KEY"}'::jsonb,
    body    := '{}'::jsonb
  );
  $$
);

select cron.schedule(
  'winningbid-sweep-boards',
  '10 4 * * *',  -- ten minutes later, same night
  $$
  select net.http_post(
    url     := 'https://YOUR-PROJECT-ref.supabase.co/functions/v1/source-custom-boards',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer YOUR-ANON-KEY"}'::jsonb,
    body    := '{}'::jsonb
  );
  $$
);

-- Check what's scheduled / recent runs:
--   select jobname, schedule, active from cron.job;
--   select jobname, status, return_message, start_time
--     from cron.job_run_details order by start_time desc limit 10;

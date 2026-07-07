#!/usr/bin/env bash
# ============================================================================
#  WinningBid — one-shot backend deploy (Supabase side)
#  Prereqs: supabase CLI installed + logged in (supabase login)
#
#  Usage:
#    SUPABASE_PROJECT_REF=abcdefgh \
#    SAM_API_KEY=your-sam-gov-key \
#    SB_URL=https://abcdefgh.supabase.co \
#    SB_SERVICE_ROLE=eyJ... \
#    ./deploy.sh
#
#  The SQL files are NOT run here (the CLI can't reach the SQL editor):
#  run schema.sql → enrichment.sql → cron.sql → seed.sql in the Dashboard,
#  in that order. Full runbook: DEPLOYMENT.md
# ============================================================================
set -euo pipefail

: "${SUPABASE_PROJECT_REF:?Set SUPABASE_PROJECT_REF (Project Settings → General)}"
: "${SAM_API_KEY:?Set SAM_API_KEY (free key from open.gsa.gov/api/get-opportunities-public-api)}"
: "${SB_URL:?Set SB_URL (https://<ref>.supabase.co)}"
: "${SB_SERVICE_ROLE:?Set SB_SERVICE_ROLE (Project Settings → API → service_role key)}"

echo "→ Linking project $SUPABASE_PROJECT_REF"
supabase link --project-ref "$SUPABASE_PROJECT_REF"

echo "→ Setting function secrets"
supabase secrets set \
  SAM_API_KEY="$SAM_API_KEY" \
  SB_URL="$SB_URL" \
  SB_SERVICE_ROLE="$SB_SERVICE_ROLE"

echo "→ Deploying Edge Functions"
supabase functions deploy source-sam-gov
supabase functions deploy source-custom-boards
supabase functions deploy companycam
supabase functions deploy dataforma-push

echo
echo "✓ Backend functions deployed."
echo
echo "Still to do (once, in the Supabase Dashboard):"
echo "  1. SQL Editor → run supabase/schema.sql, then enrichment.sql"
echo "  2. SQL Editor → run supabase/cron.sql (fill in the 2 placeholders)"
echo "     → nightly end-of-day board sweep"
echo "  3. After creating your org in the app → run supabase/seed.sql (optional)"
echo
echo "Frontend: push to GitHub → import at vercel.com → set env vars"
echo "  VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (see .env.example)."
echo "Full checklist: DEPLOYMENT.md"

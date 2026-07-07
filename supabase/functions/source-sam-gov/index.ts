// ============================================================================
//  Supabase Edge Function — source-sam-gov
//  Pulls federal roofing opportunities (NAICS 238160) from the SAM.gov public
//  API for the seven operating states and upserts them into discovered_bids.
//  No login required — SAM.gov issues a free API key.
//
//  Deploy:   supabase functions deploy source-sam-gov
//  Secrets:  supabase secrets set SAM_API_KEY=xxxx \
//                                  SB_URL=https://<ref>.supabase.co \
//                                  SB_SERVICE_ROLE=eyJ...   (service role key)
//  Schedule: in Supabase Dashboard → Edge Functions → Cron, run daily, e.g.
//            0 9 * * *   (09:00 UTC). Or use pg_cron + net.http_post.
//
//  Test locally: supabase functions serve source-sam-gov  then POST to it.
// ============================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const jsonResp = (body, status = 200) =>
  jsonResp(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });


const NAICS = "238160"; // Roofing Contractors
const MIN_SQFT = 10000; // we only chase 10k+ sf; SAM rarely gives sqft, so this
                        // is a soft filter applied later during human review.

// SAM.gov dates are MM/dd/yyyy
function fmt(d: Date) {
  return `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}/${d.getFullYear()}`;
}

Deno.serve(async (req) => {
  // browser preflight for the in-app "Check boards now" button
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const SAM_API_KEY = Deno.env.get("SAM_API_KEY");
  // SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are injected automatically by the
  // platform; SB_URL / SB_SERVICE_ROLE remain supported as manual overrides.
  const SB_URL = Deno.env.get("SB_URL") ?? Deno.env.get("SUPABASE_URL");
  const SB_SERVICE_ROLE = Deno.env.get("SB_SERVICE_ROLE") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!SAM_API_KEY || !SB_URL || !SB_SERVICE_ROLE) {
    return jsonResp({ error: "Missing SAM_API_KEY secret (set it with: supabase secrets set SAM_API_KEY=... — free key from open.gsa.gov)." }, 500);
  }

  const supabase = createClient(SB_URL, SB_SERVICE_ROLE);
  const to = new Date();
  const from = new Date(to.getTime() - 14 * 86400000); // last 14 days

  // Multi-org, service-area driven: each org declares where it works in
  // public.service_areas (managed on the Team tab). We query SAM.gov once per
  // unique state, then fan the rows out only to the orgs covering that state.
  // Orgs with no service area get nothing — by design.
  const { data: areas, error: areaErr } = await supabase
    .from("service_areas").select("org_id, state_code");
  if (areaErr) return jsonResp({ error: areaErr.message }, 500);

  // org names + aliases, to classify award notices as OUR win vs a competitor's
  const { data: orgRows } = await supabase.from("orgs").select("id, name, aliases");
  const norm = (s: string) => s.toLowerCase().replace(/[.,']/g, "").replace(/\b(inc|llc|co|corp|company)\b/g, "").replace(/\s+/g, " ").trim();
  const orgAliases = new Map<string, string[]>();
  for (const o of orgRows ?? []) {
    orgAliases.set(o.id, [o.name, ...(o.aliases || "").split(",")].map((n: string) => norm(n)).filter(Boolean));
  }
  const byState = new Map<string, Set<string>>();
  for (const a of areas ?? []) {
    const code = (a.state_code || "").toUpperCase();
    if (!code) continue;
    if (!byState.has(code)) byState.set(code, new Set());
    byState.get(code)!.add(a.org_id);
  }
  if (!byState.size) return new Response(JSON.stringify({ ok: true, note: "no service areas configured yet" });

  let inserted = 0, scanned = 0, awardsCaptured = 0;
  const errors: string[] = [];

  for (const st of byState.keys()) {
    const url = new URL("https://api.sam.gov/opportunities/v2/search");
    url.searchParams.set("api_key", SAM_API_KEY);
    url.searchParams.set("postedFrom", fmt(from));
    url.searchParams.set("postedTo", fmt(to));
    url.searchParams.set("ncode", NAICS);
    url.searchParams.set("state", st);
    url.searchParams.set("limit", "100");

    try {
      const res = await fetch(url.toString());
      if (!res.ok) { errors.push(`${st}: HTTP ${res.status}`); continue; }
      const json = await res.json();
      const all = json.opportunitiesData || [];

      // AWARD NOTICES → competitor_awards (this powers win verification and the
      // competitor drill-down); everything else → the Discover queue below.
      const awardNotices = all.filter((o: any) => o.award?.awardee?.name);
      if (awardNotices.length) {
        const orgIds = [...(byState.get(st) ?? [])];
        const awardRows = orgIds.flatMap((oid) => awardNotices.map((o: any) => {
          const awardee = String(o.award.awardee.name);
          const isSelf = (orgAliases.get(oid) ?? []).some((a) => a && norm(awardee) === a);
          return {
            org_id: oid,
            competitor: awardee,
            awardee_type: isSelf ? "self" : "competitor",
            raw_awardee: awardee,
            state: o.placeOfPerformance?.state?.name || st,
            municipality: o.placeOfPerformance?.city?.name || null,
            agency: o.fullParentPathName || o.organizationName || null,
            project: o.title,
            naics: NAICS,
            award_amount: Number(String(o.award.amount ?? "").replace(/[^0-9.]/g, "")) || null,
            award_date: o.award.date ? String(o.award.date).slice(0, 10) : null,
            source: "SAM.gov",
            source_url: o.uiLink || null,
          };
        })).filter((r: any) => r.award_date);
        if (awardRows.length) {
          const { data: aData, error: aErr } = await supabase
            .from("competitor_awards")
            .upsert(awardRows, { onConflict: "org_id,source,project,award_date", ignoreDuplicates: true })
            .select("id");
          if (aErr) errors.push(`${st} awards: ${aErr.message}`);
          else awardsCaptured += aData?.length ?? 0;
        }
      }

      const rows = all.filter((o: any) => !o.award?.awardee?.name).map((o: any) => ({
        source: "SAM.gov",
        source_id: o.noticeId || o.solicitationNumber,
        title: o.title,
        agency: o.fullParentPathName || o.organizationName || null,
        state: o.placeOfPerformance?.state?.code || st,
        municipality: o.placeOfPerformance?.city?.name || null,
        naics: NAICS,
        est_sqft: null, // SAM rarely exposes sqft; reviewer fills this in
        due_date: o.responseDeadLine ? o.responseDeadLine.slice(0, 10) : null,
        url: o.uiLink || null,
        raw: o,
        status: "new",
        // rows without a notice id are skipped: Postgres UNIQUE treats NULLs as
        // distinct, so a null source_id would defeat the (source, source_id)
        // dedupe and re-insert the same notice every run.
      })).filter((r: any) => r.source_id);
      scanned += rows.length;

      // SAM stores the human-readable notice description behind a separate API
      // URL (raw.description). Fetch the text so the Discover detail drawer can
      // show the full write-up — capped per state to stay under rate limits.
      let descFetches = 0;
      for (const r of rows) {
        const dUrl = r.raw?.description;
        if (typeof dUrl !== "string" || !dUrl.startsWith("http") || descFetches >= 25) continue;
        try {
          descFetches++;
          const dres = await fetch(`${dUrl}${dUrl.includes("?") ? "&" : "?"}api_key=${SAM_API_KEY}`);
          if (dres.ok) {
            const dj = await dres.json();
            const text = String(dj.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
            if (text) r.raw.descriptionText = text.slice(0, 4000);
          }
        } catch { /* description is nice-to-have; the notice link still works */ }
      }

      if (rows.length) {
        // fan the rows out to the orgs whose service area covers this state;
        // upsert on (org_id, source, source_id) so re-runs don't duplicate.
        // .select() returns only rows actually inserted, so the count is real.
        const orgIds = [...(byState.get(st) ?? [])];
        const withOrgs = orgIds.flatMap((oid) => rows.map((r: any) => ({ ...r, org_id: oid })));
        const { data, error } = await supabase
          .from("discovered_bids")
          .upsert(withOrgs, { onConflict: "org_id,source,source_id", ignoreDuplicates: true })
          .select("id");
        if (error) errors.push(`${st}: ${error.message}`);
        else inserted += data?.length ?? 0;
      }
    } catch (e) {
      errors.push(`${st}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return jsonResp({ ok: errors.length === 0, scanned, upserted: inserted, awardsCaptured, errors });
});

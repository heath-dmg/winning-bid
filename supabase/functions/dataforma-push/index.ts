// ============================================================================
//  Supabase Edge Function — dataforma-push
//  Pushes a WinningBid job to Dataforma using the org's credentials from
//  public.integrations (kind='dataforma', set on the Integrations tab).
//  Triggered from the job drawer ("Push to Dataforma"); records the result on
//  the job (df: synced | error, df_id, df_error, df_pushed_at) so the QB/DF/CC
//  badges in the pipeline reflect reality.
//
//  POST JSON: { org_id, job_id }
//  Caller must be an admin/super member of org_id (their JWT + RLS enforce it:
//  the job UPDATE below runs under the SERVICE role, but membership is checked
//  first with the caller's own token).
//
//  Dataforma's web-service API is provisioned per customer (endpoints differ
//  by account/module). This function sends a normalized JSON payload to
//  `<base_url>/projects` by default — adjust ENDPOINT/payload mapping below to
//  the spec Dataforma enables for MCR's account. Everything else (auth,
//  status tracking, UI) stays the same.
//
//  Deploy:   supabase functions deploy dataforma-push
// ============================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const SB_URL = Deno.env.get("SUPABASE_URL")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const { org_id, job_id } = await req.json();
    if (!org_id || !job_id) return json({ error: "org_id and job_id are required." }, 400);

    // 1. Caller must be an admin or super of the org.
    const userClient = createClient(SB_URL, ANON, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "Not signed in." }, 401);
    const { data: mem } = await userClient.from("org_members")
      .select("role").eq("org_id", org_id).limit(1);
    if (!mem?.length) return json({ error: "Not a member of this organization." }, 403);
    if (!["admin", "super"].includes(mem[0].role)) return json({ error: "Members are read-only — ask an admin to push." }, 403);

    const svc = createClient(SB_URL, SERVICE);

    // 2. Load job + credentials.
    const { data: job } = await svc.from("jobs").select("*").eq("id", job_id).eq("org_id", org_id).maybeSingle();
    if (!job) return json({ error: "Job not found." }, 404);
    const { data: integ } = await svc.from("integrations")
      .select("api_key, base_url").eq("org_id", org_id).eq("kind", "dataforma").limit(1).maybeSingle();
    if (!integ?.api_key || !integ?.base_url) {
      return json({ error: "Dataforma isn't configured — add the API base URL and key on the Integrations tab." }, 400);
    }

    // 3. Normalized payload (map to the fields Dataforma provisions for the account).
    const payload = {
      external_id: job.id,                       // WinningBid job id — dedupe key on re-push
      name: job.project,
      status: job.status,
      address: { city: job.municipality, state: job.state },
      building: { roof_area_sqft: job.sqft, roof_system: job.material },
      customer: job.gc || null,
      estimator: job.estimator || null,
      project_type: job.project_type,
      contract_value: job.value || 0,
      bid_date: job.bid_date,
      due_date: job.due_date,
      source: "WinningBid",
    };

    const ENDPOINT = `${integ.base_url.replace(/\/+$/, "")}/projects`;
    let dfId: string | null = job.df_id ?? null;
    let dfError: string | null = null;
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-API-Key": integ.api_key, Accept: "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) dfError = `Dataforma: HTTP ${res.status} ${await res.text().catch(() => "")}`.slice(0, 500);
      else {
        const body = await res.json().catch(() => ({}));
        dfId = String(body.id ?? body.project_id ?? dfId ?? "");
      }
    } catch (e) {
      dfError = e instanceof Error ? e.message : String(e);
    }

    // 4. Record the outcome on the job so the DF badge tells the truth.
    await svc.from("jobs").update({
      df: dfError ? "error" : "synced",
      df_id: dfId || null,
      df_error: dfError,
      df_pushed_at: new Date().toISOString(),
    }).eq("id", job_id);

    return dfError ? json({ ok: false, error: dfError }, 502) : json({ ok: true, df_id: dfId });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});

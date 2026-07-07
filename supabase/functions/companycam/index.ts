// ============================================================================
//  Supabase Edge Function — companycam
//  Authenticated proxy to the CompanyCam REST API, so site photos appear in
//  the job drawer. The browser never sees the CompanyCam token: it lives in
//  public.integrations (kind='companycam', set on the Integrations tab) and
//  is only read here, server-side.
//
//  Actions (POST JSON):
//    { org_id, action: "projects", q }            → search projects by name
//    { org_id, action: "photos", project_id }     → photos for a project
//
//  Caller must be a signed-in member of org_id (checked via their JWT + RLS).
//
//  Deploy:   supabase functions deploy companycam
//  Secrets:  SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are
//            injected automatically by Supabase — nothing to set.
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
    const { org_id, action, q, project_id } = await req.json();
    if (!org_id || !action) return json({ error: "org_id and action are required." }, 400);

    // 1. Authenticate the caller and confirm org membership (their JWT + RLS).
    const userClient = createClient(SB_URL, ANON, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "Not signed in." }, 401);
    const { data: mem } = await userClient.from("org_members").select("org_id").eq("org_id", org_id).limit(1);
    if (!mem?.length) return json({ error: "Not a member of this organization." }, 403);

    // 2. Load the org's CompanyCam credentials (service role — never sent to client).
    const svc = createClient(SB_URL, SERVICE);
    const { data: integ } = await svc.from("integrations")
      .select("api_key, base_url").eq("org_id", org_id).eq("kind", "companycam").limit(1).maybeSingle();
    if (!integ?.api_key) return json({ error: "CompanyCam isn't configured — add the API token on the Integrations tab." }, 400);
    const base = (integ.base_url || "https://api.companycam.com/v2").replace(/\/+$/, "");
    const ccHeaders = { Authorization: `Bearer ${integ.api_key}`, Accept: "application/json" };

    // 3. Proxy the request.
    if (action === "projects") {
      const res = await fetch(`${base}/projects?query=${encodeURIComponent(q || "")}&per_page=10`, { headers: ccHeaders });
      if (!res.ok) return json({ error: `CompanyCam: HTTP ${res.status}` }, 502);
      const projects = (await res.json() as any[]).map((p) => ({
        id: String(p.id), name: p.name,
        photo_count: p.photo_count ?? null,
        address: [p.address?.street_address_1, p.address?.city, p.address?.state].filter(Boolean).join(", ") || null,
      }));
      return json({ projects });
    }

    if (action === "photos") {
      if (!project_id) return json({ error: "project_id is required." }, 400);
      const res = await fetch(`${base}/projects/${encodeURIComponent(project_id)}/photos?per_page=24`, { headers: ccHeaders });
      if (!res.ok) return json({ error: `CompanyCam: HTTP ${res.status}` }, 502);
      const photos = (await res.json() as any[]).map((p) => {
        const uris: any[] = p.uris || [];
        const pick = (t: string) => uris.find((u) => u.type === t)?.uri || uris.find((u) => u.type === t)?.url;
        return {
          id: String(p.id),
          thumb: pick("thumbnail") || pick("web") || p.photo_url || null,
          full: pick("web") || pick("original") || p.photo_url || null,
          captured_at: p.captured_at ?? p.created_at ?? null,
        };
      }).filter((p) => p.thumb);
      return json({ photos, project_url: `https://app.companycam.com/projects/${encodeURIComponent(project_id)}` });
    }

    return json({ error: `Unknown action: ${action}` }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});

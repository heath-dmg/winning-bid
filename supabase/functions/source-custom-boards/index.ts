// ============================================================================
//  Supabase Edge Function — source-custom-boards
//  Polls every ENABLED kind='bid-board' row the operators added on the
//  Integrations tab, and upserts results into discovered_bids. This is how
//  user-supplied APIs (municipal bid boards, school-district feeds, aggregator
//  APIs) flow into the Discover queue with zero code changes.
//
//  Deploy:   supabase functions deploy source-custom-boards
//  Secrets:  supabase secrets set SB_URL=https://<ref>.supabase.co \
//                                  SB_SERVICE_ROLE=eyJ...   (service role key)
//  Schedule: daily cron, same as source-sam-gov.
//
//  Board contract (kept deliberately simple):
//   - GET base_url must return JSON — either an array of items, or an object
//     whose array lives at field_map.items (dot path, e.g. "data.results").
//   - Auth per the board's auth_type: header-x-api-key | header-bearer |
//     query-api_key | none.
//   - Each item is mapped to discovered_bids columns via field_map (dot paths):
//       { "items": "results", "id": "solicitationId", "title": "name",
//         "agency": "buyer.name", "state": "location.state",
//         "municipality": "location.city", "due_date": "closeDate", "url": "link" }
//     Missing map entries fall back to common field names (id, title, name,
//     agency, state, city, due_date/closeDate, url/link).
//   - APIs that don't fit this contract get their own small function or a
//     Bright Data scraper — this covers the common "JSON list" case.
// ============================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const jsonResp = (body, status = 200) =>
  jsonResp(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });


function getPath(obj: unknown, path?: string): unknown {
  if (!obj || !path) return undefined;
  return path.split(".").reduce<any>((o, k) => (o == null ? undefined : o[k]), obj);
}
function pick(item: any, map: any, key: string, fallbacks: string[]): string | null {
  const mapped = getPath(item, map?.[key]);
  if (mapped != null && mapped !== "") return String(mapped);
  for (const f of fallbacks) {
    const v = getPath(item, f);
    if (v != null && v !== "") return String(v);
  }
  return null;
}

Deno.serve(async (req) => {
  // browser preflight for the in-app "Check boards now" button
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  // platform-injected credentials, with manual override support
  const SB_URL = Deno.env.get("SB_URL") ?? Deno.env.get("SUPABASE_URL");
  const SB_SERVICE_ROLE = Deno.env.get("SB_SERVICE_ROLE") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!SB_URL || !SB_SERVICE_ROLE) {
    return jsonResp({ error: "Missing Supabase credentials in the function environment." }, 500);
  }
  const supabase = createClient(SB_URL, SB_SERVICE_ROLE);

  const { data: boards, error: bErr } = await supabase
    .from("integrations")
    .select("*")
    .eq("kind", "bid-board")
    .eq("enabled", true);
  if (bErr) return jsonResp({ error: bErr.message }, 500);

  let upserted = 0, scanned = 0;
  const errors: string[] = [];

  for (const board of boards ?? []) {
    try {
      const url = new URL(board.base_url);
      const headers: Record<string, string> = { Accept: "application/json" };
      if (board.api_key) {
        if (board.auth_type === "header-bearer") headers["Authorization"] = `Bearer ${board.api_key}`;
        else if (board.auth_type === "query-api_key") url.searchParams.set("api_key", board.api_key);
        else if (board.auth_type !== "none") headers["X-API-Key"] = board.api_key;
      }

      const res = await fetch(url.toString(), { headers });
      if (!res.ok) { errors.push(`${board.name}: HTTP ${res.status}`); continue; }
      const json = await res.json();
      const map = board.field_map || {};
      const items: any[] = Array.isArray(json) ? json : (getPath(json, map.items) as any[]) ?? [];
      if (!Array.isArray(items)) { errors.push(`${board.name}: response is not a JSON array (set field_map.items).`); continue; }
      scanned += items.length;

      const rows = items.map((it) => {
        const due = pick(it, map, "due_date", ["due_date", "dueDate", "closeDate", "close_date", "deadline"]);
        return {
          org_id: board.org_id,          // boards belong to an org; rows follow
          source: board.name,
          source_id: pick(it, map, "id", ["id", "solicitationId", "solicitation_id", "noticeId", "number"]),
          title: pick(it, map, "title", ["title", "name", "subject"]) ?? "(untitled)",
          agency: pick(it, map, "agency", ["agency", "buyer", "buyer.name", "organization"]),
          state: pick(it, map, "state", ["state", "location.state"]),
          municipality: pick(it, map, "municipality", ["city", "municipality", "location.city"]),
          naics: pick(it, map, "naics", ["naics", "naicsCode"]),
          est_sqft: null,
          due_date: due ? due.slice(0, 10) : null,
          url: pick(it, map, "url", ["url", "link", "href"]),
          raw: it,
          status: "new",
        };
      }).filter((r) => r.source_id); // no stable id → skip; the unique index can't dedupe nulls

      if (rows.length) {
        const { data, error } = await supabase
          .from("discovered_bids")
          .upsert(rows, { onConflict: "org_id,source,source_id", ignoreDuplicates: true })
          .select("id");
        if (error) errors.push(`${board.name}: ${error.message}`);
        else upserted += data?.length ?? 0;
      }
    } catch (e) {
      errors.push(`${board.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return new Response(JSON.stringify({ ok: errors.length === 0, boards: boards?.length ?? 0, scanned, upserted, errors });
});

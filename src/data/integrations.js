// ----------------------------------------------------------------------------
//  Data layer for the Integrations tab.
//
//  Two kinds of rows in public.integrations:
//    kind = 'bid-board'   → user-supplied bid-board / procurement APIs; the
//                           source-custom-boards Edge Function polls each
//                           enabled one daily and writes into discovered_bids.
//    kind = 'companycam' | 'quickbooks' | 'dataforma'
//                         → one config row per vendor integration.
//
//  Keys stored here are readable by both operators (RLS: operators only) and
//  by the sourcing jobs. Portal usernames/passwords do NOT go here — those
//  belong in Supabase Edge Function secrets.
// ----------------------------------------------------------------------------
import { supabase } from "../supabaseClient.js";

export const VENDOR_KINDS = [
  { kind: "companycam", label: "CompanyCam", hint: "REST API token — Settings → API in CompanyCam. Linked-project photos show in the job drawer." },
  { kind: "quickbooks-desktop", label: "QuickBooks Desktop", hint: "This client (MCR) uses Desktop: sync runs through the QuickBooks Web Connector on the office machine — see docs/quickbooks-setup.md. Store the Web Connector shared password here." },
  { kind: "quickbooks-online", label: "QuickBooks Online", hint: "For companies on QBO: Intuit OAuth app credentials (see docs/quickbooks-setup.md). Leave empty when the org uses Desktop." },
  { kind: "dataforma", label: "Dataforma", hint: "API base URL + key from your Dataforma admin. \"Push to Dataforma\" in the job drawer uses these." },
];

export const AUTH_TYPES = [
  ["header-x-api-key", "Header: X-API-Key"],
  ["header-bearer", "Header: Authorization Bearer"],
  ["query-api_key", "Query param: ?api_key="],
  ["none", "No auth (public feed)"],
];

export async function listIntegrations(orgId) {
  const { data, error } = await supabase
    .from("integrations")
    .select("*")
    .eq("org_id", orgId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function addIntegration(orgId, rec) {
  const { data, error } = await supabase.from("integrations")
    .insert({ ...rec, org_id: orgId }).select().single();
  if (error) throw error;
  return data;
}

export async function updateIntegration(id, patch) {
  const { data, error } = await supabase.from("integrations").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function deleteIntegration(id) {
  const { error } = await supabase.from("integrations").delete().eq("id", id);
  if (error) throw error;
}

// One row per vendor kind per org — insert on first save, update after.
export async function saveVendor(orgId, kind, label, patch) {
  const { data: existing, error: qErr } = await supabase
    .from("integrations").select("id").eq("org_id", orgId).eq("kind", kind).limit(1);
  if (qErr) throw qErr;
  if (existing && existing.length) return updateIntegration(existing[0].id, patch);
  return addIntegration(orgId, { kind, name: label, ...patch });
}

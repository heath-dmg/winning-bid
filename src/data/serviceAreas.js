// ----------------------------------------------------------------------------
//  Service areas — where an org operates. Drives the state/municipality lists
//  everywhere in the UI and which regions the sourcing jobs pull bids for.
//  kind: 'state' | 'county' | 'municipality' | 'zip' (coverage can tighten
//  from whole states down to zips as an org's needs evolve).
// ----------------------------------------------------------------------------
import { supabase } from "../supabaseClient.js";
import { STATES, US_STATES } from "../lib/constants.js";

export async function listAreas(orgId) {
  const { data, error } = await supabase
    .from("service_areas").select("*")
    .eq("org_id", orgId)
    .order("state", { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function addArea(orgId, { kind = "state", state, name = null }) {
  const code = (US_STATES.find(([n]) => n === state) || [])[1];
  if (!code) throw new Error(`Unknown state: ${state}`);
  const { data, error } = await supabase
    .from("service_areas")
    .insert({ org_id: orgId, kind, state, state_code: code, name: name || null })
    .select().single();
  if (error) throw error;
  return data;
}

export async function removeArea(id) {
  const { error } = await supabase.from("service_areas").delete().eq("id", id);
  if (error) throw error;
}

// Distinct full state names for the org, for filters/forms/analytics.
// Falls back to the default seven until the org configures coverage.
export function areasToStates(areas) {
  const s = [...new Set((areas || []).map((a) => a.state).filter(Boolean))];
  return s.length ? s.sort() : STATES;
}

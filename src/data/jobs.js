// ----------------------------------------------------------------------------
//  Data layer — all Supabase reads/writes for the jobs table live here.
//  Every function is scoped to an org. RLS enforces membership and role on
//  the server; passing orgId here just selects WHICH of the caller's orgs.
// ----------------------------------------------------------------------------
import { supabase } from "../supabaseClient.js";

export async function listJobs(orgId) {
  const { data, error } = await supabase
    .from("jobs")
    .select("*")
    .eq("org_id", orgId)
    .order("bid_date", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function createJob(orgId, job) {
  // created_by defaults to auth.uid() server-side
  const { data, error } = await supabase
    .from("jobs").insert({ ...job, org_id: orgId }).select().single();
  if (error) throw error;
  return data;
}

export async function updateJob(id, patch) {
  // never allow org_id / created_by to drift on edit
  const { org_id, created_by, ...safe } = patch;
  const { data, error } = await supabase
    .from("jobs").update(safe).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function deleteJob(id) {
  const { error } = await supabase.from("jobs").delete().eq("id", id);
  if (error) throw error;
}

export async function bulkInsert(orgId, rows) {
  if (!rows.length) return [];
  const { data, error } = await supabase
    .from("jobs").insert(rows.map((r) => ({ ...r, org_id: orgId }))).select();
  if (error) throw error;
  return data || [];
}

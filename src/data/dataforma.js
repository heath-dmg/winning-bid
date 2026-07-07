// ----------------------------------------------------------------------------
//  Dataforma — push a WinningBid job to Dataforma via the `dataforma-push`
//  Edge Function (credentials stay server-side; caller must be admin/super).
// ----------------------------------------------------------------------------
import { supabase } from "../supabaseClient.js";

export async function pushJob(orgId, jobId) {
  const { data, error } = await supabase.functions.invoke("dataforma-push", {
    body: { org_id: orgId, job_id: jobId },
  });
  if (error) throw new Error(error.message || "Dataforma push failed.");
  if (data?.error) throw new Error(data.error);
  return data; // { ok: true, df_id }
}

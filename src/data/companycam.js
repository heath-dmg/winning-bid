// ----------------------------------------------------------------------------
//  CompanyCam — client calls to the `companycam` Edge Function (the token
//  never reaches the browser; the function checks the caller's org membership).
// ----------------------------------------------------------------------------
import { supabase } from "../supabaseClient.js";

async function call(body) {
  const { data, error } = await supabase.functions.invoke("companycam", { body });
  if (error) throw new Error(error.message || "CompanyCam request failed.");
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function searchProjects(orgId, q) {
  const d = await call({ org_id: orgId, action: "projects", q });
  return d.projects || [];
}

export async function projectPhotos(orgId, projectId) {
  const d = await call({ org_id: orgId, action: "photos", project_id: projectId });
  return { photos: d.photos || [], projectUrl: d.project_url || null };
}

// ----------------------------------------------------------------------------
//  Data layer for orgs, membership, roles, and invites (Team tab).
//  Roles: admin (everything) · super (add/edit; delete own rows only)
//         · member (read-only).
// ----------------------------------------------------------------------------
import { supabase } from "../supabaseClient.js";

// All orgs the signed-in user belongs to, with their role in each.
export async function myMemberships() {
  const { data, error } = await supabase
    .from("org_members")
    .select("org_id, role, orgs ( id, name )")
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data || []).map((m) => ({ org_id: m.org_id, role: m.role, name: m.orgs?.name || "Unnamed org" }));
}

// Accept any invites that arrived after this account was created.
export async function acceptPendingInvites() {
  const { error } = await supabase.rpc("accept_pending_invites");
  if (error) throw error;
}

// Pre-signup: which company (if any) has invited this email, and as what role?
// Used by the sign-up screen so people join the RIGHT company knowingly.
export async function pendingInviteFor(email) {
  const { data, error } = await supabase.rpc("pending_invite_for", { p_email: email });
  if (error) throw error;
  return (data && data[0]) || null; // { org_name, invited_role } | null
}

// Admin-only (RLS): rename the org or set its award-matching aliases.
export async function updateOrg(orgId, patch) {
  const { data, error } = await supabase.from("orgs").update(patch).eq("id", orgId).select().single();
  if (error) throw error;
  return data;
}

// Per-org signup flow: create a new org; the caller becomes its admin.
export async function createOrg(name) {
  const { data, error } = await supabase.rpc("create_org", { org_name: name });
  if (error) throw error;
  return data; // new org uuid
}

/* ------------------------------- team tab ------------------------------- */
export async function listMembers(orgId) {
  const { data, error } = await supabase
    .from("org_members")
    .select("user_id, role, created_at, profiles ( email, display_name )")
    .eq("org_id", orgId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data || []).map((m) => ({
    user_id: m.user_id, role: m.role,
    email: m.profiles?.email || "—",
    display_name: m.profiles?.display_name || (m.profiles?.email || "").split("@")[0],
  }));
}

export async function setMemberRole(orgId, userId, role) {
  const { error } = await supabase.from("org_members")
    .update({ role }).eq("org_id", orgId).eq("user_id", userId);
  if (error) throw error;
}

export async function removeMember(orgId, userId) {
  const { error } = await supabase.from("org_members")
    .delete().eq("org_id", orgId).eq("user_id", userId);
  if (error) throw error;
}

export async function listInvites(orgId) {
  const { data, error } = await supabase
    .from("org_invites").select("*")
    .eq("org_id", orgId).is("accepted_at", null)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function inviteMember(orgId, email, role) {
  const { data, error } = await supabase
    .from("org_invites")
    .insert({ org_id: orgId, email: String(email).trim().toLowerCase(), role })
    .select().single();
  if (error) throw error;
  return data;
}

export async function revokeInvite(id) {
  const { error } = await supabase.from("org_invites").delete().eq("id", id);
  if (error) throw error;
}

// ----------------------------------------------------------------------------
//  Auth — standard Supabase email + password.
//  (The old 2-user access-code scheme is gone: codes lived in the client
//  bundle and couldn't scale past two seats. Seats are now managed on the
//  Team tab via invites; roles live in org_members.)
// ----------------------------------------------------------------------------
import { supabase } from "./supabaseClient.js";

export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: String(email || "").trim(),
    password,
  });
  if (error) return { error: error.message };
  return { user: data.user };
}

// Sign-up, company-delineated from the very first step:
//  · invited users  → the signup screen verified their invite; the DB trigger
//    joins them to EXACTLY the company that invited that email, with the
//    invited role — they can never land in (or see) anyone else's data.
//  · new companies  → companyName travels in the auth metadata; the trigger
//    creates that org fresh and empty with this user as its admin.
export async function signUp(email, password, displayName, companyName) {
  const { data, error } = await supabase.auth.signUp({
    email: String(email || "").trim(),
    password,
    options: {
      data: {
        display_name: String(displayName || "").trim(),
        ...(companyName ? { company_name: String(companyName).trim() } : {}),
      },
    },
  });
  if (error) return { error: error.message };
  // If email confirmation is ON, there's no session yet.
  return { user: data.user, needsConfirm: !data.session };
}

export async function signOut() {
  await supabase.auth.signOut();
}

export async function getSession() {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !anon) {
  // Surfaced in the console so a misconfigured .env.local is obvious in dev.
  console.warn("Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY — copy .env.example to .env.local.");
}

export const supabase = createClient(url || "http://localhost", anon || "missing-key", {
  auth: { persistSession: true, autoRefreshToken: true },
});

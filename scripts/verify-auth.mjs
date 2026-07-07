// ----------------------------------------------------------------------------
//  verify-auth.mjs — sanity-checks the auth setup.
//
//  PART 1 (always runs, offline): asserts .env.local / .env.example contains a
//          Supabase URL + anon key in the expected shape.
//  PART 2 (optional, live): if SUPABASE_URL, SUPABASE_ANON_KEY, TEST_EMAIL and
//          TEST_PW are exported, performs a REAL email+password sign-in, calls
//          accept_pending_invites(), lists the account's org memberships, and
//          signs out.
//
//  Run:  node scripts/verify-auth.mjs
//  Full: SUPABASE_URL=... SUPABASE_ANON_KEY=... \
//        TEST_EMAIL=you@company.com TEST_PW='...' node scripts/verify-auth.mjs
// ----------------------------------------------------------------------------
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dir = dirname(fileURLToPath(import.meta.url));

function loadEnv() {
  for (const name of [".env.local", ".env.example"]) {
    try {
      const txt = readFileSync(resolve(__dir, "..", name), "utf8");
      const env = {};
      txt.split("\n").forEach((line) => {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
        if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
      });
      console.log(`  (using ${name})`);
      return env;
    } catch { /* try next */ }
  }
  return {};
}

let failures = 0;
const assert = (cond, label) => {
  console.log(`  ${cond ? "✓" : "✗"} ${label}`);
  if (!cond) failures++;
};

console.log("PART 1 — env shape (offline)");
const env = loadEnv();
assert(/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(env.VITE_SUPABASE_URL || "") || (env.VITE_SUPABASE_URL || "").includes("YOUR-PROJECT"),
  `VITE_SUPABASE_URL present (${env.VITE_SUPABASE_URL ? "set" : "MISSING"})`);
assert(!!env.VITE_SUPABASE_ANON_KEY, "VITE_SUPABASE_ANON_KEY present");
assert(!env.VITE_USER1_CODE && !env.VITE_USER2_CODE,
  "legacy access-code vars removed (auth is email + password now)");

const { SUPABASE_URL, SUPABASE_ANON_KEY, TEST_EMAIL, TEST_PW } = process.env;
if (SUPABASE_URL && SUPABASE_ANON_KEY && TEST_EMAIL && TEST_PW) {
  console.log("\nPART 2 — live Supabase sign-in");
  const { createClient } = await import("@supabase/supabase-js");
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const { data, error } = await sb.auth.signInWithPassword({ email: TEST_EMAIL, password: TEST_PW });
  assert(!error && !!data?.user, `${TEST_EMAIL} signs in`);
  if (data?.user) {
    const { error: rpcErr } = await sb.rpc("accept_pending_invites");
    assert(!rpcErr, `accept_pending_invites() runs (${rpcErr ? rpcErr.message : "ok"})`);
    const { data: mem, error: memErr } = await sb.from("org_members").select("org_id, role, orgs(name)");
    assert(!memErr, "org memberships readable");
    (mem || []).forEach((m) => console.log(`    · ${m.orgs?.name || m.org_id} — role: ${m.role}`));
    if (!mem?.length) console.log("    · no org yet — the app will offer to create one on first login");
  }
  await sb.auth.signOut();
} else {
  console.log("\nPART 2 — skipped (export SUPABASE_URL, SUPABASE_ANON_KEY, TEST_EMAIL, TEST_PW to run live sign-in)");
}

console.log(`\n${failures === 0 ? "ALL CHECKS PASSED ✓" : failures + " CHECK(S) FAILED ✗"}`);
process.exit(failures === 0 ? 0 : 1);

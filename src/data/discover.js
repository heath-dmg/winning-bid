// ----------------------------------------------------------------------------
//  Data layer for the Discover tab + competitor enrichment (org-scoped).
// ----------------------------------------------------------------------------
import { supabase } from "../supabaseClient.js";

export async function listDiscovered(orgId, status = "new") {
  let q = supabase.from("discovered_bids").select("*")
    .eq("org_id", orgId)
    .order("found_at", { ascending: false });
  if (status) q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

// Mark a discovered row as imported AFTER the operator has saved the real job
// through the bid form (no invented sqft/material — the form collects them).
export async function markImported(id) {
  const { error } = await supabase.from("discovered_bids").update({ status: "imported" }).eq("id", id);
  if (error) throw error;
}

export async function dismissDiscovered(id) {
  const { error } = await supabase.from("discovered_bids").update({ status: "dismissed" }).eq("id", id);
  if (error) throw error;
}

// All of a competitor's wins for this org — internal losses + public awards.
// Normalized to the job shape the UI uses (value / winning_bid / bid_date).
export async function competitorWinsAll(orgId, name) {
  const { data, error } = await supabase
    .from("competitor_wins_all")
    .select("*")
    .eq("org_id", orgId)
    .eq("competitor", name)
    .order("event_date", { ascending: false });
  if (error) throw error;
  return (data || []).map((r) => ({
    ...r,
    value: r.our_bid,
    winning_bid: r.their_bid,
    bid_date: r.event_date,
    gc: r.agency,
    status: "Awarded - Competitor",
  }));
}

// When any bid (any status) last landed for this org — i.e. when the boards
// were last swept.
export async function lastSourcedAt(orgId) {
  const { data, error } = await supabase
    .from("discovered_bids").select("found_at")
    .eq("org_id", orgId)
    .order("found_at", { ascending: false }).limit(1);
  if (error) throw error;
  return data?.[0]?.found_at || null;
}

// Midday manual sweep — runs the same two Edge Functions the nightly cron
// fires (SAM.gov + every enabled custom board), then reports what happened.
export async function runSourcingNow() {
  const [sam, boards] = await Promise.allSettled([
    supabase.functions.invoke("source-sam-gov", { body: {} }),
    supabase.functions.invoke("source-custom-boards", { body: {} }),
  ]);
  const parts = [];
  let anyOk = false;
  if (sam.status === "fulfilled" && !sam.value.error) {
    anyOk = true;
    const d = sam.value.data || {};
    parts.push(`SAM.gov: scanned ${d.scanned ?? 0}, ${d.upserted ?? 0} new` +
      (d.awardsCaptured ? `, ${d.awardsCaptured} award notice${d.awardsCaptured === 1 ? "" : "s"} captured` : ""));
  } else parts.push("SAM.gov: run failed (is the function deployed with its API key?)");
  if (boards.status === "fulfilled" && !boards.value.error) {
    anyOk = true;
    const d = boards.value.data || {};
    parts.push(`custom boards (${d.boards ?? 0}): ${d.upserted ?? 0} new`);
  } else parts.push("custom boards: run failed");
  if (!anyOk) throw new Error("Both sourcing runs failed — deploy source-sam-gov and source-custom-boards first.");
  return { summary: parts.join(" · ") };
}

// Public-record candidates that could confirm (or contradict) a decided job's
// outcome — powered by the award_verification_matches view (enrichment.sql).
// Returns [] when enrichment isn't installed, so callers degrade gracefully.
export async function verificationMatches(jobId) {
  const { data, error } = await supabase
    .from("award_verification_matches")
    .select("*")
    .eq("job_id", jobId)
    .order("award_date", { ascending: false });
  if (error) throw error;
  return data || [];
}

const ABBR = { AL: "Alabama", AR: "Arkansas", GA: "Georgia", KY: "Kentucky", LA: "Louisiana", MS: "Mississippi", MO: "Missouri", NC: "North Carolina", TN: "Tennessee" };
export function stateName(s) { return ABBR[s] || s || "Alabama"; }

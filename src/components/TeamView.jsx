import React, { useEffect, useState } from "react";
import { NAVY, BLUE, RED, MUTED, US_STATES, AREA_KINDS } from "../lib/constants.js";
import {
  listMembers, setMemberRole, removeMember,
  listInvites, inviteMember, revokeInvite, updateOrg,
} from "../data/orgs.js";
import { addArea, removeArea } from "../data/serviceAreas.js";

const LINE = "#E2E7EE";
const ROLES = [
  ["admin", "Admin", "Everything — jobs, deletes, team, integrations."],
  ["super", "Super view", "Sees everything, adds and edits; can delete only their own entries."],
  ["member", "Member", "Read-only: the job list and analytics."],
];

/** TeamView — admin-only org management: seats, invites, service area, aliases. */
export default function TeamView({ orgId, orgName, isMobile, myUserId, areas = [], onAreasChanged }) {
  const [members, setMembers] = useState([]);
  const [invites, setInvites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [invEmail, setInvEmail] = useState("");
  const [invRole, setInvRole] = useState("member");

  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(""), 5000); };
  const load = async () => {
    setLoading(true);
    try {
      const [m, i] = await Promise.all([listMembers(orgId), listInvites(orgId)]);
      setMembers(m); setInvites(i); setErr("");
    } catch (e) { setErr(e.message || "Could not load the team."); }
    setLoading(false);
  };
  useEffect(() => { load(); }, [orgId]);

  const changeRole = async (userId, role) => {
    try { await setMemberRole(orgId, userId, role); await load(); }
    catch (e) { setErr(e.message || "Could not change the role."); }
  };
  const remove = async (m) => {
    if (!window.confirm(`Remove ${m.display_name} (${m.email}) from ${orgName}?`)) return;
    try { await removeMember(orgId, m.user_id); await load(); }
    catch (e) { setErr(e.message || "Could not remove the member."); }
  };
  const sendInvite = async () => {
    const email = invEmail.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) { setErr("Enter a valid email address."); return; }
    try {
      await inviteMember(orgId, email, invRole);
      setInvEmail(""); setErr(""); await load();
      flash(`Invite recorded for ${email}. When they sign up (or next sign in) with that email, they'll join automatically as ${invRole}.`);
    } catch (e) { setErr(e.message || "Could not create the invite."); }
  };
  const revoke = async (inv) => {
    try { await revokeInvite(inv.id); await load(); }
    catch (e) { setErr(e.message || "Could not revoke the invite."); }
  };

  const admins = members.filter((m) => m.role === "admin").length;

  return (
    <div>
      <div style={S.viewHead}>
        <div><h2 style={S.h2}>Team — {orgName}</h2>
          <p style={S.muted}>{members.length} seat{members.length === 1 ? "" : "s"} · {invites.length} pending invite{invites.length === 1 ? "" : "s"}</p></div>
      </div>
      {msg && <div style={S.okBanner}>{msg}</div>}
      {err && <div style={S.errBanner}>{err}</div>}

      <div style={S.card}>
        <h3 style={S.cardTitle}>Members</h3>
        {loading ? <p style={S.muted}>Loading…</p> : (
          <div style={S.tableWrap}><table style={S.table}>
            <thead><tr><th style={S.th}>Name</th><th style={S.th}>Email</th><th style={S.th}>Role</th><th style={S.th}></th></tr></thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.user_id}>
                  <td style={S.tdStrong}>{m.display_name}{m.user_id === myUserId && <span style={{ color: MUTED, fontWeight: 400 }}> (you)</span>}</td>
                  <td style={S.td}>{m.email}</td>
                  <td style={S.td}>
                    <select style={S.input} value={m.role}
                      disabled={m.user_id === myUserId && admins === 1 /* don't orphan the org */}
                      onChange={(e) => changeRole(m.user_id, e.target.value)}>
                      {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </td>
                  <td style={{ ...S.td, whiteSpace: "nowrap" }}>
                    {!(m.user_id === myUserId && admins === 1) &&
                      <button style={{ ...S.linkBtn, color: RED }} onClick={() => remove(m)}>Remove</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <div style={S.roleKey}>
          {ROLES.map(([v, l, d]) => <p key={v} style={{ margin: "4px 0" }}><b>{l}</b> — {d}</p>)}
        </div>
      </div>

      <div style={{ ...S.card, marginTop: 16 }}>
        <h3 style={S.cardTitle}>Invite someone</h3>
        <p style={S.note}>They join automatically the moment they sign up (or next sign in) with this email — no link to send.</p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <label style={{ ...S.field, flex: 1, minWidth: 220 }}><span style={S.fieldLabel}>Email</span>
            <input style={S.input} type="email" value={invEmail} placeholder="teammate@company.com"
              onChange={(e) => setInvEmail(e.target.value)} onKeyDown={(e) => e.key === "Enter" && sendInvite()} /></label>
          <label style={{ ...S.field, minWidth: 150 }}><span style={S.fieldLabel}>Role</span>
            <select style={S.input} value={invRole} onChange={(e) => setInvRole(e.target.value)}>
              {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select></label>
          <button style={S.primaryBtn} onClick={sendInvite}>Invite</button>
        </div>
        {invites.length > 0 && (
          <>
            <h4 style={S.subTitle}>Pending</h4>
            <div style={S.tableWrap}><table style={S.table}>
              <tbody>
                {invites.map((inv) => (
                  <tr key={inv.id}>
                    <td style={S.tdStrong}>{inv.email}</td>
                    <td style={S.td}>{(ROLES.find(([v]) => v === inv.role) || [])[1] || inv.role}</td>
                    <td style={{ ...S.td, textAlign: "right" }}>
                      <button style={{ ...S.linkBtn, color: RED }} onClick={() => revoke(inv)}>Revoke</button></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </>
        )}
      </div>

      <ServiceAreaCard orgId={orgId} areas={areas} onChanged={onAreasChanged}
        onError={(e) => setErr(e.message || "Could not update the service area.")}
        onOk={flash} />

      <AliasCard orgId={orgId} onOk={flash}
        onError={(e) => setErr(e.message || "Could not save the company names.")} />
    </div>
  );
}

/* ---------- service area: which states/counties/munis this org works ---------- */
function ServiceAreaCard({ orgId, areas, onChanged, onError, onOk }) {
  const [state, setState] = useState(US_STATES[0][0]);
  const [kind, setKind] = useState("state");
  const [name, setName] = useState("");
  const add = async () => {
    if (kind !== "state" && !name.trim()) { onError(new Error(`Enter the ${kind} name.`)); return; }
    try {
      await addArea(orgId, { kind, state, name: kind === "state" ? null : name.trim() });
      setName(""); await onChanged(); onOk("Service area updated — filters, forms, and the sourcing jobs follow it.");
    } catch (e) { onError(e); }
  };
  const remove = async (a) => {
    try { await removeArea(a.id); await onChanged(); } catch (e) { onError(e); }
  };
  return (
    <div style={{ ...S.card, marginTop: 16 }}>
      <h3 style={S.cardTitle}>Service area</h3>
      <p style={S.note}>
        Where this company works. This list drives the state choices in filters and the bid form,
        and tells the sourcing jobs which regions to pull public bids for. Add whole states, or
        tighten to counties / municipalities / zips as needed.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
        {areas.length === 0 && <span style={{ color: MUTED, fontSize: 13 }}>No service area set — the app is showing the default seven states until you add one.</span>}
        {areas.map((a) => (
          <span key={a.id} style={S.areaChip}>
            {a.kind === "state" ? a.state : `${a.name} (${a.kind}), ${a.state_code || a.state}`}
            <button style={S.chipX} title="Remove" onClick={() => remove(a)}>✕</button>
          </span>
        ))}
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
        <label style={{ ...S.field, minWidth: 160 }}><span style={S.fieldLabel}>State</span>
          <select style={S.input} value={state} onChange={(e) => setState(e.target.value)}>
            {US_STATES.map(([n]) => <option key={n}>{n}</option>)}
          </select></label>
        <label style={{ ...S.field, minWidth: 140 }}><span style={S.fieldLabel}>Granularity</span>
          <select style={S.input} value={kind} onChange={(e) => setKind(e.target.value)}>
            {AREA_KINDS.map((k) => <option key={k} value={k}>{k === "state" ? "whole state" : k}</option>)}
          </select></label>
        {kind !== "state" && (
          <label style={{ ...S.field, flex: 1, minWidth: 160 }}><span style={S.fieldLabel}>{kind} name</span>
            <input style={S.input} value={name} placeholder={kind === "zip" ? "e.g. 38103" : `e.g. ${kind === "county" ? "Shelby County" : "Memphis"}`}
              onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} /></label>
        )}
        <button style={S.primaryBtn} onClick={add}>+ Add</button>
      </div>
    </div>
  );
}

/* ---------- legal names / DBAs, used to spot our own name on award notices ---------- */
function AliasCard({ orgId, onOk, onError }) {
  const [aliases, setAliases] = useState(null); // null until loaded
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let alive = true;
    import("../supabaseClient.js").then(({ supabase }) =>
      supabase.from("orgs").select("aliases").eq("id", orgId).single()
        .then(({ data }) => alive && setAliases(data?.aliases || "")));
    return () => { alive = false; };
  }, [orgId]);
  const save = async () => {
    setSaving(true);
    try { await updateOrg(orgId, { aliases }); onOk("Company names saved — award notices matching these are classified as YOUR wins."); }
    catch (e) { onError(e); }
    finally { setSaving(false); }
  };
  return (
    <div style={{ ...S.card, marginTop: 16 }}>
      <h3 style={S.cardTitle}>Company names on public records</h3>
      <p style={S.note}>
        Comma-separated legal names / DBAs (e.g. <i>Mid-Western Commercial Roofers, Inc., MWCR</i>).
        When a public award notice names one of these as the awardee, it's recorded as <b>your</b> win
        and used to verify the outcome of matching bids in the pipeline.
      </p>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <input style={{ ...S.input, flex: 1, minWidth: 220 }} value={aliases ?? ""} disabled={aliases === null}
          placeholder="Legal name, DBA, abbreviation…" onChange={(e) => setAliases(e.target.value)} />
        <button style={{ ...S.primaryBtn, opacity: saving ? .6 : 1 }} disabled={saving || aliases === null} onClick={save}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}

const S = {
  viewHead: { display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 14, marginBottom: 18 },
  h2: { fontFamily: "'Sora',sans-serif", fontSize: 25, margin: 0, fontWeight: 700, letterSpacing: -.4, color: NAVY },
  muted: { color: MUTED, fontSize: 13.5, margin: "4px 0 0" },
  okBanner: { background: "#1F6FB214", border: "1px solid #1F6FB255", color: BLUE, borderRadius: 10, padding: "10px 14px", fontSize: 13, fontWeight: 500, marginBottom: 14 },
  errBanner: { background: "#B4503C14", border: "1px solid #B4503C55", color: RED, borderRadius: 10, padding: "10px 14px", fontSize: 13, marginBottom: 14 },
  card: { background: "#fff", border: `1px solid ${LINE}`, borderRadius: 12, padding: 18 },
  cardTitle: { fontFamily: "'Sora',sans-serif", fontSize: 16, margin: "0 0 10px", fontWeight: 600, color: NAVY },
  subTitle: { fontFamily: "'Sora',sans-serif", fontSize: 13.5, margin: "18px 0 10px", fontWeight: 600, color: NAVY },
  note: { fontSize: 12.5, color: MUTED, lineHeight: 1.6, margin: "0 0 14px" },
  roleKey: { fontSize: 12, color: MUTED, lineHeight: 1.5, marginTop: 12, paddingTop: 12, borderTop: `1px dashed ${LINE}` },
  tableWrap: { overflowX: "auto", border: `1px solid ${LINE}`, borderRadius: 10 },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13 },
  th: { padding: "10px 12px", borderBottom: `2px solid ${LINE}`, color: NAVY, fontWeight: 600, fontSize: 11, textTransform: "uppercase", letterSpacing: .5, textAlign: "left", background: "#FAFCFE", whiteSpace: "nowrap" },
  td: { padding: "10px 12px", color: "#33414F", borderBottom: "1px solid #EEF2F7" },
  tdStrong: { padding: "10px 12px", color: NAVY, fontWeight: 600, borderBottom: "1px solid #EEF2F7" },
  linkBtn: { background: "none", border: "none", color: BLUE, cursor: "pointer", fontSize: 13, padding: "2px 6px" },
  input: { padding: "8px 10px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 13.5, background: "#fff", width: "100%" },
  field: { display: "flex", flexDirection: "column", gap: 5 },
  fieldLabel: { fontSize: 12, color: MUTED, fontWeight: 500 },
  primaryBtn: { background: NAVY, color: "#fff", border: "none", padding: "10px 18px", borderRadius: 9, fontSize: 14, fontWeight: 600, cursor: "pointer" },
  areaChip: { display: "inline-flex", alignItems: "center", gap: 6, background: "#F1F5FA", border: `1px solid ${LINE}`, borderRadius: 20, padding: "6px 6px 6px 12px", fontSize: 13, color: NAVY, fontWeight: 600 },
  chipX: { background: "#fff", border: `1px solid ${LINE}`, borderRadius: "50%", width: 22, height: 22, lineHeight: 1, fontSize: 10, color: MUTED, cursor: "pointer" },
};

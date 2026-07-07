import React, { useEffect, useState } from "react";
import { NAVY, BLUE, RED, MUTED } from "../lib/constants.js";
import {
  VENDOR_KINDS, AUTH_TYPES,
  listIntegrations, addIntegration, updateIntegration, deleteIntegration, saveVendor,
} from "../data/integrations.js";

const LINE = "#E2E7EE";
const EMPTY_BOARD = { name: "", base_url: "", api_key: "", auth_type: "header-x-api-key", states: "", notes: "", enabled: true };

/**
 * IntegrationsView
 * Lets the operators plug in their own APIs:
 *  - Bid boards & sourcing APIs: any procurement/bid-board endpoint (municipal
 *    boards, school-district RFP feeds, aggregators). The daily
 *    source-custom-boards Edge Function polls every enabled row and writes
 *    results into the Discover queue.
 *  - Vendor integrations: CompanyCam / QuickBooks / Dataforma credentials used
 *    by the sync jobs behind the QB/DF/CC badges on each bid.
 */
export default function IntegrationsView({ isMobile, orgId, readOnly }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [draft, setDraft] = useState(EMPTY_BOARD);
  const [editingId, setEditingId] = useState(null);

  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(""), 5000); };
  const fail = (e, fallback) => setErr(e.message || fallback);

  const load = async () => {
    setLoading(true);
    try { setRows(await listIntegrations(orgId)); setErr(""); }
    catch (e) { fail(e, "Could not load integrations — has schema.sql been re-run to add the integrations table?"); }
    setLoading(false);
  };
  useEffect(() => { load(); }, [orgId]);

  const boards = rows.filter((r) => r.kind === "bid-board");
  const vendorRow = (kind) => rows.find((r) => r.kind === kind);

  const set = (k, v) => setDraft((p) => ({ ...p, [k]: v }));
  const startEdit = (b) => { setEditingId(b.id); setDraft({ ...EMPTY_BOARD, ...b }); };
  const cancelEdit = () => { setEditingId(null); setDraft(EMPTY_BOARD); };

  const saveBoard = async () => {
    if (!draft.name.trim() || !draft.base_url.trim()) { setErr("A board needs at least a name and an API URL."); return; }
    try {
      const rec = {
        kind: "bid-board", name: draft.name.trim(), base_url: draft.base_url.trim(),
        api_key: draft.api_key.trim(), auth_type: draft.auth_type,
        states: draft.states.trim(), notes: draft.notes.trim(), enabled: !!draft.enabled,
      };
      if (editingId) await updateIntegration(editingId, rec);
      else await addIntegration(orgId, rec);
      cancelEdit(); setErr(""); await load();
      flash(editingId ? "Board updated." : "Board added — the daily sourcing job will start polling it.");
    } catch (e) { fail(e, "Could not save the board."); }
  };
  const toggleBoard = async (b) => {
    try { await updateIntegration(b.id, { enabled: !b.enabled }); await load(); }
    catch (e) { fail(e, "Could not update the board."); }
  };
  const removeBoard = async (b) => {
    if (!window.confirm(`Remove "${b.name}"? The sourcing job will stop polling it.`)) return;
    try { await deleteIntegration(b.id); if (editingId === b.id) cancelEdit(); await load(); }
    catch (e) { fail(e, "Could not remove the board."); }
  };

  return (
    <div>
      <div style={S.viewHead}>
        <div>
          <h2 style={S.h2}>Integrations</h2>
          <p style={S.muted}>Bring your own APIs — bid boards for the Discover queue, plus vendor credentials for the sync badges.
            {readOnly && <b> You have view access; only admins can change these.</b>}</p>
        </div>
      </div>
      {msg && <div style={S.okBanner}>{msg}</div>}
      {err && <div style={S.errBanner}>{err}</div>}

      {/* ---------------- custom bid boards ---------------- */}
      <div style={S.card}>
        <h3 style={S.cardTitle}>Bid boards &amp; sourcing APIs</h3>
        <p style={S.note}>
          Add any bid board or procurement API you have access to — municipal bid boards, school-district
          RFP feeds, aggregator APIs (Dodge, ConstructConnect, BidNet). The daily <code>source-custom-boards</code> job
          polls every <b>enabled</b> board and drops new roofing projects into the Discover queue.
          {" "}<b>Never store portal usernames/passwords here</b> — login-gated portals are scraped from
          Edge Functions with credentials kept in Supabase secrets.
        </p>

        {loading ? <p style={S.muted}>Loading…</p> : (
          <>
            {boards.length > 0 && (
              <div style={S.tableWrap}>
                <table style={S.table}>
                  <thead><tr>
                    <th style={S.th}>Board</th><th style={S.th}>API URL</th><th style={S.th}>Auth</th>
                    <th style={S.th}>States</th><th style={S.th}>Status</th><th style={S.th}></th>
                  </tr></thead>
                  <tbody>
                    {boards.map((b) => (
                      <tr key={b.id}>
                        <td style={S.tdStrong}>{b.name}{b.notes ? <div style={{ fontSize: 11, color: MUTED, fontWeight: 400 }}>{b.notes}</div> : null}</td>
                        <td style={{ ...S.td, maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={b.base_url}>{b.base_url}</td>
                        <td style={S.td}>{(AUTH_TYPES.find(([v]) => v === b.auth_type) || [])[1] || b.auth_type}{b.api_key ? " · key set" : " · no key"}</td>
                        <td style={S.td}>{b.states || "—"}</td>
                        <td style={S.td}>
                          <button style={{ ...S.pillBtn, ...(b.enabled ? S.pillOn : S.pillOff), ...(readOnly ? { cursor: "default" } : {}) }}
                            disabled={readOnly} onClick={() => toggleBoard(b)}>
                            {b.enabled ? "Enabled" : "Paused"}
                          </button>
                        </td>
                        <td style={{ ...S.td, whiteSpace: "nowrap" }}>
                          {!readOnly && <>
                            <button style={S.linkBtn} onClick={() => startEdit(b)}>Edit</button>
                            <button style={{ ...S.linkBtn, color: RED }} onClick={() => removeBoard(b)}>Remove</button>
                          </>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {boards.length === 0 && <p style={{ ...S.muted, margin: "10px 0" }}>No custom boards yet{readOnly ? "." : " — add your first one below."}</p>}

            {!readOnly && <>
            <h4 style={S.subTitle}>{editingId ? "Edit board" : "Add a board"}</h4>
            <div style={{ ...S.formGrid, ...(isMobile ? { gridTemplateColumns: "1fr" } : {}) }}>
              <Field label="Name"><input style={S.input} value={draft.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Memphis-Shelby Schools Bid Board" /></Field>
              <Field label="API URL (returns JSON)"><input style={S.input} value={draft.base_url} onChange={(e) => set("base_url", e.target.value)} placeholder="https://bids.example.gov/api/solicitations" /></Field>
              <Field label="API key / token (optional)"><input style={S.input} value={draft.api_key} onChange={(e) => set("api_key", e.target.value)} placeholder="paste key" /></Field>
              <Field label="How the key is sent">
                <select style={S.input} value={draft.auth_type} onChange={(e) => set("auth_type", e.target.value)}>
                  {AUTH_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              <Field label="States covered (optional)"><input style={S.input} value={draft.states} onChange={(e) => set("states", e.target.value)} placeholder="TN, MS" /></Field>
              <Field label="Notes (optional)"><input style={S.input} value={draft.notes} onChange={(e) => set("notes", e.target.value)} placeholder="What this board covers" /></Field>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button style={S.primaryBtn} onClick={saveBoard}>{editingId ? "Save changes" : "+ Add board"}</button>
              {editingId && <button style={S.ghostBtn} onClick={cancelEdit}>Cancel</button>}
            </div>
            </>}
          </>
        )}
      </div>

      {/* ---------------- vendor integrations ---------------- */}
      <div style={{ ...S.card, marginTop: 16 }}>
        <h3 style={S.cardTitle}>Vendor integrations</h3>
        <p style={S.note}>
          Credentials for the systems behind the <b>QB / DF / CC</b> badges on each bid. Saved keys are
          visible to both operators and used by the sync jobs.
        </p>
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr 1fr", gap: 14 }}>
          {VENDOR_KINDS.map((v) => (
            <VendorCard key={v.kind} vendor={v} row={vendorRow(v.kind)} orgId={orgId} readOnly={readOnly}
              onSaved={async () => { await load(); flash(`${v.label} settings saved.`); }}
              onError={(e) => fail(e, `Could not save ${v.label} settings.`)} />
          ))}
        </div>
      </div>
    </div>
  );
}

function VendorCard({ vendor, row, orgId, readOnly, onSaved, onError }) {
  const [baseUrl, setBaseUrl] = useState(row?.base_url || "");
  const [apiKey, setApiKey] = useState(row?.api_key || "");
  const [saving, setSaving] = useState(false);
  useEffect(() => { setBaseUrl(row?.base_url || ""); setApiKey(row?.api_key || ""); }, [row?.id]);

  const save = async () => {
    setSaving(true);
    try { await saveVendor(orgId, vendor.kind, vendor.label, { base_url: baseUrl.trim(), api_key: apiKey.trim(), enabled: true }); await onSaved(); }
    catch (e) { onError(e); }
    finally { setSaving(false); }
  };

  return (
    <div style={S.vendorCard}>
      <div style={S.vendorHead}>
        <span style={S.vendorName}>{vendor.label}</span>
        <span style={{ ...S.vendorState, color: row?.api_key ? BLUE : MUTED }}>{row?.api_key ? "Configured" : "Not configured"}</span>
      </div>
      <Field label="API base URL (optional)"><input style={S.input} value={baseUrl} disabled={readOnly} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api…" /></Field>
      <Field label="API key / token"><input style={S.input} type="password" value={apiKey} disabled={readOnly} onChange={(e) => setApiKey(e.target.value)} placeholder="paste key" /></Field>
      <p style={S.vendorHint}>{vendor.hint}</p>
      {!readOnly && <button style={{ ...S.primaryBtn, width: "100%", opacity: saving ? .6 : 1 }} disabled={saving} onClick={save}>{saving ? "Saving…" : "Save"}</button>}
    </div>
  );
}

function Field({ label, children }) {
  return <label style={S.field}><span style={S.fieldLabel}>{label}</span>{children}</label>;
}

const S = {
  viewHead: { display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 14, marginBottom: 18 },
  h2: { fontFamily: "'Sora',sans-serif", fontSize: 25, margin: 0, fontWeight: 700, letterSpacing: -.4, color: NAVY },
  muted: { color: MUTED, fontSize: 13.5, margin: "4px 0 0" },
  okBanner: { background: "#1F6FB214", border: "1px solid #1F6FB255", color: BLUE, borderRadius: 10, padding: "10px 14px", fontSize: 13, fontWeight: 500, marginBottom: 14 },
  errBanner: { background: "#B4503C14", border: "1px solid #B4503C55", color: RED, borderRadius: 10, padding: "10px 14px", fontSize: 13, marginBottom: 14 },
  card: { background: "#fff", border: `1px solid ${LINE}`, borderRadius: 12, padding: 18 },
  cardTitle: { fontFamily: "'Sora',sans-serif", fontSize: 16, margin: "0 0 8px", fontWeight: 600, color: NAVY },
  subTitle: { fontFamily: "'Sora',sans-serif", fontSize: 13.5, margin: "18px 0 10px", fontWeight: 600, color: NAVY },
  note: { fontSize: 12.5, color: MUTED, lineHeight: 1.6, margin: "0 0 14px" },
  tableWrap: { overflowX: "auto", border: `1px solid ${LINE}`, borderRadius: 10 },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13 },
  th: { padding: "10px 12px", borderBottom: `2px solid ${LINE}`, color: NAVY, fontWeight: 600, fontSize: 11, textTransform: "uppercase", letterSpacing: .5, textAlign: "left", background: "#FAFCFE", whiteSpace: "nowrap" },
  td: { padding: "10px 12px", color: "#33414F", borderBottom: "1px solid #EEF2F7" },
  tdStrong: { padding: "10px 12px", color: NAVY, fontWeight: 600, borderBottom: "1px solid #EEF2F7" },
  linkBtn: { background: "none", border: "none", color: BLUE, cursor: "pointer", fontSize: 13, padding: "2px 6px" },
  pillBtn: { border: "1px solid", borderRadius: 20, padding: "3px 10px", fontSize: 11.5, fontWeight: 600, cursor: "pointer", background: "none" },
  pillOn: { color: BLUE, borderColor: BLUE + "77", background: BLUE + "14" },
  pillOff: { color: MUTED, borderColor: LINE, background: "#F6F8FB" },
  formGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 },
  field: { display: "flex", flexDirection: "column", gap: 5 },
  fieldLabel: { fontSize: 12, color: MUTED, fontWeight: 500 },
  input: { padding: "10px 12px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14, background: "#fff", width: "100%" },
  primaryBtn: { background: NAVY, color: "#fff", border: "none", padding: "10px 18px", borderRadius: 9, fontSize: 14, fontWeight: 600, cursor: "pointer" },
  ghostBtn: { background: "none", color: MUTED, border: `1px solid ${LINE}`, padding: "10px 18px", borderRadius: 9, fontSize: 14, cursor: "pointer" },
  vendorCard: { border: `1px solid ${LINE}`, borderRadius: 10, padding: 14, display: "flex", flexDirection: "column", gap: 10 },
  vendorHead: { display: "flex", justifyContent: "space-between", alignItems: "center" },
  vendorName: { fontFamily: "'Sora',sans-serif", fontWeight: 600, fontSize: 14.5, color: NAVY },
  vendorState: { fontSize: 11.5, fontWeight: 600 },
  vendorHint: { fontSize: 11.5, color: MUTED, lineHeight: 1.5, margin: 0 },
};

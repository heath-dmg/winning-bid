import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  PieChart, Pie, Cell, ResponsiveContainer, Legend, Tooltip,
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
} from "recharts";
import { supabase } from "./supabaseClient.js";
import { signIn, signUp, signOut, getSession } from "./auth.js";
import * as JobsAPI from "./data/jobs.js";
import * as DiscoverAPI from "./data/discover.js";
import * as OrgsAPI from "./data/orgs.js";
import * as AreasAPI from "./data/serviceAreas.js";
import * as CCAPI from "./data/companycam.js";
import * as DFAPI from "./data/dataforma.js";
import { jobSheet, discoveredSheet, openPrintSheet } from "./lib/print.js";
import { reminderEvent, googleCalUrl, outlookCalUrl, downloadIcs, defaultRemindDate } from "./lib/calendar.js";
import { jobsToCSV, csvToJobs, downloadCSV } from "./lib/csv.js";
import { fmtMoney, fmtSqft, daysSince, isAging, priceGapPct } from "./lib/format.js";
import {
  STATES, VENDORS, MATERIALS, STATUSES, PROJECT_TYPES, LOSS_REASONS, SIZE_BUCKETS,
  STATUS_COLORS, PIE_PALETTE, NAVY, BLUE, RED, MUTED,
} from "./lib/constants.js";
import CompetitorDrillDown from "./components/CompetitorDrillDown.jsx";
import IntegrationsView from "./components/IntegrationsView.jsx";
import TeamView from "./components/TeamView.jsx";

const LINE = "#E2E7EE", PAPER = "#F6F8FB", INK = "#1C2733";
const FONT_DISPLAY = "'Sora', system-ui, sans-serif";
const FONT_BODY = "'Inter Tight', system-ui, sans-serif";

/* responsive hook */
function useIsMobile(bp = 720) {
  const [m, setM] = useState(typeof window !== "undefined" ? window.innerWidth <= bp : false);
  useEffect(() => {
    const onR = () => setM(window.innerWidth <= bp);
    window.addEventListener("resize", onR);
    return () => window.removeEventListener("resize", onR);
  }, [bp]);
  return m;
}

/* ===================================================================== */
export default function App() {
  const [session, setSession] = useState(null);
  const [booting, setBooting] = useState(true);
  const [memberships, setMemberships] = useState(null); // null = loading
  const [org, setOrg] = useState(null);                 // { org_id, role, name }
  const [tab, setTab] = useState("jobs");
  const [jobs, setJobs] = useState([]);
  const [areas, setAreas] = useState([]);   // the org's service area
  const [loadErr, setLoadErr] = useState("");
  const isMobile = useIsMobile();

  useEffect(() => {
    getSession().then((s) => { setSession(s); setBooting(false); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  // After sign-in: accept any pending invites, then load org memberships.
  const loadMemberships = async () => {
    try { await OrgsAPI.acceptPendingInvites(); } catch { /* older schema — fine */ }
    try {
      const ms = await OrgsAPI.myMemberships();
      setMemberships(ms);
      const savedId = localStorage.getItem("wb_org");
      setOrg(ms.find((m) => m.org_id === savedId) || ms[0] || null);
    } catch (e) { setMemberships([]); setLoadErr(e.message || "Could not load your organizations."); }
  };
  useEffect(() => {
    if (session) { setMemberships(null); loadMemberships(); }
    else { setMemberships(null); setOrg(null); setJobs([]); }
  }, [session]);

  const switchOrg = (orgId) => {
    const m = (memberships || []).find((x) => x.org_id === orgId);
    if (m) { setOrg(m); localStorage.setItem("wb_org", orgId); setTab("jobs"); }
  };

  const reload = async () => {
    if (!org) return;
    try { setJobs(await JobsAPI.listJobs(org.org_id)); setLoadErr(""); }
    catch (e) { setLoadErr(e.message || "Could not load jobs."); }
  };
  const reloadAreas = async () => {
    if (!org) return;
    try { setAreas(await AreasAPI.listAreas(org.org_id)); }
    catch { setAreas([]); /* pre-service-area schema — fall back to defaults */ }
  };
  useEffect(() => { if (session && org) { reload(); reloadAreas(); } }, [session, org?.org_id]);

  if (booting) return <Shell bare><p style={{ color: MUTED }}>Loading…</p></Shell>;
  if (!session) return <Login />;
  if (memberships === null) return <Shell bare><p style={{ color: MUTED }}>Loading your organization…</p></Shell>;
  if (!org) return <OrgSetup onCreated={loadMemberships} email={session.user?.email} />;

  const role = org.role;                                  // 'admin' | 'super' | 'member'
  const canWrite = role === "admin" || role === "super";
  const isAdmin = role === "admin";
  const userId = session.user?.id;
  // Which states the whole UI shows — driven by the org's service area.
  const states = AreasAPI.areasToStates(areas);

  return (
    <Shell>
      <Header tab={tab} setTab={setTab} isMobile={isMobile}
        org={org} memberships={memberships} onSwitchOrg={switchOrg}
        canWrite={canWrite} isAdmin={isAdmin} />
      <main style={{ ...S.main, padding: isMobile ? "18px 14px 48px" : S.main.padding }}>
        {loadErr && <div style={S.errBanner}>{loadErr}</div>}
        {tab === "jobs" && <JobsView jobs={jobs} reload={reload} isMobile={isMobile} org={org} role={role} userId={userId} states={states} />}
        {tab === "analytics" && <AnalyticsView jobs={jobs} isMobile={isMobile} orgId={org.org_id} states={states} />}
        {tab === "discover" && <DiscoverView jobs={jobs} isMobile={isMobile} onPromoted={reload} org={org} role={role} states={states} />}
        {tab === "integrations" && canWrite && <IntegrationsView isMobile={isMobile} orgId={org.org_id} readOnly={!isAdmin} />}
        {tab === "team" && isAdmin && <TeamView orgId={org.org_id} orgName={org.name} isMobile={isMobile} myUserId={userId}
          areas={areas} onAreasChanged={reloadAreas} />}
      </main>
    </Shell>
  );
}

/* ---------- first-login org setup (per-org signup flow) ---------- */
function OrgSetup({ onCreated, email }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const create = async () => {
    if (!name.trim()) { setErr("Give your organization a name."); return; }
    setBusy(true); setErr("");
    try { await OrgsAPI.createOrg(name); await onCreated(); }
    catch (e) { setErr(e.message || "Could not create the organization."); }
    finally { setBusy(false); }
  };
  return (
    <Shell bare>
      <div style={S.gateWrap}>
        <div style={S.gateCard}>
          <Logo size={46} />
          <h1 style={S.gateTitle}>Welcome</h1>
          <p style={S.gateSub}>You're signed in as {email}, but you're not in an organization yet.</p>
          <input style={S.gateInput} placeholder="Organization name (e.g. Dauphin Roofing)"
            value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} />
          <button style={S.gateBtn} onClick={create} disabled={busy}>{busy ? "Creating…" : "Create organization"}</button>
          {err && <p style={S.gateErr}>{err}</p>}
          <p style={S.gateHint}>Expecting to join an existing team instead? Ask an admin to invite <b>{email}</b> on their Team tab, then sign in again.</p>
          <button style={{ ...S.ghostBtn, width: "100%", marginTop: 10 }} onClick={signOut}>Sign out</button>
        </div>
      </div>
    </Shell>
  );
}

/* ---------- login (email + password, with company-delineated sign-up) ---------- */
function Login() {
  const [mode, setMode] = useState("signin");        // signin | signup
  const [joinType, setJoinType] = useState("invite"); // invite | new — WHICH company, decided up front
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setErr(""); setInfo(""); setBusy(true);
    try {
      if (mode === "signin") {
        const res = await signIn(email, pw);
        if (res.error) setErr(res.error);
        return;
      }
      if (joinType === "invite") {
        // Verify the invite BEFORE creating the account, and say which company
        // this email is joining — nobody signs up into the wrong (or no) org.
        let inv = null;
        try { inv = await OrgsAPI.pendingInviteFor(email); } catch { /* older schema */ }
        if (!inv) {
          setErr("No invite found for this email. Ask your company's admin to invite you (Team tab), or choose “Set up a new company”.");
          return;
        }
        const res = await signUp(email, pw, name);
        if (res.error) { setErr(res.error); return; }
        setInfo(`You're joining ${inv.org_name} as ${ROLE_LABEL[inv.invited_role] || inv.invited_role}.` +
          (res.needsConfirm ? " Check your email to confirm, then sign in." : ""));
      } else {
        if (!company.trim()) { setErr("Enter your company's name — it becomes your own private workspace."); return; }
        const res = await signUp(email, pw, name, company);
        if (res.error) { setErr(res.error); return; }
        setInfo(`Creating ${company.trim()} — a brand-new private workspace with you as its admin.` +
          (res.needsConfirm ? " Check your email to confirm, then sign in." : ""));
      }
    } finally { setBusy(false); }
  };

  const seg = (key, label) => (
    <button key={key} onClick={() => { setJoinType(key); setErr(""); }}
      style={{ flex: 1, padding: "9px 6px", fontSize: 13, fontWeight: 600, cursor: "pointer", borderRadius: 8,
        border: `1px solid ${joinType === key ? NAVY : LINE}`,
        background: joinType === key ? NAVY : "#fff", color: joinType === key ? "#fff" : MUTED }}>
      {label}
    </button>
  );

  return (
    <Shell bare>
      <div style={S.gateWrap}>
        <div style={S.gateCard}>
          <Logo size={46} />
          <h1 style={S.gateTitle}>WinningBid</h1>
          <p style={S.gateSub}>Commercial Roofing Bid Intelligence</p>
          {mode === "signup" && (
            <>
              <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
                {seg("invite", "Join my company")}{seg("new", "Set up a new company")}
              </div>
              <p style={{ ...S.gateHint, margin: "0 0 12px", textAlign: "left" }}>
                {joinType === "invite"
                  ? "Your admin invites your email on the Team tab; signing up with that email drops you straight into your company — and only your company."
                  : "Starts a brand-new private workspace. You'll be its admin and can invite your team. No data is shared between companies, ever."}
              </p>
              <input style={S.gateInput} placeholder="Your name" value={name}
                onChange={(e) => setName(e.target.value)} />
              {joinType === "new" && (
                <input style={S.gateInput} placeholder="Company name (e.g. Mid-Western Commercial Roofers)" value={company}
                  onChange={(e) => setCompany(e.target.value)} />
              )}
            </>
          )}
          <input style={S.gateInput} type="email" placeholder="Email" value={email}
            onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
          <input style={S.gateInput} type="password" placeholder="Password" value={pw}
            onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()}
            autoComplete={mode === "signin" ? "current-password" : "new-password"} />
          <button style={S.gateBtn} onClick={submit} disabled={busy}>
            {busy ? "Working…" : mode === "signin" ? "Sign in" : joinType === "invite" ? "Verify invite & create account" : "Create company & account"}
          </button>
          {err && <p style={S.gateErr}>{err}</p>}
          {info && <p style={{ ...S.gateErr, color: BLUE }}>{info}</p>}
          <p style={S.gateHint}>
            {mode === "signin"
              ? <>New here? <button style={S.tinyLink} onClick={() => { setMode("signup"); setErr(""); }}>Create an account</button> — join your company by invite, or set up a new one.</>
              : <>Already have an account? <button style={S.tinyLink} onClick={() => { setMode("signin"); setErr(""); }}>Sign in</button></>}
          </p>
        </div>
      </div>
    </Shell>
  );
}

/* ---------- chrome ---------- */
function Shell({ children, bare }) {
  return <div style={{ ...S.root, ...(bare ? { display: "grid", placeItems: "center" } : {}) }}>{children}</div>;
}
function Logo({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" style={{ display: "block", margin: "0 auto" }}>
      <path d="M4 26 L24 8 L44 26" stroke="#5B9BD5" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14 24 L21 33 L36 16" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
const ROLE_LABEL = { admin: "Admin", super: "Super view", member: "Member" };
function Header({ tab, setTab, isMobile, org, memberships, onSwitchOrg, canWrite, isAdmin }) {
  const tabs = [["jobs", "Jobs"], ["analytics", "Analytics"], ["discover", "Discover"]];
  if (canWrite) tabs.push(["integrations", "Integrations"]);
  if (isAdmin) tabs.push(["team", "Team"]);
  return (
    <header style={S.header}>
      <div style={S.brandRow}>
        <svg width="26" height="26" viewBox="0 0 48 48" fill="none">
          <path d="M4 26 L24 8 L44 26" stroke="#1F6FB2" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M14 24 L21 33 L36 16" stroke="#16314F" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span style={S.brandName}>WinningBid</span>
        {!isMobile && <span style={S.brandTag}>Commercial roofing bid intelligence</span>}
        <span style={{
          display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap",
          ...(isMobile ? { width: "100%", justifyContent: "space-between", marginTop: 4 } : { marginLeft: "auto" }),
        }}>
          {memberships.length > 1 ? (
            <select style={{ ...S.input, width: "auto", maxWidth: isMobile ? 170 : "none", padding: "6px 10px", fontSize: 13 }}
              value={org.org_id} onChange={(e) => onSwitchOrg(e.target.value)}>
              {memberships.map((m) => <option key={m.org_id} value={m.org_id}>{m.name}</option>)}
            </select>
          ) : (
            <span style={{ fontSize: 13, color: NAVY, fontWeight: 600 }}>{org.name}</span>
          )}
          <span style={S.roleBadge}>{ROLE_LABEL[org.role] || org.role}</span>
          <button style={{ ...S.signOut, marginLeft: 0 }} onClick={signOut}>Sign out</button>
        </span>
      </div>
      {/* horizontally scrollable on narrow screens — all five tabs stay reachable */}
      <nav style={{ ...S.nav, overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
        {tabs.map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)}
            style={{ ...S.navBtn, whiteSpace: "nowrap", flexShrink: 0, ...(tab === k ? S.navBtnActive : {}) }}>{l}</button>
        ))}
      </nav>
    </header>
  );
}

/* ===================================================================== */
/*  JOBS VIEW                                                            */
/* ===================================================================== */
function JobsView({ jobs, reload, isMobile, org, role, userId, states }) {
  const canWrite = role === "admin" || role === "super";
  const canDelete = (j) => role === "admin" || (role === "super" && j.created_by === userId);
  const [f, setF] = useState({ state: "All", muni: "All", material: "All", status: "All", search: "", from: "", to: "" });
  const [sortKey, setSortKey] = useState("bid_date");
  const [sortDir, setSortDir] = useState("desc");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [detail, setDetail] = useState(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const fileRef = useRef(null);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));

  const munis = useMemo(() => {
    const s = new Set(jobs.filter((j) => f.state === "All" || j.state === f.state).map((j) => j.municipality));
    return ["All", ...[...s].sort()];
  }, [jobs, f.state]);

  const filtered = useMemo(() => {
    const q = f.search.trim().toLowerCase();
    let r = jobs.filter((j) =>
      (f.state === "All" || j.state === f.state) &&
      (f.muni === "All" || j.municipality === f.muni) &&
      (f.material === "All" || j.material === f.material) &&
      (f.status === "All" || j.status === f.status) &&
      (!f.from || j.bid_date >= f.from) && (!f.to || j.bid_date <= f.to) &&
      (!q || [j.project, j.gc, j.competitor, j.estimator, j.municipality].some((v) => (v || "").toLowerCase().includes(q)))
    );
    r = [...r].sort((a, b) => {
      let av = a[sortKey], bv = b[sortKey];
      if (sortKey === "sqft" || sortKey === "value") { av = +av; bv = +bv; }
      if (av < bv) return sortDir === "asc" ? -1 : 1;
      if (av > bv) return sortDir === "asc" ? 1 : -1;
      return 0;
    });
    return r;
  }, [jobs, f, sortKey, sortDir]);

  const toggleSort = (k) => { if (sortKey === k) setSortDir((d) => d === "asc" ? "desc" : "asc"); else { setSortKey(k); setSortDir("asc"); } };
  const arrow = (k) => sortKey === k ? (sortDir === "asc" ? " ▲" : " ▼") : "";

  // Throws on failure so JobForm can show the error and stay open.
  const saveJob = async (job) => {
    const { id, ...rest } = job;
    if (editing) await JobsAPI.updateJob(id, rest);
    else await JobsAPI.createJob(org.org_id, rest);
    setShowForm(false); setEditing(null); await reload();
  };
  const delJob = async (j) => {
    if (!window.confirm(`Delete "${j.project}"? This can't be undone.`)) return;
    try { await JobsAPI.deleteJob(j.id); await reload(); setErr(""); }
    catch (e) { setErr(e.message || "Could not delete bid."); }
  };
  const onImport = (e) => {
    const file = e.target.files && e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const { rows, skipped } = csvToJobs(String(reader.result));
        if (rows.length) await JobsAPI.bulkInsert(org.org_id, rows);
        await reload();
        setErr("");
        setMsg(`Imported ${rows.length} bid${rows.length === 1 ? "" : "s"}${skipped ? ` · ${skipped} row${skipped === 1 ? "" : "s"} skipped (missing project or under 10,000 sf)` : ""}.`);
        setTimeout(() => setMsg(""), 6000);
      } catch (e2) { setErr(e2.message || "Import failed — no rows were saved."); }
    };
    reader.readAsText(file); e.target.value = "";
  };

  const sel = (label, key, opts) => (
    <label style={{ ...S.selectWrap, ...(isMobile ? { width: "100%" } : {}) }}>
      <span style={S.selectLabel}>{label}</span>
      <select style={S.input} value={f[key]} onChange={(e) => { set(key, e.target.value); if (key === "state") set("muni", "All"); }}>
        {opts.map((o) => <option key={o}>{o}</option>)}
      </select>
    </label>
  );

  return (
    <div>
      <div style={S.viewHead}>
        <div><h2 style={S.h2}>Bid Pipeline</h2><p style={S.muted}>{filtered.length} of {jobs.length} jobs · projects 10,000+ sf</p></div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {canWrite && <button style={S.ghostBtn} onClick={() => fileRef.current?.click()}>Import CSV</button>}
          <button style={S.ghostBtn} onClick={() => downloadCSV(filtered)}>Export CSV</button>
          {canWrite && <button style={S.primaryBtn} onClick={() => { setEditing(null); setShowForm(true); }}>+ New Bid</button>}
          <input ref={fileRef} type="file" accept=".csv,text/csv" style={{ display: "none" }} onChange={onImport} />
        </div>
      </div>
      {msg && <div style={S.importBanner}>{msg}</div>}
      {err && <div style={S.errBanner}>{err}</div>}

      <div style={{ ...S.filterBar, ...(isMobile ? { flexDirection: "column", gap: 10 } : {}) }}>
        <label style={{ ...S.selectWrap, flex: isMobile ? "none" : 1.4, ...(isMobile ? { width: "100%" } : {}) }}>
          <span style={S.selectLabel}>Search</span>
          <input style={S.input} value={f.search} onChange={(e) => set("search", e.target.value)} placeholder="Project, GC, competitor, estimator…" />
        </label>
        {sel("State", "state", ["All", ...states])}
        {sel("Municipality", "muni", munis)}
        {sel("Material", "material", ["All", ...MATERIALS])}
        {sel("Status", "status", ["All", ...STATUSES])}
        <label style={{ ...S.selectWrap, ...(isMobile ? { width: "100%" } : { minWidth: 130 }) }}>
          <span style={S.selectLabel}>Bid from</span>
          <input style={S.input} type="date" value={f.from} onChange={(e) => set("from", e.target.value)} />
        </label>
        <label style={{ ...S.selectWrap, ...(isMobile ? { width: "100%" } : { minWidth: 130 }) }}>
          <span style={S.selectLabel}>Bid to</span>
          <input style={S.input} type="date" value={f.to} onChange={(e) => set("to", e.target.value)} />
        </label>
      </div>

      {isMobile ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {filtered.map((j) => (
            <button key={j.id} style={S.mCard} onClick={() => setDetail(j)}>
              <div style={S.mCardTop}><span style={S.mCardTitle}>{j.project}</span><SyncDots j={j} /></div>
              <div style={S.mCardMeta}>{j.municipality}, {j.state} · {fmtSqft(j.sqft)} · {j.material} · {j.gc || "—"}</div>
              <div style={S.mCardBottom}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <Pill status={j.status} />{isAging(j) && <Aging days={daysSince(j.bid_date)} />}
                </span>
                <span style={S.mCardValue}>{fmtMoney(j.value)}</span>
              </div>
              <div style={S.mCardWinner}>
                {j.status === "Awarded - Us" ? "Won by us" : j.competitor ? `Lost to ${j.competitor}${j.loss_reason ? ` (${j.loss_reason})` : ""}` : (j.referral_type === "Vendor" ? `Vendor · ${j.vendor}` : `Customer · ${j.customer_ref || "—"}`)}
              </div>
            </button>
          ))}
          {filtered.length === 0 && <p style={{ textAlign: "center", padding: 32, color: "#9AA1AC" }}>No jobs match these filters.</p>}
        </div>
      ) : (
        <div style={S.tableWrap}>
          <table style={S.table}>
            <thead><tr>
              <Th onClick={() => toggleSort("project")}>Project{arrow("project")}</Th>
              <Th onClick={() => toggleSort("state")}>State{arrow("state")}</Th>
              <Th onClick={() => toggleSort("municipality")}>Municipality{arrow("municipality")}</Th>
              <Th onClick={() => toggleSort("gc")}>GC / Owner{arrow("gc")}</Th>
              <Th onClick={() => toggleSort("sqft")} right>Size{arrow("sqft")}</Th>
              <Th onClick={() => toggleSort("material")}>Material{arrow("material")}</Th>
              <Th onClick={() => toggleSort("estimator")}>Estimator{arrow("estimator")}</Th>
              <Th onClick={() => toggleSort("value")} right>Value{arrow("value")}</Th>
              <Th onClick={() => toggleSort("status")}>Status{arrow("status")}</Th>
              <Th>Winner</Th><Th>Sync</Th><Th></Th>
            </tr></thead>
            <tbody>
              {filtered.map((j) => (
                <tr key={j.id} style={{ cursor: "pointer" }} onClick={() => setDetail(j)}>
                  <td style={S.tdStrong}>{j.project}</td>
                  <td style={S.td}>{j.state}</td>
                  <td style={S.td}>{j.municipality}</td>
                  <td style={S.td}>{j.gc || "—"}</td>
                  <td style={{ ...S.td, textAlign: "right" }}>{fmtSqft(j.sqft)}</td>
                  <td style={S.td}>{j.material}</td>
                  <td style={S.td}>{j.estimator || "—"}</td>
                  <td style={{ ...S.td, textAlign: "right" }}>{fmtMoney(j.value)}</td>
                  <td style={S.td}><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Pill status={j.status} />{isAging(j) && <Aging days={daysSince(j.bid_date)} />}</span></td>
                  <td style={S.td}>
                    {j.status === "Awarded - Us" ? "— Us —" : j.competitor ? <span>{j.competitor}{j.loss_reason && <span style={{ color: MUTED }}> · {j.loss_reason}</span>}</span> : "—"}
                    {j.verify_status === "confirmed" && <span title="Confirmed by public record" style={{ color: BLUE, marginLeft: 5 }}>✓</span>}
                    {j.verify_status === "conflict" && <span title="Public record disagrees — open the bid to review" style={{ color: RED, marginLeft: 5 }}>⚠</span>}
                  </td>
                  <td style={S.td}><SyncDots j={j} /></td>
                  <td style={{ ...S.td, whiteSpace: "nowrap" }} onClick={(e) => e.stopPropagation()}>
                    {canWrite && <button style={S.linkBtn} onClick={() => { setEditing(j); setShowForm(true); }}>Edit</button>}
                    {canDelete(j) && <button style={{ ...S.linkBtn, color: RED }} onClick={() => delJob(j)}>Del</button>}
                    {!canWrite && <span style={{ color: "#C3CBD6", fontSize: 12 }}>view only</span>}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && <tr><td colSpan={12} style={{ ...S.td, textAlign: "center", padding: 40, color: "#9AA1AC" }}>No jobs match these filters.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {showForm && <JobForm job={editing} onSave={saveJob} onClose={() => { setShowForm(false); setEditing(null); }} allJobs={jobs} isMobile={isMobile} states={states} />}
      {detail && <JobDrawer job={detail} orgId={org.org_id} orgName={org.name} onClose={() => setDetail(null)} canWrite={canWrite} canDel={canDelete(detail)}
        onDelete={async (j) => { setDetail(null); await delJob(j); }} onChanged={reload}
        onEdit={(j) => { setDetail(null); setEditing(j); setShowForm(true); }} isMobile={isMobile} />}
    </div>
  );
}

function Pill({ status }) {
  const c = STATUS_COLORS[status];
  return <span style={{ ...S.pill, background: c + "1E", color: c, borderColor: c + "55" }}>{status}</span>;
}
function Aging({ days }) {
  return <span title={`In Bidding ${days} days — follow up`} style={S.aging}>⏱ {days}d</span>;
}

const SYNC_META = {
  synced: { color: "#1F6FB2", label: "Synced" }, pending: { color: "#B98A2E", label: "Pending" },
  error: { color: "#B4503C", label: "Error" }, none: { color: "#C3CBD6", label: "Not linked" },
};
function SyncDots({ j }) {
  const items = [["QB", j.qb], ["DF", j.df], ["CC", j.cc === "linked" ? "synced" : "none"]];
  return (
    <span style={{ display: "inline-flex", gap: 6 }}>
      {items.map(([k, st]) => {
        const m = SYNC_META[st] || SYNC_META.none;
        return <span key={k} title={`${k}: ${m.label}`} style={{ fontSize: 9.5, fontWeight: 700, color: m.color, border: `1px solid ${m.color}55`, background: m.color + "14", borderRadius: 5, padding: "2px 4px", lineHeight: 1 }}>{k}</span>;
      })}
    </span>
  );
}
function SyncBadge({ state, okLabel, noneLabel }) {
  const m = SYNC_META[state] || SYNC_META.none;
  const label = state === "synced" && okLabel ? okLabel : state === "none" && noneLabel ? noneLabel : m.label;
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, color: m.color }}><span style={{ width: 7, height: 7, borderRadius: "50%", background: m.color }} />{label}</span>;
}

/* ---------- detail drawer ---------- */
/* ---------- public-record verification (award notices vs recorded outcome) ---------- */
function VerifyPanel({ job, canWrite, onChanged }) {
  const [matches, setMatches] = useState(null);           // null = loading
  const [saved, setSaved] = useState(job.verify_status || "unverified");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let alive = true;
    DiscoverAPI.verificationMatches(job.id)
      .then((m) => alive && setMatches(m))
      .catch(() => alive && setMatches([]));               // enrichment not installed → empty
    return () => { alive = false; };
  }, [job.id]);

  const wonByUs = job.status === "Awarded - Us";
  const persist = async (status, url) => {
    setSaving(true);
    try {
      await JobsAPI.updateJob(job.id, { verify_status: status, verify_url: url || null });
      setSaved(status); onChanged && onChanged();
    } catch { /* keep panel usable; row badge just won't update */ }
    finally { setSaving(false); }
  };

  const badge = saved === "confirmed"
    ? <span style={{ ...S.lossTag, color: BLUE, background: "#1F6FB214", borderColor: "#1F6FB255" }}>Confirmed ✓</span>
    : saved === "conflict"
      ? <span style={S.lossTag}>Conflict ⚠</span>
      : <span style={{ ...S.lossTag, color: MUTED, background: "#EEF2F7", borderColor: LINE }}>Unverified</span>;

  return (
    <Panel title="Public-record verification" right={badge}>
      {matches === null ? <p style={S.panelNote}>Checking award notices…</p>
      : matches.length === 0 ? (
        <p style={S.panelNote}>
          No public award notice found yet for {job.municipality}, {job.state} near this bid date.
          Notices land here automatically as the sourcing jobs capture them (SAM.gov + state portals).
        </p>
      ) : (
        <>
          {matches.map((m) => {
            const isSelf = m.awardee_type === "self";
            const agrees = (wonByUs && isSelf) || (!wonByUs && !isSelf);
            return (
              <div key={m.award_id} style={{ padding: "8px 0", borderBottom: "1px dashed " + LINE }}>
                <div style={{ fontSize: 13, color: NAVY, fontWeight: 600 }}>
                  {m.agency || "Awarding agency"} → {m.awardee}
                  {isSelf && <span style={{ color: BLUE }}> (that's us)</span>}
                </div>
                <div style={{ fontSize: 12, color: MUTED }}>
                  {m.award_project || "—"} · {m.award_amount ? fmtMoney(m.award_amount) : "amount withheld"} · {m.award_date} · {m.source}
                  {m.source_url && <> · <a href={m.source_url} target="_blank" rel="noreferrer">notice</a></>}
                </div>
                <div style={{ fontSize: 12.5, marginTop: 4, fontWeight: 600, color: agrees ? BLUE : RED }}>
                  {agrees
                    ? (wonByUs ? "Public record confirms this win." : "Public record corroborates the loss.")
                    : (wonByUs ? `Public record names ${m.awardee} as the awardee — review this job.`
                               : "Public record says WE won this one — review this job.")}
                </div>
                {canWrite && saved !== (agrees ? "confirmed" : "conflict") && (
                  <button style={{ ...S.tinyLink, fontWeight: 600 }} disabled={saving}
                    onClick={() => persist(agrees ? "confirmed" : "conflict", m.source_url)}>
                    {agrees ? "Mark outcome confirmed by this record" : "Flag conflict from this record"}
                  </button>
                )}
              </div>
            );
          })}
        </>
      )}
    </Panel>
  );
}

function JobDrawer({ job, orgId, orgName, onClose, onEdit, onDelete, isMobile, canWrite, canDel, onChanged }) {
  const j = job; const gap = priceGapPct(j);
  const Fact = ({ label, value }) => <div><div style={S.factLabel}>{label}</div><div style={S.factValue}>{value}</div></div>;
  const qbNote = j.qb === "synced" ? "Invoice and job-cost data are in sync." : j.qb === "pending" ? "Awaiting next Web Connector sync cycle." : j.qb === "error" ? "Last sync failed — needs attention on the host machine." : "Not yet linked to a QuickBooks Desktop record.";
  return (
    <div style={S.drawerBg} onClick={onClose}>
      <aside style={{ ...S.drawer, ...(isMobile ? { width: "100%" } : {}) }} onClick={(e) => e.stopPropagation()}>
        <div style={S.drawerHead}>
          <div><h3 style={{ ...S.h3, margin: "0 0 4px" }}>{j.project}</h3>
            <p style={S.muted}>{j.municipality}, {j.state} · {fmtSqft(j.sqft)} · {j.material} · {j.project_type || "—"}</p></div>
          <button style={S.drawerClose} onClick={onClose}>✕</button>
        </div>
        <div style={S.drawerStatusRow}>
          <Pill status={j.status} />{isAging(j) && <Aging days={daysSince(j.bid_date)} />}
          <span style={{ color: MUTED, fontSize: 13 }}>{fmtMoney(j.value)}</span>
          <span style={{ color: MUTED, fontSize: 13 }}>· Submitted {j.bid_date}{j.due_date ? ` · Due ${j.due_date}` : ""}</span>
        </div>
        <div style={S.drawerFacts}>
          <Fact label="GC / Owner" value={j.gc || "—"} />
          <Fact label="Estimator" value={j.estimator || "—"} />
          <Fact label="Referral source" value={j.referral_type === "Vendor" ? `Vendor — ${j.vendor}` : `Customer — ${j.customer_ref || "—"}`} />
          <Fact label="Winner" value={j.status === "Awarded - Us" ? "Us" : (j.competitor || "—")} />
        </div>

        {j.status === "Awarded - Competitor" && (
          <Panel title="Loss Analysis" right={j.loss_reason ? <span style={S.lossTag}>{j.loss_reason}</span> : null}>
            <div style={{ ...S.drawerFacts, marginBottom: 0 }}>
              <Fact label="Our bid" value={fmtMoney(j.value)} />
              <Fact label="Winning bid" value={fmtMoney(j.winning_bid)} />
            </div>
            {gap !== null
              ? <p style={{ ...S.panelNote, color: gap > 0 ? RED : BLUE, fontWeight: 600 }}>{gap > 0 ? `We were ${gap.toFixed(1)}% above the winning price.` : `We were ${Math.abs(gap).toFixed(1)}% below the winner — price wasn't the issue.`}</p>
              : <p style={S.panelNote}>Add the winning bid amount to see the price gap.</p>}
          </Panel>
        )}

        {(j.status === "Awarded - Us" || j.status === "Awarded - Competitor") && (
          <VerifyPanel job={j} canWrite={canWrite} onChanged={onChanged} />
        )}

        <CompanyCamPanel job={j} orgId={orgId} canWrite={canWrite} onChanged={onChanged} />
        <Panel title="QuickBooks Desktop" right={<SyncBadge state={j.qb} />}><p style={S.panelNote}>{qbNote} Sync runs through the Web Connector on the host machine.</p></Panel>
        <DataformaPanel job={j} orgId={orgId} canWrite={canWrite} onChanged={onChanged} />

        <div style={{ ...S.drawerActions, flexWrap: "wrap" }}>
          {/* delete lives here too so phones (card view, no table buttons) can reach it */}
          {canDel && <button style={{ ...S.ghostBtn, color: RED, borderColor: "#B4503C55", marginRight: "auto" }} onClick={() => onDelete(j)}>Delete</button>}
          <button style={S.ghostBtn} onClick={() => openPrintSheet(jobSheet(j, orgName))}>Save as PDF</button>
          <button style={S.ghostBtn} onClick={onClose}>Close</button>
          {canWrite && <button style={S.primaryBtn} onClick={() => onEdit(j)}>Edit Bid</button>}
        </div>
      </aside>
    </div>
  );
}
function Panel({ title, right, children }) {
  return <div style={S.panel}><div style={S.panelHead}><span style={S.panelTitle}>{title}</span>{right}</div>{children}</div>;
}

/* ---------- CompanyCam: live site photos on the job ---------- */
function CompanyCamPanel({ job, orgId, canWrite, onChanged }) {
  const [projectId, setProjectId] = useState(job.cc_project_id || null);
  const [photos, setPhotos] = useState(null);       // null = loading (when linked)
  const [projectUrl, setProjectUrl] = useState(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState(job.project || "");
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    let alive = true;
    setPhotos(null); setErr("");
    CCAPI.projectPhotos(orgId, projectId)
      .then(({ photos: p, projectUrl: u }) => { if (alive) { setPhotos(p); setProjectUrl(u); } })
      .catch((e) => alive && setErr(e.message || "Could not load photos."));
    return () => { alive = false; };
  }, [orgId, projectId]);

  const search = async () => {
    setBusy(true); setErr("");
    try { setResults(await CCAPI.searchProjects(orgId, q)); }
    catch (e) { setErr(e.message || "Search failed."); }
    finally { setBusy(false); }
  };
  const link = async (p) => {
    setErr("");
    try {
      await JobsAPI.updateJob(job.id, { cc_project_id: p.id, cc: "linked", cc_photos: p.photo_count || 0 });
      setProjectId(p.id); setResults(null); onChanged && onChanged();
    } catch (e) { setErr(e.message || "Could not link the project."); }
  };
  const unlink = async () => {
    if (!window.confirm("Unlink this CompanyCam project? Photos stay in CompanyCam.")) return;
    try {
      await JobsAPI.updateJob(job.id, { cc_project_id: null, cc: "none", cc_photos: 0 });
      setProjectId(null); setPhotos(null); onChanged && onChanged();
    } catch (e) { setErr(e.message || "Could not unlink."); }
  };

  return (
    <Panel title="CompanyCam" right={<SyncBadge state={projectId ? "synced" : "none"} okLabel="Linked" noneLabel="Not linked" />}>
      {err && <p style={{ ...S.panelNote, color: RED }}>{err}</p>}
      {projectId ? (
        <>
          {photos === null && !err && <p style={S.panelNote}>Loading site photos…</p>}
          {photos && photos.length === 0 && <p style={S.panelNote}>The linked project has no photos yet — they'll appear here as the crew uploads them.</p>}
          {photos && photos.length > 0 && (
            <div style={S.ccStrip}>
              {photos.slice(0, 12).map((p) => (
                <a key={p.id} href={p.full || p.thumb} target="_blank" rel="noreferrer" title={p.captured_at ? new Date(p.captured_at).toLocaleDateString() : "photo"}>
                  <img src={p.thumb} alt="site photo" style={{ ...S.ccTile, objectFit: "cover" }} loading="lazy" />
                </a>
              ))}
              {photos.length > 12 && <div style={{ ...S.ccTile, ...S.ccMore }}>+{photos.length - 12}</div>}
            </div>
          )}
          <p style={S.panelNote}>
            Live from the linked CompanyCam project — new uploads from the crew appear here on reopen.
            {projectUrl && <> <a href={projectUrl} target="_blank" rel="noreferrer">Open in CompanyCam</a>.</>}
            {canWrite && <> <button style={S.tinyLink} onClick={unlink}>Unlink project</button></>}
          </p>
        </>
      ) : canWrite ? (
        <>
          <p style={S.panelNote}>Link the CompanyCam project for this job to show the crew's site photos right here.</p>
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <input style={{ ...S.input, flex: 1 }} value={q} placeholder="Search CompanyCam projects…"
              onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} />
            <button style={S.ghostBtn} disabled={busy} onClick={search}>{busy ? "…" : "Search"}</button>
          </div>
          {results && results.length === 0 && <p style={S.panelNote}>No CompanyCam projects match “{q}”.</p>}
          {results && results.map((p) => (
            <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "7px 0", borderBottom: "1px dashed " + LINE }}>
              <span style={{ fontSize: 13 }}>
                <b style={{ color: NAVY }}>{p.name}</b>
                <span style={{ color: MUTED }}>{p.address ? ` · ${p.address}` : ""}{p.photo_count != null ? ` · ${p.photo_count} photos` : ""}</span>
              </span>
              <button style={S.primaryBtnSm} onClick={() => link(p)}>Link</button>
            </div>
          ))}
        </>
      ) : (
        <p style={S.panelNote}>No CompanyCam project linked yet.</p>
      )}
    </Panel>
  );
}

/* ---------- Dataforma: push this job's data to Dataforma ---------- */
function DataformaPanel({ job, orgId, canWrite, onChanged }) {
  const [state, setState] = useState(job.df || "none");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState(job.df === "error" ? (job.df_error || "Last push failed.") : "");

  const push = async () => {
    setBusy(true); setErr(""); setMsg("");
    try {
      const res = await DFAPI.pushJob(orgId, job.id);
      setState("synced");
      setMsg(`Pushed to Dataforma${res.df_id ? ` (record ${res.df_id})` : ""}.`);
      onChanged && onChanged();
    } catch (e) {
      setState("error"); setErr(e.message || "Push failed.");
      onChanged && onChanged();
    } finally { setBusy(false); }
  };

  return (
    <Panel title="Dataforma" right={<SyncBadge state={state} />}>
      <p style={S.panelNote}>
        {state === "synced"
          ? <>In sync — pushed {job.df_pushed_at ? new Date(job.df_pushed_at).toLocaleString() : "recently"}{job.df_id ? <> as record <b>{job.df_id}</b></> : null}. Re-push after edits to update Dataforma.</>
          : state === "error" ? "The last push failed — fix the issue and push again."
          : "Send this job's details (project, size, system, value, dates, customer) to Dataforma so operations picks it up without re-keying."}
      </p>
      {err && <p style={{ ...S.panelNote, color: RED }}>{err}</p>}
      {msg && <p style={{ ...S.panelNote, color: BLUE, fontWeight: 600 }}>{msg}</p>}
      {canWrite && (
        <button style={{ ...S.ghostBtn, marginTop: 8, opacity: busy ? .6 : 1 }} disabled={busy} onClick={push}>
          {busy ? "Pushing…" : state === "synced" ? "Push update to Dataforma" : "Push to Dataforma"}
        </button>
      )}
    </Panel>
  );
}

/* ---------- bid form ---------- */
// NOTE: Field lives at module level on purpose. Defining it inside JobForm
// created a new component type every render, so React remounted the subtree
// and every input lost focus after each keystroke.
function Field({ label, children, full }) {
  return <label style={{ ...S.field, ...(full ? { gridColumn: "1 / -1" } : {}) }}><span style={S.fieldLabel}>{label}</span>{children}</label>;
}

function JobForm({ job, prefill, onSave, onClose, allJobs, isMobile, states = STATES }) {
  const [f, setF] = useState(job || {
    project: "", state: states[0], municipality: "", gc: "", estimator: "", project_type: PROJECT_TYPES[0],
    sqft: "", material: MATERIALS[0], referral_type: "Vendor", vendor: VENDORS[0], customer_ref: "",
    status: "Bidding", competitor: "", loss_reason: "", winning_bid: "", value: "",
    bid_date: new Date().toISOString().slice(0, 10), due_date: "", cc: "none", cc_photos: 0, qb: "none", df: "none",
    ...(prefill || {}),
  });
  const [newComp, setNewComp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState("");
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const u = (k) => ({ value: f[k] ?? "", onChange: (e) => set(k, e.target.value) });
  const showComp = f.status === "Awarded - Competitor";

  const known = (field, seed = []) => {
    const s = new Set(seed); allJobs.forEach((j) => j[field] && s.add(j[field])); return [...s].sort();
  };
  const knownCompetitors = useMemo(() => known("competitor", ["Apex Commercial Roofing", "Summit Roofing Systems", "Tri-State Roofing Co.", "Heartland Commercial Roofing"]), [allJobs]);
  const knownEstimators = useMemo(() => known("estimator", ["Heath D.", "Marcus T.", "Joelle P."]), [allJobs]);
  const knownGCs = useMemo(() => known("gc"), [allJobs]);
  const knownMunis = useMemo(() => [...new Set(allJobs.filter((j) => j.state === f.state).map((j) => j.municipality).filter(Boolean))].sort(), [allJobs, f.state]);
  const valid = f.project.trim() && f.municipality.trim() && +f.sqft >= 10000;

  const submit = async () => {
    setSaveErr(""); setSaving(true);
    try {
      await onSave({ ...f, sqft: +f.sqft, value: +f.value || 0, winning_bid: +f.winning_bid || 0, due_date: f.due_date || null });
    } catch (e) {
      setSaveErr(e.message || "Could not save the bid — nothing was lost, try again.");
    } finally { setSaving(false); }
  };

  return (
    <div style={S.modalBg} onClick={onClose}>
      <div style={{ ...S.modal, ...(isMobile ? { width: "100%", maxHeight: "94vh", borderRadius: 14, padding: 20 } : {}) }} onClick={(e) => e.stopPropagation()}>
        <h3 style={S.h3}>{job ? "Edit Bid" : "New Bid"}</h3>
        <div style={{ ...S.formGrid, ...(isMobile ? { gridTemplateColumns: "1fr" } : {}) }}>
          <Field label="Project name" full><input style={S.input} {...u("project")} placeholder="e.g. Riverside Logistics Center" /></Field>
          <Field label="State"><select style={S.input} {...u("state")}>{[...new Set([...(states || []), f.state])].filter(Boolean).map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Municipality"><input style={S.input} {...u("municipality")} list="muni-list" placeholder="City" /><datalist id="muni-list">{knownMunis.map((m) => <option key={m} value={m} />)}</datalist></Field>
          <Field label="GC / Owner bid to"><input style={S.input} {...u("gc")} list="gc-list" placeholder="General contractor or owner" /><datalist id="gc-list">{knownGCs.map((g) => <option key={g} value={g} />)}</datalist></Field>
          <Field label="Estimator"><input style={S.input} {...u("estimator")} list="est-list" placeholder="Who priced it" /><datalist id="est-list">{knownEstimators.map((x) => <option key={x} value={x} />)}</datalist></Field>
          <Field label="Project type"><select style={S.input} {...u("project_type")}>{PROJECT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label="Roof size (sf) — min 10,000"><input style={S.input} type="number" {...u("sqft")} placeholder="10000" /></Field>
          <Field label="Material"><select style={S.input} {...u("material")}>{MATERIALS.map((m) => <option key={m}>{m}</option>)}</select></Field>
          <Field label="Our bid value ($)"><input style={S.input} type="number" {...u("value")} placeholder="0" /></Field>
          <Field label="Bid due date"><input style={S.input} type="date" {...u("due_date")} /></Field>
          <Field label="Date submitted"><input style={S.input} type="date" {...u("bid_date")} /></Field>
          <Field label="Referral source"><select style={S.input} {...u("referral_type")}><option>Vendor</option><option>Customer</option></select></Field>
          {f.referral_type === "Vendor"
            ? <Field label="Which vendor"><select style={S.input} {...u("vendor")}>{VENDORS.map((v) => <option key={v}>{v}</option>)}</select></Field>
            : <Field label="Referring customer / prior project"><input style={S.input} {...u("customer_ref")} list="prior-list" placeholder="Prior customer or project" /><datalist id="prior-list">{allJobs.map((j) => <option key={j.id} value={j.project} />)}</datalist></Field>}
          <Field label="Status"><select style={S.input} {...u("status")}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></Field>
          {showComp && (
            <>
              <Field label="Winning competitor">
                {newComp ? (
                  <><input style={S.input} {...u("competitor")} placeholder="New competitor name" autoFocus />
                    <button type="button" style={S.tinyLink} onClick={() => setNewComp(false)}>← pick from list instead</button></>
                ) : (
                  <select style={S.input} value={f.competitor} onChange={(e) => { if (e.target.value === "__add__") { setNewComp(true); set("competitor", ""); } else set("competitor", e.target.value); }}>
                    <option value="">— Select competitor —</option>
                    {knownCompetitors.map((c) => <option key={c} value={c}>{c}</option>)}
                    <option value="__add__">+ Add new competitor…</option>
                  </select>
                )}
              </Field>
              <Field label="Winning bid ($) — if known"><input style={S.input} type="number" {...u("winning_bid")} placeholder="0" /></Field>
              <Field label="Why we lost"><select style={S.input} {...u("loss_reason")}><option value="">— Select reason —</option>{LOSS_REASONS.map((r) => <option key={r}>{r}</option>)}</select></Field>
            </>
          )}
        </div>
        {!valid && <p style={S.formWarn}>Project, municipality, and a roof size of at least 10,000 sf are required.</p>}
        {saveErr && <p style={S.formWarn}>{saveErr}</p>}
        <div style={S.modalActions}>
          <button style={S.ghostBtn} onClick={onClose}>Cancel</button>
          <button style={{ ...S.primaryBtn, opacity: valid && !saving ? 1 : .5 }} disabled={!valid || saving}
            onClick={submit}>{saving ? "Saving…" : "Save Bid"}</button>
        </div>
      </div>
    </div>
  );
}

/* ===================================================================== */
/*  ANALYTICS VIEW  (+ competitor drill-down)                           */
/* ===================================================================== */
function AnalyticsView({ jobs, isMobile, orgId, states = STATES }) {
  const [scope, setScope] = useState("Overall");
  const [muni, setMuni] = useState("All");
  const [drill, setDrill] = useState(null); // competitor name
  const [list, setList] = useState(null);   // { title, jobs, initial } — click-through job list

  const munis = useMemo(() => {
    const s = new Set(jobs.filter((j) => scope === "Overall" || j.state === scope).map((j) => j.municipality));
    return ["All", ...[...s].sort()];
  }, [jobs, scope]);
  const scoped = useMemo(() => jobs.filter((j) => (scope === "Overall" || j.state === scope) && (muni === "All" || j.municipality === muni)), [jobs, scope, muni]);

  const isWon = (j) => j.status === "Awarded - Us";
  const decided = scoped.filter((j) => j.status === "Awarded - Us" || j.status === "Awarded - Competitor");
  const wins = decided.filter(isWon).length;
  const winRate = decided.length ? Math.round(wins / decided.length * 100) : 0;
  const decidedVal = decided.reduce((s, j) => s + (+j.value || 0), 0);
  const wonVal = decided.filter(isWon).reduce((s, j) => s + (+j.value || 0), 0);
  const dollarRate = decidedVal ? Math.round(wonVal / decidedVal * 100) : 0;
  const gapJobs = scoped.filter((j) => priceGapPct(j) !== null);
  const gaps = gapJobs.map(priceGapPct);
  const avgGap = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null;

  const outcomePie = [{ name: "Won (Us)", value: wins }, { name: "Lost to Competitor", value: decided.length - wins }].filter((d) => d.value > 0);

  const compMap = {};
  scoped.filter((j) => j.status === "Awarded - Competitor" && j.competitor).forEach((j) => { compMap[j.competitor] = (compMap[j.competitor] || 0) + 1; });
  const compData = Object.entries(compMap).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);

  const materialData = MATERIALS.map((m) => { const d = decided.filter((j) => j.material === m); return { name: m, Won: d.filter(isWon).length, Lost: d.filter((j) => !isWon(j)).length }; }).filter((d) => d.Won + d.Lost > 0);
  const refData = ["Vendor", "Customer"].map((rt) => { const d = decided.filter((j) => j.referral_type === rt); const w = d.filter(isWon).length; return { name: rt, rate: d.length ? Math.round(w / d.length * 100) : 0, n: d.length }; }).filter((d) => d.n > 0);
  const bucketData = SIZE_BUCKETS.map(([label, lo, hi]) => { const d = decided.filter((j) => +j.sqft >= lo && +j.sqft < hi); const w = d.filter(isWon).length; return { name: label, rate: d.length ? Math.round(w / d.length * 100) : 0, n: d.length }; }).filter((d) => d.n > 0);
  const stateRates = states.map((st) => { const d = jobs.filter((j) => j.state === st && (j.status === "Awarded - Us" || j.status === "Awarded - Competitor")); const w = d.filter(isWon).length; return { name: st.slice(0, 4), full: st, rate: d.length ? Math.round(w / d.length * 100) : 0, n: d.length }; }).filter((d) => d.n > 0);

  // competitor drill-down data: ALL their wins (respecting current scope/muni)
  const drillWins = useMemo(() => {
    if (!drill) return [];
    return scoped.filter((j) => j.status === "Awarded - Competitor" && j.competitor === drill)
      .map((j) => ({ ...j, our_bid: j.value, source: "internal" }))
      .sort((a, b) => (a.bid_date < b.bid_date ? 1 : -1));
  }, [drill, scoped]);

  // click-through openers — every chart lands on a filterable job list
  const openOutcome = (name) => {
    const won = String(name).startsWith("Won");
    setList({ title: `${scope}${muni !== "All" ? " · " + muni : ""} — decided bids`, jobs: decided, initial: won ? "won" : "lost" });
  };
  const openState = (st) => setList({
    title: `${st} — decided bids`, initial: "won",
    jobs: jobs.filter((j) => j.state === st && (j.status === "Awarded - Us" || j.status === "Awarded - Competitor")),
  });
  const openRef = (rt) => setList({ title: `${rt} referrals — decided bids`, initial: "won", jobs: decided.filter((j) => j.referral_type === rt) });
  const openBucket = (label) => {
    const b = SIZE_BUCKETS.find(([l]) => l === label); if (!b) return;
    setList({ title: `${label} — decided bids`, initial: "won", jobs: decided.filter((j) => +j.sqft >= b[1] && +j.sqft < b[2]) });
  };

  // Every KPI card opens the exact rows behind its number.
  const scopeLabel = `${scope}${muni !== "All" ? " · " + muni : ""}`;
  const Stat = ({ label, value, accent, sub, onClick }) => (
    <div role={onClick ? "button" : undefined} tabIndex={onClick ? 0 : undefined} onClick={onClick}
      onKeyDown={(e) => onClick && e.key === "Enter" && onClick()}
      title={onClick ? "Click to see the exact jobs behind this number" : undefined}
      style={{ ...S.stat, ...(onClick ? { cursor: "pointer" } : {}) }}>
      <div style={{ ...S.statValue, color: accent || NAVY }}>{value}</div>
      <div style={S.statLabel}>{label}{onClick && <span style={{ color: BLUE }}> →</span>}</div>
      {sub && <div style={{ ...S.statLabel, fontSize: 10.5, marginTop: 2, color: "#9AA1AC" }}>{sub}</div>}
    </div>
  );
  const Card = ({ title, children, wide, hint }) => (
    <div style={{ ...S.card, ...(wide ? { gridColumn: "1 / -1" } : {}) }}>
      <h4 style={S.cardTitle}>{title}{hint && <span style={S.cardHint}> · {hint}</span>}</h4>{children}
    </div>
  );
  const hbar = (rows, onRow) => (
    <ResponsiveContainer width="100%" height={Math.max(150, rows.length * 46 + 40)}>
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 30, left: 6, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#E2E7EE" horizontal={false} />
        <XAxis type="number" domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: MUTED }} />
        <YAxis type="category" dataKey="name" width={90} tick={{ fontSize: 12, fill: "#33414F" }} />
        <Tooltip formatter={(v, _n, p) => [`${v}% (${p.payload.n} decided) — click for the jobs`, p.payload.full || p.payload.name]} />
        <Bar dataKey="rate" radius={[0, 4, 4, 0]} style={onRow ? { cursor: "pointer" } : undefined}
          onClick={(d) => { const p = d && (d.payload || d); if (onRow && p) onRow(p); }}>
          {rows.map((e, i) => <Cell key={i} fill={e.rate >= 50 ? BLUE : RED} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );

  return (
    <div>
      <div style={{ ...S.viewHead, ...(isMobile ? { flexDirection: "column", alignItems: "stretch" } : {}) }}>
        <div><h2 style={S.h2}>Analytics</h2><p style={S.muted}>Where bids are won and lost — and to whom. Click a competitor to see how they win.</p></div>
        <div style={{ display: "flex", gap: 12, ...(isMobile ? { width: "100%" } : {}) }}>
          <label style={S.selectWrap}><span style={S.selectLabel}>Scope</span><select style={S.input} value={scope} onChange={(e) => { setScope(e.target.value); setMuni("All"); }}>{["Overall", ...states].map((o) => <option key={o}>{o}</option>)}</select></label>
          <label style={{ ...S.selectWrap, ...(scope === "Overall" ? { opacity: .5 } : {}) }}><span style={S.selectLabel}>Municipality</span><select style={S.input} value={muni} disabled={scope === "Overall"} onChange={(e) => setMuni(e.target.value)}>{munis.map((o) => <option key={o}>{o}</option>)}</select></label>
        </div>
      </div>

      <div style={{ ...S.statRow, gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(6,1fr)", ...(isMobile ? { gap: 10 } : {}) }}>
        <Stat label="Total bids in scope" value={scoped.length}
          onClick={() => setList({ title: `${scopeLabel} — every bid in scope`, jobs: scoped, initial: "all" })} />
        <Stat label="Decided" value={decided.length}
          onClick={() => setList({ title: `${scopeLabel} — decided bids`, jobs: decided, initial: "all" })} />
        <Stat label="Won" value={wins} accent={BLUE}
          onClick={() => setList({ title: `${scopeLabel} — decided bids`, jobs: decided, initial: "won" })} />
        <Stat label="Win rate (count)" value={winRate + "%"} accent={winRate >= 50 ? BLUE : RED}
          onClick={() => setList({ title: `${scopeLabel} — the ${decided.length} decided bids behind the ${winRate}% win rate`, jobs: decided, initial: "all" })} />
        <Stat label="Win rate ($-weighted)" value={dollarRate + "%"} accent={dollarRate >= 50 ? BLUE : RED}
          onClick={() => setList({ title: `${scopeLabel} — ${fmtMoney(wonVal)} won of ${fmtMoney(decidedVal)} decided`, jobs: decided, initial: "all" })} />
        <Stat label="Avg price gap (lost)" value={avgGap === null ? "—" : (avgGap > 0 ? "+" : "") + avgGap.toFixed(1) + "%"} accent={avgGap === null ? NAVY : avgGap > 0 ? RED : BLUE}
          sub={avgGap === null ? "no winning prices recorded" : `${gaps.length} lost bid${gaps.length === 1 ? "" : "s"} w/ known price`}
          onClick={gapJobs.length ? () => setList({ title: `${scopeLabel} — lost bids with a known winning price`, jobs: gapJobs, initial: "lost" }) : undefined} />
      </div>

      <div style={{ ...S.chartGrid, ...(isMobile ? { gridTemplateColumns: "1fr" } : {}) }}>
        <Card title={`Win / Loss — ${scope}${muni !== "All" ? " · " + muni : ""}`} hint="click a slice for the jobs">
          {outcomePie.length ? (
            <>
              <ResponsiveContainer width="100%" height={260}><PieChart>
                <Pie data={outcomePie} dataKey="value" nameKey="name" innerRadius={55} outerRadius={95} paddingAngle={2}
                  onClick={(d) => d && d.name && openOutcome(d.name)} style={{ cursor: "pointer" }}>
                  {outcomePie.map((e, i) => <Cell key={i} fill={e.name === "Won (Us)" ? BLUE : RED} />)}
                </Pie><Tooltip /><Legend onClick={(e) => e && e.value && openOutcome(e.value)} />
              </PieChart></ResponsiveContainer>
              <div style={S.compList}>
                {outcomePie.map((o) => (
                  <button key={o.name} style={S.compBtn} onClick={() => openOutcome(o.name)}>
                    {o.name} <span style={{ color: MUTED }}>· {o.value} job{o.value === 1 ? "" : "s"} →</span>
                  </button>
                ))}
              </div>
            </>
          ) : <Empty />}
        </Card>

        <Card title="Competitors Winning Our Bids" hint="click a slice">
          {compData.length ? (
            <ResponsiveContainer width="100%" height={260}><PieChart>
              <Pie data={compData} dataKey="value" nameKey="name" outerRadius={95} paddingAngle={2}
                onClick={(d) => d && d.name && setDrill(d.name)} style={{ cursor: "pointer" }}>
                {compData.map((e, i) => <Cell key={i} fill={PIE_PALETTE[i % PIE_PALETTE.length]} />)}
              </Pie><Tooltip /><Legend onClick={(e) => e && e.value && setDrill(e.value)} />
            </PieChart></ResponsiveContainer>
          ) : <Empty msg="No competitor-awarded bids in scope." />}
          {compData.length > 0 && (
            <div style={S.compList}>
              {compData.map((c) => (
                <button key={c.name} style={S.compBtn} onClick={() => setDrill(c.name)}>
                  {c.name} <span style={{ color: MUTED }}>· {c.value} win{c.value === 1 ? "" : "s"} →</span>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card title="Win Rate by Referral Source" hint="click a bar for the jobs">{refData.length ? hbar(refData, (r) => openRef(r.name)) : <Empty msg="No decided bids by referral source." />}</Card>
        <Card title="Win Rate by Job Size" hint="click a bar for the jobs">{bucketData.length ? hbar(bucketData, (r) => openBucket(r.name)) : <Empty msg="No decided bids by size." />}</Card>

        <Card title="Wins & Losses by Roofing Material" wide>
          {materialData.length ? (
            <ResponsiveContainer width="100%" height={300}><BarChart data={materialData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E7EE" />
              <XAxis dataKey="name" tick={{ fontSize: 12, fill: MUTED }} interval={0} angle={-12} textAnchor="end" height={50} />
              <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: MUTED }} /><Tooltip /><Legend />
              <Bar dataKey="Won" stackId="a" fill={BLUE} /><Bar dataKey="Lost" stackId="a" fill={RED} radius={[4, 4, 0, 0]} />
            </BarChart></ResponsiveContainer>
          ) : <Empty msg="No decided bids by material in scope." />}
        </Card>

        <Card title="Win Rate by State (states with decided bids)" hint="click a bar for that service area's jobs" wide>{stateRates.length ? hbar(stateRates, (r) => openState(r.full || r.name)) : <Empty msg="No decided bids in any state yet." />}</Card>
      </div>

      <p style={S.footnote}>Quarterly aggregates from this dataset are the intended input for the Opus competitor-research agent. The competitor drill-down is where public-records enrichment (state &amp; SAM.gov award notices) will surface a rival's wins beyond the jobs you personally bid.</p>

      {drill && <CompetitorDrillDown name={drill} orgId={orgId} wins={drillWins} onClose={() => setDrill(null)} />}
      {list && <JobListPanel title={list.title} jobs={list.jobs} initial={list.initial} onClose={() => setList(null)} />}
    </div>
  );
}

/* ---------- click-through job list (from any analytics chart) ---------- */
function JobListPanel({ title, jobs, initial = "won", onClose }) {
  const [mode, setMode] = useState(initial);
  const filtered = jobs.filter((j) =>
    mode === "all" ? true : mode === "won" ? j.status === "Awarded - Us" : j.status === "Awarded - Competitor");
  const total = filtered.reduce((s, j) => s + (+j.value || 0), 0);
  const counts = {
    won: jobs.filter((j) => j.status === "Awarded - Us").length,
    lost: jobs.filter((j) => j.status === "Awarded - Competitor").length,
    all: jobs.length,
  };
  const chip = (key, label) => (
    <button key={key} onClick={() => setMode(key)}
      style={{ ...S.pill, cursor: "pointer", background: mode === key ? NAVY : "#F1F5FA", color: mode === key ? "#fff" : NAVY, borderColor: mode === key ? NAVY : LINE }}>
      {label} ({counts[key]})
    </button>
  );
  const outcomeCell = (j) => {
    const gap = priceGapPct(j);
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <Pill status={j.status} />
        {j.status === "Awarded - Competitor" && (
          <span style={{ fontSize: 12 }}>
            {j.competitor || "—"}{j.loss_reason ? <span style={{ color: MUTED }}> · {j.loss_reason}</span> : null}
            {gap !== null && <span style={{ color: gap > 0 ? RED : BLUE, fontWeight: 600 }}> ({gap > 0 ? "+" : ""}{gap.toFixed(1)}%)</span>}
          </span>
        )}
      </span>
    );
  };
  return (
    <div style={S.drawerBg} onClick={onClose}>
      <aside style={{ ...S.drawer, width: 560 }} onClick={(e) => e.stopPropagation()}>
        <div style={S.drawerHead}>
          <div><div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: .8, color: MUTED, fontWeight: 600 }}>Job list</div>
            <h3 style={{ ...S.h3, margin: "4px 0 4px" }}>{title}</h3>
            <p style={S.muted}>{filtered.length} job{filtered.length === 1 ? "" : "s"} · {fmtMoney(total)} bid value</p></div>
          <button style={S.drawerClose} onClick={onClose}>✕</button>
        </div>
        <div style={{ display: "flex", gap: 8, margin: "12px 0 14px", flexWrap: "wrap" }}>
          {chip("won", "Won")}{chip("lost", "Lost")}{chip("all", "All")}
        </div>
        <div style={S.tableWrap}>
          <table style={S.table}>
            <thead><tr><Th>Project</Th><Th>Where</Th><Th right>Size</Th><Th right>Value</Th><Th>Date</Th><Th>Outcome</Th></tr></thead>
            <tbody>
              {filtered.map((j) => (
                <tr key={j.id}>
                  <td style={S.tdStrong}>{j.project}
                    {j.verify_status === "confirmed" && <span title="Confirmed by public record" style={{ color: BLUE, marginLeft: 5 }}>✓</span>}
                    {j.verify_status === "conflict" && <span title="Public record disagrees" style={{ color: RED, marginLeft: 5 }}>⚠</span>}
                  </td>
                  <td style={S.td}>{j.municipality}, {j.state}</td>
                  <td style={{ ...S.td, textAlign: "right" }}>{fmtSqft(j.sqft)}</td>
                  <td style={{ ...S.td, textAlign: "right" }}>{fmtMoney(j.value)}</td>
                  <td style={S.td}>{j.bid_date}</td>
                  <td style={S.td}>{outcomeCell(j)}</td>
                </tr>
              ))}
              {filtered.length === 0 && <tr><td colSpan={6} style={{ ...S.td, textAlign: "center", padding: 32, color: "#9AA1AC" }}>No {mode === "all" ? "decided" : mode} jobs here.</td></tr>}
            </tbody>
          </table>
        </div>
        <p style={{ ...S.muted, marginTop: 12, fontSize: 12 }}>Tip: the Jobs tab's Status filter (“Awarded - Us”) gives the same won-jobs view with full editing.</p>
      </aside>
    </div>
  );
}

/* ===================================================================== */
/*  DISCOVER VIEW                                                        */
/* ===================================================================== */
function DiscoverView({ jobs, isMobile, onPromoted, org, role, states }) {
  const canWrite = role === "admin" || role === "super";
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [promoting, setPromoting] = useState(null); // discovered row being promoted
  const [detail, setDetail] = useState(null);       // discovered row being inspected
  const [sourcing, setSourcing] = useState(false);
  const [srcMsg, setSrcMsg] = useState("");
  const [lastSourced, setLastSourced] = useState(null);
  const load = async () => {
    setLoading(true);
    try {
      setRows(await DiscoverAPI.listDiscovered(org.org_id, "new")); setErr("");
      try { setLastSourced(await DiscoverAPI.lastSourcedAt(org.org_id)); } catch { /* cosmetic */ }
    } catch (e) { setErr(e.message || "Could not load discovered bids."); }
    setLoading(false);
  };
  useEffect(() => { load(); }, [org.org_id]);

  // Midday manual sweep — same run the nightly cron fires at end of day.
  const checkBoardsNow = async () => {
    setSourcing(true); setSrcMsg(""); setErr("");
    try {
      const res = await DiscoverAPI.runSourcingNow();
      await load();
      setSrcMsg(`Boards checked — ${res.summary}.`);
    } catch (e) { setErr(e.message || "Sourcing run failed."); }
    setSourcing(false);
  };

  // Promoting opens the bid form prefilled with what the source actually knows.
  // The operator supplies the rest (real sqft, material, value) — nothing is
  // invented, so analytics stay honest.
  const savePromoted = async (job) => {
    const { id, ...rest } = job;
    await JobsAPI.createJob(org.org_id, rest);           // throws → form shows the error
    await DiscoverAPI.markImported(promoting.id);        // throws → surfaced below
    setPromoting(null); await load(); onPromoted && onPromoted();
  };
  const dismiss = async (id) => {
    try { await DiscoverAPI.dismissDiscovered(id); await load(); setErr(""); }
    catch (e) { setErr(e.message || "Could not dismiss the row."); }
  };

  return (
    <div>
      <div style={S.viewHead}>
        <div><h2 style={S.h2}>Discover Bids</h2>
          <p style={S.muted}>
            Public roofing projects 10,000+ sf across your service area · {rows.length} awaiting review
            {lastSourced && <> · boards last checked {new Date(lastSourced).toLocaleString()}</>}
          </p></div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button style={S.ghostBtn} onClick={load}>Refresh list</button>
          {canWrite && (
            <button style={{ ...S.primaryBtn, opacity: sourcing ? .6 : 1 }} disabled={sourcing} onClick={checkBoardsNow}>
              {sourcing ? "Checking the boards…" : "Check boards now"}
            </button>
          )}
        </div>
      </div>
      {err && <div style={S.errBanner}>{err}</div>}
      {srcMsg && <div style={S.importBanner}>{srcMsg}</div>}
      <p style={S.discoverNote2}>
        The boards are swept automatically <b>once per day at end of day</b> (SAM.gov's free API plus every
        enabled board on the Integrations tab); “Check boards now” runs the same sweep on demand.
        Review each result below and promote it into your pipeline, or dismiss it.
      </p>
      {loading ? <p style={S.muted}>Loading…</p> : rows.length === 0 ? (
        <div style={S.discoverCard}><p style={{ margin: 0, color: MUTED }}>Nothing new in the queue. The sourcing jobs run daily — check back, or hit Refresh.</p></div>
      ) : (
        <div style={S.tableWrap}>
          <table style={S.table}>
            <thead><tr>
              <Th>Source</Th><Th>Title</Th><Th>Agency</Th><Th>State</Th><Th>NAICS</Th><Th>Due</Th><Th></Th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} style={{ cursor: "pointer" }} onClick={() => setDetail(r)}>
                  <td style={S.td}><span style={S.srcChip}>{r.source}</span></td>
                  <td style={S.tdStrong}><button style={{ ...S.linkBtn, padding: 0, fontWeight: 600, fontSize: 13.5, textAlign: "left" }} onClick={(e) => { e.stopPropagation(); setDetail(r); }}>{r.title}</button></td>
                  <td style={S.td}>{r.agency || "—"}</td>
                  <td style={S.td}>{r.state || "—"}</td>
                  <td style={S.td}>{r.naics || "—"}</td>
                  <td style={S.td}>{r.due_date || "—"}</td>
                  <td style={{ ...S.td, whiteSpace: "nowrap" }} onClick={(e) => e.stopPropagation()}>
                    {canWrite ? (
                      <>
                        <button style={S.primaryBtnSm} onClick={() => setPromoting(r)}>Add to pipeline</button>
                        <button style={S.linkBtn} onClick={() => dismiss(r.id)}>Dismiss</button>
                      </>
                    ) : <span style={{ color: "#C3CBD6", fontSize: 12 }}>view only</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detail && (
        <DiscoveredDrawer row={detail} canWrite={canWrite} isMobile={isMobile}
          onClose={() => setDetail(null)}
          onPromote={() => { setPromoting(detail); setDetail(null); }}
          onDismiss={async () => { const id = detail.id; setDetail(null); await dismiss(id); }} />
      )}
      {promoting && (
        <JobForm
          prefill={{
            project: promoting.title || "",
            state: DiscoverAPI.stateName(promoting.state),
            municipality: promoting.municipality || "",
            gc: promoting.agency || "",
            sqft: promoting.est_sqft || "",
            due_date: promoting.due_date || "",
          }}
          onSave={savePromoted}
          onClose={() => setPromoting(null)}
          allJobs={jobs}
          isMobile={isMobile}
          states={states}
        />
      )}
    </div>
  );
}

/* ---------- discovered-bid detail: everything the source published ---------- */
const labelize = (k) => String(k)
  .replace(/[_\-]/g, " ")
  .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
  .replace(/\s+/g, " ").trim()
  .replace(/^./, (c) => c.toUpperCase());

// flatten one level of nested objects into readable [label, value] pairs
function rawEntries(raw, skip) {
  const out = [];
  const push = (k, v) => {
    if (v == null || String(v).trim() === "" || String(v) === "null") return;
    out.push([labelize(k), String(v)]);
  };
  Object.entries(raw || {}).forEach(([k, v]) => {
    if (skip.has(k)) return;
    if (v == null) return;
    if (typeof v !== "object") { push(k, v); return; }
    if (Array.isArray(v)) return; // arrays (e.g. contacts) rendered separately
    Object.entries(v).forEach(([k2, v2]) => {
      if (v2 == null || typeof v2 === "object") {
        if (v2 && typeof v2 === "object" && (v2.name || v2.code)) push(`${k} ${k2}`, v2.name || v2.code);
        return;
      }
      push(`${k} ${k2}`, v2);
    });
  });
  return out;
}

/* ---------- "remind me to bid" — Google / Outlook / Apple (.ics) ---------- */
function ReminderPicker({ row }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(defaultRemindDate(row.due_date));
  const ev = () => reminderEvent(row, date);
  return (
    <Panel title="Bid reminder" right={row.due_date ? <span style={{ fontSize: 12, color: MUTED }}>response due {row.due_date}</span> : null}>
      {!open ? (
        <>
          <p style={S.panelNote}>Put this bid on your calendar so the response window doesn't slip by.</p>
          <button style={{ ...S.ghostBtn, marginTop: 8 }} onClick={() => setOpen(true)}>Set a reminder</button>
        </>
      ) : (
        <>
          <label style={{ display: "block", fontSize: 12, color: MUTED, fontWeight: 500, margin: "4px 0 10px" }}>
            Remind me on
            <input style={{ ...S.input, marginTop: 4 }} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <a style={{ ...S.ghostBtn, textDecoration: "none", display: "inline-block" }}
              href={googleCalUrl(ev())} target="_blank" rel="noreferrer">Google Calendar</a>
            <a style={{ ...S.ghostBtn, textDecoration: "none", display: "inline-block" }}
              href={outlookCalUrl(ev())} target="_blank" rel="noreferrer">Outlook</a>
            <button style={S.ghostBtn} onClick={() => downloadIcs(ev())}>Apple / iOS (.ics)</button>
          </div>
          <p style={{ ...S.panelNote, marginTop: 8 }}>
            Google and Outlook open a prefilled event; the .ics file opens straight into
            Calendar on an iPhone (or any desktop calendar app).
          </p>
        </>
      )}
    </Panel>
  );
}

function DiscoveredDrawer({ row, canWrite, isMobile, onClose, onPromote, onDismiss }) {
  const raw = row.raw || {};
  const poc = Array.isArray(raw.pointOfContact) ? raw.pointOfContact[0] : raw.pointOfContact || raw.contact || null;
  const pop = raw.placeOfPerformance || null;
  const popText = pop ? [pop.streetAddress, pop.city?.name || pop.city, pop.state?.code || pop.state?.name || pop.state, pop.zip].filter(Boolean).join(", ") : null;

  const facts = [
    ["Source", row.source],
    ["Notice type", raw.type || raw.baseType || raw.category],
    ["Solicitation #", raw.solicitationNumber || row.source_id],
    ["Set-aside", raw.typeOfSetAsideDescription || raw.setAside || raw.set_aside],
    ["Posted", raw.postedDate || raw.posted_date],
    ["Response due", row.due_date || raw.responseDeadLine],
    ["Archive date", raw.archiveDate],
    ["Classification", raw.classificationCode],
    ["NAICS", row.naics],
    ["Est. roof size", row.est_sqft ? fmtSqft(row.est_sqft) : null],
    ["Place of performance", popText || [row.municipality, row.state].filter(Boolean).join(", ")],
    ["Pre-bid meeting", raw.preBidMeeting || raw.prebid_meeting || raw.walkthrough],
    ["Bond required", raw.bondRequired || raw.bond],
    ["Found by WinningBid", row.found_at ? String(row.found_at).slice(0, 10) : null],
  ].filter(([, v]) => v);

  const skip = new Set([
    "title", "type", "baseType", "category", "solicitationNumber", "typeOfSetAsideDescription", "setAside", "set_aside",
    "postedDate", "posted_date", "responseDeadLine", "archiveDate", "classificationCode", "noticeId", "uiLink", "link",
    "description", "descriptionText", "pointOfContact", "contact", "placeOfPerformance", "preBidMeeting", "prebid_meeting",
    "walkthrough", "bondRequired", "bond", "fullParentPathName", "organizationName",
  ]);
  const extras = rawEntries(raw, skip);
  const descr = raw.descriptionText || (typeof raw.description === "string" && !raw.description.startsWith("http") ? raw.description : null);

  return (
    <div style={S.drawerBg} onClick={onClose}>
      <aside style={{ ...S.drawer, width: 560, ...(isMobile ? { width: "100%" } : {}) }} onClick={(e) => e.stopPropagation()}>
        <div style={S.drawerHead}>
          <div>
            <span style={S.srcChip}>{row.source}</span>
            <h3 style={{ ...S.h3, margin: "8px 0 4px" }}>{row.title}</h3>
            <p style={S.muted}>{row.agency || "—"}{row.municipality ? ` · ${row.municipality}` : ""}{row.state ? `, ${row.state}` : ""}</p>
          </div>
          <button style={S.drawerClose} onClick={onClose}>✕</button>
        </div>

        <div style={{ ...S.drawerFacts, marginTop: 14 }}>
          {facts.map(([l, v]) => <div key={l}><div style={S.factLabel}>{l}</div><div style={S.factValue}>{String(v)}</div></div>)}
        </div>

        {descr && (
          <Panel title="Description (from the source)">
            <p style={{ ...S.panelNote, color: "#33414F", whiteSpace: "pre-wrap" }}>{descr}</p>
          </Panel>
        )}

        {poc && (poc.fullName || poc.name || poc.email || poc.phone) && (
          <Panel title="Point of contact">
            <p style={{ ...S.panelNote, color: "#33414F" }}>
              <b>{poc.fullName || poc.name || "—"}</b>{poc.title ? ` — ${poc.title}` : ""}<br />
              {poc.email && <>Email: <a href={`mailto:${poc.email}`}>{poc.email}</a><br /></>}
              {/* tel: link so tapping dials on iOS/Android */}
              {poc.phone && <>Phone: <a href={`tel:${String(poc.phone).replace(/[^+0-9]/g, "")}`}>{poc.phone}</a></>}
            </p>
          </Panel>
        )}

        {extras.length > 0 && (
          <Panel title="Everything else the source published">
            <table style={{ ...S.table, fontSize: 12.5 }}><tbody>
              {extras.slice(0, 24).map(([l, v]) => (
                <tr key={l}><td style={{ ...S.td, padding: "6px 8px", color: MUTED, whiteSpace: "nowrap" }}>{l}</td>
                  <td style={{ ...S.td, padding: "6px 8px" }}>{v}</td></tr>
              ))}
            </tbody></table>
          </Panel>
        )}

        <p style={{ ...S.muted, fontSize: 12, marginTop: 14, lineHeight: 1.6 }}>
          This is everything the source published for this notice — plan-room documents and full
          specs usually live behind the original posting{row.url ? "" : " (no link provided)"}.
          {row.url && <> <a href={row.url} target="_blank" rel="noreferrer"><b>Open the original notice ↗</b></a></>}
        </p>

        <ReminderPicker row={row} />

        <div style={{ ...S.drawerActions, flexWrap: "wrap" }}>
          {canWrite && <button style={{ ...S.ghostBtn, marginRight: "auto" }} onClick={onDismiss}>Dismiss</button>}
          <button style={S.ghostBtn} onClick={() => openPrintSheet(discoveredSheet(row))}>Save as PDF</button>
          <button style={S.ghostBtn} onClick={onClose}>Close</button>
          {canWrite && <button style={S.primaryBtn} onClick={onPromote}>Add to pipeline</button>}
        </div>
      </aside>
    </div>
  );
}

/* ---------- small ---------- */
function Th({ children, onClick, right }) {
  return <th style={{ ...S.th, textAlign: right ? "right" : "left", cursor: onClick ? "pointer" : "default" }} onClick={onClick}>{children}</th>;
}
function Empty({ msg }) { return <div style={S.empty}>{msg || "No decided bids in scope yet."}</div>; }

/* ---------- styles ---------- */
const S = {
  root: { minHeight: "100vh", background: PAPER, fontFamily: FONT_BODY, color: INK },
  main: { maxWidth: 1180, margin: "0 auto", padding: "28px 24px 60px" },
  errBanner: { background: "#B4503C14", border: "1px solid #B4503C55", color: RED, borderRadius: 10, padding: "10px 14px", fontSize: 13, marginBottom: 14 },

  gateWrap: { width: "100%", minHeight: "100vh", display: "grid", placeItems: "center", padding: 16, background: "radial-gradient(circle at 30% 15%, #1E4470 0%, #16314F 55%, #0C1B2C 100%)" },
  gateCard: { width: "100%", maxWidth: 380, background: "#fff", borderRadius: 16, padding: "40px 30px", textAlign: "center", boxShadow: "0 30px 80px rgba(8,20,35,.55)" },
  gateTitle: { fontFamily: FONT_DISPLAY, fontSize: 30, letterSpacing: -.5, margin: "12px 0 2px", fontWeight: 700, color: NAVY },
  gateSub: { color: MUTED, margin: "0 0 24px", fontSize: 13 },
  gateInput: { width: "100%", padding: "12px 14px", borderRadius: 9, border: `1px solid ${LINE}`, fontSize: 15, marginBottom: 12 },
  gateBtn: { width: "100%", padding: 12, borderRadius: 9, border: "none", background: NAVY, color: "#fff", fontSize: 15, fontWeight: 600, cursor: "pointer" },
  gateErr: { color: RED, fontSize: 13, marginTop: 12 },
  gateHint: { color: "#9AA1AC", fontSize: 12, marginTop: 18, lineHeight: 1.5 },

  header: { borderBottom: `1px solid ${LINE}`, background: "rgba(246,248,251,.88)", backdropFilter: "blur(8px)", position: "sticky", top: 0, zIndex: 10 },
  brandRow: { maxWidth: 1180, margin: "0 auto", padding: "16px 24px 8px", display: "flex", alignItems: "center", gap: 11, flexWrap: "wrap" },
  brandName: { fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: 20, letterSpacing: -.4, color: NAVY },
  brandTag: { color: MUTED, fontSize: 12.5, alignSelf: "flex-end", paddingBottom: 2 },
  signOut: { marginLeft: "auto", background: "none", border: `1px solid ${LINE}`, borderRadius: 8, padding: "6px 12px", fontSize: 12.5, color: MUTED, cursor: "pointer" },
  roleBadge: { fontSize: 11, fontWeight: 700, color: BLUE, background: "#1F6FB214", border: "1px solid #1F6FB255", borderRadius: 20, padding: "3px 10px", whiteSpace: "nowrap" },
  nav: { maxWidth: 1180, margin: "0 auto", padding: "0 24px", display: "flex", gap: 4 },
  navBtn: { background: "none", border: "none", padding: "10px 14px", fontSize: 14, color: MUTED, cursor: "pointer", borderBottom: "2px solid transparent", fontWeight: 500 },
  navBtnActive: { color: NAVY, borderBottom: `2px solid ${BLUE}` },

  viewHead: { display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 14, marginBottom: 18 },
  h2: { fontFamily: FONT_DISPLAY, fontSize: 25, margin: 0, fontWeight: 700, letterSpacing: -.4, color: NAVY },
  h3: { fontFamily: FONT_DISPLAY, fontSize: 20, margin: "0 0 18px", fontWeight: 600, color: NAVY },
  muted: { color: MUTED, fontSize: 13.5, margin: "4px 0 0" },
  beta: { fontSize: 11, background: "#1F6FB218", color: BLUE, padding: "2px 8px", borderRadius: 20, letterSpacing: 1, marginLeft: 8, fontWeight: 600 },

  primaryBtn: { background: NAVY, color: "#fff", border: "none", padding: "10px 18px", borderRadius: 9, fontSize: 14, fontWeight: 600, cursor: "pointer" },
  ghostBtn: { background: "none", color: MUTED, border: `1px solid ${LINE}`, padding: "10px 18px", borderRadius: 9, fontSize: 14, cursor: "pointer" },
  linkBtn: { background: "none", border: "none", color: BLUE, cursor: "pointer", fontSize: 13, padding: "2px 6px" },
  tinyLink: { background: "none", border: "none", color: BLUE, cursor: "pointer", fontSize: 12, padding: "4px 0 0", textAlign: "left" },
  importBanner: { background: "#1F6FB214", border: "1px solid #1F6FB255", color: BLUE, borderRadius: 10, padding: "10px 14px", fontSize: 13, fontWeight: 500, marginBottom: 14 },

  filterBar: { display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 16, padding: "14px 16px", background: "#fff", borderRadius: 12, border: `1px solid ${LINE}`, alignItems: "flex-end" },
  selectWrap: { display: "flex", flexDirection: "column", gap: 4, minWidth: 150 },
  selectLabel: { fontSize: 11, textTransform: "uppercase", letterSpacing: .8, color: MUTED, fontWeight: 600 },
  input: { padding: "10px 12px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14, background: "#fff", color: INK, width: "100%" },

  tableWrap: { overflowX: "auto", background: "#fff", border: `1px solid ${LINE}`, borderRadius: 12 },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13.5 },
  th: { padding: "12px 14px", borderBottom: `2px solid ${LINE}`, color: NAVY, fontWeight: 600, fontSize: 11.5, textTransform: "uppercase", letterSpacing: .6, whiteSpace: "nowrap", userSelect: "none", background: "#FAFCFE" },
  td: { padding: "12px 14px", color: "#33414F", borderBottom: "1px solid #EEF2F7" },
  tdStrong: { padding: "12px 14px", fontWeight: 600, color: NAVY, borderBottom: "1px solid #EEF2F7" },
  pill: { padding: "3px 9px", borderRadius: 20, fontSize: 11.5, fontWeight: 600, border: "1px solid", whiteSpace: "nowrap", display: "inline-block" },
  aging: { fontSize: 10.5, fontWeight: 700, color: "#B98A2E", background: "#B98A2E16", border: "1px solid #B98A2E55", borderRadius: 5, padding: "2px 5px", lineHeight: 1, whiteSpace: "nowrap" },

  mCard: { textAlign: "left", width: "100%", background: "#fff", border: `1px solid ${LINE}`, borderRadius: 12, padding: "14px 15px", cursor: "pointer", display: "block" },
  mCardTop: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, marginBottom: 4 },
  mCardTitle: { fontFamily: FONT_DISPLAY, fontSize: 15.5, fontWeight: 600, color: NAVY, lineHeight: 1.25 },
  mCardMeta: { fontSize: 12.5, color: MUTED, marginBottom: 12 },
  mCardBottom: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 },
  mCardValue: { fontFamily: FONT_DISPLAY, fontSize: 15, fontWeight: 700, color: NAVY },
  mCardWinner: { fontSize: 12.5, color: "#33414F", marginTop: 10, paddingTop: 10, borderTop: "1px solid #EEF2F7" },

  modalBg: { position: "fixed", inset: 0, background: "rgba(12,27,44,.55)", display: "grid", placeItems: "center", padding: 20, zIndex: 50 },
  modal: { width: 660, maxWidth: "100%", maxHeight: "90vh", overflowY: "auto", background: "#fff", borderRadius: 16, padding: 28, boxShadow: "0 30px 80px rgba(12,27,44,.45)" },
  formGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 },
  field: { display: "flex", flexDirection: "column", gap: 5 },
  fieldLabel: { fontSize: 12, color: MUTED, fontWeight: 500 },
  formWarn: { color: RED, fontSize: 12.5, marginTop: 14 },
  modalActions: { display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 22 },

  statRow: { display: "grid", gridTemplateColumns: "repeat(6,1fr)", gap: 14, marginBottom: 20 },
  stat: { background: "#fff", border: `1px solid ${LINE}`, borderRadius: 12, padding: "16px 18px", borderTop: `3px solid ${NAVY}` },
  statValue: { fontFamily: FONT_DISPLAY, fontSize: 24, fontWeight: 700, lineHeight: 1 },
  statLabel: { color: MUTED, fontSize: 12, marginTop: 6 },
  chartGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 },
  card: { background: "#fff", border: `1px solid ${LINE}`, borderRadius: 12, padding: 18 },
  cardTitle: { fontFamily: FONT_DISPLAY, fontSize: 15, margin: "0 0 14px", fontWeight: 600, color: NAVY },
  cardHint: { fontSize: 11.5, color: BLUE, fontWeight: 500 },
  empty: { height: 200, display: "grid", placeItems: "center", color: "#9AA1AC", fontSize: 13.5 },
  footnote: { color: MUTED, fontSize: 12.5, marginTop: 22, lineHeight: 1.6, maxWidth: 820 },
  compList: { display: "flex", flexDirection: "column", gap: 6, marginTop: 12, paddingTop: 12, borderTop: `1px dashed ${LINE}` },
  compBtn: { textAlign: "left", background: "#F1F5FA", border: `1px solid ${LINE}`, borderRadius: 8, padding: "8px 12px", fontSize: 13, color: NAVY, cursor: "pointer", fontWeight: 600 },

  discoverCard: { background: "#fff", border: `1px solid ${LINE}`, borderRadius: 14, padding: 28 },
  sourceGrid: { display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 10, marginBottom: 18 },
  sourceChip: { padding: "12px 14px", borderRadius: 9, background: "#F1F5FA", border: `1px solid ${LINE}`, fontSize: 13, color: NAVY, fontWeight: 500 },
  discoverNote: { color: MUTED, fontSize: 12.5, lineHeight: 1.6, margin: 0, paddingTop: 12, borderTop: `1px dashed ${LINE}` },
  discoverNote2: { color: MUTED, fontSize: 12.5, lineHeight: 1.6, margin: "0 0 14px" },
  srcChip: { fontSize: 11, fontWeight: 700, color: NAVY, background: "#EEF2F7", borderRadius: 5, padding: "2px 7px" },
  primaryBtnSm: { background: NAVY, color: "#fff", border: "none", padding: "6px 12px", borderRadius: 7, fontSize: 12.5, fontWeight: 600, cursor: "pointer", marginRight: 6 },

  drawerBg: { position: "fixed", inset: 0, background: "rgba(12,27,44,.45)", display: "flex", justifyContent: "flex-end", zIndex: 60 },
  drawer: { width: 460, maxWidth: "100%", height: "100%", overflowY: "auto", background: PAPER, padding: 24, boxShadow: "-20px 0 60px rgba(12,27,44,.3)" },
  drawerHead: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 },
  drawerClose: { background: "#fff", border: `1px solid ${LINE}`, borderRadius: 8, width: 32, height: 32, cursor: "pointer", color: MUTED, fontSize: 14, flexShrink: 0 },
  drawerStatusRow: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", margin: "14px 0 18px" },
  drawerFacts: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 4 },
  factLabel: { fontSize: 11, textTransform: "uppercase", letterSpacing: .6, color: MUTED, fontWeight: 600, marginBottom: 3 },
  factValue: { fontSize: 14, color: NAVY, fontWeight: 500 },
  lossTag: { fontSize: 11.5, fontWeight: 700, color: RED, background: "#B4503C14", border: "1px solid #B4503C55", borderRadius: 20, padding: "3px 10px" },
  panel: { background: "#fff", border: `1px solid ${LINE}`, borderRadius: 12, padding: "14px 16px", marginTop: 14 },
  panelHead: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  panelTitle: { fontFamily: FONT_DISPLAY, fontSize: 14, fontWeight: 600, color: NAVY },
  panelNote: { fontSize: 12.5, color: MUTED, lineHeight: 1.55, margin: "6px 0 0" },
  ccStrip: { display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2 },
  ccTile: { width: 64, height: 64, borderRadius: 8, flexShrink: 0, border: `1px solid ${LINE}` },
  ccMore: { display: "grid", placeItems: "center", background: "#F1F5FA", color: NAVY, fontWeight: 700, fontSize: 14 },
  drawerActions: { display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 22 },
};

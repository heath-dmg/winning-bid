import React, { useEffect, useMemo, useState } from "react";
import { fmtMoney, fmtSqft, priceGapPct } from "../lib/format.js";
import { NAVY, BLUE, RED, MUTED } from "../lib/constants.js";
import { competitorWinsAll } from "../data/discover.js";

/**
 * CompetitorDrillDown
 * Shows EVERY bid a given competitor took from us, so you can see exactly where
 * and how they are winning in a jurisdiction.
 *
 * On open it fetches the unified `competitor_wins_all` view (internal losses
 * UNION public award records from enrichment.sql), so public-record wins show
 * up on jobs you never bid. If the enrichment view isn't installed yet, it
 * quietly falls back to the internal `wins` passed in by Analytics.
 */
export default function CompetitorDrillDown({ name, orgId, wins: internalWins, onClose }) {
  const [fetched, setFetched] = useState(null);   // null → not (yet) enriched
  const [enriched, setEnriched] = useState(false);

  useEffect(() => {
    let alive = true;
    setFetched(null); setEnriched(false);
    competitorWinsAll(orgId, name)
      .then((rows) => { if (alive) { setFetched(rows); setEnriched(true); } })
      .catch(() => { /* enrichment.sql not run yet — internal data still shows */ });
    return () => { alive = false; };
  }, [orgId, name]);

  const wins = fetched ?? internalWins;
  const publicCount = useMemo(() => wins.filter((w) => w.source === "public-record").length, [wins]);

  const stats = useMemo(() => {
    const byJur = {};
    let knownPrice = 0, priceSum = 0, sqftSum = 0, sqftN = 0;
    const materials = {};
    wins.forEach((w) => {
      const key = `${w.municipality || "—"}, ${w.state || "—"}`;
      byJur[key] = (byJur[key] || 0) + 1;
      if (+w.winning_bid > 0) { knownPrice++; priceSum += +w.winning_bid; }
      if (+w.sqft > 0) { sqftSum += +w.sqft; sqftN++; }
      if (w.material) materials[w.material] = (materials[w.material] || 0) + 1;
    });
    const jurisdictions = Object.entries(byJur).map(([k, v]) => ({ k, v })).sort((a, b) => b.v - a.v);
    const topMaterial = Object.entries(materials).sort((a, b) => b[1] - a[1])[0];
    // average gap of our bid vs their winning bid, where both known
    const gaps = wins.map(priceGapPct).filter((g) => g !== null);
    const avgGap = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null;
    return {
      total: wins.length,
      jurisdictions,
      avgWinningBid: knownPrice ? Math.round(priceSum / knownPrice) : null,
      avgSqft: sqftN ? Math.round(sqftSum / sqftN) : 0,
      topMaterial: topMaterial ? topMaterial[0] : "—",
      avgGap,
    };
  }, [wins]);

  return (
    <div style={S.bg} onClick={onClose}>
      <aside style={S.panel} onClick={(e) => e.stopPropagation()}>
        <div style={S.head}>
          <div>
            <div style={S.kicker}>Competitor profile</div>
            <h3 style={S.title}>{name}</h3>
            <p style={S.sub}>
              {stats.total} win{stats.total === 1 ? "" : "s"} on record
              {publicCount > 0 && <> ({publicCount} from public records)</>}
              {stats.avgSqft > 0 && <> · avg {fmtSqft(stats.avgSqft)}</>} · mostly {stats.topMaterial}
            </p>
          </div>
          <button style={S.close} onClick={onClose}>✕</button>
        </div>

        <div style={S.statRow}>
          <Stat label="Wins vs us" value={stats.total} accent={RED} />
          <Stat label="Avg winning bid" value={stats.avgWinningBid ? fmtMoney(stats.avgWinningBid) : "—"} />
          <Stat label="Avg vs our price" value={stats.avgGap === null ? "—" : (stats.avgGap > 0 ? "+" : "") + stats.avgGap.toFixed(1) + "%"}
            accent={stats.avgGap === null ? NAVY : stats.avgGap > 0 ? RED : BLUE} />
        </div>

        <h4 style={S.sectionTitle}>Where they win</h4>
        <div style={S.jurWrap}>
          {stats.jurisdictions.map((j) => (
            <div key={j.k} style={S.jurChip}><b>{j.k}</b><span style={{ color: MUTED }}> · {j.v} win{j.v === 1 ? "" : "s"}</span></div>
          ))}
        </div>

        <h4 style={S.sectionTitle}>Every win on record</h4>
        <div style={S.tableWrap}>
          <table style={S.table}>
            <thead><tr>
              <th style={S.th}>Project</th>
              <th style={S.th}>Jurisdiction</th>
              <th style={S.th}>Material</th>
              <th style={{ ...S.th, textAlign: "right" }}>Their bid</th>
              <th style={{ ...S.th, textAlign: "right" }}>Our bid</th>
              <th style={S.th}>Why we lost</th>
              <th style={S.th}>Source</th>
            </tr></thead>
            <tbody>
              {wins.map((w, i) => {
                const gap = priceGapPct(w);
                return (
                  <tr key={i}>
                    <td style={S.tdStrong}>{w.project}</td>
                    <td style={S.td}>{w.municipality}, {w.state}</td>
                    <td style={S.td}>{w.material}</td>
                    <td style={{ ...S.td, textAlign: "right" }}>{fmtMoney(w.winning_bid)}</td>
                    <td style={{ ...S.td, textAlign: "right" }}>
                      {w.source === "public-record" ? "not bid" : fmtMoney(w.our_bid ?? w.value)}
                      {gap !== null && <span style={{ color: gap > 0 ? RED : BLUE, fontSize: 11 }}> ({gap > 0 ? "+" : ""}{gap.toFixed(0)}%)</span>}
                    </td>
                    <td style={S.td}>{w.loss_reason || "—"}</td>
                    <td style={S.td}>
                      <span style={S.srcTag}>{w.source === "public-record" ? "Public record" : "Internal"}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <p style={S.note}>
          Rows marked <b>Internal</b> are your own bid history. Rows marked <b>Public record</b> are
          award notices captured from state and federal portals — this competitor's pricing and
          agency relationships even on jobs you never bid.
          {!enriched && <> (Public-record enrichment isn't installed yet — run <code>enrichment.sql</code> and
          connect a sourcing job to activate it; showing internal history only.)</>}
        </p>
      </aside>
    </div>
  );
}

function Stat({ label, value, accent }) {
  return (
    <div style={S.stat}>
      <div style={{ ...S.statValue, color: accent || NAVY }}>{value}</div>
      <div style={S.statLabel}>{label}</div>
    </div>
  );
}

const LINE = "#E2E7EE";
const S = {
  bg: { position: "fixed", inset: 0, background: "rgba(12,27,44,.45)", display: "flex", justifyContent: "flex-end", zIndex: 70 },
  panel: { width: 640, maxWidth: "100%", height: "100%", overflowY: "auto", background: "#F6F8FB", padding: 24, boxShadow: "-20px 0 60px rgba(12,27,44,.3)" },
  head: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 },
  kicker: { fontSize: 11, textTransform: "uppercase", letterSpacing: .8, color: MUTED, fontWeight: 600 },
  title: { fontFamily: "'Sora',sans-serif", fontSize: 22, margin: "4px 0", fontWeight: 700, color: NAVY },
  sub: { color: MUTED, fontSize: 13, margin: 0 },
  close: { background: "#fff", border: `1px solid ${LINE}`, borderRadius: 8, width: 32, height: 32, cursor: "pointer", color: MUTED, fontSize: 14, flexShrink: 0 },
  statRow: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", gap: 12, margin: "18px 0" },
  stat: { background: "#fff", border: `1px solid ${LINE}`, borderRadius: 12, padding: "14px 16px", borderTop: `3px solid ${NAVY}` },
  statValue: { fontFamily: "'Sora',sans-serif", fontSize: 22, fontWeight: 700, lineHeight: 1 },
  statLabel: { color: MUTED, fontSize: 12, marginTop: 6 },
  sectionTitle: { fontFamily: "'Sora',sans-serif", fontSize: 14, color: NAVY, margin: "18px 0 10px", fontWeight: 600 },
  jurWrap: { display: "flex", flexWrap: "wrap", gap: 8 },
  jurChip: { background: "#fff", border: `1px solid ${LINE}`, borderRadius: 8, padding: "8px 12px", fontSize: 13, color: NAVY },
  tableWrap: { overflowX: "auto", background: "#fff", border: `1px solid ${LINE}`, borderRadius: 12 },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 12.5 },
  th: { padding: "10px 12px", borderBottom: `2px solid ${LINE}`, color: NAVY, fontWeight: 600, fontSize: 11, textTransform: "uppercase", letterSpacing: .5, textAlign: "left", background: "#FAFCFE", whiteSpace: "nowrap" },
  td: { padding: "10px 12px", color: "#33414F", borderBottom: "1px solid #EEF2F7" },
  tdStrong: { padding: "10px 12px", color: NAVY, fontWeight: 600, borderBottom: "1px solid #EEF2F7" },
  srcTag: { fontSize: 10.5, fontWeight: 700, color: MUTED, background: "#EEF2F7", borderRadius: 5, padding: "2px 6px" },
  note: { fontSize: 12, color: MUTED, lineHeight: 1.6, marginTop: 18, paddingTop: 14, borderTop: `1px dashed ${LINE}` },
};

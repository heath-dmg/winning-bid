// ----------------------------------------------------------------------------
//  Printable job sheets — "Save as PDF" from the job drawer and the Discover
//  detail drawer. Opens a clean, branded sheet in a new window and triggers
//  the print dialog (where every OS, including iOS, offers Save/Share as PDF).
//  Pure functions build the HTML so they're testable without a browser.
// ----------------------------------------------------------------------------
import { fmtMoney, fmtSqft, priceGapPct } from "./format.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const telHref = (p) => "tel:" + String(p || "").replace(/[^+0-9]/g, "");

const factRow = (label, value) => value == null || value === "" ? "" :
  `<div class="fact"><div class="fl">${esc(label)}</div><div class="fv">${value}</div></div>`;
const section = (title, inner) => inner ? `<div class="sec"><h2>${esc(title)}</h2>${inner}</div>` : "";

/* ------------------------------ job sheet ------------------------------ */
export function jobSheet(j, orgName) {
  const gap = priceGapPct(j);
  const referral = j.referral_type === "Vendor" ? `Vendor — ${esc(j.vendor || "—")}` : `Customer — ${esc(j.customer_ref || "—")}`;
  const facts =
    factRow("Location", esc(`${j.municipality}, ${j.state}`)) +
    factRow("Roof size", esc(fmtSqft(j.sqft))) +
    factRow("Material / system", esc(j.material || "—")) +
    factRow("Project type", esc(j.project_type || "—")) +
    factRow("GC / Owner bid to", esc(j.gc || "—")) +
    factRow("Estimator", esc(j.estimator || "—")) +
    factRow("Referral source", referral) +
    factRow("Our bid", esc(fmtMoney(j.value))) +
    factRow("Date submitted", esc(j.bid_date)) +
    factRow("Bid due date", esc(j.due_date || "—")) +
    factRow("Status", esc(j.status));

  const loss = j.status === "Awarded - Competitor" ?
    factRow("Winning competitor", esc(j.competitor || "—")) +
    factRow("Winning bid", esc(fmtMoney(j.winning_bid))) +
    factRow("Why we lost", esc(j.loss_reason || "—")) +
    (gap !== null ? factRow("Price gap vs winner", `${gap > 0 ? "+" : ""}${gap.toFixed(1)}%`) : "") : "";

  const verify =
    factRow("Public-record verification", esc(
      j.verify_status === "confirmed" ? "CONFIRMED by public award notice" :
      j.verify_status === "conflict" ? "CONFLICT — public record disagrees with the recorded outcome" : "Unverified")) +
    (j.verify_url ? factRow("Verifying notice", `<a href="${esc(j.verify_url)}">${esc(j.verify_url)}</a>`) : "");

  const integ =
    factRow("QuickBooks", esc(j.qb || "none")) +
    factRow("Dataforma", esc(j.df || "none") + (j.df_id ? ` — record ${esc(j.df_id)}` : "") + (j.df_pushed_at ? ` (pushed ${esc(String(j.df_pushed_at).slice(0, 10))})` : "")) +
    factRow("CompanyCam", j.cc === "linked" ? `Linked — ${esc(j.cc_photos || 0)} site photos` : "Not linked");

  return {
    title: `${j.project} — job sheet`,
    bodyHtml: `
      <h1>${esc(j.project)}</h1>
      <p class="sub">${esc(orgName || "")} · WinningBid job sheet · generated ${new Date().toLocaleDateString()}</p>
      ${section("Bid details", `<div class="grid">${facts}</div>`)}
      ${section("Loss analysis", loss && `<div class="grid">${loss}</div>`)}
      ${section("Verification", `<div class="grid">${verify}</div>`)}
      ${section("Integrations", `<div class="grid">${integ}</div>`)}
    `,
  };
}

/* --------------------------- discovered sheet --------------------------- */
const labelize = (k) => String(k).replace(/[_\-]/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/\s+/g, " ").trim().replace(/^./, (c) => c.toUpperCase());

export function discoveredSheet(row, orgName) {
  const raw = row.raw || {};
  const poc = Array.isArray(raw.pointOfContact) ? raw.pointOfContact[0] : raw.pointOfContact || raw.contact || null;
  const pop = raw.placeOfPerformance || null;
  const popText = pop ? [pop.city?.name || pop.city, pop.state?.code || pop.state?.name || pop.state, pop.zip].filter(Boolean).join(", ") : null;

  const facts =
    factRow("Source", esc(row.source)) +
    factRow("Agency", esc(row.agency || "—")) +
    factRow("Notice type", esc(raw.type || raw.baseType || raw.category || "—")) +
    factRow("Solicitation #", esc(raw.solicitationNumber || row.source_id || "—")) +
    factRow("Set-aside", esc(raw.typeOfSetAsideDescription || raw.setAside || "")) +
    factRow("Posted", esc(raw.postedDate || "")) +
    factRow("Response due", esc(row.due_date || raw.responseDeadLine || "")) +
    factRow("Classification", esc(raw.classificationCode || "")) +
    factRow("NAICS", esc(row.naics || "")) +
    factRow("Est. roof size", row.est_sqft ? esc(fmtSqft(row.est_sqft)) : "") +
    factRow("Est. magnitude", esc(raw.magnitude || "")) +
    factRow("Place of performance", esc(popText || [row.municipality, row.state].filter(Boolean).join(", "))) +
    factRow("Pre-bid meeting", esc(raw.preBidMeeting || raw.walkthrough || "")) +
    factRow("Bond required", esc(raw.bondRequired || raw.bond || ""));

  const descr = raw.descriptionText || (typeof raw.description === "string" && !raw.description.startsWith("http") ? raw.description : null);
  const pocHtml = poc && (poc.fullName || poc.name) ? `
    <div class="grid">
      ${factRow("Name", esc(poc.fullName || poc.name) + (poc.title ? ` — ${esc(poc.title)}` : ""))}
      ${poc.email ? factRow("Email", `<a href="mailto:${esc(poc.email)}">${esc(poc.email)}</a>`) : ""}
      ${poc.phone ? factRow("Phone", `<a href="${esc(telHref(poc.phone))}">${esc(poc.phone)}</a>`) : ""}
    </div>` : "";

  return {
    title: `${row.title} — bid notice`,
    bodyHtml: `
      <h1>${esc(row.title)}</h1>
      <p class="sub">${esc(orgName || "")} · discovered bid — everything the source published · generated ${new Date().toLocaleDateString()}</p>
      ${section("Notice details", `<div class="grid">${facts}</div>`)}
      ${section("Description (from the source)", descr ? `<p class="descr">${esc(descr)}</p>` : "")}
      ${section("Point of contact", pocHtml)}
      ${row.url ? `<p class="src">Original notice: <a href="${esc(row.url)}">${esc(row.url)}</a></p>` : ""}
    `,
  };
}

/* ------------------------------ the window ------------------------------ */
const SHEET_CSS = `
  :root{--navy:#16314F;--muted:#7A8290;--line:#E2E7EE;}
  *{box-sizing:border-box;} body{font:14px/1.5 -apple-system,"Segoe UI",system-ui,sans-serif;color:#1C2733;margin:0;padding:32px;max-width:760px;margin:0 auto;}
  h1{font-size:22px;color:var(--navy);margin:0 0 2px;} .sub{color:var(--muted);font-size:12px;margin:0 0 18px;border-bottom:2px solid var(--navy);padding-bottom:10px;}
  h2{font-size:13px;color:var(--navy);text-transform:uppercase;letter-spacing:.8px;margin:18px 0 8px;}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 18px;} .fact{padding:6px 0;border-bottom:1px solid #EEF2F7;}
  .fl{font-size:10px;text-transform:uppercase;letter-spacing:.6px;color:var(--muted);font-weight:600;} .fv{font-size:13.5px;color:var(--navy);font-weight:500;}
  .descr{font-size:13px;line-height:1.6;white-space:pre-wrap;background:#F6F8FB;border:1px solid var(--line);border-radius:8px;padding:12px;}
  .src{font-size:12px;color:var(--muted);margin-top:16px;} a{color:#1F6FB2;}
  .foot{margin-top:26px;padding-top:10px;border-top:1px solid var(--line);font-size:11px;color:var(--muted);}
  .printBtn{position:fixed;top:14px;right:14px;background:#16314F;color:#fff;border:none;border-radius:8px;padding:10px 16px;font-size:14px;cursor:pointer;}
  @media print{ .printBtn{display:none;} body{padding:0;} }
  @page{ margin:14mm; }
`;

// Opens the sheet and triggers the print dialog (Save as PDF everywhere,
// including iOS Safari's share/print sheet). A visible button covers browsers
// that block the automatic dialog.
export function openPrintSheet({ title, bodyHtml }) {
  const w = window.open("", "_blank");
  if (!w) { window.alert("Your browser blocked the sheet — allow pop-ups for this site, then try again."); return; }
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${esc(title)}</title><style>${SHEET_CSS}</style></head><body>
    <button class="printBtn" onclick="window.print()">Print / Save as PDF</button>
    ${bodyHtml}
    <p class="foot">Generated from WinningBid for internal use.</p>
    <scr` + `ipt>window.onload = function(){ setTimeout(function(){ try{ window.print(); }catch(e){} }, 300); };</scr` + `ipt>
    </body></html>`);
  w.document.close();
}

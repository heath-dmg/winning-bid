import { STATES, MATERIALS, STATUSES, PROJECT_TYPES } from "./constants.js";

// Column order for export and the headers we accept on import.
export const CSV_COLUMNS = [
  "project", "state", "municipality", "gc", "estimator", "project_type", "sqft", "material",
  "referral_type", "vendor", "customer_ref", "status", "competitor", "loss_reason",
  "value", "winning_bid", "bid_date", "due_date",
];

function csvEscape(v) {
  v = v == null ? "" : String(v);
  return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}

export function jobsToCSV(jobs) {
  const lines = [CSV_COLUMNS.join(",")];
  jobs.forEach((j) => lines.push(CSV_COLUMNS.map((c) => csvEscape(j[c])).join(",")));
  return lines.join("\n");
}

export function parseCSV(text) {
  const rows = []; let row = [], cur = "", inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
      else cur += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); cur = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else cur += c;
  }
  if (cur !== "" || row.length) { row.push(cur); if (row.some((x) => x !== "")) rows.push(row); }
  return rows;
}

// Returns {rows, skipped}. rows are job objects ready for Supabase insert.
export function csvToJobs(text) {
  const rows = parseCSV(text);
  if (rows.length < 2) return { rows: [], skipped: 0 };
  const headers = rows[0].map((h) => h.trim());
  const idx = {};
  CSV_COLUMNS.forEach((c) => { idx[c] = headers.findIndex((h) => h.toLowerCase() === c.toLowerCase()); });
  const out = []; let skipped = 0;
  for (let r = 1; r < rows.length; r++) {
    const get = (c) => (idx[c] >= 0 ? (rows[r][idx[c]] || "").trim() : "");
    const job = {
      project: get("project"),
      state: STATES.includes(get("state")) ? get("state") : STATES[0],
      municipality: get("municipality"),
      gc: get("gc"),
      estimator: get("estimator"),
      project_type: PROJECT_TYPES.includes(get("project_type")) ? get("project_type") : PROJECT_TYPES[0],
      sqft: +get("sqft") || 0,
      material: MATERIALS.includes(get("material")) ? get("material") : MATERIALS[0],
      referral_type: get("referral_type") === "Customer" ? "Customer" : "Vendor",
      vendor: get("vendor"),
      customer_ref: get("customer_ref"),
      status: STATUSES.includes(get("status")) ? get("status") : "Bidding",
      competitor: get("competitor"),
      loss_reason: get("loss_reason"),
      value: +get("value") || 0,
      winning_bid: +get("winning_bid") || 0,
      bid_date: get("bid_date") || new Date().toISOString().slice(0, 10),
      due_date: get("due_date") || null,
    };
    if (!job.project || job.sqft < 10000) { skipped++; continue; }
    out.push(job);
  }
  return { rows: out, skipped };
}

export function downloadCSV(jobs) {
  const blob = new Blob([jobsToCSV(jobs)], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "winningbid-export.csv";
  document.body.appendChild(a); a.click();
  document.body.removeChild(a); URL.revokeObjectURL(url);
}

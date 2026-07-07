// ============================================================================
//  scrape-tn-edison.mjs — first state-portal scraper (scaffold)
//
//  Tennessee's Edison Supplier Portal requires a registered vendor login to see
//  full bid opportunities. This script signs in with YOUR stored credentials
//  through a Bright Data Scraping Browser session (handles the login, JS, and
//  bot defenses), reads the "Bidding Opportunities" list, keeps roofing-relevant
//  rows, and upserts them into Supabase `discovered_bids`.
//
//  This is a scaffold: the CSS selectors marked TODO must be confirmed against
//  the live portal once (they change rarely). Everything else is wired.
//
//  Prereqs:
//    npm i puppeteer-core @supabase/supabase-js
//  Env (never hardcode — use a .env or your host's secret manager):
//    BRIGHTDATA_BROWSER_WSE   wss endpoint of your Bright Data Scraping Browser
//    TN_EDISON_USER           your Edison vendor login
//    TN_EDISON_PASS           your Edison password
//    SB_URL, SB_SERVICE_ROLE  Supabase project + service-role key
//
//  Run:  node scripts/scrape-tn-edison.mjs
//
//  NOTE on access: you are using an account you are entitled to. Respect the
//  portal's Terms of Use (automated-access clauses), keep request rates polite,
//  and only collect opportunity/award data — nothing else.
// ============================================================================
import puppeteer from "puppeteer-core";
import { createClient } from "@supabase/supabase-js";

const {
  BRIGHTDATA_BROWSER_WSE, TN_EDISON_USER, TN_EDISON_PASS, SB_URL, SB_SERVICE_ROLE,
} = process.env;

const ROOFING_HINTS = ["roof", "roofing", "re-roof", "membrane", "tpo", "epdm", "built-up", "shingle"];
const MIN_SQFT = 10000;

function looksRoofing(text) {
  const t = (text || "").toLowerCase();
  return ROOFING_HINTS.some((h) => t.includes(h));
}

async function main() {
  for (const [k, v] of Object.entries({ BRIGHTDATA_BROWSER_WSE, TN_EDISON_USER, TN_EDISON_PASS, SB_URL, SB_SERVICE_ROLE })) {
    if (!v) throw new Error(`Missing env: ${k}`);
  }
  const supabase = createClient(SB_URL, SB_SERVICE_ROLE);

  // Connect to Bright Data's Scraping Browser (cloud Chrome that solves
  // CAPTCHAs / rotates IPs). Alternatively, swap to the Bright Data MCP
  // `scraper-builder` skill to generate this flow without writing puppeteer.
  const browser = await puppeteer.connect({ browserWSEndpoint: BRIGHTDATA_BROWSER_WSE });
  const page = await browser.newPage();

  try {
    // 1) Log in
    await page.goto("https://supplier.edison.tn.gov", { waitUntil: "networkidle2", timeout: 60000 });
    // TODO confirm selectors against live portal:
    await page.type("#userid", TN_EDISON_USER);          // TODO
    await page.type("#pwd", TN_EDISON_PASS);             // TODO
    await Promise.all([
      page.click("#login"),                              // TODO
      page.waitForNavigation({ waitUntil: "networkidle2" }),
    ]);

    // 2) Open Bidding Opportunities and read the table
    // TODO confirm the path/link text:
    await page.goto("https://supplier.edison.tn.gov/.../bidding-opportunities", { waitUntil: "networkidle2" });

    const rows = await page.evaluate(() => {
      // TODO map to the portal's real table rows
      const out = [];
      document.querySelectorAll("table.bid-list tr").forEach((tr) => {
        const cells = [...tr.querySelectorAll("td")].map((td) => td.innerText.trim());
        if (cells.length >= 4) {
          out.push({
            source_id: cells[0],
            title: cells[1],
            agency: cells[2],
            due_date: cells[3],
            url: tr.querySelector("a")?.href || null,
          });
        }
      });
      return out;
    });

    // 3) Filter to roofing + map to discovered_bids
    const mapped = rows
      .filter((r) => looksRoofing(`${r.title} ${r.agency}`))
      .map((r) => ({
        source: "TN-Edison",
        source_id: r.source_id,
        title: r.title,
        agency: r.agency,
        state: "TN",
        municipality: null,
        naics: "238160",
        est_sqft: null,
        due_date: parseDate(r.due_date),
        url: r.url,
        raw: r,
        status: "new",
      }));

    if (mapped.length) {
      const { error } = await supabase
        .from("discovered_bids")
        .upsert(mapped, { onConflict: "source,source_id", ignoreDuplicates: true });
      if (error) throw error;
    }
    console.log(`TN-Edison: scanned ${rows.length}, roofing ${mapped.length}, upserted.`);
  } finally {
    await browser.close();
  }
}

function parseDate(s) {
  if (!s) return null;
  const d = new Date(s);
  return isNaN(+d) ? null : d.toISOString().slice(0, 10);
}

main().catch((e) => { console.error(e); process.exit(1); });

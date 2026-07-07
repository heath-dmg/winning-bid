# QuickBooks integration — Desktop (this client) and Online (future clients)

WinningBid supports both editions. **Mid-Western Commercial Roofers uses
QuickBooks Desktop**, which integrates very differently from QuickBooks Online,
so both paths are documented here. Each org configures whichever card applies
on the **Integrations tab** — the other card simply stays empty.

---

## 1. QuickBooks DESKTOP — setup directions for MCR

QuickBooks Desktop has no cloud API. Intuit's supported integration path is the
**QuickBooks Web Connector (QBWC)** — a small Windows program that runs on the
same machine as QuickBooks, wakes up on a schedule, and exchanges work with a
web service you point it at. Data flows *pull-style*: the office machine calls
out, so no inbound firewall holes are needed.

**How it fits together**

```
QuickBooks Desktop (office PC)
   ↑ QBXML
QuickBooks Web Connector (same PC, runs on a schedule)
   ↓ HTTPS (SOAP), outbound only
WinningBid sync endpoint  (Supabase Edge Function `qbwc-sync` — phase 2)
   ↕
public.jobs  (qb status, invoice/job-cost fields)
```

**Step-by-step for the client's office machine**

1. **Confirm versions.** QuickBooks Desktop Pro/Premier/Enterprise 2021+ on
   Windows, with the company file the estimators actually bill from. The Web
   Connector ships with QuickBooks (Start menu → "Web Connector") — if missing,
   download it free from Intuit.
2. **Create the sync password.** On WinningBid's Integrations tab →
   **QuickBooks Desktop** card, paste a strong shared password into the API-key
   field. This is the password the Web Connector will authenticate with — it
   never leaves Supabase except to verify the connector.
3. **Install the `.qwc` file.** We generate a small `winningbid.qwc` config
   file (it names the sync endpoint URL, the app name, and the run schedule).
   Double-click it on the office PC → Web Connector opens → QuickBooks asks
   "allow this application to read and modify the company file?" → choose
   **"Yes, always; allow access even if QuickBooks is not running"** and select
   the admin user.
4. **Enter the password** from step 2 in the Web Connector's password column,
   tick the app's checkbox, and set **Auto-Run** (every 60 min is typical).
5. **First run.** Click *Update Selected*. The connector calls the WinningBid
   endpoint, which hands it QBXML work: matching customers/jobs by name,
   pulling invoice + job-cost totals for won jobs, and stamping each matched
   bid's `qb` badge to *synced*.
6. **Day-to-day:** nothing. The connector runs on its schedule as long as the
   PC is on. If it errors, the badge flips to *error* and the job drawer says
   the host machine needs attention.

**What syncs (phase 2 scope):** WinningBid → QBD: won jobs created as
Customer:Job with contract value as an estimate. QBD → WinningBid: invoice
totals and job-cost actuals per linked job, powering "bid vs. actual" later.

**Status today:** the Integrations card, per-job `qb` status fields, and this
runbook are in place. The `qbwc-sync` SOAP Edge Function is the remaining build
item — it's a well-trodden protocol (authenticate → sendRequestXML →
receiveResponseXML loop) and slots in without touching anything else.

**Ops notes for the client**
- The office PC must be on (and QuickBooks either open or "always allow" set)
  for syncs to run. Overnight-off is fine — it catches up next run.
- Back up the company file before the first-ever sync (QuickBooks → File →
  Back Up); QBWC writes are transactional but this is standard practice.
- One company file per org. If MCR runs separate files per office, tell us —
  we'd key the connector per file.

---

## 2. QuickBooks ONLINE — for future client companies

QBO is a straight cloud API (REST + OAuth2), much simpler:

1. Create an app at developer.intuit.com (Accounting scope), which yields a
   **Client ID + Client Secret** — these go in the **QuickBooks Online** card.
2. An admin clicks *Connect to QuickBooks* (OAuth consent) once; tokens are
   stored server-side (Edge Function handles the redirect + refresh; tokens are
   auto-refreshed every ~55 min, re-consent every 100 days per Intuit policy).
3. The same sync jobs then read/write via `quickbooks.api.intuit.com` — same
   job-badge model, no office PC involved.

Because credentials live per-org in `integrations`, one deployment serves
Desktop clients (MCR) and Online clients side by side — each org just fills in
the card that matches its edition.

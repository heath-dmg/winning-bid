-- ============================================================================
--  WinningBid — seed sample bids + service area (optional)
--  Run AFTER schema.sql AND after creating your organization in the app
--  (sign up → "Create organization"). Rows attach to your OLDEST org; to seed
--  a different org, replace the org_id subquery below with its uuid.
--  Delete the sample bids once you import your real history via CSV.
--
--  Tailored to the first client, Mid-Western Commercial Roofers, Inc.
--  (mid-westerncommercialroofers.com, checked 2026-07 — HQ Mobile AL, with
--  offices in Clinton MS and Little Rock AR; serving the Midwest & South
--  since 1973; installs Duro-Last, Elevate, GAF, and Carlisle systems).
-- ============================================================================

-- Company aliases — the award-capture jobs use these to recognize the org's
-- own name on public award notices ('self' vs 'competitor').
-- Verified public identifiers (SAM.gov, checked 2026-07):
--   UEI G3R7V7DZJFV6 · CAGE 6DAR8 · SAM-registered since 2011,
--   current registration active through 2027-06-12.
update public.orgs
set aliases = 'Mid-Western Commercial Roofers, Inc., Mid-Western Commercial Roofers, Mid Western Commercial Roofers, MWCR'
where id = (select id from public.orgs order by created_at limit 1)
  and (aliases is null or aliases = '');

-- ---------------------------------------------------------------------------
-- REAL public bid records for MCR (found 2026-07). These are genuine,
-- verifiable award records — run AFTER enrichment.sql. MCR competed in the
-- TIPS (The Interlocal Purchasing System) June-2024 sealed-proposal round and
-- was AWARDED two cooperative roofing contracts (bid docs, ad, and responder
-- list are public at the source URL):
--   · 24060401 "Roofing"       — through 2027-08-31
--   · 24060402 "Roofing (JOC)" — through 2026-08-31
-- TIPS lists MCR serving AL, AR, TX, OK, MS, LA, TN, KY, FL, GA.
-- ---------------------------------------------------------------------------
insert into public.competitor_awards
  (org_id, competitor, awardee_type, raw_awardee, state, municipality, agency, project, naics, award_amount, award_date, source, source_url)
select o.id, 'Mid-Western Commercial Roofers, Inc.', 'self', 'Mid Western Commercial Roofers', v.state, null,
       'TIPS — The Interlocal Purchasing System (Region 8 ESC)', v.project, '238160', null, v.award_date::date, 'TIPS-USA', v.url
from (values
  ('Alabama', 'TIPS Cooperative Contract 24060401 — Roofing (competitively awarded, RFP 240604; through 2027-08-31)', '2024-08-31',
   'https://www.tips-usa.com/vendorProfile.cfm?RecordID=F7971E6AE78DE41D6F9C1BD0FCF023FD'),
  ('Alabama', 'TIPS Cooperative Contract 24060402 — Roofing JOC (competitively awarded, RCSP 240604 Part 2; through 2026-08-31)', '2024-08-31',
   'https://www.tips-usa.com/vendorProfile.cfm?RecordID=F7971E6AE78DE41D6F9C1BD0FCF023FD')
) as v(state, project, award_date, url)
cross join (select id from public.orgs order by created_at limit 1) as o
where not exists (
  select 1 from public.competitor_awards ca
  where ca.org_id = o.id and ca.source = 'TIPS-USA' and ca.project = v.project);

-- Service area: the NINE states MCR officially serves, per
-- mid-westerncommercialroofers.com/service-areas. Each org manages its own
-- coverage on the Team tab; this just seeds the first one.
insert into public.service_areas (org_id, kind, state, state_code)
select o.id, 'state', v.state, v.code
from (values
  ('Alabama','AL'), ('Arkansas','AR'), ('Georgia','GA'), ('Kentucky','KY'),
  ('Louisiana','LA'), ('Mississippi','MS'), ('Missouri','MO'),
  ('North Carolina','NC'), ('Tennessee','TN')
) as v(state, code)
cross join (select id from public.orgs order by created_at limit 1) as o
where not exists (   -- idempotent: the unique index treats NULL name as distinct
  select 1 from public.service_areas sa
  where sa.org_id = o.id and sa.kind = 'state' and sa.state = v.state);
insert into public.jobs
  (org_id, project, state, municipality, gc, estimator, project_type, sqft, material, referral_type, vendor, customer_ref, status, competitor, loss_reason, value, winning_bid, bid_date, due_date, cc, cc_photos, qb, df)
select (select id from public.orgs order by created_at limit 1), v.*
from (values
  ('Riverside Logistics Center','Alabama','Mobile','Brasfield & Gorrie','Marcus T.','Re-roof',84000,'TPO','Vendor','Carlisle','','Awarded - Us','','',1240000,0,'2025-01-12','2025-01-05','linked',42,'synced','synced'),
  ('Delta Distribution Hub','Mississippi','Jackson','Yates Construction','Heath D.','New Construction',142000,'EPDM','Vendor','Duro-Last','','Awarded - Competitor','Apex Commercial Roofing','Price',2100000,1985000,'2025-02-03','2025-01-27','none',0,'synced','pending'),
  ('Memphis Cold Storage','Tennessee','Memphis','Flintco','Joelle P.','Re-roof',67000,'PVC','Customer','','Delta Distribution Hub','Bidding','','',980000,0,'2025-03-19','2025-04-10','linked',17,'pending','synced'),
  ('Bluegrass Manufacturing Plant','Kentucky','Louisville','Messer Construction','Marcus T.','Re-roof',210000,'Built-Up (BUR)','Vendor','Duro-Last','','Awarded - Us','','',3400000,0,'2025-01-28','2025-01-20','linked',88,'synced','synced'),
  ('Gateway Warehouse','Missouri','St. Louis','Clayco','Heath D.','New Construction',118000,'TPO','Vendor','Carlisle','','Awarded - Competitor','Summit Roofing Systems','Price',1750000,1660000,'2025-02-22','2025-02-14','none',0,'error','none'),
  ('Little Rock Civic Complex','Arkansas','Little Rock','Nabholz','Joelle P.','Re-roof',54000,'Modified Bitumen','Customer','','Bluegrass Manufacturing Plant','Lost - No Award','','',760000,0,'2025-03-04','2025-02-25','none',0,'none','none'),
  ('Prairie Fulfillment Center','Louisiana','Baton Rouge','Clayco','Marcus T.','New Construction',305000,'TPO','Vendor','Duro-Last','','Bidding','','',4600000,0,'2025-03-25','2025-04-18','linked',9,'pending','pending'),
  ('Huntsville Tech Campus','Alabama','Huntsville','Robins & Morton','Heath D.','Re-roof',92000,'PVC','Vendor','Duro-Last','','Awarded - Us','','',1580000,0,'2025-02-14','2025-02-06','linked',55,'synced','synced'),
  ('Nashville Retail Center','Tennessee','Nashville','EMJ Construction','Joelle P.','Re-roof',48000,'EPDM','Customer','','Memphis Cold Storage','Awarded - Competitor','Apex Commercial Roofing','Relationship',690000,712000,'2025-03-11','2025-03-03','none',0,'synced','error'),
  ('Ozark Logistics Park','Missouri','Springfield','McCarthy Building','Joelle P.','New Construction',130000,'Metal','Vendor','Elevate (Firestone)','','Awarded - Us','','',1990000,0,'2025-03-29','2025-03-20','linked',31,'synced','synced'),
  ('Chattanooga Freight Terminal','Tennessee','Chattanooga','EMJ Construction','Marcus T.','Re-roof',76000,'Built-Up (BUR)','Vendor','Carlisle','','Awarded - Competitor','Summit Roofing Systems','Schedule',1120000,1010000,'2025-04-02','2025-03-26','linked',23,'pending','synced'),
  -- extra competitor wins so the drill-down has depth
  ('Tupelo Industrial Park','Mississippi','Tupelo','Yates Construction','Heath D.','Re-roof',95000,'EPDM','Vendor','Duro-Last','','Awarded - Competitor','Apex Commercial Roofing','Price',1310000,1225000,'2025-02-18'::date,'2025-02-10'::date,'none',0,'none','none'),
  ('Southaven Distribution','Mississippi','Southaven','Flintco','Marcus T.','New Construction',160000,'TPO','Vendor','Carlisle','','Awarded - Competitor','Apex Commercial Roofing','Relationship',2240000,2180000,'2025-03-22'::date,'2025-03-14'::date,'none',0,'none','none')
) as v(project, state, municipality, gc, estimator, project_type, sqft, material, referral_type, vendor, customer_ref, status, competitor, loss_reason, value, winning_bid, bid_date, due_date, cc, cc_photos, qb, df);

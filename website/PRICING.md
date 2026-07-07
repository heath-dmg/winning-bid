# WinningBid pricing rationale (researched 2026-07)

## What the incumbents charge

| Platform | Published/reported price | Model | Notes |
|----------|--------------------------|-------|-------|
| Dodge Construction Network | ~$300 per user per month | per seat | 10-20% annual renewal increases are commonly reported |
| ConstructConnect | ~$1,000 to $2,150+ per month | per account, quote-based | opaque pricing, users report ~$2,150 typical |
| BuildingConnected (Autodesk) | ~$399 per month starting (~$3,600+/yr) | quote-based | bid-management focus, not loss analysis |
| PlanHub | from ~$1,199 per year | flat | subcontractor lead-gen, thinnest feature set |

Sources: constructionbids.ai Dodge-vs-ConstructConnect comparison, SelectHub
2026 comparisons, PricingNow BuildingConnected report, PlanHub site.

None of these do what WinningBid's differentiators do: flat unlimited seats,
win/loss analytics against YOUR bid history, competitor drill-down with public
award records, and public-record win verification.

## The math for a large enterprise (holding group, 4-6 roofing companies)

**What they'd pay elsewhere:**
- Dodge, 4 companies × 3 estimator seats = 12 seats × $300 = **$3,600/mo**
  (and rising 10-20% a year)
- ConstructConnect, 4 accounts × ~$2,150 = **~$8,600/mo**
- WinningBid a-la-carte, 4 × Multi-Branch $895 = **$3,580/mo**

**Recommended Enterprise tier: $1,995/mo (billed annually), up to 5 companies,
then $295/mo per additional company.**

Why this number is the most favorable position:

1. **Under every alternative.** $399 effective per company at 5 companies:
   45% below WinningBid's own a-la-carte path, ~45% below a 12-seat Dodge
   group, and ~77% below multi-account ConstructConnect. The buyer's CFO can
   verify each comparison in one phone call.
2. **Still rich for the seller.** Marginal hosting cost per additional company
   is near zero (shared Supabase project, org-siloed). At $23,940/yr per
   enterprise logo, 10 enterprise groups ≈ $240k ARR on one deployment.
3. **The expansion ramp is priced in.** $295 per added company keeps the
   effective per-company price falling as the group grows (8 companies →
   $354/mo each), which rewards consolidation instead of punishing it. That is
   the exact opposite of Dodge's per-seat + annual-increase model, and worth
   saying out loud in the sales conversation.
4. **Value anchor:** an average 40,000 sq ft commercial re-roof runs roughly
   $400k-$700k in contract value. At typical single-digit net margins, ONE
   incremental win covers several years of the Enterprise license; one
   avoided bad bid (via the price-gap analytics) does the same.

## Guardrails

- Keep Single Operation ($495) and Multi-Branch ($895) as the anchors that
  make $1,995 feel like the obvious group buy.
- Bill annually; offer 2 months free for 2-year prepay rather than discounting
  the headline number.
- Revisit after the first 3 enterprise deals: if nobody negotiates, the
  number is too low.

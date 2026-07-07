export const fmtMoney = (n) => (n ? "$" + Number(n).toLocaleString() : "—");
export const fmtSqft = (n) => (n ? Number(n).toLocaleString() + " sf" : "—");
export const daysSince = (d) => Math.floor((Date.now() - new Date(d + "T00:00:00").getTime()) / 86400000);

export const AGING_DAYS = 30;
export const isAging = (j) => j.status === "Bidding" && daysSince(j.bid_date) > AGING_DAYS;

// price gap vs winner (positive = we bid higher than the winning price)
export const priceGapPct = (j) =>
  j.status === "Awarded - Competitor" && +j.winning_bid > 0 && +j.value > 0
    ? ((+j.value - +j.winning_bid) / +j.winning_bid) * 100
    : null;

// Why a stock has no market cap, in plain words (India: the heatmap's refresh_india_market_caps() outcome per stock).
export const CAP_GAP_REASONS = {
  none: "No CMIE Prowess share count for this company: listed after the 30 Sep 2026 Prowess export, a second line of a company capped on its other line (BSE / NSE or a partly-paid / DVR line), or not covered by CMIE.",
  price_mismatch: "Our closing price did not match Prowess's on the date its share count was taken, so the company link is not trusted and no cap is computed.",
  stale_price: "No recent price (the stock has not traded lately), so a current cap cannot be computed.",
  unverified_link: "The match between our instrument and the CMIE company could not be confirmed.",
  no_price: "No stored price for this stock.",
  price_break: "The price shows a possible split or bonus after the share count was taken that is not in the exchange's corporate-action feed, so the share count is not trusted.",
  stale_shares: "The share count is too old to use.",
  other: "The heatmap has no market cap for this stock.",
};
export const capGapReason = (outcome, country) => (country === "India" ? CAP_GAP_REASONS[outcome || "none"] || `${CAP_GAP_REASONS.other} (${outcome})` : CAP_GAP_REASONS.other);

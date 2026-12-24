// Governance checklist: plain yes / no checks on what a company has filed. The score is the share of checks passed among those that had data.
// It is a count of stated rules, not an opinion about the people. A check without data is "not available" and leaves the total. Pure.
export const GOVERNANCE_VERSION = 1;
/** promoter: [{d, promoter}] oldest first; pledge: [{seen, pct_promoter}] oldest first; changes: [{kind, move}] from engine/peopleChanges over the last year; fs: fromProwess-style statements. */
export function governance({ promoter = null, pledge = null, changes = null, cfoToProfit = null } = {}) {
  const out = [], add = (key, label, ok, why) => out.push({ key, label, state: ok == null ? "na" : ok ? "ok" : "flag", why });
  const pl = pledge?.length ? +pledge.at(-1).pct_promoter : null;
  add("pledge", "Promoter shares pledged are under 5%", pl == null ? null : pl < 5, pl == null ? "No pledge filing is held" : `${pl.toFixed(1)}% of promoter shares are pledged`);
  const h = (promoter || []).filter((x) => x.promoter != null), now = h.at(-1), then = h.length > 4 ? h.at(-5) : h[0];
  const move = now && then && now !== then ? +now.promoter - +then.promoter : null;
  add("promoter", "Promoter holding has not fallen by more than 2 points in a year", move == null ? null : move >= -2, move == null ? "Not enough shareholding filings" : `Changed by ${move > 0 ? "+" : ""}${move.toFixed(2)} points`);
  const n = (k, m) => (changes || []).filter((c) => c.kind === k && (!m || c.move === m)).length;
  add("auditor", "No auditor change filed in the last year", changes == null ? null : n("Auditor") === 0, changes == null ? "Filings not held" : `${n("Auditor")} auditor filing(s)`);
  const exits = changes == null ? null : n("Top manager", "Left") + n("Director", "Left");
  add("exits", "Fewer than 3 directors or top managers left in the last year", exits == null ? null : exits < 3, exits == null ? "Filings not held" : `${exits} exit filing(s)`);
  add("cash", "Profit turns into cash (operating cash at least 70% of net profit)", cfoToProfit == null ? null : cfoToProfit >= 0.7, cfoToProfit == null ? "Cash flow not available" : `${Math.round(cfoToProfit * 100)}% over the years held`);
  const had = out.filter((x) => x.state !== "na");
  return { checks: out, passed: had.filter((x) => x.state === "ok").length, of: had.length, score: had.length >= 3 ? Math.round((100 * had.filter((x) => x.state === "ok").length) / had.length) : null };
}
/** Operating cash over net profit, summed over the last years both are held. */
export function cashConversion(cfo = [], profit = [], years = 5) {
  let c = 0, p = 0, n = 0;
  for (let i = cfo.length - 1; i >= 0 && n < years; i--) if (cfo[i] != null && profit[i] != null) { c += cfo[i]; p += profit[i]; n++; }
  return n >= 3 && p > 0 ? c / p : null;
}

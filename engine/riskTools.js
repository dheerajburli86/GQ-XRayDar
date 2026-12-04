// Position-sizing and risk calculators from the owner's second indicator list. Arithmetic only: they turn the
// numbers a user types into other numbers, they never suggest a trade. Tests: tests/riskTools.test.mjs.
const num = (v) => typeof v === "number" && Number.isFinite(v);

/** Shares to hold so that a stop-out loses `riskPct` % of `capital`. */
export function positionSize({ capital, riskPct, entry, stop }) {
  if (![capital, riskPct, entry, stop].every(num) || capital <= 0 || riskPct <= 0 || entry <= 0 || entry === stop) return null;
  const riskPerShare = Math.abs(entry - stop), riskAmount = (capital * riskPct) / 100;
  const shares = Math.floor(riskAmount / riskPerShare);
  return { shares, riskAmount, riskPerShare, positionValue: shares * entry, pctOfCapital: (shares * entry) / capital * 100 };
}

/** Reward-to-risk of a long (target above entry, stop below) or short (the reverse). */
export function riskReward({ entry, stop, target }) {
  if (![entry, stop, target].every(num) || entry === stop) return null;
  const risk = Math.abs(entry - stop), reward = Math.abs(target - entry);
  const long = target > entry && stop < entry, short = target < entry && stop > entry;
  return { side: long ? "long" : short ? "short" : "inconsistent", risk, reward, ratio: reward / risk, breakEvenWinRate: risk / (risk + reward) };
}

/** Stop distance as a multiple of ATR: stop = entry -/+ mult x ATR. */
export function atrStop({ entry, atr, mult = 2, side = "long" }) {
  if (![entry, atr, mult].every(num) || atr < 0) return null;
  return { stop: side === "short" ? entry + mult * atr : entry - mult * atr, distance: mult * atr, distancePct: ((mult * atr) / entry) * 100 };
}

/** Kelly fraction f* = p - (1-p)/b, with the half-Kelly most users prefer. Negative means no edge on these inputs. */
export function kelly({ winRate, payoff }) {
  if (!num(winRate) || !num(payoff) || winRate < 0 || winRate > 1 || payoff <= 0) return null;
  const f = winRate - (1 - winRate) / payoff;
  return { full: f, half: f / 2, edge: f > 0 };
}

/** Expectancy per unit risked: winRate x payoff - (1 - winRate). */
export function expectancy({ winRate, payoff }) {
  if (!num(winRate) || !num(payoff)) return null;
  return winRate * payoff - (1 - winRate);
}

/** Drawdown needed to recover a loss of `lossPct` %: 1/(1-l) - 1. */
export function recoveryGain(lossPct) { return num(lossPct) && lossPct >= 0 && lossPct < 100 ? (1 / (1 - lossPct / 100) - 1) * 100 : null; }

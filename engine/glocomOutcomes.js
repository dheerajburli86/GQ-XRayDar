// Expected outcomes of the GLOCOM / LOCOM category portfolios (spec 18.11 (a)-(g)). Runs the three portfolios at both
// rebalance frequencies, sweeps the category weights, and turns the figures into plain answers to the seven questions.
// Pure maths on top of engine/glocomPortfolio.js; no I/O. Every statement is a description of the back-test window
// (price returns, point-in-time ratings, today's index list): none of it is a forecast, and the best weight combination
// is chosen on the same data it is measured on, so it is reported with a first-half / second-half check.
import { PORTFOLIOS, runPortfolio, sliceRun, stats, sharpe, normaliseWeights } from "./glocomPortfolio.js";

export const OUTCOMES_VERSION = "1.0.0";
const FREQS = ["W", "M"];
export const FREQ_NAME = { W: "Weekly", M: "Monthly" };
const tick = () => new Promise((r) => setTimeout(r, 0));

/** Every split of 100% into `n` category weights that are multiples of `step` and at least `step` each (none left out). */
export function weightGrid(n, step = 10) {
  if (n < 2) return [];
  const units = Math.round(100 / step), out = [];
  const rec = (left, k, acc) => {
    if (k === 1) { if (left >= 1) out.push([...acc, left * step]); return; }
    for (let u = 1; u <= left - (k - 1); u++) rec(left - u, k - 1, [...acc, u * step]);
  };
  rec(units, n, []);
  return out;
}

const mid = (n) => Math.floor(n / 2);
const sharpeHalf = (nav, rf) => [sharpe(nav.slice(0, mid(nav.length) + 1), rf), sharpe(nav.slice(mid(nav.length)), rf)];

/**
 * Run the whole study.
 *   members [{key,label,dates,close}], bench {dates,close}
 *   opts    { costBps, rf, step, progress(done,total), shouldStop() }
 * Returns { start, end, defaults:{pk:{W,M}}, sweeps:[row], portfolios, step } or { empty:true }.
 * Async only to hand the thread back between runs, so the page stays responsive.
 */
export async function runOutcomeStudy(members, bench, opts = {}) {
  const { costBps = 10, rf = 0, step = 10, progress = () => {}, shouldStop = () => false } = opts;
  const pks = Object.keys(PORTFOLIOS);
  const grids = Object.fromEntries(pks.map((pk) => [pk, weightGrid(PORTFOLIOS[pk].categories.length, step)]));
  const total = pks.length * FREQS.length + pks.reduce((a, pk) => a + grids[pk].length * FREQS.length, 0);
  let done = 0;
  const bump = async () => { progress(++done, total); if (done % 4 === 0) await tick(); };

  // ratings depend only on the universe and the rebalance day, so each frequency rates once and every run reuses it
  const ratings = {};
  const rawDefaults = {};
  for (const pk of pks) {
    rawDefaults[pk] = {};
    for (const f of FREQS) {
      const r = runPortfolio(members, bench, { freq: f, categories: PORTFOLIOS[pk].categories, costBps, ratings: ratings[f] });
      ratings[f] = r.ratings;
      rawDefaults[pk][f] = r;
      await bump();
      if (shouldStop()) return { stopped: true };
    }
  }
  // a portfolio whose categories never qualified at any rebalance has nothing to measure: it is reported as skipped
  const active = pks.filter((pk) => FREQS.every((f) => rawDefaults[pk][f].dates.length));
  const skipped = pks.filter((pk) => !active.includes(pk));
  if (!active.length) return { empty: true };
  const start = active.flatMap((pk) => FREQS.map((f) => rawDefaults[pk][f].dates[0])).sort().at(-1);
  const defaults = {};
  for (const pk of active) { defaults[pk] = {}; for (const f of FREQS) { const run = sliceRun(rawDefaults[pk][f], start); defaults[pk][f] = { run, stats: stats(run, rf) }; } }

  const sweeps = [];
  for (const pk of active) {
    const cats = PORTFOLIOS[pk].categories;
    for (const w of grids[pk]) {
      const pct = Object.fromEntries(cats.map((c, i) => [c, w[i]]));
      const cw = normaliseWeights(pct, cats).w;
      for (const f of FREQS) {
        const run = sliceRun(runPortfolio(members, bench, { freq: f, categories: cats, costBps, catWeights: cw, ratings: ratings[f] }), start);
        const s = stats(run, rf);
        const [sh1, sh2] = sharpeHalf(run.nav, rf);
        sweeps.push({ pk, freq: f, weights: pct, cagr: s.cagrAll, sharpe: s.sharpe, maxDD: s.maxDD, vol: s.vol, excess: s.excessCagr, total: s.total, turnover: s.turnover, sh1, sh2 });
        await bump();
        if (shouldStop()) return { stopped: true };
      }
    }
  }
  const end = defaults[active[0]].W.run.dates.at(-1);
  return { start, end, pks: active, skipped, defaults, sweeps, step, costBps, rf, members: members.length, version: OUTCOMES_VERSION };
}

// ---- reading the figures ----------------------------------------------------------------------

const num = (v) => v != null && Number.isFinite(v);
const pc = (v, d = 1) => (num(v) ? `${(v * 100).toFixed(d)}%` : "n/a");
const sg = (v, d = 1) => (num(v) ? `${v >= 0 ? "+" : "-"}${Math.abs(v * 100).toFixed(d)} pts` : "n/a");
const f2 = (v) => (num(v) ? v.toFixed(2) : "n/a");

/** How one portfolio's NAV compares with the benchmark: return, risk-adjusted return, drawdown. */
export function versus(s) {
  const b = s.bench;
  const excess = s.excessCagr, shDiff = num(s.sharpe) && num(b?.sharpe) ? s.sharpe - b.sharpe : null;
  let kind = "unknown";
  if (num(excess) && num(shDiff)) kind = excess > 0 && shDiff > 0 ? "beats" : excess > 0 ? "return_only" : shDiff > 0 ? "risk_only" : "lags";
  return { kind, cagr: s.cagrAll, bCagr: b?.cagrAll, excess, sharpe: s.sharpe, bSharpe: b?.sharpe, shDiff, maxDD: s.maxDD, bMaxDD: b?.maxDD, vol: s.vol, bVol: b?.vol, hit: s.hit };
}
const KIND_TEXT = {
  beats: "Higher return and higher Sharpe than the benchmark",
  return_only: "Higher return than the benchmark, but not a higher Sharpe (more risk taken)",
  risk_only: "Lower return than the benchmark, but a higher Sharpe (less risk taken)",
  lags: "Lower return and lower Sharpe than the benchmark",
  unknown: "Not enough history to compare",
};

function sentence(name, f, v) {
  return `${name}, ${FREQ_NAME[f].toLowerCase()}: ${pc(v.cagr)} a year against ${pc(v.bCagr)} for the benchmark (${sg(v.excess)}); Sharpe ${f2(v.sharpe)} against ${f2(v.bSharpe)}; worst drawdown ${pc(v.maxDD, 0)} against ${pc(v.bMaxDD, 0)}.`;
}

/** The answers to 18.11 (a)-(f) from a finished study. Each is { id, title, headline, lines[], table? }. */
export function answers(study) {
  if (!study || study.empty || study.stopped) return [];
  const { defaults, sweeps } = study;
  const PKS = study.pks;
  const out = [];
  const D = (pk, f) => defaults[pk][f].stats;
  const label = (pk) => PORTFOLIOS[pk].label;

  // (a) strong, (b) weak: against the benchmark
  for (const [id, pk, title, q] of [["a", "strong", "Does investing in the strongest categories give superior returns?", "superior"], ["b", "weak", "Does a long-only portfolio of the weakest categories give attractive returns?", "attractive"]]) {
    if (!PKS.includes(pk)) { out.push({ id, title, headline: `No index in this universe ever qualified for the ${label(pk).toLowerCase()} categories at a rebalance, so there is nothing to measure.`, lines: [] }); continue; }
    const rows = FREQS.map((f) => ({ f, v: versus(D(pk, f)) }));
    const wins = rows.filter((r) => r.v.kind === "beats").length;
    const headline = wins === 2 ? `Yes in this window: both rebalance frequencies beat the benchmark on return and on Sharpe.`
      : wins === 1 ? `Only partly: one rebalance frequency beat the benchmark on both return and Sharpe, the other did not.`
        : rows.some((r) => num(r.v.excess) && r.v.excess > 0) ? `Not clearly: a higher return than the benchmark, but not a higher Sharpe at either frequency.`
          : `No in this window: the benchmark did at least as well at both frequencies.`;
    out.push({ id, title, headline, lines: rows.map((r) => `${KIND_TEXT[r.v.kind]}. ${sentence(label(pk), r.f, r.v)}${num(r.v.hit) ? ` Beat the benchmark in ${pc(r.v.hit, 0)} of rebalance periods.` : ""}`) });
    void q;
  }

  // (c) neutral against strong and weak
  const cRows = PKS.flatMap((pk) => FREQS.map((f) => ({ pk, f, s: D(pk, f) })));
  const cTable = { head: ["Portfolio", "Rebalance", "CAGR", "Sharpe", "Max drawdown", "Volatility"], rows: cRows.map((r) => [label(r.pk), FREQ_NAME[r.f], pc(r.s.cagrAll), f2(r.s.sharpe), pc(r.s.maxDD, 0), pc(r.s.vol)]) };
  const cLines = FREQS.map((f) => {
    const ord = PKS.map((pk) => ({ pk, sh: D(pk, f).sharpe })).filter((x) => num(x.sh)).sort((a, b) => b.sh - a.sh);
    const monotone = ord.length === 3 && ord[0].pk === "strong" && ord[2].pk === "weak";
    return `${FREQ_NAME[f]} Sharpe, best to worst: ${ord.map((x) => `${label(x.pk)} ${f2(x.sh)}`).join(" > ")}${monotone ? " (strong > neutral > weak, the order the framework would suggest)" : ""}.`;
  });
  const all3 = ["neutral", "strong", "weak"].every((pk) => PKS.includes(pk));
  const sh3 = (pk) => FREQS.map((f) => D(pk, f).sharpe);
  const neutralBetween = all3 && FREQS.every((_, i) => { const n = sh3("neutral")[i], s = sh3("strong")[i], w = sh3("weak")[i]; return num(n) && n < s && n > w; });
  out.push({ id: "c", title: "How does the neutral category compare with strong and weak?", headline: !all3 ? "Not all three portfolios had qualifying indices, so the three cannot be compared (see the table)." : neutralBetween ? "Neutral sat between strong and weak on Sharpe at both frequencies." : "Neutral did not sit between strong and weak on Sharpe at both frequencies (see the table).", lines: cLines, table: cTable });

  // (d) weekly vs monthly
  const dRows = PKS.map((pk) => {
    const w = D(pk, "W"), m = D(pk, "M");
    return { pk, wSh: w.sharpe, mSh: m.sharpe, wCagr: w.cagrAll, mCagr: m.cagrAll, wTurn: w.turnover, mTurn: m.turnover, winner: num(w.sharpe) && num(m.sharpe) ? (w.sharpe > m.sharpe ? "W" : "M") : null };
  });
  const wWins = dRows.filter((r) => r.winner === "W").length, mWins = dRows.filter((r) => r.winner === "M").length;
  out.push({
    id: "d", title: "Does weekly or monthly rebalancing give better risk-adjusted performance?",
    headline: wWins === dRows.length ? "Weekly had the higher Sharpe in every portfolio." : mWins === dRows.length ? "Monthly had the higher Sharpe in every portfolio." : `Mixed: weekly had the higher Sharpe in ${wWins} of ${dRows.length} portfolios, monthly in ${mWins}.`,
    lines: ["Costs are charged on every rebalance, so the weekly turnover is already inside these figures."],
    table: { head: ["Portfolio", "Weekly Sharpe", "Monthly Sharpe", "Weekly CAGR", "Monthly CAGR", "Weekly turnover / yr", "Monthly turnover / yr", "Higher Sharpe"], rows: dRows.map((r) => [label(r.pk), f2(r.wSh), f2(r.mSh), pc(r.wCagr), pc(r.mCagr), pc(r.wTurn, 0), pc(r.mTurn, 0), r.winner ? FREQ_NAME[r.winner] : "n/a"]) },
  });

  // (e) how much the category weights matter
  const eRows = [];
  for (const pk of PKS) for (const f of FREQS) {
    const set = sweeps.filter((s) => s.pk === pk && s.freq === f && num(s.sharpe) && num(s.cagr));
    if (set.length < 2) continue;
    const sh = set.map((s) => s.sharpe), cg = set.map((s) => s.cagr), dd = set.map((s) => s.maxDD);
    const eq = D(pk, f);
    const rank = 1 + set.filter((s) => s.sharpe > eq.sharpe).length;
    eRows.push({ pk, f, n: set.length, shLo: Math.min(...sh), shHi: Math.max(...sh), cgLo: Math.min(...cg), cgHi: Math.max(...cg), ddLo: Math.min(...dd), ddHi: Math.max(...dd), eqSh: eq.sharpe, eqRank: rank });
  }
  const widest = eRows.length ? eRows.reduce((a, b) => (b.cgHi - b.cgLo > a.cgHi - a.cgLo ? b : a)) : null;
  // which single category pulls the result: average CAGR and Sharpe when its weight is low / middle / high
  const catEffect = [];
  for (const pk of PKS.filter((k) => k !== "neutral")) for (const c of PORTFOLIOS[pk].categories) for (const f of FREQS) {
    const set = sweeps.filter((s) => s.pk === pk && s.freq === f && num(s.sharpe));
    const bucket = (lo, hi) => { const x = set.filter((s) => s.weights[c] >= lo && s.weights[c] <= hi); return x.length ? { cagr: x.reduce((a, s) => a + s.cagr, 0) / x.length, sharpe: x.reduce((a, s) => a + s.sharpe, 0) / x.length } : null; };
    catEffect.push({ pk, c, f, lo: bucket(0, 30), hi: bucket(60, 100) });
  }
  out.push({
    id: "e", title: "How much do the category weights change return and risk?",
    headline: widest ? `${widest.cgHi - widest.cgLo >= 0.02 ? "Noticeably" : "Only slightly"}: for ${label(widest.pk)} (${FREQ_NAME[widest.f].toLowerCase()}), the widest spread of any portfolio, the CAGR ranged from ${pc(widest.cgLo)} to ${pc(widest.cgHi)} across ${widest.n} weight combinations, and Sharpe from ${f2(widest.shLo)} to ${f2(widest.shHi)}.` : "No weight sweep is possible (each portfolio needs at least two categories).",
    lines: [`Weights tried: every split of 100% in steps of ${study.step}% with each category at least ${study.step}%.`, ...eRows.map((r) => `${label(r.pk)}, ${FREQ_NAME[r.f].toLowerCase()}: equal weights ranked ${r.eqRank} of ${r.n} on Sharpe (${f2(r.eqSh)}); worst drawdown ranged ${pc(r.ddLo, 0)} to ${pc(r.ddHi, 0)}.`)],
    table: { head: ["Portfolio", "Rebalance", "Category", "Avg CAGR when weight <= 30%", "Avg CAGR when weight >= 60%", "Avg Sharpe when <= 30%", "Avg Sharpe when >= 60%"], rows: catEffect.filter((r) => r.lo && r.hi).map((r) => [label(r.pk), FREQ_NAME[r.f], r.c, pc(r.lo.cagr), pc(r.hi.cagr), f2(r.lo.sharpe), f2(r.hi.sharpe)]) },
  });

  // (f) best combination of weights and frequency
  const cand = [];
  for (const pk of PKS) {
    const own = sweeps.filter((s) => s.pk === pk && num(s.sharpe));
    if (own.length) cand.push(...own.map((s) => ({ ...s, label: label(pk), kind: "sweep" })));
    else for (const f of FREQS) cand.push({ pk, freq: f, weights: { [PORTFOLIOS[pk].categories[0]]: 100 }, cagr: D(pk, f).cagrAll, sharpe: D(pk, f).sharpe, maxDD: D(pk, f).maxDD, ...(() => { const [a, b] = sharpeHalf(defaults[pk][f].run.nav, study.rf); return { sh1: a, sh2: b }; })(), label: label(pk), kind: "single" });
  }
  const ranked = cand.filter((c) => num(c.sharpe)).sort((a, b) => b.sharpe - a.sharpe);
  const best = ranked[0];
  const wText = (c) => Object.entries(c.weights).map(([k, v]) => `${k} ${v}%`).join(", ");
  const halfRank = (c, key) => 1 + cand.filter((x) => x.pk === c.pk && x.freq === c.freq && num(x[key]) && x[key] > c[key]).length;
  const holds = best && num(best.sh1) && num(best.sh2) && best.sh1 > 0 && best.sh2 > 0;
  const perPortfolio = PKS.map((pk) => {
    const top = ranked.find((c) => c.pk === pk);
    return top ? [label(pk), FREQ_NAME[top.freq], wText(top), pc(top.cagr), f2(top.sharpe), pc(top.maxDD, 0), `${f2(top.sh1)} / ${f2(top.sh2)}`] : null;
  }).filter(Boolean);
  out.push({
    id: "f", title: "Which category allocation and rebalancing frequency gave the best risk-adjusted result?",
    headline: best ? `${best.label}, ${FREQ_NAME[best.freq].toLowerCase()}, ${wText(best)}: Sharpe ${f2(best.sharpe)}, CAGR ${pc(best.cagr)}, worst drawdown ${pc(best.maxDD, 0)}.` : "Not enough history.",
    lines: best ? [
      `Chosen on the same data it is measured on, so it is the best of ${ranked.length} tried, not a forecast. In the first half of the window its Sharpe was ${f2(best.sh1)} (rank ${halfRank(best, "sh1")} among its own ${cand.filter((x) => x.pk === best.pk && x.freq === best.freq).length}); in the second half ${f2(best.sh2)} (rank ${halfRank(best, "sh2")}).`,
      holds ? "It had a positive Sharpe in both halves, which is a weak sign the result is not one lucky stretch." : "It did not have a positive Sharpe in both halves, so treat it as a result of one stretch of the window.",
    ] : [],
    table: { head: ["Portfolio", "Best rebalance", "Best weights", "CAGR", "Sharpe", "Max drawdown", "Sharpe: 1st half / 2nd half"], rows: perPortfolio },
  });
  return out;
}

/** Flat rows of the weight sweep for CSV / Excel. */
export function sweepRows(study) {
  if (!study?.sweeps) return [];
  return study.sweeps.map((s) => ({ portfolio: PORTFOLIOS[s.pk].label, rebalance: FREQ_NAME[s.freq], weights: Object.entries(s.weights).map(([k, v]) => `${k} ${v}%`).join(" | "), cagr: s.cagr, sharpe: s.sharpe, maxDrawdown: s.maxDD, volatility: s.vol, cagrMinusBenchmark: s.excess, totalReturn: s.total, turnover: s.turnover, sharpeFirstHalf: s.sh1, sharpeSecondHalf: s.sh2 }));
}

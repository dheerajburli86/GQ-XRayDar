// Falcon 45c: where does a portfolio's profit come from, the share price or the currency?
// Works on the rows `holdings()` returns, so it adds no new price or FX source.
//   price effect (base) = (value in local - cost in local) x today's rate     (the move of the share, valued at today's rate)
//   FX effect (base)    = cost in local x today's rate - cost in base          (what the currency did to the money put in)
// price + FX = unrealised profit in base, exactly (the `fxEffect` column of `holdings()` is the same number).
// The transaction-currency view keeps every holding in the currency it trades in and adds nothing across currencies.
export const CURRENCY_VIEW_VERSION = 1;

const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);

export function currencySplit(rows) {
  const open = (rows || []).filter((r) => r.open && r.mvLocal != null);
  const by = new Map();
  let priceBase = 0, fxBase = 0, costBase = 0, mvBase = 0;
  const holdingsOut = [];
  for (const r of open) {
    const ccy = r.currency || "—";
    const unrealBase = num(r.unrealBase) ?? 0;
    const fxE = num(r.fxEffect) ?? 0;
    const priceE = unrealBase - fxE;
    const localPct = r.costLocal > 0 ? r.unrealLocal / r.costLocal : null;
    const basePct = r.costBase > 0 ? unrealBase / r.costBase : null;
    // (1 + base return) = (1 + local return) x (1 + currency move), so the currency's own move is the ratio
    const fxPct = localPct != null && basePct != null && 1 + localPct !== 0 ? (1 + basePct) / (1 + localPct) - 1 : null;
    holdingsOut.push({ ref: r.ref, currency: ccy, costLocal: r.costLocal, mvLocal: r.mvLocal, pnlLocal: r.unrealLocal, localPct, basePct, fxPct, priceBase: priceE, fxBase: fxE, unrealBase });
    let g = by.get(ccy);
    if (!g) by.set(ccy, g = { currency: ccy, holdings: 0, costLocal: 0, mvLocal: 0, pnlLocal: 0, costBase: 0, mvBase: 0, priceBase: 0, fxBase: 0 });
    g.holdings++; g.costLocal += r.costLocal; g.mvLocal += r.mvLocal; g.pnlLocal += r.unrealLocal;
    g.costBase += r.costBase; g.mvBase += r.mvBase ?? 0; g.priceBase += priceE; g.fxBase += fxE;
    priceBase += priceE; fxBase += fxE; costBase += r.costBase; mvBase += r.mvBase ?? 0;
  }
  const byCurrency = [...by.values()].map((g) => ({
    ...g,
    localPct: g.costLocal > 0 ? g.pnlLocal / g.costLocal : null,
    basePct: g.costBase > 0 ? (g.priceBase + g.fxBase) / g.costBase : null,
  })).sort((a, b) => b.mvBase - a.mvBase);
  return {
    byCurrency, holdings: holdingsOut,
    total: { costBase, mvBase, priceBase, fxBase, unrealBase: priceBase + fxBase,
      pricePct: costBase > 0 ? priceBase / costBase : null, fxPct: costBase > 0 ? fxBase / costBase : null, totalPct: costBase > 0 ? (priceBase + fxBase) / costBase : null },
  };
}

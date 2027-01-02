// What the small XRDinvesting app shows (Alok Sir, 28 Dec 2026): a person's own portfolios and watchlists with their prices (and a search for any other stock), worked out here with the
// same engine as XRayDar, so the app holds no maths and no keys. Read only.
import { runLedger, holdings, withCash, valueHistory, xirrSinceInception } from "../../engine/portfolio.js";
import { pickQuote, quoteMoment } from "../../engine/liveQuote.js";
import { isOff, parseOff, offSeries, offQuote } from "../../engine/offRef.js";
import { majorCurrency } from "../../engine/fx.js";
import { tradesInRupees } from "../../engine/homeCurrency.js";
import { COUNTRY_CURRENCY } from "../../engine/reference/extraInstruments.js";
import { MARKETS, marketOf } from "../../engine/intraday.js";
import { HttpError } from "./http.mjs";
import { miniStats, thin } from "../../engine/miniStats.js";
import { portfolioExcel, watchlistExcel } from "./portfolioExcel.mjs";

// What a portfolio is measured against (Shankar Sir, 2 Jan 2027): its own benchmark first when it is an index or a stock of ours, then these, by the portfolio's currency. Price indices.
const INDEX = { "0ed189b0-953c-4093-8de5-592698140846": "Nifty 500", "0774b8b6-9a61-4d36-a0e2-5c5d8451be38": "Nifty 50", "4648300d-b09f-43e8-b3b5-a28f081db4b1": "S&P 500", "80a67170-30d6-4f00-b10c-165e630b6741": "Nasdaq 100" }, [N500, N50, SPX, NDX] = Object.keys(INDEX);
const against = (p) => { const own = /^s:[0-9a-f-]{36}$/i.test(p.benchmark || "") ? p.benchmark.slice(2) : null; return [...new Set([own, ...((p.base || "INR") === "INR" ? [N500, N50] : [SPX, NDX])].filter(Boolean))]; };
const UUID = /^[0-9a-f-]{36}$/i, dayIn = (ms, tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
const lastLE = (a, d) => { let lo = 0, hi = a.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m] <= d) { r = m; lo = m + 1; } else hi = m - 1; } return r; };

export function createMiniApp({ pool, data, live, userdata, now = () => Date.now() }) {
  const bars = new Map(), info = new Map(), extra = new Map(), fx = new Map(), docs = new Map(), hist = new Map(), done = new Map(), FRESH = 300_000;
  const old = (m, k, ms = FRESH) => !m.has(k) || now() - m.get(k).at > ms, keep = (m, k, v) => m.set(k, { at: now(), v });
  async function load(ids, extras, ccys) {
    const b = ids.filter((i) => old(bars, i)), n = ids.filter((i) => old(info, i, 3600_000)), x = extras.filter((i) => old(extra, i)), c = ccys.filter((i) => i !== "USD" && old(fx, i, 3600_000));
    const all = n.length ? (await data.get().catch(() => null))?.secById : null, ask = [];
    for (const id of n) { const s = all?.get(id); if (s) keep(info, id, { symbol: s.symbol, name: s.name, exchange: s.exchange, country: s.country, currency: s.currency, universe: s.universe, sector: s.sector || null }); else ask.push(id); }
    await Promise.all([
      b.length && pool.query("select i.id::text id, h.d, h.c from unnest($1::uuid[]) i(id) cross join lateral (select array_agg(date::text order by date) d, array_agg(close::float8 order by date) c from (select date, close from price_history p where p.instrument_id = i.id and close > 0 order by date desc limit 2) z) h", [b]).then(({ rows }) => { for (const r of rows) keep(bars, r.id, (r.d || []).map((date, i) => ({ date, close: r.c[i] }))); }),
      ask.length && pool.query("select id::text id, symbol, name, exchange, country, currency, universe, sector from instruments where id = any($1::uuid[])", [ask]).then(({ rows }) => { for (const r of rows) keep(info, r.id, r); }),
      x.length && pool.query("select symbol, label, currency, dates[greatest(cardinality(dates) - 1, 1):]::text[] d, close[greatest(cardinality(close) - 1, 1):] c from tas_extra_series where symbol = any($1)", [x]).then(({ rows }) => { for (const r of rows) keep(extra, r.symbol, { ...r, bars: r.d.map((date, i) => ({ date, close: r.c[i] })) }); }),
      c.length && pool.query("select currency, dates::text[] d, rate from tas_fx where currency = any($1)", [c]).then(({ rows }) => { for (const r of rows) keep(fx, r.currency, { d: r.d, rate: r.rate }); }),
    ]);
  }
  // an index level is in its own country's money, whatever the master list says
  const secOf = (id) => { const s = info.get(id)?.v; if (!s) return null; return { ...s, currency: tradesInRupees(s.universe) ? "INR" : s.universe === "global_indices" ? COUNTRY_CURRENCY[s.country] || s.currency : s.currency }; };
  const usdPer = (ccy, d) => { const { major, divisor } = majorCurrency(ccy); if (major === "USD") return 1 / divisor; const s = fx.get(major)?.v; if (!s?.d?.length) return null; const j = lastLE(s.d, d); return s.rate[j >= 0 ? j : 0] / divisor; };
  const today = () => dayIn(now(), "Asia/Kolkata");
  const fxAt = (base) => (ccy, d) => { if (!ccy) return 1; const a = usdPer(ccy, d || today()), b = usdPer(base, d || today()); return a != null && b ? a / b : null; };
  function quoteOf(ref, L) {
    if (ref.startsWith("x:")) { const e = extra.get(ref.slice(2))?.v; return e ? pickQuote({ bars: e.bars, currency: e.currency, today: today() }) : null; }
    const id = ref.slice(2), s = secOf(id); if (!s) return null;
    const m = marketOf(s) || (/^india_/.test(s.universe) ? "IN" : /^us_/.test(s.universe) ? "US" : null), q = L.quotes[id] || null;
    return pickQuote({ bars: bars.get(id)?.v || [], currency: s.currency, ...quoteMoment(q, m, L.markets, (x) => MARKETS[x].tz, dayIn), today: today() });
  }
  const line = (id, L, more = {}) => { const s = secOf(id), q = quoteOf(`s:${id}`, L); return { id, symbol: s?.symbol || "?", name: s?.name || "", exchange: s?.exchange || s?.country || "", sector: s?.sector || null, country: s?.country || null, ccy: q?.currency || s?.currency || "", price: q?.price ?? null, chg: q?.price != null && q.prevClose ? q.price - q.prevClose : null, pct: q?.price != null && q.prevClose ? q.price / q.prevClose - 1 : null, live: !!q?.live, ...(q?.delayed ? { delayed: true } : {}), date: q?.date || null, ...more }; };
  // ---- time-weighted return since the first trade: the same valueHistory() as the Portfolio manager, carried to the price shown now
  async function loadHistory(pfs) {
    const from = new Map(), HOUR = 3600_000; // ref -> its first trade
    for (const p of pfs) for (const t of p.txs || []) if (t.ref && !isOff(t.ref) && t.date && !(from.get(t.ref) <= t.date)) from.set(t.ref, String(t.date).slice(0, 10));
    if (hist.size > 4000) hist.clear();
    const need = [...from].filter(([r, d]) => { const x = hist.get(r); return !x || now() - x.at > HOUR || x.v.from > d; }); if (!need.length) return;
    const start = need.reduce((a, [, d]) => (d < a ? d : a), "9999"), back = new Date(Date.parse(start) - 20 * 86400_000).toISOString().slice(0, 10); // a few sessions more, for a trade made on a holiday
    const ids = need.filter(([r]) => r.startsWith("s:")).map(([r]) => r.slice(2)), xs = need.filter(([r]) => r.startsWith("x:")).map(([r]) => r.slice(2));
    const [m, x] = await Promise.all([ids.length ? data.api.barsMany(ids, back) : new Map(), xs.length ? pool.query("select symbol, dates::text[] d, close c from tas_extra_series where symbol = any($1)", [xs]) : { rows: [] }]);
    const ex = new Map(x.rows.map((r) => [r.symbol, { time: r.d, close: r.c }]));
    for (const [r] of need) { const b = r.startsWith("s:") ? m.get(r.slice(2)) : ex.get(r.slice(2)); keep(hist, r, { from: start, time: b?.time || [], close: b?.close || [] }); }
  }
  function twrOf(key, p, txs, cashAccount, quote, rate) {
    const sig = JSON.stringify([p.base, cashAccount, p.priceBasis, txs]), was = done.get(key); if (was && was.v.sig === sig && now() - was.at < 20_000) return was.v;
    const series = offSeries(txs); let ok = ![...series.values()].some((s) => rate(s.currency, today()) == null);
    for (const r of new Set(txs.map((t) => t.ref).filter((x) => x && !isOff(x)))) {
      const b = hist.get(r)?.v, q = quote(r); if (!b) { ok = false; break; }
      const time = b.time.slice(), close = b.close.slice(), n = time.length;
      if (q?.price != null && q.date && (!n || q.date > time[n - 1])) { time.push(q.date); close.push(q.price); } else if (q?.price != null && n && q.date === time[n - 1]) close[n - 1] = q.price;
      const currency = q?.currency || (r.startsWith("x:") ? extra.get(r.slice(2))?.v?.currency : secOf(r.slice(2))?.currency);
      if (time.length && rate(currency, today()) == null) { ok = false; break; } // no exchange rate: no figure, never a wrong one
      if (time.length) series.set(r, { time, close, currency });
    }
    const v = ok && series.size ? valueHistory(txs, series, { fxAt: rate, cashAccount }) : null, last = v?.twr.at(-1);
    const out = { sig, twr: Number.isFinite(last) ? last - 1 : null, since: v?.dates[0] || null, xirr: v ? xirrSinceInception(v) : null, line: v?.dates.length > 1 ? thin(v.dates, v.twr.map((x) => +x.toFixed(5))) : null };
    if (done.size > 2000) done.clear(); keep(done, key, out); return out;
  }
  /** An index over the days of a portfolio's line, in the portfolio's currency: 1 = its close on the first day, as on the PMS page. */
  function indexOver(id, dates, q, rate) {
    const b = hist.get(`s:${id}`)?.v; if (!b?.time.length || !dates?.length) return null; const time = b.time.slice(), close = b.close.slice(), n = time.length, ccy = q?.currency || secOf(id)?.currency;
    if (q?.price != null && q.date > time[n - 1]) { time.push(q.date); close.push(q.price); } else if (q?.price != null && q.date === time[n - 1]) close[n - 1] = q.price;
    const at = (d) => { const j = lastLE(time, d), r = rate(ccy, d); return j < 0 || r == null ? null : close[j] * r; }, first = at(dates[0]); return first ? dates.map((d) => { const v = at(d); return v == null ? null : +(v / first).toFixed(5); }) : null;
  }
  async function mine(userId) {
    if (old(docs, userId, 15_000)) { const all = await userdata.allDocs(userId); keep(docs, userId, { portfolios: all.portfolios, watchlists: all.watchlists, order: all["mini.order"], notes: all["mini.notes"] }); if (docs.size > 500) docs.delete(docs.keys().next().value); }
    return docs.get(userId).v;
  }
  // the person's own order for this app only ({pf: [ids], wl: [ids]}); anything new since then stands after the ones they placed
  const inOrder = (list, ids, idOf) => { if (!Array.isArray(ids) || !ids.length) return list; const at = new Map(ids.map((x, i) => [String(x), i])); return list.map((x, i) => [x, at.get(String(idOf(x))) ?? ids.length + i]).sort((a, b) => a[1] - b[1]).map((x) => x[0]); };
  // ---- the figures beside each stock: a year of prices, read at most every half hour
  const year = new Map(), HALF = 1_800_000;
  async function figures(ids) {
    const need = ids.filter((i) => old(year, i, HALF)), back = new Date(now() - 400 * 86400_000).toISOString().slice(0, 10); if (year.size > 6000) year.clear();
    if (need.length) { const m = await data.api.barsMany(need, back); for (const i of need) { const b = m.get(i); keep(year, i, b ? { time: b.time, high: b.high, low: b.low, close: b.close } : { time: [], close: [] }); } }
    const d = await data.get().catch(() => null), L = live.getQuotes(ids), out = {};
    for (const i of ids) { const b = year.get(i)?.v, q = quoteOf(`s:${i}`, L), x = miniStats(b, q?.price != null ? { price: q.price, date: q.date } : null), sec = d?.secById?.get(i), f = d?.rowById?.get(i)?.flat, ind = sec?.country === "India";
      if (x || sec) out[i] = { ...x, cap: (ind ? sec.capLocal : sec?.capUsdNow ?? sec?.capUsd) ?? null, capCcy: ind ? "INR" : "USD", pe: f?.pe > 0 ? f.pe : null, roe: f?.roe ?? null }; }
    return out;
  }
  const FLAGS = new Set(["red", "orange", "green", "blue", "violet"]);
  return {
    /** Returns, 52-week range, size and a one-month line for everything the person holds or watches. */
    async extra(userId) { const v = await this.view(userId), ids = [...new Set([...v.portfolios.flatMap((p) => p.rows.map((r) => r.id)), ...v.watchlists.flatMap((w) => w.items.map((r) => r.id))])].filter((x) => UUID.test(x || "")).slice(0, 1500); return { at: now(), stats: await figures(ids) }; },
    /** The growth line of one portfolio (1 = the first day), time-weighted, so money paid in or taken out does not bend it. */
    async growth(userId, id) { const v = await this.view(userId); if (!v.portfolios.some((p) => String(p.id) === String(id))) throw new HttpError(404, "This portfolio was not found."); const x = done.get(`${userId}|${id}`)?.v; return { id, dates: x?.line?.dates || [], vals: x?.line?.vals || [], bench: x?.bench || [] }; },
    async stock(id) {
      if (!UUID.test(String(id))) throw new HttpError(400, "Unknown stock."); await load([id], [], []); const sec = secOf(id); if (!sec) throw new HttpError(404, "This stock was not found.");
      const L = live.getQuotes([id]), q = line(id, L), b = (await data.api.barsMany([id], new Date(now() - 5 * 366 * 86400_000).toISOString().slice(0, 10))).get(id) || { time: [], close: [] }, n = b.time.length;
      const time = [...b.time], close = [...b.close]; if (q.price != null && q.date && (!n || q.date > time[n - 1])) { time.push(q.date); close.push(q.price); } else if (q.price != null && n && q.date === time[n - 1]) close[n - 1] = q.price;
      const same = n && b.time[n - 1] === q.date, full = (await data.get().catch(() => null))?.secById?.get(id);
      return { quote: q, industry: full?.industryGroup || full?.industry || null, dates: time, vals: close, stats: (await figures([id]))[id] || null, day: same ? { lo: Math.min(b.low[n - 1], q.price), hi: Math.max(b.high[n - 1], q.price), volume: b.volume?.[n - 1] || null } : null, before: q.price != null && q.chg != null ? q.price - q.chg : null };
    },
    /** A colour flag and a short note on a stock, for this app only. Both empty = taken off. */
    async setNote(userId, b) {
      const id = String(b?.id || ""); if (!UUID.test(id)) throw new HttpError(400, "Unknown stock."); const all = { ...((await userdata.getDoc(userId, "mini.notes", {})) || {}) }, flag = FLAGS.has(b.flag) ? b.flag : null, note = String(b.note || "").trim().slice(0, 500);
      if (flag || note) all[id] = { ...(flag ? { flag } : {}), ...(note ? { note } : {}) }; else delete all[id]; if (Object.keys(all).length > 2000) throw new HttpError(400, "There are too many notes. Take some off first.");
      await userdata.putDoc(userId, "mini.notes", all); docs.delete(userId); return { ok: true, notes: all };
    },
    async setOrder(userId, body) {
      const now_ = (await userdata.getDoc(userId, "mini.order", {})) || {}, next = { ...now_ };
      for (const k of ["pf", "wl"]) if (Array.isArray(body?.[k])) next[k] = body[k].slice(0, 500).map((x) => String(x).slice(0, 80));
      await userdata.putDoc(userId, "mini.order", next); docs.delete(userId); return { ok: true, order: next };
    },
    async view(userId) {
      const d = await mine(userId), pfs = inOrder((Array.isArray(d.portfolios) ? d.portfolios : []).filter((p) => p?.id), d.order?.pf, (p) => p.id), wls = inOrder(Object.entries(d.watchlists && typeof d.watchlists === "object" ? d.watchlists : {}).filter(([, w]) => Array.isArray(w?.ids)), d.order?.wl, ([id]) => id);
      const refs = new Set(pfs.flatMap((p) => (p.txs || []).map((t) => t.ref).filter(Boolean))), wl = wls.flatMap(([, w]) => w.ids.map(String));
      const ids = [...new Set([...[...refs].filter((r) => r.startsWith("s:")).map((r) => r.slice(2)), ...pfs.filter((p) => p.txs?.length).flatMap(against), ...wl])].filter((x) => UUID.test(x)).slice(0, 4000);
      const xs = [...new Set([...[...refs].filter((r) => r.startsWith("x:")).map((r) => r.slice(2))])];
      await load(ids, xs, []); // the names first: they say which currencies are needed
      await load([], [], [...new Set([...pfs.flatMap((p) => [p.base || "INR", ...(p.txs || []).map((t) => t.ccy)]), ...[...refs].map((r) => parseOff(r)?.ccy || (r.startsWith("x:") ? extra.get(r.slice(2))?.v?.currency : secOf(r.slice(2))?.currency))].filter(Boolean).map((c) => majorCurrency(c).major))]);
      await loadHistory([...pfs, ...pfs.map((p) => { const date = (p.txs || []).reduce((a, t) => (t.date && t.date < a ? t.date : a), "9999"); return { txs: date === "9999" ? [] : against(p).map((id) => ({ ref: `s:${id}`, date })) }; })]).catch((e) => console.error("[mini] price history:", e.message)); // without it only the TWR is missing
      const L = live.getQuotes(ids);
      const portfolios = pfs.map((p) => {
        const base = p.base || "INR", rate = fxAt(base), ccyOf = (r) => parseOff(r)?.ccy || quoteOf(r, L)?.currency || secOf(r.slice(2))?.currency || base, basis = p.priceBasis === "close" ? { ...L, quotes: {} } : L;
        // a Cash account with no deposit on file would read as borrowed money (value = profit alone, each share 1,000%+ of it): the shares are shown by themselves
        const paidIn = (p.txs || []).some((t) => t.type === "cash_in" || t.type === "cash_out"), noDeposit = p.cashAccount === true && !paidIn && (p.txs || []).length > 0;
        const h = holdings(runLedger(p.txs || [], { ccyOf, fxAt: rate, cashAccount: p.cashAccount === true && paidIn }), { quote: (r) => (isOff(r) ? offQuote(r, p.txs) : quoteOf(r, basis)), fxNow: (c) => rate(c, today()) }), t = h.totals;
        const tw = twrOf(`${userId}|${p.id}`, { ...p, base }, p.txs || [], p.cashAccount === true && paidIn, (r) => quoteOf(r, basis), rate);
        if (!tw.bench) tw.bench = tw.line ? against(p).map((i) => ({ id: i, name: INDEX[i] || secOf(i)?.symbol || "Benchmark", vals: indexOver(i, tw.line.dates, quoteOf(`s:${i}`, basis), rate) })).filter((x) => x.vals) : [];
        return { id: p.id, twr: tw.twr, since: tw.since, xirr: tw.xirr && { period: tw.xirr.period, yearly: tw.xirr.yearly, days: tw.xirr.days }, bench: tw.bench.map((x) => ({ id: x.id, name: x.name, ret: x.vals.at(-1) == null ? null : x.vals.at(-1) - 1 })), name: p.name || "Portfolio", ccy: base, value: t.value, cash: t.cash, cost: t.cost, day: t.dayAll, dayPct: t.dayPct, open: t.unrealised, openPct: t.cost > 0 ? t.unrealised / t.cost : null, realised: t.realised, total: t.totalPnl, unpriced: t.missingPrice.length, noDeposit,
          rows: withCash(h.rows.filter((r) => r.open), t.cash).sort((a, b) => (a.isCash ? 1 : 0) - (b.isCash ? 1 : 0) || (b.mvBase ?? 0) - (a.mvBase ?? 0)).map((r) => { if (r.isCash) return { cash: true, symbol: "Cash", name: "Cash balance", mv: r.mvBase, weight: r.weight }; const o = parseOff(r.ref); if (o) return { id: r.ref, symbol: o.symbol, name: o.name, exchange: "", qty: r.qty, avg: r.avgCost, price: r.price, ccy: o.ccy, mv: r.mvBase, weight: r.weight, day: null, dayPct: null, open: r.unrealBase, openPct: r.unrealPct, live: false, date: r.priceDate }; const s = secOf(r.ref.slice(2)), e = extra.get(r.ref.slice(2))?.v; return { id: r.ref.slice(2), symbol: s?.symbol || e?.symbol || r.ref.slice(2), name: s?.name || e?.label || "", exchange: s?.exchange || s?.country || "", sector: s?.sector || null, country: s?.country || null, qty: r.qty, avg: r.avgCost, price: r.price, ccy: r.currency, mv: r.mvBase, weight: r.weight, day: r.dayBase, dayPct: r.dayPct, open: r.unrealBase, openPct: r.unrealPct, live: r.live, ...(r.delayed ? { delayed: true } : {}), date: r.priceDate }; }) };
      });
      return { at: now(), markets: L.markets, notes: d.notes || {}, portfolios, watchlists: wls.map(([id, w]) => ({ id, name: w.name || "Watchlist", items: [...new Set(w.ids.map(String))].filter((x) => UUID.test(x) && secOf(x)).map((x) => line(x, L)) })) };
    },
    /** One portfolio as an Excel file, to check its trades against the broker's. Only the person's own. */
    async excel(userId, id) {
      docs.delete(userId); const v = (await this.view(userId)).portfolios.find((x) => String(x.id) === String(id)), p = ((await mine(userId)).portfolios || []).find((x) => String(x?.id) === String(id)); // read again: a trade entered a moment ago is in
      if (!v || !p) throw new HttpError(404, "This portfolio was not found.");
      const ids = [...new Set((p.txs || []).map((t) => t.ref).filter((r) => r?.startsWith("s:")).map((r) => r.slice(2)))].filter((x) => UUID.test(x)), isin = new Map(ids.length ? (await pool.query("select id::text id, isin from instruments where id = any($1::uuid[])", [ids]).catch(() => ({ rows: [] }))).rows.map((r) => [r.id, r.isin]) : []);
      const look = (ref) => { const o = parseOff(ref); if (o) return { symbol: o.symbol, name: o.name, isin: o.isin, ccy: o.ccy }; const k = String(ref).slice(2); if (ref.startsWith("x:")) { const e = extra.get(k)?.v; return { symbol: e?.symbol || k, name: e?.label || "", ccy: e?.currency }; } const s = secOf(k); return s ? { symbol: s.symbol, name: s.name, exchange: s.exchange || s.country, isin: isin.get(k), ccy: s.currency } : { symbol: k, name: "Not in our list any more" }; };
      return portfolioExcel({ p, v, look, on: today() });
    },
    async watchExcel(userId, id) {
      const w = (await this.view(userId)).watchlists.find((x) => String(x.id) === String(id)); if (!w) throw new HttpError(404, "This watchlist was not found.");
      return watchlistExcel({ w, on: today() });
    },
    async search(text) {
      const q = String(text || "").trim().toLowerCase(); if (q.length < 2 || q.length > 60) throw new HttpError(400, "Type at least 2 letters.");
      const { secs } = await data.get(), hit = [];
      for (const s of secs) { if (!UUID.test(s.id)) continue; const a = String(s.symbol || "").toLowerCase(), isin = q.length === 12 && String(s.isin || "").toLowerCase() === q, b = String(s.name || "").toLowerCase(), k = a === q || isin ? 0 : a.startsWith(q) ? 1 : b.startsWith(q) ? 2 : b.includes(` ${q}`) ? 3 : 9; if (k < 9) hit.push([k, -(s.capUsdNow || s.capUsd || 0), s.id]); }
      const ids = hit.sort((x, y) => x[0] - y[0] || x[1] - y[1]).slice(0, 25).map((x) => x[2]); await load(ids, [], []); const L = live.getQuotes(ids); return { items: ids.map((i) => line(i, L)) };
    },
  };
}

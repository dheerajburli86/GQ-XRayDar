// The tools of XRayDar's MCP connector (server/lib/mcp.mjs): what an AI app such as Claude, ChatGPT, Cursor or Grok may ask for.
// Read only here; the four tools that change the person's own lists are in mcpEdits.mjs behind their own permission. Nothing trades or sends. Every number is what the app itself shows, taken from the same engine
// and tables; nothing is worked out here that the app does not already work out. Never buy, sell or hold.
//
// A tool is {name, scope, title, description, input, run(args, ctx)}. ctx = {user} (the person the key belongs to).
import { parseOff, offQuote } from "../../engine/offRef.js";
import { HttpError } from "./http.mjs";
import { FIELDS, FIELD_GROUPS } from "../../engine/fields.js";
import { decodeDay } from "../../engine/deriv/codec.js";
import { enrichChain, oiWalls } from "../../engine/deriv/chain.js";
import { buildFinancials } from "../../engine/prowessFinancials.js";
import { resultCard, QTR } from "../../engine/results.js";
import { nameMatches } from "../../engine/deals.js";
import { mfCategory } from "../../engine/mutualFunds.js";
import { allGroupRows, glocomBand } from "../../engine/glocom.js";
import { aggregate } from "../../engine/indicators.js";
import { runLedger, holdings } from "../../engine/portfolio.js";
import { majorCurrency } from "../../engine/fx.js";
import { SOURCES, METHODS, LIMITS } from "../../engine/methodologyText.js";
import { industryMap, scoreIndustries, MOOD_BANDS } from "../../engine/marketPicture.js";
import { lookNow } from "../../engine/interviews.js";
import { PATTERN_INFO } from "../../engine/patterns.js";
import { capOf } from "../../engine/turnover.js";
import { findWatchlist } from "./userdata.mjs";
import { editTools } from "./mcpEdits.mjs";

const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d == null ? null : String(d).slice(0, 10));
const r2 = (v) => (v == null || !Number.isFinite(+v) ? null : Math.round(+v * 100) / 100);
const pctOf = (v) => (v == null ? null : r2(v * 100));
const clamp = (v, d, lo, hi) => { const n = Math.round(+v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dateArg = (v, name) => { if (v == null || v === "") return null; if (!DATE.test(v) || Number.isNaN(Date.parse(v))) throw new HttpError(400, `${name} must be a date like 2026-12-24`); return v; };
const istToday = (back = 0) => new Date(Date.now() + 5.5 * 3600e3 - back * 86400e3).toISOString().slice(0, 10);
const S = (description, extra = {}) => ({ type: "string", description, ...extra });
const N = (description, extra = {}) => ({ type: "integer", description, ...extra });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const REF = S("Stock, ETF or index: a symbol (RELIANCE, AAPL), a company name, or an XRayDar id. If the answer says it is ambiguous, call again with the id.");

export function createMcpTools({ pool, data, analysis, userdata, digests, news, newsTv, moodSvc = null, interviews = null, supply = null }) {
  /** One instrument, or a thrown list of candidates the assistant can choose from. */
  async function pick(ref, { country = null } = {}) {
    let c = await data.resolve(ref, 20);
    if (country) c = c.filter((x) => String(x.country).toLowerCase() === String(country).toLowerCase());
    if (!c.length) throw new HttpError(404, `no stock, ETF or index matches "${ref}"`);
    const exact = c.filter((x) => x.id === ref || x.symbol.toUpperCase() === String(ref).toUpperCase());
    const list = exact.length ? exact : c;
    if (list.length > 1) throw new HttpError(409, `"${ref}" matches more than one; call again with the id of the one you mean: ${list.slice(0, 8).map((x) => `${x.symbol} · ${x.name} · ${x.country} (id ${x.id})`).join("; ")}`);
    return list[0];
  }
  const indiaOnly = (sec, what) => { if (sec.country !== "India") throw new HttpError(422, `${what} cover Indian companies only; ${sec.symbol} is listed in ${sec.country}`); };

  const T = [];
  const tool = (name, scope, title, description, input, run) => T.push({ name, scope, title, description, input, run });

  // ------------------------------------------------------------------ finding things
  tool("search_instruments", "market", "Find a stock, ETF or index", "Find instruments by symbol or name. Use it first when a name could mean several companies.",
    obj({ query: S("Symbol or part of the name"), limit: N("How many, at most 20", { default: 8 }) }, ["query"]),
    async ({ query, limit }) => ({ rows: (await data.resolve(query, clamp(limit, 8, 1, 20))).map((x) => ({ id: x.id, symbol: x.symbol, name: x.name, country: x.country, exchange: x.exchange, type: x.assetClass, sector: x.sector })) }));

  // ------------------------------------------------------------------ one stock
  tool("get_stock", "market", "Stock analysis", "Everything XRayDar holds on one instrument after the latest nightly run: returns, moving-average state, RSI, relative strength, stage, volume, 52-week levels, fundamentals, scores, recent signals and links to its pages. Percent figures are already in percent.",
    obj({ stock: REF }, ["stock"]), async ({ stock }) => analysis.stock(stock));
  tool("compare_stocks", "market", "Compare two stocks", "Two instruments side by side on returns, trend, RSI, relative strength and fundamentals.",
    obj({ first: REF, second: REF }, ["first", "second"]), async ({ first, second }) => analysis.compare(first, second));
  tool("read_chart", "market", "Read a chart in plain words", "A plain-English description of one chart: trend, momentum, levels and patterns. It describes what is there and does not predict.",
    obj({ stock: REF, timeframes: { type: "array", items: { type: "string", enum: ["D", "W", "M", "Q", "Y"] }, description: "Which candles to read; default D and W" } }, ["stock"]),
    async ({ stock, timeframes }) => analysis.chartRead((await pick(stock)).id, { tfs: Array.isArray(timeframes) && timeframes.length ? timeframes : ["D", "W"] }));
  tool("open_chart_link", "market", "Link to a chart", "A link that opens a chart in XRayDar with the screen, period and comparison asked for. Give it to the person whenever an answer is about a chart.",
    obj({ stock: REF, screen: S("Which screen; default the Chart Lab", { enum: ["chart", "stock", "RSIMMA", "RSIACC", "RSCMMA", "RSCACC"] }), period: S("D, W, M, Q, Y or e.g. 18M"), second_period: S("Second window on the RSI / RSC screens"), compare_with: S("Benchmark or stock for the RSC screens"), style: S("candles, line, bar, ha, renko, kagi or pnf") }, ["stock"]),
    async (a) => analysis.chartLink({ ref: a.stock, screen: a.screen, tf: a.period, tf2: a.second_period, bench: a.compare_with, style: a.style }));
  tool("get_price_history", "market", "Price history", "Daily, weekly, monthly, quarterly or yearly candles, adjusted for splits and bonus issues. Closing prices only, never live ones.",
    obj({ stock: REF, period: S("Candle size", { enum: ["D", "W", "M", "Q", "Y"], default: "D" }), from: S("First date, YYYY-MM-DD"), to: S("Last date, YYYY-MM-DD"), limit: N("Most recent candles to return, at most 1000", { default: 250 }) }, ["stock"]),
    async ({ stock, period = "D", from, to, limit }) => {
      const sec = await pick(stock), f = dateArg(from, "from"), t = dateArg(to, "to");
      let b = await data.api.bars(sec.id);
      if (!b) throw new HttpError(404, `no stored prices for ${sec.symbol}`);
      if (period !== "D") b = aggregate(b, period);
      const rows = [];
      for (let i = 0; i < b.time.length; i++) if ((!f || b.time[i] >= f) && (!t || b.time[i] <= t)) rows.push([b.time[i], b.open[i], b.high[i], b.low[i], b.close[i], b.volume?.[i] ?? null]);
      const cut = rows.slice(-clamp(limit, 250, 1, 1000));
      return { instrument: { id: sec.id, symbol: sec.symbol, name: sec.name, currency: sec.currency }, period, candles: rows.length, returned: cut.length, columns: ["date", "open", "high", "low", "close", "volume"], rows: cut };
    });

  // ------------------------------------------------------------------ company accounts and events (India)
  tool("get_financials", "market", "Company accounts (India)", "Profit and loss, quarterly results, balance sheet, cash flow, ratios and shareholding for an Indian company from CMIE Prowess: the company alone (standalone), in ₹ crore.",
    obj({ stock: REF, section: S("Which part; default all of them", { enum: ["profit_loss", "quarterly", "balance_sheet", "cash_flow", "ratios", "shareholding", "dividends"] }) }, ["stock"]),
    async ({ stock, section }) => {
      const sec = await pick(stock); indiaOnly(sec, "These accounts");
      const raw = (await pool.query("select public.stock_financials($1::uuid) as j", [sec.id])).rows[0]?.j;
      const f = buildFinancials(raw);
      if (!f || f.empty) throw new HttpError(404, `no accounts are stored for ${sec.symbol}`);
      const t = f.tables || {}, p = f.prowess || {};
      const all = { profit_loss: t.pnl_annual, quarterly: t.pnl_quarterly, balance_sheet: t.balance_sheet, cash_flow: t.cash_flow, ratios: t.growth, shareholding: p.holding, dividends: p.dividends };
      const keep = section ? { [section]: all[section] ?? null } : Object.fromEntries(Object.entries(all).filter(([k, v]) => v && k !== "dividends"));
      return { company: { id: sec.id, symbol: sec.symbol, name: sec.name }, basis: "standalone, ₹ crore, CMIE Prowess", ...keep, notes: f.notes || [] };
    });
  tool("get_quarterly_results", "market", "Quarterly results (India)", "Quarterly results as filed with NSE, compared with the same quarter last year and the quarter before. Give a stock for its own history, or leave it out for everything filed recently.",
    obj({ stock: S("Company; leave out for the latest results of every company"), days: N("Without a company: filed in the last so many days, at most 60", { default: 7 }), limit: N("At most 100", { default: 40 }) }),
    async ({ stock, days, limit }) => {
      const sec = stock ? await pick(stock) : null; if (sec) indiaOnly(sec, "Results");
      const { rows } = await pool.query("select tas_results_since($1::date, $2::uuid) j", [sec ? "2000-01-01" : istToday(clamp(days, 7, 1, 60)), sec?.id || null]);
      const list = rows[0]?.j || [];
      return { source: "NSE filings", unit: "₹ crore; changes in %", total: list.length, rows: list.slice(0, clamp(limit, 40, 1, 100)).map((x) => { const c = resultCard(x); return { symbol: x.symbol, name: x.name, quarter: QTR(x.qe), filed: x.at, basis: x.cons ? "consolidated" : "standalone", what_happened: c.verdict.label, sales: c.revenue, sales_vs_year_ago_pct: c.revYoY, net_profit: c.pat, profit_vs_year_ago_pct: c.patYoY, operating_margin_pct: c.opm, eps: c.eps, notes: c.points, document: x.doc }; }) };
    });
  tool("get_company_filings", "market", "Company filings (India)", "What Indian companies told NSE: open offers, buybacks, mergers, orders won, credit ratings, management changes and more, each with its document. Newest first. The kind is read from the filing's words by fixed rules.",
    obj({ stock: S("Company; leave out for every company"), kind: S("Kind of filing", { enum: ["Acquisition", "Bonus / split", "Business update", "Buyback", "Credit rating", "Delisting", "Dividend / record date", "Insolvency", "Investor meet / press", "Large holding change", "Management change", "Merger / demerger", "New shares / fund raising", "Open offer", "Order won", "Other", "Results / board meeting", "Risk / legal", "Sale / closure"] }), search: S("Words that must appear in the filing"), days: N("Last so many days, at most 120", { default: 14 }), limit: N("At most 100", { default: 40 }) }),
    async ({ stock, kind, search, days, limit }) => {
      const sec = stock ? await pick(stock) : null; if (sec) indiaOnly(sec, "Filings");
      const { rows } = await pool.query(`select at::text at, symbol, name, cat kind, text, url document from tas_filing where at >= $1 and ($2::text is null or instrument_id::text = $2) and ($3::text is null or cat = $3)
          and ($4::text is null or text ilike '%' || $4 || '%') order by at desc limit $5`, [istToday(clamp(days, 14, 1, 120)), sec?.id || null, kind || null, search ? String(search).slice(0, 80).replace(/[%_\\]/g, "\\$&") : null, clamp(limit, 40, 1, 100)]);
      return { source: "NSE announcements", rows };
    });
  tool("get_big_deals", "market", "Bulk and block deals (India)", "Who bought or sold large blocks of an Indian share, from NSE's bulk and block deal files. Filter by company or by the buyer's or seller's name.",
    obj({ stock: S("Company"), party: S("Buyer or seller, e.g. a fund house or an investor's full name"), days: N("Last so many days, at most 365", { default: 30 }), limit: N("At most 100", { default: 50 }) }),
    async ({ stock, party, days, limit }) => {
      const sec = stock ? await pick(stock) : null; if (sec) indiaOnly(sec, "Deals");
      const { rows } = await pool.query(`select d::text date, kind, symbol, name, client party, side, qty shares, price, value_cr from tas_deal where d >= $1 and ($2::text is null or instrument_id::text = $2) order by d desc, value_cr desc nulls last`, [istToday(clamp(days, 30, 1, 365)), sec?.id || null]);
      const hit = party ? rows.filter((x) => nameMatches(x.party, party)) : rows;
      return { source: "NSE bulk and block deals", unit: "value in ₹ crore", total: hit.length, rows: hit.slice(0, clamp(limit, 50, 1, 100)) };
    });
  tool("get_events_calendar", "market", "Events calendar (India)", "Board meetings (including results dates) and corporate actions such as dividends, bonus issues, splits, rights and buybacks, by date.",
    obj({ stock: S("Company"), kind: S("board = board meetings, action = corporate actions", { enum: ["board", "action"] }), from: S("First date; default today"), to: S("Last date; default 30 days on"), limit: N("At most 200", { default: 80 }) }),
    async ({ stock, kind, from, to, limit }) => {
      const sec = stock ? await pick(stock) : null; if (sec) indiaOnly(sec, "Events");
      const { rows } = await pool.query(`select d::text date, case kind when 'board' then 'board meeting' else 'corporate action' end kind, symbol, name, cat about, text from tas_event where d between $1 and $2 and ($3::text is null or instrument_id::text = $3) and ($4::text is null or kind = $4) order by d, symbol limit $5`,
        [dateArg(from, "from") || istToday(), dateArg(to, "to") || istToday(-30), sec?.id || null, kind || null, clamp(limit, 80, 1, 200)]);
      return { source: "NSE", rows };
    });

  // ------------------------------------------------------------------ screening
  tool("list_screen_fields", "market", "Fields you can screen on", `Look up the field keys for screen_stocks. Always call this before using a field you have not seen. Groups: ${FIELD_GROUPS.join(", ")}.`,
    obj({ search: S("Words, e.g. 'rsi weekly' or 'market cap'"), group: S("One group") }),
    async ({ search, group }) => {
      const words = String(search || "").toLowerCase().split(/\s+/).filter(Boolean), g = String(group || "").toLowerCase();
      const hit = FIELDS.filter((f) => (!g || f.group.toLowerCase().includes(g)) && words.every((w) => `${f.key} ${f.label} ${f.group}`.toLowerCase().includes(w)));
      const st = await data.get();
      return { total: hit.length, fields: hit.slice(0, 80).map((f) => ({ key: f.key, label: f.label, group: f.group, type: f.type, ...(f.values ? { values: f.values } : {}) })), operators: [">", ">=", "<", "<=", "between", "is", "is not", "in", "contains", "is true", "is false", "is set", "is not set"],
        endings: "keys ending in D, W, M, Q, N, Y mean daily, weekly, monthly, quarterly, 9-month and yearly candles", countries: st.countries, sectors: st.sectors };
    });
  tool("screen_stocks", "market", "Screen stocks", "Find stocks that meet conditions, over about 30,000 instruments in 41 countries. Either write the question in plain English in `query`, or give exact `conditions` (keys from list_screen_fields). The answer says how it was read; check that before using it.",
    obj({
      query: S("Plain English, e.g. 'Indian IT stocks with weekly RSI above 60'"),
      conditions: { type: "array", description: "Exact conditions, all of which must hold", items: obj({ field: S("Field key"), op: S("Operator"), value: { description: "Number, text, or [low, high] for between" } }, ["field", "op"]) },
      country: S("Country, e.g. India or United States"), sector: S("Sector"), size: S("Market-cap size", { enum: ["Large", "Mid", "Small"] }), type: S("Kind of instrument", { enum: ["Stock", "ETF", "Index"] }),
      sort_by: S("Field key to order by"), order: S("asc or desc", { enum: ["asc", "desc"] }), show: { type: "array", items: { type: "string" }, description: "Extra field keys to show for each stock" }, limit: N("At most 100", { default: 25 }),
    }),
    async (a) => {
      if (!a.query && !a.conditions?.length && !a.country && !a.sector) throw new HttpError(400, "give a query, conditions, a country or a sector");
      const scope = Object.fromEntries(Object.entries({ country: a.country, sector: a.sector, cap: a.size, assetClass: a.type }).filter(([, v]) => v));
      const out = await analysis.screen({ query: a.query, conditions: a.conditions, scope, sort: a.sort_by ? { field: a.sort_by, dir: a.order || "desc" } : undefined, limit: clamp(a.limit, 25, 1, 100), columns: a.show });
      if (out.results) out.results = out.results.map(({ links: _l, ...x }) => x); // one link per row is enough
      return out;
    });

  // ------------------------------------------------------------------ markets
  tool("get_market_overview", "market", "Market overview", "How a market stands: index level and changes, how many shares rise and fall, share above their 50 and 200-day averages, new highs and lows, regime and which sectors lead.",
    obj({ market: S("India, United States, Global, any country (C:Japan) or region (R:Asia)", { default: "Global" }) }), async ({ market }) => analysis.market(/^(G|[RC]:)/.test(market || "G") || /^(india|us|usa|global|world|united states)$/i.test(market || "") ? market || "G" : `C:${market}`));
  if (digests?.briefText) tool("get_market_brief", "market", "Market brief", "The written daily or weekly market summary.", obj({ period: S("daily or weekly", { enum: ["daily", "weekly"], default: "daily" }) }),
    async ({ period }) => digests.briefText(period === "weekly" ? "weekly" : "daily"));
  tool("get_group_bands", "market", "GLOCOM / LOCOM bands", "Every industry or sector of a market, or every country, ranked by strength against its peers over 1 week, 6 months and 1 year, with its band and how its rank moved.",
    obj({ market: S("India, Global, or a country name", { default: "India" }), level: S("What to rank", { enum: ["industry", "sector", "country"], default: "industry" }), sessions_back: N("Compare the rank with so many sessions ago", { default: 5 }) }),
    async ({ market = "India", level = "industry", sessions_back }) => {
      const key = `${/^(g|global|world)$/i.test(market) ? "G" : `C:${market}`}|${level}`;
      const hist = await data.api.glocomGroups(key);
      if (!hist?.dates?.length) throw new HttpError(404, `no bands stored for ${key}; use India, Global or a country name exactly as list_screen_fields spells it (level country works with Global only)`);
      return { market, level, asOf: hist.dates.at(-1), returns_basis: "market-cap weighted, %", rows: allGroupRows(hist, clamp(sessions_back, 5, 1, 60)).map((x) => ({ rank: x.rank, of: x.of, group: x.name, band: x.label, colour: x.code != null ? glocomBand(x.code).name : null, stocks: x.n, return_1w: pctOf(x.w), return_6m: pctOf(x.m6), return_1y: pctOf(x.y), places_moved: x.jump, previous_band: x.prevLabel })) };
    });

  const MKT = { India: "India", US: "United States", Global: null };
  const inMarket = (st, market) => st.rows.filter((r) => r.sec.assetClass === "Stock" && !r.sec.dormant && (!MKT[market] || r.sec.country === MKT[market]));
  if (moodSvc) tool("get_market_mood", "market", "Market mood", "One reading from 0 to 100 of how widely a market is doing well, with its past six months: the average of the share of stocks above their 200-day average and the share whose weekly yellow averages (3 to 15) stand above the red ones (30 to 60). It describes the last close and is not a forecast.",
    obj({ market: S("Which stocks to count", { enum: ["nifty500", "india", "us", "global"], default: "nifty500" }) }),
    async ({ market = "nifty500" }) => {
      const m = await moodSvc.get(market), e = m.series.at(-1), step = m.series.filter((_, i) => (m.series.length - 1 - i) % 5 === 0);
      return { market, stocks: m.basis, asOf: e.d, mood: r2(e.mood), reading: MOOD_BANDS.find(([x]) => e.mood < x)[1], above_200_day_average_pct: r2(e.above), yellow_above_red_pct: r2(e.yellow), columns: ["date", "mood", "above_200_day_pct", "yellow_above_red_pct"], history: step.map((x) => [x.d, r2(x.mood), r2(x.above), r2(x.yellow)]) };
    });
  tool("get_industry_strength", "market", "Industry strength", "Every industry of a market scored 0 to 100, strongest first: half relative strength (the middle company's rank and the share of companies whose strength line is rising), half EPS growth against the other industries.",
    obj({ market: S("Market", { enum: Object.keys(MKT), default: "India" }), detail: S("Industries, or finer sub-industries (India and US)", { enum: ["industry", "finer"], default: "industry" }), min_size_usd: N("Leave out companies smaller than this, in US dollars", { default: 100000000 }) }),
    async ({ market = "India", detail = "industry", min_size_usd }) => {
      const st = await data.get(), min = clamp(min_size_usd, 1e8, 0, 1e13), by = !MKT[market] ? "gicsIndustryGroup" : detail === "finer" ? "subIndustry" : "industryGroup";
      const l = scoreIndustries(industryMap(inMarket(st, market).filter((r) => !min || capOf(r.sec) >= min), { by })).reverse();
      return { market, asOf: st.info.asOf, rows: l.map((x) => ({ industry: x.name, sector: x.sector, score: Math.round(x.score), companies: x.n, relative_strength: r2(x.rsPart), eps_growth_middle_pct: r2(x.eps), return_3m_middle_pct: r2(x.ret3M), above_200_day_average_pct: r2(x.above) })) };
    });
  tool("scan_chart_patterns", "market", "Scan for chart patterns", `Stocks showing a classical chart pattern on daily or weekly candles after the last nightly run. Patterns: ${Object.values(PATTERN_INFO).map((x) => x.label).join(", ")}. They are found by fixed rules and are not a forecast.`,
    obj({ market: S("Market", { enum: Object.keys(MKT), default: "India" }), timeframe: S("Candles", { enum: ["D", "W"], default: "D" }), pattern: S("Part of a pattern's name; leave out for all"), state: S("Only those that have broken out or down, or still forming", { enum: ["any", "broke up", "broke down", "forming"], default: "any" }), limit: N("At most 100", { default: 30 }) }),
    async ({ market = "India", timeframe = "D", pattern, state = "any", limit }) => {
      const st = await data.get(), want = String(pattern || "").toLowerCase().trim(), k = `chartPattern${timeframe}`;
      const hit = inMarket(st, market).filter((r) => { const t = String(r.flat[k] || "").toLowerCase(); return t && (!want || t.includes(want)) && (state === "any" || (state === "forming" ? t.includes("forming") : state === "broke up" ? r.flat[`chartPatternBreakUp${timeframe}`] === true : r.flat[`chartPatternBreakDown${timeframe}`] === true)); }).sort((a, b) => capOf(b.sec) - capOf(a.sec));
      return { asOf: st.info.asOf, found: hit.length, rows: hit.slice(0, clamp(limit, 30, 1, 100)).map((r) => ({ id: r.id, symbol: r.sec.symbol, name: r.sec.name, patterns: r.flat[k], return_1m_pct: r2(r.flat.ret1M), rs_rank: r2(r.flat.rsRank) })) };
    });
  if (analysis.peers) tool("get_peers", "market", "Peers", "A company beside the five companies closest to it in size in its own industry: P/E, return on equity and one-year return.",
    obj({ stock: REF }, ["stock"]), async ({ stock }) => { const s = await pick(stock); return analysis.peers(s.id); });
  if (interviews) tool("get_management_interviews", "market", "Management interviews and calls", "What company managements said: TV clips and investor-call transcripts filed with NSE, each marked Positive, Mixed or Negative with a summary, good points and problems where it has been read, and a list of the companies to look at right away with the reason. TV clips are judged by title and description only.",
    obj({ stock: S("One company; leave out for all"), tone: S("Only this tone", { enum: ["Positive", "Mixed", "Negative"] }), days: N("How far back, at most 365", { default: 14 }), limit: N("At most 60", { default: 25 }) }),
    async ({ stock, tone, days, limit }) => {
      const s = stock ? await pick(stock) : null, st = await data.get(), { items, note } = await interviews.list({ days: clamp(days, s ? 365 : 14, 1, 365), ids: s ? [s.id] : null });
      const facts = (x) => { const f = st.rowById.get(x.instrumentId)?.flat || {}; return { epsGrowth: f.epsGrowthYoY ?? null, aboveAvg: f.above200 ?? null }; };
      const rows = items.filter((x) => !tone || x.tone === tone).sort((a, b) => !!b.tone - !!a.tone);
      return { found: rows.length, look_right_away: lookNow(items, facts).slice(0, 10).map(({ item, why }) => ({ symbol: item.symbol, name: item.name, tone: item.tone, why })), rows: rows.slice(0, clamp(limit, 25, 1, 60)).map((x) => ({ date: iso(x.at instanceof Date ? x.at : String(x.at)), symbol: x.symbol, name: x.name, kind: x.kind, title: x.title, tone: x.tone || "not read yet", summary: x.summary || null, good_points: x.positives, problems: x.negatives, source: x.url })), note };
    });
  if (supply) tool("get_supply_chain", "market", "Supply chain map", "Who a company sells to and buys from, under headings, each marked confirmed (named in its own filing), possible (a web page or a memorandum) or unnamed. Only maps already made are returned; a new one is made in the app.",
    obj({ stock: REF }, ["stock"]), async ({ stock }) => {
      const s = await pick(stock), m = await supply.get(s.id), row = (l) => ({ name: l.other, group: l.group, status: l.status, what: l.what, source: l.source, url: l.url, date: l.date });
      return { company: m.name, symbol: m.symbol, made: m.run?.finishedAt || null, ...(m.run ? {} : { note: "No map has been made yet. Open Supply Chain Map in XRayDar and press Make the map." }), suppliers: m.links.filter((l) => l.side === "supplier").map(row), customers: m.links.filter((l) => l.side === "customer").map(row) };
    });

  // ------------------------------------------------------------------ indices and series
  tool("find_series", "indices", "Find an index or series", "Find GQ house indices (cap-weighted CW and equal-weighted EW), exchange indices in local currency or USD, commodities, bond yields and currencies.",
    obj({ query: S("e.g. 'India IT', 'gold', 'KOSPI', 'semiconductor'"), limit: N("At most 60", { default: 25 }) }, ["query"]),
    async ({ query, limit }) => {
      const n = clamp(limit, 25, 1, 60), words = String(query).trim().split(/\s+/).slice(0, 6).map((w) => `%${w.replace(/[%_\\]/g, "\\$&")}%`);
      const [a, b] = await Promise.all([
        pool.query(`select index_key key, name, family, ccy, last_date::text from tas_index where (name || ' ' || index_key) ilike all($1::text[]) order by length(index_key), index_key limit $2`, [words, n]),
        pool.query(`select symbol key, label name, category, currency, dates[array_length(dates, 1)]::text last_date from tas_extra_series where (label || ' ' || symbol) ilike all($1::text[]) order by length(label), symbol limit $2`, [words, n]),
      ]);
      return { rows: [...a.rows.map((x) => ({ ...x, kind: "GQ index" })), ...b.rows.map((x) => ({ ...x, kind: x.category || "series" }))].slice(0, n), next: "pass a key to get_series" };
    });
  tool("get_series", "indices", "History of an index or series", "The level by date of one index, commodity, yield or currency. Keys come from find_series.",
    obj({ key: S("Key from find_series, e.g. CW|USD|G"), from: S("First date"), to: S("Last date"), every: S("How often", { enum: ["day", "week", "month"], default: "week" }), limit: N("Most recent points, at most 1500", { default: 260 }) }, ["key"]),
    async ({ key, from, to, every = "week", limit }) => {
      const f = dateArg(from, "from") || "1900-01-01", t = dateArg(to, "to") || "2999-12-31";
      let name = key, pts = [];
      const ix = await pool.query(`select date::text d, level v from tas_index_series($1) where date between $2 and $3 order by date`, [key, f, t]).catch(() => ({ rows: [] }));
      if (ix.rows.length) { pts = ix.rows.map((x) => [iso(x.d), +x.v]); name = (await pool.query(`select name from tas_index where index_key = $1`, [key])).rows[0]?.name || key; }
      else {
        const { rows } = await pool.query(`select label, dates::text[] d, close from tas_extra_series where symbol = $1`, [key]);
        if (!rows[0]) throw new HttpError(404, `no series "${key}"; look it up with find_series`);
        name = rows[0].label; pts = rows[0].d.map((d, i) => [iso(d), +rows[0].close[i]]).filter(([d]) => d >= f && d <= t);
      }
      const id = every === "month" ? (d) => d.slice(0, 7) : every === "week" ? (d) => Math.floor((Date.parse(d) / 86400e3 + 3) / 7) : null;
      if (id) { const last = new Map(); for (const p of pts) last.set(id(p[0]), p); pts = [...last.values()]; } // the last point of each week / month
      const cut = pts.slice(-clamp(limit, 260, 1, 1500));
      return { key, name, every, points: pts.length, returned: cut.length, change_over_returned_pct: cut.length > 1 && cut[0][1] ? r2((cut.at(-1)[1] / cut[0][1] - 1) * 100) : null, columns: ["date", "level"], rows: cut.map(([d, v]) => [d, r2(v)]) };
    });

  // ------------------------------------------------------------------ futures and options (India)
  tool("get_option_chain", "deriv", "Option chain (India)", "The option chain of an NSE stock or index at the last stored close: volume, open interest, change in open interest, implied volatility and delta by strike, with put-call ratio, max pain and the strikes with the most open interest. End of day, not live.",
    obj({ underlying: S("NIFTY, BANKNIFTY or an F&O stock symbol"), expiry: S("Expiry date; default the nearest"), strikes: N("How many strikes around the price, at most 60", { default: 20 }) }, ["underlying"]),
    async ({ underlying, expiry, strikes }) => {
      const und = String(underlying).trim().toUpperCase();
      const { rows } = await pool.query(`select c.*, c.date::text as day, (select (d.files->>'v')::int from tas_fo_day d where d.date = c.date) as v from tas_fo_chain c where c.und = $1 order by c.date desc limit 1`, [und]);
      if (!rows[0]) throw new HttpError(404, `no stored option chain for ${und}; it must be an NSE F&O symbol`);
      const ch = enrichChain(decodeDay({ ...rows[0], date: rows[0].day }));
      const live = ch.expiries.filter((e) => e.rows.length), ex = expiry ? live.find((e) => e.expiry === expiry) : live[0];
      if (!ex) throw new HttpError(404, `no expiry ${expiry} for ${und}; stored: ${live.map((e) => e.expiry).join(", ")}`);
      const sum = (await pool.query(`select s from tas_fo_stats where und = $1 order by date desc limit 1`, [und])).rows[0]?.s || {};
      const k = clamp(strikes, 20, 2, 60), at = ex.rows.reduce((b, x, i) => (Math.abs(x.strike - ch.spot) < Math.abs(ex.rows[b].strike - ch.spot) ? i : b), 0), lo = Math.max(0, at - Math.floor(k / 2));
      const walls = oiWalls(ex, ch.spot);
      const hasVol = rows[0].v >= 4; // sessions read before version 4 held volume divided by the lot
      const leg = (l) => (l ? { price: l.px, ...(hasVol ? { volume: l.vol ?? null } : {}), oi: l.oi, oi_change: l.chgOi, iv_pct: pctOf(l.iv), delta: r2(l.g?.delta) } : null);
      return { underlying: und, date: ch.date, price: ch.spot, lot: ch.lot, expiry: ex.expiry, other_expiries: live.map((e) => e.expiry).filter((e) => e !== ex.expiry), put_call_ratio: r2(sum.pcrOi), max_pain: sum.maxPain ?? null, most_call_oi_above_price: walls.resistance, most_put_oi_below_price: walls.support, unit: "volume and open interest in contracts", rows: ex.rows.slice(lo, lo + k).map((x) => ({ strike: x.strike, call: leg(x.ce), put: leg(x.pe) })), note: "Prices, volume and open interest are published by the exchange. Implied volatility and delta are calculated (Black-76)." };
    });
  tool("list_fo_underlyings", "deriv", "F&O summary (India)", "Every NSE futures and options underlying at the last close: put-call ratio, implied volatility and its rank, open interest and its change.",
    obj({ symbols: { type: "array", items: { type: "string" }, description: "Only these; leave out for all" } }),
    async ({ symbols }) => {
      const want = (symbols || []).map((x) => String(x).toUpperCase());
      const { rows } = await pool.query(`select und, kind, date::text, s from tas_fo_stats where date = (select max(date) from tas_fo_stats) and (cardinality($1::text[]) = 0 or und = any($1)) order by und`, [want]);
      return { date: rows[0]?.date || null, oi_unit: "contracts", rows: rows.map(({ und, kind, s = {} }) => ({ underlying: und, kind, price: r2(s.spot), price_change_pct: pctOf(s.spotChg), lot: s.lot, put_call_ratio: r2(s.pcrOi), implied_volatility_pct: pctOf(s.atmIv), iv_rank_pct: pctOf(s.ivRank), iv_percentile: pctOf(s.ivPct), realised_volatility_20d_pct: pctOf(s.rv20), expected_move_pct: pctOf(s.expMovePct), max_pain: s.maxPain ?? null, strike_with_most_call_oi: s.callWall ?? null, strike_with_most_put_oi: s.putWall ?? null, futures_oi: s.futOi ?? null, futures_oi_change_pct: pctOf(s.futOiChgPct), nearest_expiry: s.nearExpiry ?? null })), note: "Prices and open interest are published by the exchange; the rest is calculated." };
    });

  // ------------------------------------------------------------------ funds, news, methods
  tool("search_mutual_funds", "market", "Mutual funds (India)", "Indian mutual funds and ETFs from AMFI: returns after costs, assets, expense ratio and NAV. Returns over one year are per year.",
    obj({ query: S("Fund name or fund house"), category: S("e.g. 'Small Cap', 'Flexi Cap', 'Gold ETF', 'Liquid'"), plan: S("Direct or Regular", { enum: ["Direct", "Regular"], default: "Direct" }), sort_by: S("Order", { enum: ["assets", "1Y", "3Y", "5Y", "10Y", "cost"], default: "assets" }), limit: N("At most 60", { default: 20 }) }),
    async ({ query, category, plan = "Direct", sort_by = "assets", limit }) => {
      const { rows } = await pool.query(`select code, amc, cat, name, fund, plan, is_etf, nav, nav_date::text, launch::text, fund_aum_cr, aum_period, ter, r1m, r3m, r6m, r1y, r3y, r5y, r10y, vol1y, dd1y from tas_mf_scheme where opt not in ('Payout', 'Other') and (plan = $1 or is_etf) and nav_date >= current_date - 20`, [plan]);
      const words = String(query || "").toLowerCase().split(/\s+/).filter(Boolean), c = String(category || "").toLowerCase();
      const hit = rows.map((x) => ({ ...x, ...mfCategory(x.cat) })).filter((x) => words.every((w) => `${x.name} ${x.fund} ${x.amc}`.toLowerCase().includes(w)) && (!c || `${x.group} ${x.sub}`.toLowerCase().includes(c)));
      const col = { assets: "fund_aum_cr", "1Y": "r1y", "3Y": "r3y", "5Y": "r5y", "10Y": "r10y", cost: "ter" }[sort_by] || "fund_aum_cr", up = sort_by === "cost" ? 1 : -1;
      hit.sort((a, b) => (a[col] == null) - (b[col] == null) || up * (a[col] - b[col]));
      return { source: "AMFI", unit: "assets in ₹ crore (average for the quarter); returns and cost in %", total: hit.length, rows: hit.slice(0, clamp(limit, 20, 1, 60)).map((x) => ({ code: x.code, fund: x.fund || x.name, house: x.amc, category: `${x.group}: ${x.sub}`, plan: x.is_etf ? "ETF" : x.plan, nav: x.nav, nav_date: x.nav_date, assets_cr: r2(x.fund_aum_cr), cost_pct: x.ter, r1m: r2(x.r1m), r6m: r2(x.r6m), r1y: r2(x.r1y), r3y: r2(x.r3y), r5y: r2(x.r5y), r10y: r2(x.r10y), volatility_1y: r2(x.vol1y), worst_fall_1y: r2(x.dd1y) })) };
    });
  if (news) tool("get_news", "market", "News headlines", "Latest business headlines from publishers' public feeds, with links. Headlines only; open the link for the article.",
    obj({ search: S("Words in the headline"), limit: N("At most 60", { default: 25 }) }),
    async ({ search, limit }) => { const n = await news.get({}), w = String(search || "").toLowerCase().split(/\s+/).filter(Boolean); const items = (n.items || []).filter((x) => w.every((k) => String(x.title).toLowerCase().includes(k))); return { total: items.length, rows: items.slice(0, clamp(limit, 25, 1, 60)).map((x) => ({ title: x.title, source: x.source, published: x.at ?? x.published ?? x.date ?? null, link: x.link ?? x.url })) }; });
  if (newsTv) tool("search_tv_news", "market", "Search TV news", "Search the live titles and recent clips of about 85 broadcasters' official YouTube channels. Titles and descriptions only: nothing said on air is transcribed.",
    obj({ query: S("Words to look for"), hours: N("Last so many hours", { default: 72 }) }, ["query"]), async ({ query, hours }) => newsTv.search({ q: query, hours: clamp(hours, 72, 1, 720), limit: 25 }));
  tool("explain_method", "market", "How a number is made", "Where XRayDar's data comes from, how each score or index is worked out, and what it cannot tell you. Use it before explaining a figure.",
    obj({ topic: S("e.g. 'technical rating', 'market cap', 'GQ indices'; leave out for the list") }),
    async ({ topic }) => {
      if (!topic) return { methods: METHODS.map((m) => ({ name: m.name, about: m.short })), sources: SOURCES.map((x) => x.what), limits: LIMITS };
      const w = String(topic).toLowerCase().split(/\s+/).filter((x) => x.length > 2), sc = (t) => w.filter((k) => t.toLowerCase().includes(k)).length;
      const best = (list, text) => list.map((x) => [sc(text(x)), x]).filter(([n]) => n > 0).sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, x]) => x);
      return { methods: best(METHODS, (m) => `${m.name} ${m.short}`).map(({ name, short, how }) => ({ name, about: short, how })), sources: best(SOURCES, (x) => x.what), limits: LIMITS };
    });

  // ------------------------------------------------------------------ the person's own lists (scope "personal")
  tool("get_my_watchlists", "personal", "My watchlists", "Your own watchlists. Give a name to see its stocks with returns, trend and RSI.",
    obj({ name: S("Watchlist name; leave out for the list of lists") }),
    async ({ name }, { user }) => {
      const lists = (await userdata.getDoc(user.id, "watchlists", {})) || {};
      if (!name) return { rows: Object.values(lists).map((l) => ({ name: l.name, stocks: (l.ids || []).length })) };
      const l = findWatchlist(lists, name);
      if (!l) throw new HttpError(404, `no watchlist called "${name}"; yours: ${Object.values(lists).map((x) => x.name).join(", ") || "none yet"}`);
      const st = await data.get();
      return { name: l.name, asOf: st.info.asOf, rows: (l.ids || []).map((id) => { const s = st.secById.get(id), f = st.rowById.get(id)?.flat || {}, m = l.meta?.[id] || {}; return { id, symbol: s?.symbol || null, name: s?.name || null, country: s?.country, sector: s?.sector, ret1D: r2(f.ret1D), ret1M: r2(f.ret1M), ret3M: r2(f.ret3M), ret12M: r2(f.ret12M), weekly_trend: f.mmaW, rsi_weekly: r2(f.rsiW), stage: f.stage, target: m.target ?? null, stop: m.stop ?? null, note: m.note || null }; }) };
    });
  tool("get_my_saved_items", "personal", "My saved screens, alerts, notes and own indices", "What you saved in XRayDar: screens with their conditions, alert rules, notes or your own indices. Read only.",
    obj({ kind: S("Which list", { enum: ["screens", "alerts", "notes", "custom_indices"] }) }, ["kind"]), async ({ kind }, { user }) => {
      const doc = { screens: "screens", alerts: "alerts.rules", notes: "notes", custom_indices: "customIndices" }[kind], v = await userdata.getDoc(user.id, doc);
      const list = Array.isArray(v) ? v : v && typeof v === "object" ? Object.entries(v).map(([k, x]) => (x && typeof x === "object" ? { key: k, ...x } : { key: k, value: x })) : [];
      return { kind, count: list.length, rows: list.slice(0, 100) };
    });
  tool("get_my_portfolio", "personal", "My portfolio", "Your own portfolio at the last stored closing prices: holdings, weights, cost, profit and sector split. Nothing can be changed from here.",
    obj({ name: S("Portfolio name; leave out for the list of portfolios") }),
    async ({ name }, { user }) => {
      const pfs = (await userdata.getDoc(user.id, "portfolios", [])) || [];
      if (!name) return { rows: pfs.map((p) => ({ name: p.name, currency: p.base || "INR", transactions: (p.txs || []).length, benchmark: p.benchmark || null })) };
      const low = String(name).trim().toLowerCase(), pf = pfs.find((p) => String(p.name).toLowerCase() === low) || pfs.find((p) => String(p.name).toLowerCase().includes(low));
      if (!pf) throw new HttpError(404, `no portfolio called "${name}"; yours: ${pfs.map((p) => p.name).join(", ") || "none yet"}`);
      const st = await data.get(), base = pf.base || "INR", sec = (ref) => st.secById.get(String(ref).replace(/^s:/, ""));
      const refs = [...new Set((pf.txs || []).map((t) => t.ref).filter(Boolean))], ids = refs.map((r) => r.replace(/^s:/, "")).filter((id) => st.secById.has(id));
      const from = (pf.txs || []).reduce((m, t) => (t.date < m ? t.date : m), istToday());
      const quoted = (ref) => parseOff(ref)?.ccy || sec(ref)?.currency || base; // as the share is quoted (pence for London), like the portfolio page
      const wanted = [...new Set([base, ...(pf.txs || []).map((t) => t.ccy).filter(Boolean), ...refs.map(quoted)].map((c) => majorCurrency(c).major))];
      const [bars, fx] = await Promise.all([data.api.barsMany(ids, istToday(400)), pool.query(`select currency, dates::text[] d, rate from tas_fx where currency = any($1)`, [wanted])]);
      const rates = new Map(fx.rows.map((x) => [x.currency, x])), noRate = new Set();
      const usd = (c, day) => { // US dollars for one unit, on or before the day
        const { major, divisor } = majorCurrency(c);
        if (major === "USD") return 1 / divisor;
        const x = rates.get(major); if (!x) return null;
        let lo = 0, hi = x.d.length - 1, k = 0; while (lo <= hi) { const m = (lo + hi) >> 1; if (iso(x.d[m]) <= day) { k = m; lo = m + 1; } else hi = m - 1; }
        return +x.rate[k] / divisor;
      };
      const fxAt = (c, day) => { if (!c || c === base) return 1; const a = usd(c, day), b = usd(base, day); if (a == null || !b) { noRate.add(c); return null; } return a / b; };
      const ledger = runLedger(pf.txs || [], { ccyOf: quoted, fxAt, cashAccount: pf.cashAccount === true });
      const h = holdings(ledger, { fxNow: (c) => fxAt(c, istToday()), quote: (ref) => { if (parseOff(ref)) return offQuote(ref, pf.txs); const b = bars.get(ref.replace(/^s:/, "")), n = b ? b.close.length : 0; return n ? { price: b.close[n - 1], prevClose: n > 1 ? b.close[n - 2] : null, currency: quoted(ref), date: b.time[n - 1] } : { currency: quoted(ref) }; } });
      const open = h.rows.filter((x) => x.open).sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0)), by = new Map();
      for (const x of open) if (x.weight != null) { const k = sec(x.ref)?.sector || "Not classified"; by.set(k, (by.get(k) || 0) + x.weight); }
      return {
        name: pf.name, currency: base, first_trade: from, prices: "last stored closing prices",
        totals: { value: r2(h.totals.value), invested: r2(h.totals.cost), cash: r2(h.totals.cash), unrealised: r2(h.totals.unrealised), realised: r2(h.totals.realised), dividends: r2(h.totals.dividends), last_day_change_pct: pctOf(h.totals.dayPct), positions: h.totals.positions },
        sectors: [...by].map(([sector, w]) => ({ sector, weight_pct: pctOf(w) })).sort((a, b) => b.weight_pct - a.weight_pct),
        holdings: open.map((x) => { const s = sec(x.ref), f = st.rowById.get(s?.id)?.flat || {}; return { id: s?.id || x.ref, symbol: s?.symbol || parseOff(x.ref)?.symbol || null, name: s?.name || parseOff(x.ref)?.name || null, sector: s?.sector || null, quantity: x.qty, average_cost: r2(x.avgCost), price: r2(x.price), price_date: x.priceDate, price_currency: x.currency, value: r2(x.mvBase), weight_pct: pctOf(x.weight), profit: r2(x.unrealBase), profit_pct: pctOf(x.unrealPct), ret1M: r2(f.ret1M), ret12M: r2(f.ret12M), weekly_trend: f.mmaW || null }; }),
        ...(h.totals.missingPrice.length ? { without_a_price: h.totals.missingPrice.map((r) => sec(r)?.symbol || r) } : {}), ...(noRate.size ? { without_an_exchange_rate: [...noRate] } : {}), ...(ledger.warnings?.length ? { warnings: ledger.warnings.slice(0, 10) } : {}),
      };
    });

  T.push(...editTools({ data, userdata, pick }));
  return T;
}

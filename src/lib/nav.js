import { titleCase } from "./titleCase.js";

// Left-menu structure: [group, [[page key, icon, label], ...]]. Shared by the menu and the Start page.
const NAV_RAW = [
  ["Overview", [["home", "★", "Start here"], ["stocks", "⌕", "Stock analysis"], ["market", "◎", "Command centre"], ["briefs", "✎", "Market briefs"], ["explorer", "⇣", "Top down explorer"], ["heatmap", "▦", "Heatmap"], ["xasset", "⊕", "Cross-asset"], ["newstv", "📺", "News TV"], ["telegram", "✉", "Link Telegram"]]],
  ["Indices", [["indices", "≋", "CW / EW indices"], ["ewcw", "⇋", "EW vs CW (EWCW)"], ["ww", "◔", "Weight Watcher"], ["indexsets", "▧", "GQ Index and US ETF Index"], ["etfperf", "◴", "ETF fund performance"], ["myindex", "✚", "My indices"]]],
  ["Charts", [["chart", "📈", "Chart lab"], ["screens/RSIACC", "∿", "RSIACC"], ["screens/RSCACC", "∿", "RSCACC"], ["screens/RSIMMA", "≡", "RSIMMA"], ["screens/RSCMMA", "≡", "RSCMMA"], ["brp", "⫶", "Basket relative (BRP)"], ["tiles", "▦", "Multi-tile screen"], ["orb", "◐", "Opening range and sessions"], ["workspace", "⊞", "Multi-chart workspace"], ["indicators", "ƒ", "Indicator library"]]],
  ["Discovery", [["scanners", "⌖", "Scanners"], ["rs", "↗", "Relative strength"], ["screener", "⚲", "Screener"], ["early", "◷", "Early-stage scanner"], ["imbeti", "◈", "IMB / ETI characteristics"], ["funnel", "▽", "Opportunity funnel"], ["rotation", "↻", "Sector rotation"], ["glocom", "◫", "GLOCOM / LOCOM"], ["gport", "▦", "GLOCOM category portfolios"], ["breadth", "▥", "Market breadth"], ["breadthan", "▤", "Breadth analyser (CCR)"]]],
  ["Research", [["scores", "★", "AI setup scores"], ["assistant", "✦", "GQ Agent (full page)"], ["backtest", "⟲", "Backtest & patterns"]]],
  ["Derivatives", [["dhome", "⧉", "Derivatives dashboard"], ["dchain", "⋮", "Option chain"], ["dfut", "⇉", "Futures & rollover"], ["dvol", "≈", "Volatility lab"], ["dstrat", "⟁", "Strategy builder"], ["drisk", "⚖", "Portfolio risk"], ["dexpiry", "⏱", "Expiry & events"], ["dunusual", "⚡", "Unusual activity"], ["dscreen", "⚲", "Derivatives screener"], ["dresearch", "⟲", "Derivatives research"]]],
  ["My work", [["alerts", "◉", "Alerts"], ["tasks", "☑", "Tasks"], ["portfolio", "₹", "Portfolio manager"], ["pms", "▣", "PMS"], ["watchlists", "☰", "Watchlists"], ["paper", "◈", "Practice portfolio"], ["notes", "✐", "Research notes"]]],
  ["Community", [["community", "💬", "GQ Chat"]]],
  ["Data", [["data", "⛁", "Data centre"], ["admin", "⚿", "People & access"]]],
];
/** Menu labels are shown in Title Case everywhere (menu, Start page, search, shortcuts). */
export const NAV = NAV_RAW.map(([g, items]) => [titleCase(g), items.map(([p, ic, l]) => [p, ic, titleCase(l)])]);

/**
 * Pages kept out of the menu, the Start page and shortcuts but still reachable by link, search or the agent.
 * newstv: broadcasters' streams until the commercial licence question is settled (Shankar Sir, Dec 2026).
 */
export const MENU_MINIMISED = new Set(["newstv"]);
/** Internal tools: in the menu for admins only (commercial users do not see them). */
export const ADMIN_ONLY = new Set(["admin", "data"]);

// Words that should also find a page from the top search box (the menu label and the page key are always searched).
const PAGE_WORDS = {
  stocks: "stocks stock search find look up symbol company name", home: "start home welcome", market: "market brief command centre center dashboard summary", explorer: "explorer top-down drill country sector industry", heatmap: "heatmap heat map treemap",
  xasset: "cross asset cross-asset bonds yields fx commodities", telegram: "telegram link bot", newstv: "news tv live television channels cnbc ndtv bloomberg republic video clips", indexsets: "index sets gq index us etf index fg etf index set", etfperf: "etf fund performance returns cagr drawdown benchmark aum", indices: "indices cw ew house index",
  ewcw: "ewcw ew cw equal weight cap weight participation", ww: "ww weight watcher weights", myindex: "my indices custom index",
  chart: "chart lab charts", "screens/RSIACC": "rsiacc rsi acc", "screens/RSCACC": "rscacc rsc acc", "screens/RSIMMA": "rsimma rsi mma", "screens/RSCMMA": "rscmma rsc mma",
  orb: "opening range orb breakout market sessions hours open close world markets", brp: "brp basket relative", tiles: "tiles multi tile multitile", workspace: "workspace multi chart multichart", indicators: "indicator library indicators",
  scanners: "scanners scanner scan", rs: "relative strength rs rsc", screener: "screener screen filter", early: "early stage scanner", imbeti: "imb eti characteristics", funnel: "funnel opportunity",
  rotation: "rotation sector rotation", glocom: "glocom locom", gport: "glocom portfolios category portfolios", breadth: "breadth market breadth advance decline", breadthan: "breadth analyser ccr reverse ccr",
  scores: "scores ai setup setups", assistant: "agent gq agent assistant ai chat", briefs: "briefs market briefs brief", backtest: "backtest patterns pattern library",
  dhome: "derivatives dashboard fno f&o", dchain: "option chain options", dfut: "futures rollover", dvol: "volatility lab iv", dstrat: "strategy builder", drisk: "portfolio risk", dexpiry: "expiry events", dunusual: "unusual activity", dscreen: "derivatives screener", dresearch: "derivatives research",
  alerts: "alerts alert notifications", tasks: "tasks todo", portfolio: "portfolio manager holdings", pms: "pms portfolio management system performance attribution risk factsheet nav", watchlists: "watchlists watchlist", paper: "practice portfolio paper trading", notes: "research notes notes",
  community: "community chat messages rooms gq chat whatsapp groups direct", data: "data centre data center health", admin: "people access admin users",
};
const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9& ]+/g, " ").replace(/\s+/g, " ").trim();
/** Pages that match what was typed, best first. exact = the text IS the page's label, key or one of its words. */
export function searchPages(q, hidden = () => false) {
  const s = norm(q);
  if (!s) return [];
  const toks = s.split(" ");
  const out = [];
  for (const [group, items] of NAV) for (const [p, , l] of items) {
    if (hidden(p)) continue;
    const label = norm(l), key = norm(p.replace("screens/", "")), words = norm(`${l} ${p.replace("screens/", "")} ${PAGE_WORDS[p] || ""}`).split(" ");
    const phrases = [label, key, ...(PAGE_WORDS[p] ? [norm(PAGE_WORDS[p])] : [])];
    const exact = label === s || key === s || (PAGE_WORDS[p] || "").split(/\s{2,}/).includes(s) || label.replace(/ \(.*\)$/, "") === s;
    const all = toks.every((t) => words.some((w) => w.startsWith(t) || (t.length > 2 && w.includes(t)))) || phrases.some((ph) => ph.includes(s));
    if (!all && !exact) continue;
    out.push({ page: p, label: l, group, exact, score: exact ? 0 : label.startsWith(s) ? 1 : label.includes(s) ? 2 : 3 });
  }
  return out.sort((a, b) => a.score - b.score);
}

/** One line per menu item: what it is for (Start page rows and the menu's hover bubbles). */
export const WHAT = {
  home: "This page. Nothing opens until you choose.",
  stocks: "Search any stock and open its analysis: Fundamental, Technical and Techno-Fundamental tabs on one page.",
  market: "One-screen summary of the world today: strength, breadth, sector rotation and the best setups.",
  explorer: "Start at a country, drill to sector, industry, sub-industry, then single stocks.",
  heatmap: "Every market as coloured tiles: green up, red down, size shows how big.",
  xasset: "Currencies, commodities, bonds and equities side by side.",
  indices: "Our own cap-weighted (CW) and equal-weighted (EW) indices for every country, sector and region.",
  ewcw: "Is the average stock (EW) beating the biggest stocks (CW)? Shows the gap over time.",
  ww: "Which stocks are gaining or losing weight inside their country-sector index.",
  myindex: "Build your own index from stocks you pick.",
  chart: "One big chart with drawing tools, indicators, your own formulas and replay.",
  "screens/RSIACC": "Analyst-style charts with plain averages: price and RSI rows, two timeframes side by side.",
  "screens/RSCACC": "The same with relative strength: how a stock does against a benchmark.",
  "screens/RSIMMA": "Analyst-style charts with the moving-average ribbon: price and RSI rows.",
  "screens/RSCMMA": "The ribbon charts on relative strength against a benchmark.",
  tiles: "Type a command such as top 8 US semiconductor companies and get a wall of charts.",
  workspace: "Several charts on one screen, linked together.",
  indicators: "Every indicator from the technical-analysis list: what it measures, how important it is, and where to chart or screen it.",
  scanners: "Ready-made lists: breakouts, new highs, turning trends.",
  rs: "Who is beating its market, sector or the world.",
  screener: "Type what you want in plain English, e.g. strongest weekly IT stocks.",
  early: "Stocks that are just starting a move.",
  imbeti: "The ten yes / no / unknown characteristics from the ETI project. Shown and filtered, never scored.",
  funnel: "Narrows the whole universe step by step down to a short list.",
  rotation: "Which sectors are leading, improving, weakening or lagging.",
  glocom: "Colour bands comparing a stock, industry or sector with its peers over 1 week, 6 months and 1 year.",
  breadth: "How many stocks sit above their averages; new highs and lows over time.",
  newstv: "Live TV news and past clips from about 85 broadcasters (CNBC-TV18, NDTV, Bloomberg, CNBC, Sky, Al Jazeera ...), watched here one at a time or on a video wall.",
  orb: "The high and low of the first 5 to 60 minutes after the open for any Indian or US stock (or a watchlist), whether price has closed outside it, plus which world markets are open now.",
  etfperf: "Every India and US ETF ranked on 1M to 10-year returns, CAGR since launch, volatility, drawdowns and the difference to its benchmark.",
  indexsets: "GQ Index and US ETF Index, the two index families from the workbook (GQ country / commodity sets and the US ETF baskets): charts, members and what is missing.",
  gport: "Back-test strong, weak and neutral GLOCOM baskets of indices / ETFs, rebalanced weekly or monthly, with editable weights.",
  breadthan: "CCR, OUP, RR, RRM, RRMK, TR and TRMK for an index and its parts over chosen periods.",
  scores: "AI setup scores: a 0-100 summary of the stored signals, not advice.",
  assistant: "Ask in plain English; it explains what the stored data shows.",
  briefs: "Daily and weekly written market summaries.",
  backtest: "How past signals and chart patterns actually played out.",
  dhome: "India futures and options at end of day: open interest, participants, rollover.",
  dchain: "Strikes, open interest and implied volatility for an expiry.",
  dfut: "Futures prices, rollover and open interest.",
  dvol: "Implied volatility, skew and term structure.",
  dstrat: "Build an options strategy and see its payoff.",
  drisk: "Risk of a derivatives portfolio: exposure, stress tests, value at risk.",
  dexpiry: "Expiry dates and events that matter for contracts.",
  dscreen: "Filter futures and options by your own rules.",
  dresearch: "Studies of how derivatives signals behaved in the past.",
  alerts: "Telegram and phone alerts on price moves and technical signals.",
  tasks: "Your to-do list inside the dashboard.",
  watchlists: "Your own stock lists with live prices, notes, targets and stops, sections and any column you like. Alerts and views can follow them.",
  pms: "Fund-style view of your portfolios: NAV, performance against a benchmark, risk, exposure, attribution, limits, factsheet and comparison.",
  portfolio: "Your real holdings: buys, sells and dividends, profit and loss, returns over time, risk, allocation and rebalancing.",
  brp: "Up to 30 stocks, ETFs or indices on one chart, all starting at 0% on the date you pick (Basket Relative Performance).",
  paper: "Practice trading with no real money.",
  notes: "Your private research notes.",
  admin: "Admins only: every account, its role, and whether its GQ Agent is on and what it may read.",
  telegram: "Link your Telegram once, then get charts and messages from XRayDar there and send them to other people.",
  community: "Chat rooms, message boards, group chats and direct messages, plus a Shared items tab: what people share with you (watchlists, screens, formulas, notes, layouts) and what you share. Send charts and files to other XRayDar users.",
  data: "Run history, data health and issues: is the data fresh and complete?",
};

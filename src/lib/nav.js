import { titleCase } from "./titleCase.js";

// Left-menu structure: [group, [[page key, icon, label, children?], ...]]. Shared by the menu and the Start page.
// A child is [key, icon, label]; its key may carry a query ("analysis?view=fa"), so it opens that page in a given mode.
// The main group follows the order Shankar Sir set (Dec 2026): Analysis Centre, Derivatives, Screener, Global Sky Eye,
// Macro, Heatmap (the whole heatmap dashboard, components/HeatmapHost.jsx), Your Portfolio Manager & Watchlist.
const NAV_RAW = [
  // "Start" and "Main" are drawn without a heading (Dec 9 2026 meeting): the items speak for themselves
  ["Start", [["home", "⌂", "Home"], ["learn", "◐", "Learn XRayDar"], ["market", "◎", "Central Command", [["market?m=C:India", "🇮🇳", "Indian Central Command"], ["market?m=C:United States", "🇺🇸", "US Central Command"], ["market?m=G", "🌐", "Global Central Command"]]]]],
  ["Main", [
    ["analysis", "⌕", "Analysis Centre", [["analysis?view=fa", "₹", "Fundamental"], ["analysis?view=ta", "📈", "Technical"], ["weinstein", "④", "Weinstein Stage & Mansfield RS"], ["analysis?view=tf", "◧", "Techno-Fundamental"], ["sectorfund", "▤", "Sector Fundamentals"], ["metrics", "ƒ", "Metric Builder"], ["sectors", "▤", "Sectoral (Coming Soon)"]]],
    ["dhome", "⧉", "Derivatives", [["dhome", "⧉", "Derivatives Dashboard"], ["dchain", "⋮", "Option Chain"], ["dfut", "⇉", "Futures & Rollover"], ["dvol", "≈", "Volatility Lab"], ["dstrat", "⟁", "Strategy Builder"], ["drisk", "⚖", "Portfolio Risk"], ["dexpiry", "⏱", "Expiry & Events"], ["dunusual", "⚡", "Unusual Activity"], ["dscreen", "⚲", "Derivatives Screener"], ["dresearch", "⟲", "Derivatives Research"]]],
    ["scanners", "⌖", "Screener", [["scanners", "⌖", "Pre-Built Screener"], ["screener", "⚲", "Create Your Own Screener"], ["signals", "⚡", "Daily Signals"], ["early", "◷", "Early-Stage Scanner"], ["rs", "↗", "Relative Strength"], ["imbeti", "◈", "IMB / ETI Characteristics"], ["grir", "▦", "GRIR (IMB Runs)"]]],
    ["funnel", "▽", "Global Sky Eye"],
    ["macro", "🌐", "Macro", [["macro?m=Global", "🌐", "Global"], ["macro?m=India", "🇮🇳", "India"]]],
    ["mktmacro", "📊", "Market Macro Analytics"],
    ["heatmap", "▦", "Heatmap"],
    ["portfolio", "₹", "Your Portfolio Manager & Watchlist", [["portfolio", "₹", "Your Portfolio Manager"], ["watchlists", "☰", "Watchlists"], ["pms", "▣", "PMS"], ["pmsledger", "▤", "PMS Ledger"], ["paper", "◈", "Practice Portfolio"]]],
  ]],
  ["Indices", [["idx", "≋", "Indices", [["idx?t=ex", "🏛", "Exchange Indices"], ["idx?t=gq", "≋", "GQ Indices"], ["indices", "⌗", "CW / EW Hierarchy & Weights"], ["indexsets", "▧", "GQ Index and US ETF Index"], ["ewcw", "⇋", "EW vs CW (EWCW)"], ["ww", "◔", "Weight Watcher"], ["etfperf", "◴", "ETF Fund Performance"], ["myindex", "✚", "My Indices & Baskets"]]]]],
  // Data (owner, 2026-12-11): a section of its own, everything coming soon, each for India / US / Global
  ["Data", [
    ["dmf", "⛃", "Mutual Funds", [["dmf?m=India", "🇮🇳", "India"], ["dmf?m=US", "🇺🇸", "US"], ["dmf?m=Global", "🌐", "Global"]]],
    ["histimport", "⇪", "Import Price History"],
    ["dmacro", "📊", "Macro Data", [["dmacro?m=India", "🇮🇳", "India"], ["dmacro?m=US", "🇺🇸", "US"], ["dmacro?m=Global", "🌐", "Global"]]],
  ]],
  // the remaining sections, each one dropdown (Shankar Sir, Dec 2026); clicking the parent opens its first page
  ["More", [
    ["briefs", "◫", "Markets", [["briefs", "✎", "Market Briefs"], ["xasset", "⊕", "Cross Asset Comparison"], ["explorer", "⇣", "Top Down Explorer"], ["rotation", "↻", "Sector Rotation"], ["timemachine", "⏪", "Market Time Machine"], ["glocom", "◫", "GLOCOM / LOCOM"], ["gport", "▦", "GLOCOM Category Portfolios"], ["rsgloloc", "⇅", "RS GloLoc Umbrella Strategy"], ["breadth", "▥", "Market Breadth"], ["breadthan", "▤", "Breadth Analyser (CCR)"], ["newstv", "📺", "News TV"]]],
    ["chart", "📈", "Charts", [["chart", "📈", "Chart Lab"], ["screens/RSIACC", "∿", "RSIACC"], ["screens/RSCACC", "∿", "RSCACC"], ["screens/RSIMMA", "≡", "RSIMMA"], ["screens/RSCMMA", "≡", "RSCMMA"], ["brp", "⫶", "Basket Relative (BRP)"], ["tiles", "▦", "Multi-Tile Screen"], ["orb", "◐", "Opening Range and Sessions"], ["workspace", "⊞", "Multi-Chart Workspace"], ["indicators", "ƒ", "Indicator Library"]]],
    ["scores", "✦", "Research", [["scores", "★", "AI Setup Scores"], ["research", "✍", "AI Research Report"], ["results", "₹", "India Results & Events"], ["filings", "🗎", "Company Filings & Big Deals"], ["interviews", "🎙", "Management Interviews"], ["aireads", "✎", "AI Company Reports"], ["supply", "⛓", "Supply Chain Map"], ["findco", "⌕", "Find Companies"], ["assistant", "✦", "GQ Agent (Full Page)"], ["backtest", "⟲", "Backtest & Patterns"], ["method", "ℹ", "How the Numbers Are Made"]]],
    ["alerts", "◉", "My Work", [["alerts", "◉", "Alerts"], ["tasks", "☑", "Tasks"], ["notes", "✐", "Research Notes"]]],
    ["community", "💬", "Community", [["community", "💬", "XRD Chat"], ["telegram", "✉", "Link Telegram"], ["finxray", "◈", "GQ FinXray"], ["connect", "⌁", "MCP Connector (Connect AI Apps)"]]],
  ]],
  // internal tools: never in the sidebar (owner, Dec 2026); admins open them from the account menu
  ["Admin", [["data", "⛁", "Data Centre"], ["admin", "⚿", "People & Access"]]],
  // drawn as a button near the top of the sidebar, not as a section
  ["Settings", [["settings", "⚙", "Settings"]]],
];
/** Sections drawn without a heading in the left menu (Dec 9 2026 meeting: no "Start" / "Main" labels). */
export const NO_HEADING = new Set(["Start", "Main"]);
/** Menu labels are shown in Title Case everywhere (menu, Start page, search, shortcuts). */
export const NAV_TREE = NAV_RAW.map(([g, items]) => [titleCase(g), items.map(([p, ic, l, kids]) => [p, ic, titleCase(l), kids ? kids.map(([k, i2, l2]) => [k, i2, titleCase(l2)]) : null])]);
/** Every reachable menu entry, parents and children, as [group, [[key, icon, label], ...]] (a child key that repeats its parent's is listed once). */
export const NAV = NAV_TREE.map(([g, items]) => {
  const seen = new Set(), out = [];
  for (const [p, ic, l, kids] of items) {
    // a parent that opens its own first page is listed under that page's own name (Markets -> Market briefs)
    const self = (kids || []).find(([k]) => k === p);
    if (!seen.has(p)) { seen.add(p); out.push([p, self ? self[1] : ic, self ? self[2] : l]); }
    for (const [k, i2, l2] of kids || []) if (!seen.has(k)) { seen.add(k); out.push([k, i2, kids && k.includes("?") ? `${l} · ${l2}` : l2]); }
  }
  return [g, out];
});
/** Page key of a menu key ("analysis?view=fa" -> "analysis"). */
export const navPage = (k) => String(k).split("?")[0];
/** Does a menu key match the route on screen? A key with a query matches only when every query value matches. */
export function navMatches(k, route) {
  const [page, qs] = String(k).split("?");
  const cur = route.page === "screens" ? `screens/${route.args[0] || "RSIMMA"}` : route.page;
  if (page !== cur && !(page === "analysis" && cur === "stocks")) return false;
  if (!qs) return true;
  return [...new URLSearchParams(qs)].every(([a, v]) => (route.query[a] || "") === v);
}

/**
 * Pages kept out of the menu, the Start page and shortcuts but still reachable by link, search or the agent.
 * newstv: broadcasters' streams until the commercial licence question is settled (Shankar Sir, Dec 2026).
 */
export const MENU_MINIMISED = new Set(["newstv"]);
/** Internal tools: in the menu for admins only (commercial users do not see them). */
export const ADMIN_ONLY = new Set(["admin", "data"]);
/** Never drawn in the sidebar or on the Start page, for anyone: admins reach them from the account menu. */
export const NOT_IN_MENU = new Set(["admin", "data"]);

// Words that should also find a page from the top search box (the menu label and the page key are always searched).
const PAGE_WORDS = {
  settings: "settings preferences customise customize theme sound notifications menu order hide features sidebar",
  analysis: "analysis centre center stock analysis stocks stock search find look up symbol company name etf index", sectors: "sector analysis sectors industries india us global market cap weighted sector performance", macro: "macro india global economy rates yields fx currency rupee dollar oil gold", idx: "indices index exchange nifty sensex s&p gq indices methodology weights", home: "start home welcome", market: "market brief command centre center dashboard summary", learn: "learn tutorial tour demo guide help how to training academy walkthrough", explorer: "explorer top-down drill country sector industry", heatmap: "heatmap heat map treemap",
  xasset: "cross asset cross-asset bonds yields fx commodities", telegram: "telegram link bot", connect: "connect ai apps mcp connector claude chatgpt cursor grok api key", finxray: "gq finxray alerts whatsapp telegram notifications gquants", newstv: "news tv live television channels cnbc ndtv bloomberg republic video clips", indexsets: "index sets gq index us etf index fg etf index set", etfperf: "etf fund performance returns cagr drawdown benchmark aum", mktmacro: "market macro analytics breadth narrow rally 200 day average dma nifty s&p participation month end", indices: "indices cw ew house index",
  ewcw: "ewcw ew cw equal weight cap weight participation", ww: "ww weight watcher weights", myindex: "my indices custom index basket baskets model portfolio",
  chart: "chart lab charts", "screens/RSIACC": "rsiacc rsi acc", "screens/RSCACC": "rscacc rsc acc", "screens/RSIMMA": "rsimma rsi mma", "screens/RSCMMA": "rscmma rsc mma",
  weinstein: "weinstein stage analysis mansfield relative strength rs stage 1 2 3 4 basing advancing topping declining 30 week sma breakout pullback 2a 2b top down",
  orb: "opening range orb breakout market sessions hours open close world markets", brp: "brp basket relative", tiles: "tiles multi tile multitile", workspace: "workspace multi chart multichart", indicators: "indicator library indicators",
  scanners: "scanners scanner scan pre-built screens prebuilt ready made", rs: "relative strength rs rsc", screener: "screener screen filter build your own screens custom screen", early: "early stage scanner", imbeti: "imb eti characteristics", grir: "grir imb runs graphical representation tord ipt ipots pfrf qfr sheet export", funnel: "funnel opportunity global sky eye skyeye",
  rotation: "rotation sector rotation", glocom: "glocom locom", gport: "glocom portfolios category portfolios", rsgloloc: "rsgloloc rs gloloc rs glo rs loc swws stocks within winning sectors umbrella glocom locom relative strength shankar", breadth: "breadth market breadth advance decline", breadthan: "breadth analyser ccr reverse ccr",
  scores: "scores ai setup setups", assistant: "agent gq agent assistant ai chat", briefs: "briefs market briefs brief", backtest: "backtest patterns pattern library",
  dhome: "derivatives dashboard fno f&o", dchain: "option chain options", dfut: "futures rollover", dvol: "volatility lab iv", dstrat: "strategy builder", drisk: "portfolio risk", dexpiry: "expiry events", dunusual: "unusual activity", dscreen: "derivatives screener", dresearch: "derivatives research",
  alerts: "alerts alert notifications", tasks: "tasks todo", portfolio: "portfolio manager holdings your portfolio manager", pms: "pms portfolio management system performance attribution risk factsheet nav", watchlists: "watchlists watchlist", paper: "practice portfolio paper trading", notes: "research notes notes",
  research: "ai research report equity report write report company analysis",
  results: "results quarterly results earnings result calendar board meeting ex-date dividend bonus split rights corporate actions season", signals: "daily signals signal feed today new highs breakouts oversold", sectorfund: "sector fundamentals median pe roe sector pe industry valuation", method: "methodology how numbers are made sources data method limits mistake correction about",
  interviews: "management interviews ceo cfo md call transcript concall conference call what management said tone", metrics: "metric builder custom formula own ratio kpi calculate accounts cagr", aireads: "ai reports walk the talk promises delivery guidance quarter deep dive earnings risk probe governance scan traits ipo drhp rhp prospectus breakdown ask sources cited answers", findco: "find companies business search what they make products themes theme business group groups house tata adani", supply: "supply chain map suppliers customers clients vendors who buys from",
  filings: "filings shareholding stake announcements special situations buyback open offer merger demerger delisting rights bonus split bulk block deals superstar investors nse", dmf: "mutual funds mf fund nav sip data", histimport: "import csv history older prices backfill upload index etf stock",dmacro: "macro data economy gdp inflation rates data series",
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
  home: "The home page: shortcuts to every part of the dashboard. Nothing opens until you choose.",
  settings: "Your dashboard settings: look, left menu order and what it shows, sounds and notifications, home page and features.",
  analysis: "Analysis Centre: search any stock, ETF or index and read it Fundamental, Technical or Techno-Fundamental (both together).",
  "analysis?view=fa": "Fundamental only: company, financial statements (P&L, balance sheet, cash flow), valuation and peers. No chart.",
  "analysis?view=ta": "Technical only: charts, indicators, technical rating and relative strength.",
  "analysis?view=tf": "Chart and financial results side by side.",
  weinstein: "Weinstein stage analysis with Mansfield relative strength: stage 1-4 on the weekly chart, market → sector → stock check, Stage 2A breakouts and 2B pullbacks, ranked.",
  sectors: "Every sector of India, the US or the world, with returns weighted by market cap, so larger companies count for more; also breadth and the leading stocks.",
  research: "AI Research Report: a written report on one company (snapshot, business, results, valuation, technicals, risks), drafted by the GQ Agent.",
  histimport: "Add older daily prices for a stock, index or ETF from a CSV or Excel file, beyond the ~20 years our data sources give.",
  results: "India Results & Events: every quarterly result as it is filed, the calendar of results and board meetings, and dividends, bonus issues, splits and rights.",
  signals: "Daily Signals: what turned up in the latest data, such as new highs, breakouts, strong results, high delivery and large deals.",
  sectorfund: "Sector Fundamentals: the middle company of every sector on P/E, return on equity, growth, margins and debt.",
  method: "Where every number comes from, how fresh it is, how it is worked out, what it cannot tell you, and how to report a mistake.",
  interviews: "Management Interviews: TV interviews and call transcripts of listed companies, with the tone, the good points and the problems of each.",
  findco: "Find Companies: search by what a company makes, open a theme such as defence or solar, or see a business group such as Tata together.",
  metrics: "Metric Builder: write your own figure from the lines of the accounts, compare companies on it, and rank a list by it.",
  aireads: "AI Company Reports: what management promised and delivered, the quarter in depth, risks, governance, IPO documents, and answers with sources.",
  supply: "Supply Chain Map: the named customers and suppliers of a company, each marked Confirmed or Possible with its source.",
  filings: "Company Filings & Big Deals: buybacks, mergers, open offers and other special situations, filings of your watchlist stocks, and who bought or sold large blocks.",
  dmf: "India's mutual funds: returns for every period, rank in category, assets, expense ratio, fund houses, comparison and a monthly-investment check. US funds have their own list.",
  dmacro: "Official economic series for India, the US and other large economies: growth, prices, interest rates, trade, jobs and confidence, as charts and a table to download.",
  "dmf?m=India": "Every open Indian mutual fund: returns, rank in its category, assets, cost, comparison.", "dmf?m=US": "About a hundred large US mutual funds: returns, assets, largest holdings, who holds a stock, comparison.", "dmf?m=Global": "Funds sold in the US that invest across the world: returns, assets, holdings by country.",
  "dmacro?m=India": "India's growth, inflation, factory output, jobs, trade, reserves, money and rates, with every past reading.", "dmacro?m=US": "US growth, inflation, jobs, wages, trade, money, confidence and rates, with every past reading.", "dmacro?m=Global": "One measure for many countries side by side: inflation, growth, rates, trade and more.",
  macro: "World interest rates, the dollar, commodities, bonds and the main indices in one place. India adds inflation, growth, factory output and the RBI rate.",
  "macro?m=India": "India's inflation, growth, factory output, bond yield, RBI rate, indices and the rupee.",
  "macro?m=Global": "World indices, US yields, the dollar, oil, gold and bonds, with the change over the period you pick.",
  idx: "Exchange indices (Nifty, Sensex, S&P 500 ...) and our GQ indices: levels, charts, weights and how each is built.",
  "idx?t=ex": "Indices published by the exchanges and index providers: level, returns and chart.",
  "idx?t=gq": "Our own GQ house indices: level, returns, chart, methodology and weights.",
  "market?m=C:India": "Indian Central Command: the Indian share market today.", "market?m=C:United States": "US Central Command: the US share market today.", "market?m=G": "Global Central Command: markets around the world today.",
  market: "A one-screen summary of the markets today: strength, breadth, sector rotation and the strongest setups.",
  explorer: "Start at a country, then open its sectors, industries and sub-industries, down to single stocks.",
  heatmap: "The full heatmap dashboard: India, US, Global, ETFs, indices, currencies, crypto and commodities as coloured tiles, down to one stock's chart and accounts.",
  learn: "Every page of XRayDar with a step-by-step demonstration, and a tick for the ones you have finished.",
  xasset: "Equities, bonds, commodities and currencies compared side by side.",
  indices: "Our own cap-weighted (CW) and equal-weighted (EW) indices for every country, sector and region.",
  ewcw: "Is the average stock (EW) beating the biggest stocks (CW)? Shows the gap over time.",
  ww: "Which stocks are gaining or losing weight inside their country-sector index.",
  myindex: "Build your own index, basket or model portfolio from stocks you pick, and see the shares an amount buys.",
  chart: "One big chart with drawing tools, indicators, your own formulas and replay.",
  "screens/RSIACC": "Analyst-style charts with plain averages: price and RSI rows, two timeframes side by side.",
  "screens/RSCACC": "The same with relative strength: how a stock does against a benchmark.",
  "screens/RSIMMA": "Analyst-style charts with the moving-average ribbon: price and RSI rows.",
  "screens/RSCMMA": "The ribbon charts on relative strength against a benchmark.",
  tiles: "Type a command such as \"top 8 US semiconductor companies\" to see a grid of their charts.",
  workspace: "Several charts on one screen, linked together.",
  indicators: "Every indicator from the technical-analysis list: what it measures, how important it is, and where to chart or screen it.",
  scanners: "Pre-Built Screener: ready-made lists such as breakouts, new highs and turning trends, checked against the latest data.",
  rs: "Which stocks are outperforming their market, their sector or the world.",
  screener: "Create Your Own Screener: combine any technical, fundamental or relative-strength conditions, or describe what you want in plain English, for example \"strongest weekly IT stocks\".",
  early: "Stocks that appear to be at the start of a new move.",
  imbeti: "The ten yes / no / unknown characteristics from the ETI project. Shown and filtered, never scored.",
  grir: "GRIR pages for IMB runs in one step: four charts with the TORD*, THE IPT, Return, IPOTS and PFRF boxes, the QFR table and the description, as PDF or PNGs.",
  funnel: "Global Sky Eye: narrows the whole global universe, step by step, down to a short list of stocks.",
  rotation: "Which sectors are leading, improving, weakening or lagging.",
  glocom: "Colour bands comparing a stock, industry or sector with its peers over 1 week, 6 months and 1 year.",
  breadth: "How many stocks sit above their averages; new highs and lows over time.",
  newstv: "Live TV news and past clips from about 85 broadcasters (CNBC-TV18, NDTV, Bloomberg, CNBC, Sky, Al Jazeera ...), watched here one at a time or on a video wall.",
  orb: "The high and low of the first 5 to 60 minutes after the open for any Indian or US stock (or a watchlist), whether price has closed outside it, plus which world markets are open now.",
  timemachine: "Market Time Machine: pick a past date and see the market as it stood that day, with no hindsight: index, breadth, sector leaders and any one stock. Then reveal what happened next.",
  mktmacro: "Market Macro Analytics: is the market's rise broad or narrow? Nifty 50, the S&P 500 or the world index at each month end against the share of stocks above their 200-day average.",
  etfperf: "Every India and US ETF ranked on 1M to 10-year returns, CAGR since launch, volatility, drawdowns and the difference to its benchmark.",
  indexsets: "GQ Index and US ETF Index, the two index families from the workbook (GQ country / commodity sets and the US ETF baskets): charts, members and what is missing.",
  rsgloloc: "RS GloLoc Umbrella Strategy, seven sub-strategies: every sector and country as Strong, Watch or Out each week, from its strength against its peers, with model weights and the back-test since 2010.",
  gport: "Back-test strong, weak and neutral GLOCOM baskets of indices / ETFs, rebalanced weekly or monthly, with editable weights.",
  breadthan: "CCR, OUP, RR, RRM, RRMK, TR and TRMK for an index and its parts over chosen periods.",
  scores: "AI setup scores: a 0-100 summary of the stored signals, not advice.",
  assistant: "Ask a question in plain English; the GQ Agent explains what the stored data shows.",
  briefs: "Daily and weekly written market summaries.",
  backtest: "How past signals and chart patterns performed in practice.",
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
  tasks: "Your task list inside the dashboard.",
  watchlists: "Your own stock lists with live prices, notes, targets and stops, sections and any column you like. Alerts and views can follow them.",
  pmsledger: "The PMS backend: enter and approve transactions, see cash and positions, approve NAV, issue units and accrue fees. Nothing can be edited; mistakes are reversed.",
  pms: "Fund-style view of your portfolios: NAV, performance against a benchmark, risk, exposure, attribution, limits, factsheet and comparison.",
  portfolio: "Your Portfolio Manager: your holdings, buys, sells and dividends, profit and loss, returns over time, risk, allocation and rebalancing.",
  brp: "Up to 30 stocks, ETFs or indices on one chart, all starting at 0% on the date you pick (Basket Relative Performance).",
  paper: "Practice trading without real money.",
  notes: "Your private research notes.",
  admin: "Admins only: every account, its role, and whether its GQ Agent is on and what it may read.",
  connect: "The MCP connector: plug Claude, ChatGPT, Cursor or another AI app into XRayDar, so it can answer with XRayDar's own numbers. Read only.",
  finxray: "GQ FinXray alerts: register once, then read the same alerts FinXray sends on WhatsApp and Telegram, inside XRayDar.",
  telegram: "Link your Telegram once, then get charts and messages from XRayDar there and send them to other people.",
  community: "Chat rooms, message boards, group chats and direct messages, plus a Shared items tab: what people share with you (watchlists, screens, formulas, notes, layouts) and what you share. Send charts and files to other XRayDar users.",
  data: "Run history, data health and issues: is the data fresh and complete?",
};

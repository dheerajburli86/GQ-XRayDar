// Left-menu structure: [group, [[page key, icon, label], ...]]. Shared by the menu and the Start page.
export const NAV = [
  ["Overview", [["home", "★", "Start here"], ["stocks", "⌕", "Stocks"], ["market", "◎", "Command centre"], ["briefs", "✎", "Market briefs"], ["explorer", "⇣", "Top-down explorer"], ["heatmap", "▦", "Heatmap"], ["xasset", "⊕", "Cross-asset"], ["newstv", "📺", "News TV"], ["telegram", "✉", "Link Telegram"]]],
  ["Indices", [["indices", "≋", "CW / EW indices"], ["ewcw", "⇋", "EW vs CW (EWCW)"], ["ww", "◔", "Weight Watcher"], ["indexsets", "▧", "GQ Index and US ETF Index"], ["etfperf", "◴", "ETF fund performance"], ["myindex", "✚", "My indices"]]],
  ["Charts", [["chart", "📈", "Chart lab"], ["screens/RSIACC", "∿", "RSIACC"], ["screens/RSCACC", "∿", "RSCACC"], ["screens/RSIMMA", "≡", "RSIMMA"], ["screens/RSCMMA", "≡", "RSCMMA"], ["brp", "⫶", "Basket relative (BRP)"], ["tiles", "▦", "Multi-tile screen"], ["orb", "◐", "Opening range and sessions"], ["workspace", "⊞", "Multi-chart workspace"], ["indicators", "ƒ", "Indicator library"]]],
  ["Discovery", [["scanners", "⌖", "Scanners"], ["rs", "↗", "Relative strength"], ["screener", "⚲", "Screener"], ["early", "◷", "Early-stage scanner"], ["imbeti", "◈", "IMB / ETI characteristics"], ["funnel", "▽", "Opportunity funnel"], ["rotation", "↻", "Sector rotation"], ["glocom", "◫", "GLOCOM / LOCOM"], ["gport", "▦", "GLOCOM category portfolios"], ["breadth", "▥", "Market breadth"], ["breadthan", "▤", "Breadth analyser (CCR)"]]],
  ["Research", [["scores", "★", "AI setup scores"], ["assistant", "✦", "GQ Agent (full page)"], ["backtest", "⟲", "Backtest & patterns"]]],
  ["Derivatives", [["dhome", "⧉", "Derivatives dashboard"], ["dchain", "⋮", "Option chain"], ["dfut", "⇉", "Futures & rollover"], ["dvol", "≈", "Volatility lab"], ["dstrat", "⟁", "Strategy builder"], ["drisk", "⚖", "Portfolio risk"], ["dexpiry", "⏱", "Expiry & events"], ["dunusual", "⚡", "Unusual activity"], ["dscreen", "⚲", "Derivatives screener"], ["dresearch", "⟲", "Derivatives research"]]],
  ["My work", [["alerts", "◉", "Alerts"], ["tasks", "☑", "Tasks"], ["portfolio", "₹", "Portfolio manager"], ["watchlists", "☰", "Watchlists"], ["paper", "◈", "Practice portfolio"], ["notes", "✐", "Research notes"]]],
  ["Community", [["community", "💬", "Community & chat"]]],
  ["Data", [["data", "⛁", "Data centre"], ["admin", "⚿", "People & access"]]],
];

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
  alerts: "alerts alert notifications", tasks: "tasks todo", portfolio: "portfolio manager holdings", watchlists: "watchlists watchlist", paper: "practice portfolio paper trading", notes: "research notes notes",
  community: "community chat messages rooms", data: "data centre data center health", admin: "people access admin users",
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

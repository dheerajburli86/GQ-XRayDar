// The demonstrations: one per page, a step per control, tab or section. Every page's own ⓘ text (help/pages.js) is the
// opening step, so these start with doing. One line per step:   target | action | title | words
//   target: what the step lights up (lib/guide/find.js); "hm:" = inside the heatmap's frame
//   action: click, toggle, pick, type ..., try, sort, zoom, choose, point (lib/guide/runner.js); "-" = worked out from what the thing is
// Ray does each one and puts it back, then the person has to do it before the next step opens.
// {sym} / {name} / {id} = the stock used in the demonstration. A demonstration never saves, deletes, buys, sends or
// generates anything; what it changes on your own charts (keep) is put back at the end.
// tests/guideTours.test.mjs: every menu page has one. When a page's controls change, change its lines here.
import { NAV } from "../nav.js";

const PAGE = { head: {}, src: String.raw`
@learn | learn
.learn-prog | - | How far you have come | The bar fills as you finish demonstrations. It is saved to your account.
.learn-item | - | One row per page | Show me how starts the demonstration. Open goes straight to the page.

@home | home
btn:Customise | toggle | Make it yours | Customise opens the controls to add, remove and rearrange everything on this page.
.home-w | point | Every box is a widget | Drag a widget by its title to move it. Drag any edge or corner to resize it.
.home-w .home-w-title | - | Titles and tools | Point at a widget to see its tools. Fit makes the box exactly as tall as what it holds.
^.side | point | The menu | Every section lives here. A plus sign opens the pages inside a section. Drag entries to put them in your own order.
^.topbar .cmd input | - | Search anything | Type a stock, a page or a question. Press Ctrl and K together from any page to jump here.
^.guide-btn | point | I'm always here | Press Guide me, or the ? key, whenever you want to go somewhere or see how something works.

@market | market?m=C:India
.mb-seg | - | Pick a market | India, the US, or the whole world. Everything on the page changes with it.
kpis | - | The day in one line | Returns, the mood of the market and how many stocks are above their own averages.
chart | - | The market's line | The solid view counts big companies more. The equal view treats every company the same. When they split, a few big names are doing the work.
h:Participation | - | Is everyone joining in? | The share of stocks above their 50 and 200 day averages. A rise with few stocks taking part is a weaker rise.
h:Sector strength | - | Strong and weak sectors | Each sector's return over several periods. Click a sector to open it.
h:Setup report || h:Top AI | - | Stocks worth a look | Names with the best technical set-ups today. It describes what the data shows. It is not advice.
btn:Download PDF | - | Take it with you | Saves this page as a PDF.

@analysis?view=fa | analysis?view=fa
.ac-mode.on || opt:Fundamental | - | Fundamental reading | This mode shows the business: accounts, valuation and similar companies. No price chart.
in:Search a stock | type {sym} | Find a company | Start typing a name or symbol. A list appears as you type.
.dropdown .it | pick | Choose it | Pick the right one from the list. Its page opens in this mode.
.stock-hero | - | The company at a glance | Name, sector, market value and the figures people quote most.
tab:Financial analysis | click | The accounts | Profit and loss, balance sheet and cash flow, year by year or quarter by quarter.
tab:Relative valuation | click | Against its peers | The same ratios for similar companies, so you can judge whether a price is high for this kind of business.
tab:Fundamentals charts | click | The accounts as pictures | Sales, profit, margins, debt and the price-to-earnings history drawn over time.
tab:Checks | click | Health checks | Red flags, scores for quality and distress, promoter pledge and delivery. Not available means we lack the input, not that it passed.

@analysis?view=ta | analysis?view=ta
opt:Technical | - | Technical reading | This mode shows the price side: charts, indicators, ratings and relative strength.
in:Search a stock | type {sym} | Find a stock | Start typing a name or symbol.
.dropdown .it | pick | Choose it | Its page opens with the chart first.
btn:Indicators | toggle | Open the indicator list | Every indicator is added from here.
.cl-ind select || lab:Select indicator | - | Pick an indicator | Choose one, change its settings if you like, then press Add to chart. Press the small cross on a chip to take it off again.
seg:Daily || seg:D | - | Change the candles | Each candle can be a day, a week, a month or longer. Longer candles hide the small noise.
chart | - | Read the chart | Move over it to read any candle. Scroll to zoom, drag to move back in time.
tab:Technical rating | click | The rating | About 30 indicators each vote bullish, bearish or neutral. You see the count and every vote behind it.
tab:Weinstein | click | The stage | Which of four stages the stock is in, and whether it is beating its market.

@analysis?view=tf | analysis?view=tf
opt:Techno | - | Both together | The chart on one side, the results on the other.
in:Search a stock | type {sym} | Find a stock | Start typing a name or symbol.
.dropdown .it | pick | Choose it | The page opens with both halves.
.tf-left || chart | - | Price on the left | The same chart as Technical, with all its indicators.
h:Financial results | - | Business on the right | Sales and profit by quarter or year, next to the price that reacted to them.
seg:Side by side | - | Your layout | Put the halves side by side or one under the other.

@stock | stock/{id}?view=tf
.stock-hero | - | Who this is | Name, sector, market value and the figures people quote most. About company tells you what it does.
.sv-bar | - | Three ways to read it | Techno-Fundamental, Fundamental or Technical. Each shows only what that way needs.
seg:1 chart | - | More than one chart | Two, three or four charts of the same stock side by side, each with its own candles.
btn:Indicators | toggle | Add an indicator | Opens the list. Choose one, set it up, press Add to chart.
chart | - | The chart | Scroll to zoom, drag to look back. The button at the top right saves it as a picture.
.returns-strip || .stock-hero || .page-head h1 | - | How it has done | Returns over every period in one row.
tab:Financial analysis | click | The accounts | Profit and loss, balance sheet and cash flow.
tab:Relative valuation | click | Its peers | Ratios of similar companies side by side.
tab:Technical rating | click | The technical count | How many indicators lean up, down or neither.
btn:Alert | - | Be told | Sets an alert on this stock, sent to your phone or Telegram.

@weinstein | weinstein
seg:India | - | Pick a market | Stages are worked out for India, the US and other countries.
kpis | - | Market first | The method starts at the top: is the market itself in a rising stage?
seg:Aligned | - | Ready lists | Stocks where market, sector and stock all agree, and lists for each stage.
table | - | The ranked list | Stage, strength against the market, and the latest breakout or pullback. Click a name to open it.
tab:One instrument | click | One stock in detail | The weekly chart with its 30-week average, the stage drawn on it, and every rule it passed or failed.
tab:Method | click | The rules | Exactly how each stage is decided.

@sectorfund | sectorfund
seg:Sectors | - | Sectors or industries | Industries are smaller groups inside a sector.
lab:Company size | - | Leave out the tiny ones | Very small companies can bend a sector's figures.
table | - | The middle company | Half the sector is above each figure and half below. Use it as the usual level when you judge one stock. Click a row for its companies.

@metrics | metrics
lab:Start from | - | Start from a ready one | Return on equity, cash turned from profit and more.
seg:Years | - | Years or quarters | Some figures are filed only once a year.
in:Name of the metric | - | Give it a name | A saved metric stays in your account.
in:Add a company | - | Compare companies | Up to six on one chart.
lab:Rank a list | - | Rank a list | See which company comes first on your own figure.

@sectors | sectors
.coming-soon || title | - | Coming soon | Sector performance weighted by company size is on its way. Until then use Sector Fundamentals or the Top Down Explorer.

@dhome | dhome
.legend-note | - | Which day this is | Futures and options data comes after each session closes. The live strip updates in market hours.
tab:Price & OI | click | Price and open interest | Open interest is the number of contracts still open. Price up with more contracts means new money is coming in.
tab:Sector OI | click | By sector | Where futures positions are growing or shrinking.
tab:Ban list | click | The ban list | Stocks where the exchange has stopped new positions because too many contracts are open.
tab:Participant | click | Who holds what | Foreign funds, Indian funds, brokers and retail clients, long and short.

@dchain | dchain
.content select | try | Choose what to trade | Pick the index or stock, on NSE, BSE, commodities or currency.
lab:Expiry | - | Choose the expiry | The date the contracts end.
tab:Chain | click | The chain | Calls on the left, puts on the right, strike prices in the middle. Longer bars mean more open contracts.
.chain .atm || table | - | The money line | The highlighted row is the strike nearest today's price.
tab:OI profile | click | Open interest as a picture | Tall bars show strikes with many open contracts, which traders often watch as levels.
tab:Multi-expiry | click | Several expiries | The same view across dates.
tab:Greeks | click | Sensitivities | How option prices react to price, time and volatility. These rest on stated assumptions.
tab:History | click | Looking back | Any earlier session we have stored.

@dfut | dfut
kpis | - | Price now and later | The futures price against the share price. The gap is called the basis.
tab:Contracts | click | Every contract | Near, next and far month with their open interest.
tab:Rollover | click | Rollover | How many positions moved to the next month as expiry came close.
tab:Continuous | click | One long line | Months joined together, so you can see years of futures prices.
tab:Cash-futures | click | Price gaps | Where futures and shares are furthest apart, after interest and dividends.

@dvol | dvol
tab:Smile | click | The smile | Implied volatility by strike. It shows which side people pay more to protect.
tab:Surface | click | Across time | The same, over every expiry.
tab:Realised | click | What really happened | How much the price actually moved, against its own past.
tab:IV rank | click | High or low? | Where today's volatility sits in its own one-year range.
tab:Pricing | click | Price an option | Change an input and see how the theoretical price moves.

@dstrat | dstrat
lab:Template | - | Start from a template | Ready strategies such as a bull spread or an iron condor.
btn:+ Leg | - | Or build your own | Each leg is one option or future you buy or sell.
chart | - | The payoff | Profit or loss at each price on expiry day. The second line is today.
h:Position Greeks || h:Greeks now | - | What moves it | How the whole position reacts to price, time and volatility.
tab:Monte Carlo | click | Thousands of futures | Random price paths show how often it would have made money. A model, not a forecast.
tab:Compare | click | Side by side | Put two or more strategies next to each other.
tab:My positions | click | What you saved | Positions you track. They are records only: nothing is sent to a broker.
tab:Trade journal | click | Learn from trades | Notes and patterns from your own record.

@drisk | drisk
kpis || .empty | - | Your exposure | Add positions in the Strategy Builder first. Their combined risk then shows here.
tabs || .empty || .content .card | - | Each kind of risk | What-if prices, bad-day losses, hedges, size and limits.

@dexpiry | dexpiry
kpis | - | The countdown | Days left, and the range the options are pricing in.
tab:War room | click | Levels into expiry | Strikes with the most open contracts, and how option value melts as the date comes near.
tab:Catalyst | click | What is coming | Dates that may move the price.
tab:Implied vs | click | Priced against real | How far options expected the price to move, and how far it did.

@dunusual | dunusual
tab:Market-wide | click | What stands out | Contracts trading far more than usual.
tab:By contract | click | One contract at a time | Sort by volume, open interest or price change.

@dscreen | dscreen
tab:Preset | click | Ready scans | Pick a scan and the list fills at once.
tab:Build | click | Your own scan | Add conditions one by one.
tab:Saved | click | Keep and be told | Saved scans can send you an alert when a new name appears.
tab:Confluence | click | Do the signals agree? | Where chart and derivatives signals point the same way, and where they clash.

@dresearch | dresearch
tab:Signal backtest | click | Did it work before? | How a derivatives signal behaved in stored history. Press Run to start.
tab:Participants | click | Watching the big players | How the index moved after each group's positions changed.
tab:Forecast | click | Keeping score | Whether our probabilities came true as often as they said.

@scanners | scanners
seg:All markets | - | Pick a market | All markets, India, the US or the rest of the world.
.scanner-tabs | - | Pick an idea | Each button is a ready-made list, such as new highs, breakouts or oversold.
seg:Daily | - | Pick the candle | A signal on weekly candles is slower but steadier than on daily ones.
lab:Sector | - | Narrow it down | By sector, size, type, or only stocks on your watchlist.
table | - | The list | Every stock that fits right now. Click a name to open it, a heading to sort, the plus to add it to a watchlist.

@screener | screener
.add-crit | - | Pick your conditions | Each button opens a group: valuation, growth, momentum, volume and more.
lab:Preset | - | Or start from a ready screen | Choose one, then change it.
seg:Match all | - | All or any | Match all needs every condition. Match any needs just one.
lab:Country | - | Where to look | Region, country, sector and company size.
table | - | The answer | Updates as you change conditions. Add any extra column you want to see.
in:Screen name | - | Keep it | Give it a name and save. A saved screen can also send you alerts.
.scan-lib || btn:Open the library | - | The scan library | Hundreds of single conditions with live counts, ready to combine.

@signals | signals
.mb-seg | - | Pick a market | India, the US or the world.
lab:Only my stocks | - | Just yours | Show only stocks on your watchlists.
.content .card | point | One card per event | New highs, breakouts, strong results, large deals. The rule is written under each title.

@early | early
.itree | choose | Choose the ground | Click through markets and sectors to decide where to look.
seg:Rank by | - | Decide what matters | Rank by the combined, technical or fundamental score, or by stage.
table | - | New moves | Stocks that look close to the start of a trend, with the evidence for each.

@rs | rs
tab:Stock ranking | click | Strongest stocks | Ranked by how far they beat their country, sector or the world.
lab:Benchmark | - | Beat what? | Choose what each stock is measured against.
tab:Sector | click | Strongest groups | The same for sectors and countries.
tab:Pair matrix | click | One against another | Every pair in a grid, so you can see who is beating whom.
tab:RSC signals | click | Turning points | Where strength against the market has just changed direction.

@imbeti | imbeti
.content .card || .empty | - | Ten questions | Each company has ten characteristics answered yes, no or unknown.
table || .content select || .content .card | - | Filter, don't rank | Pick the answers you want. There is no score here on purpose.

@grir | grir
tab:Build | click | Build the pages | Upload a list, search a stock, or paste the details.
h:Upload | - | From your own file | Excel, CSV or PDF. The page says what it read and what is missing.
lab:Sheet layout | - | Choose the layout | How the charts and tables sit on the sheet.
btn:Preview | - | Look first | See the sheet before you download it as PDF or pictures.
tab:Company descriptions | click | The words | Descriptions used on the sheets.

@funnel | funnel
seg:Global | - | Where to start | The whole world, the US or India.
h:1 | - | Step 1 | The strongest regions come out on top.
h:2 | - | Step 2 | Then the strongest countries inside them.
h:3 | - | Step 3 | Then sectors, then industries. Click a row to choose your own path.
h:5 || h:4 | - | The shortlist | The stocks left at the end of the funnel.
btn:Reset | point | Start again | Returns to the automatic path.

@macro | macro?m=Global
.mb-seg | - | India or the world | Two views of rates, currencies and commodities.
.macro-tile || .coming-soon | - | The latest figures | Each box shows the latest level and how much it changed.

@mktmacro | mktmacro
tab:Industry map | click | Industry by industry | Bigger tiles have more companies. Green is stronger.
tab:Market mood | click | One reading | How many stocks are doing well, from 0 to 100.
tab:One picture | click | All in one | Save it as a picture to share.
tab:Index against | click | The index view | Back to the index and breadth.
seg:India | - | Pick a market | India, the US or the world.
seg:200-day | - | Pick the average | The 200-day average is the usual line between a rising and a falling stock.
chart || .empty | - | Index against breadth | One line is the index. The other is the share of stocks above their average. If the index rises while the second falls, fewer stocks are holding it up.
lab:Stocks with market cap | - | Which companies count | Leave out the small ones if you like.

@heatmap | heatmap
hm:.fx-nav | try | Pick a market | India, the US, the world, then funds, indices, currencies, the scanners, crypto and commodities.
hm:.fx-seg | try | Pick the period | From one day to everything we hold. Every colour and every order on the page follows it.
hm:.fx-ctrls .fx-seg:nth-of-type(2) | try | Tiles or a table | The table puts every period side by side and sorts by any column.
hm:.fx-cap-presets | try | Company size | Mega to nano. Everything below then counts only companies of that size. Press the same size again to clear it.
hm:.fx-cap-slide | try | Or drag the size | Set your own smallest and largest company. You can also type both numbers in the boxes.
hm:.fx-sizer | try | Bigger or smaller tiles | One slider for every tile. Reset brings back the normal size.
hm:tile:Sectors | pick | Open the sectors | Each folder is one way to split the market: sectors, industries, funds, indices or every stock.
hm:.fx-folders .fx-tile | pick | Open one sector | The colour is the sector's average move, counting big companies more. The line below it says how many rose and fell.
hm:.fx-tiles .fx-tile | point | Its stocks | Best first. Green rose, red fell, and a deeper colour is a bigger move.
hm:.fx-rail.left .fx-rail-list | choose | Go to a neighbour | The other sectors are on the left, so you can move across without going back.
hm:.fx-tiles .fx-tile | pick | Open a stock | Press any tile for its own page.
hm:.fx-dtop | point | One stock | The colour is today's move. The buttons at the top go to the one before and the one after.
hm:.fx-chart | zoom | Its chart | Scroll to zoom. Click two days to measure the move between them.
hm:.fx-kv | point | Key figures | Market value, today's range, the year's high and low, and volume on each exchange.
hm:.fx-rets | point | Every return | One box for each period, in the same colours as the tiles.
hm:.fx-fin-toggle | try | The accounts | Profit and loss, balance sheet and cash flow. Yearly or by quarter.
hm:btn:← Back | pick | Back to the tiles | You return to where you were.
hm:.fx-crumbs button | pick | Up to the top | The path above the tiles takes you back to any level.
hm:tile:ETFs | pick | Funds and indices | The same idea for funds and for indices: a group first, then what is inside each one.
hm:.fx-rail.right .fx-rail-list | choose | Look another way | The other views of this market are on the right.
hm:nav:Technical Analysis | pick | The scanners | Averages, RSI, MACD and other scans over every market, ready to filter.
hm:nav:Global | pick | The world | Pick a country first. Its stocks, funds and indices open in the same way.
hm:nav:India | pick | Back to India | Green dots beside a market mean it is open now.
hm:.fx-search-trigger | pick | Search everything | Any stock, fund, index, sector or industry. Ctrl and K together open it from anywhere.
hm:.fx-pal-in input | type {sym} | Type a name | Results appear as you type. The chips above them narrow it to one market or one kind.
hm:.fx-pal-row | pick | Open a result | Its own page opens at once. That is the whole dashboard, and it stays where you leave it.

@portfolio | portfolio
lab:Portfolio | - | Your portfolios | Keep as many as you like. Pick one here.
btn:＋ New portfolio | - | Start one | Then add trades by hand, or import your broker's file.
kpis | - | Where you stand | Value, today's change, profit so far and your yearly return.
tab:Holdings | click | What you own | Every holding with cost, value and profit. Fin, Val, Peers and Tech open a stock without leaving the page.
tab:Performance | click | Against a benchmark | Your return next to an index, with deposits and withdrawals taken out.
tab:Risk | click | How bumpy it was | Swings, the deepest fall, and how much you could lose on a bad day.
tab:Allocation | click | Where the money sits | By stock, sector, country and currency.
tab:Income | click | Dividends and gains | What you were paid and what you booked.
tab:Costs | click | Costs, tax and TDS | Say who the client is, set the brokerage, and see the year's charges, tax and TDS.
tab:Transactions | click | Every trade | Add, correct or import trades here.
tab:Rebalance | click | Back to target | Set target weights and see what to buy or sell to reach them.
tab:Trailing stops | click | Protect a gain | A stop that only moves up. It can send you an alert. It never sells for you.
tab:X-ray | click | Look inside | What your funds and stocks add up to underneath.
tab:Quality | click | The businesses you own | Growth, margins and valuation of the whole portfolio, weighted by holding.
tab:Charts | click | All your charts | Every holding as a chart, and indicators on the portfolio itself.
tab:Compare | click | Side by side | Your portfolios, mutual funds and indices over any dates.
tab:All assets | click | Everything you own | Add mutual funds, AIFs, deposits, gold and property.
tab:Interviews | click | What management says | Recent calls and interviews of the companies you own.
tab:Time machine | click | Any past day | Your portfolio as it stood on a date you pick.

@watchlists | watchlists
btn:＋ New watchlist | - | Make a list | Give it a name and add stocks. There is no limit.
in:Add a stock | - | Add stocks | Search one by one, or paste a list of symbols.
tab:List | click | The list | Live prices, your target, stop, notes and flags.
tab:Tiles | click | As colours | The same list as tiles.
tab:Exposure | click | What it leans on | The sectors and countries in the list, and what signals its stocks show.
tab:Columns | click | Your columns | Add any figure from the screener as a column.
btn:🔔 Alerts || btn:Alerts | - | Be told | Big moves, targets, stops, new highs, results and filings for the whole list.

@pms | pms
lab:Fund | - | Choose a portfolio | One, or all of them together.
tab:Dashboard | click | One-page view | Value, return, risk and the largest holdings.
tab:Performance | click | Returns | By month, by year and rolling, against the benchmark.
tab:Risk | click | Risk | Falls, swings and possible losses.
tab:Holdings | click | Holdings | Weights and what each added.
tab:Exposure | click | Exposure | By sector and country, and how many days it would take to sell.
tab:Attribution | click | What helped, what hurt | Which holdings and sectors made the difference.
tab:Limits | click | Your limits | Set the most you want in one stock or sector. You are told when one is passed.
tab:Factsheet | click | A page to share | Print it or download it.

@pmsledger | pmsledger
tab:Transactions | click | Record a trade | Every entry waits for approval. A mistake is reversed, never edited.
tab:Cash | click | The cash book | Money in, money out and what is left.
tab:Positions | click | What is held | Worked out from approved entries only.
tab:NAV | click | The value per unit | Calculated, checked, then approved.
tab:Units | click | Investors | Units issued and redeemed.
tab:Fees | click | Fees | Management and performance fees as they build up.
tab:Audit | click | Who did what | A permanent record of every action.

@paper | paper
kpis | - | Practice money | You start with pretend cash. Nothing here is real.
in:Search stock | - | Pick something | Any stock or index.
lab:Shares | - | How many | Type a number, then press Buy or Sell. It fills at the stored price.
btn:Futures | click | Options too | Practise with futures and options.

@idx?t=ex | idx?t=ex
tab:Exchange indices | click | The famous ones | Nifty, Sensex, S&P 500 and the rest.
seg:India | - | Pick a market | India, the US or the world.
table | - | Levels and returns | Click an index for its chart.

@idx?t=gq | idx?t=gq
tab:GQ indices | click | Our own indices | Built by GQuants for countries, sectors and sizes.
table | - | Pick one | See its level, how it is built and what is in it.

@indices | indices
seg:All | - | Two ways to weigh | CW counts big companies more. EW counts every company the same.
.itree | choose | The tree | World, then region, country, sector. Click a plus to open a branch.
tab:Chart | click | Its history | From 2010 where prices exist.
tab:Constituents | click | What is inside | Every member and its weight.
tab:Provenance | click | How it was built | The rules and the date of the last calculation.

@indexsets | indexsets
tab:GQ Index | click | GQ sets | Groups of countries, commodities and assets.
tab:US ETF Index | click | ETF sets | The same idea, made from US funds.
.content .card || .empty | - | Members and gaps | Every member is listed, and any we have no prices for is named.

@ewcw | ewcw
seg:Drill-down | - | Pick a market | Use the tree, or see everything in one table.
chart | - | The gap | Rising: the average company is beating the giants. Falling: the giants are leading.
h:Broadening | - | Where it is widening | Markets where more companies are joining the rise.

@ww | ww
lab:View | - | Choose a group | Regions, countries, sectors or stocks inside a parent.
chart | - | Share of the whole | A rising line means that part is taking a bigger share.
btn:Next 10 | click | Too many lines? | Page through them ten at a time.
table | - | The figures | Weight now, and how it changed.

@etfperf | etfperf
seg:India | - | India or US funds | Switch the list.
lab:History | - | Old enough to judge | Hide funds with a short history.
table || .empty | - | Compare funds | Returns, swings, deepest fall and the gap to the benchmark. Dividends are not included.

@myindex | myindex
btn:+ New index | - | Build one | Pick stocks and how to weigh them, and get a line you can chart and compare. Type an amount to see the shares it buys.
.content .card || .empty | - | Your indices | They stay in your account and work on every chart.

@dmf?m=India | dmf?m=India
seg:Direct plans | - | Direct or regular | The same fund. Direct plans cost less each year.
lab:Type | - | Compare like with like | Choose the type and category first.
table | - | The list | Returns, rank in its category, size and yearly cost. Click a fund for its chart.
tab:Categories | click | Whole categories | Which kinds of funds did best.
tab:Fund houses | click | By company | Size and number of funds.
tab:Compare | click | Side by side | Tick funds in the list and they line up here.

@dmf?m=US | dmf?m=US
table || title | - | The funds | Returns, assets and price. Click a fund for its chart and what it holds.
tab:Who holds a stock | click | Who holds a stock | Type a company and see which funds own it.
@dmf?m=Global | dmf?m=Global
table || title | - | The funds | Returns, assets and price. Click a fund for its chart and what it holds.
tab:Who holds a stock | click | Who holds a stock | Type a company and see which funds own it.

@histimport | histimport
in:Stock, index | - | Pick the instrument | The stock, fund or index your file is about.
input[type=file] || .note | - | Choose the file | CSV or Excel with at least a date and a close. It is checked against our own prices before anything is added.

@dmacro | dmacro?m=India
seg:World | - | India, US or world | World puts countries side by side.
lab:Series | - | Pick a series | Growth, prices, trade, jobs and more.
.macro-card || title | - | The latest readings | Click a card to draw it.
table || title | - | Every reading | Download it from the table's menu.

@briefs | briefs
.mb-seg | - | Pick a market | India, the US or the world.
seg:Daily | - | How far back | A day, a week or a month in words.
.brief-board | point | The sector board | Green rose, red fell.
.brief || h:Performance | - | The brief | Written from our own figures. Copy it or download it.

@explorer | explorer
.crumbs | point | Where you are | Start at the world and click your way down.
seg:Region | - | Split it by | Region, country, sector or company size.
seg:CW | - | How to weigh | Big companies count more, or everyone counts the same.
chart | - | The lines | One for each part of what you chose.
table | - | Go deeper | Click a row to open it, all the way to a single stock.

@rotation | rotation
lab:Market | - | Pick a market | One country, or sectors across the world.
.content svg || chart | - | Four corners | Leading, weakening, lagging, improving. Sectors usually travel clockwise.
lab:Tail | - | The path so far | A longer tail shows where each one came from.
table | - | The same in numbers | Sort by any column.

@timemachine | timemachine
in:date || lab:Date | - | Pick a day | The page then knows nothing after that date.
kpis | - | The market that day | Level, mood and how many stocks were rising.
in:Symbol | - | One stock | See how it looked on that day.
btn:Reveal | pick | Then look ahead | Decide first. This button shows what really happened next.

@glocom | glocom
lab:Market | - | Pick a market | One country, or the world.
seg:Industries | - | Rate what? | Industries, sectors or countries.
seg:Vs 1 session | - | Compare with | Yesterday, last week, last month or three months ago.
h:Moves | - | Who changed band | Upgrades first, then downgrades.
table | - | The full table | Band, rank and the three percentiles behind it. Rank 1 is best.
h:Rule sheet | - | The rules | The first line that fits decides the band.
btn:Daily Excel | - | Take the day's sheet | The day's bands as an Excel file.

@gport | gport
lab:Universe | - | What to pick from | Countries, world sectors, US sectors or Indian sectors.
seg:Strong | - | Which basket | Strong, weak or neutral bands.
h:Categories | - | Set the weights | Share the money between bands, or leave it equal.
h:Growth of 1 | - | The result | What one unit would have become, against the benchmark. Costs are taken off, dividends are not included.
h:Drawdown | - | The falls | How far it dropped from each high.
btn:▶ Run | pick | Every combination | Tests many weights and says plainly which held up.

@rsgloloc | rsgloloc
lab:Strategy | - | Pick a strategy | Sectors, countries or stocks.
.content .card | point | This week's list | Strong, Watch or Out for each name, with model weights.
chart || table | - | Since 2010 | How the rules would have done. A back-test, not a promise.

@breadth | breadth
lab:Market | - | Pick a market | Any country, or the world.
kpis | - | Today's count | Stocks above their averages, and new highs against new lows.
chart | - | Over time | Falling breadth while the index climbs is an early sign of a thinner market.
h:More breadth | - | Deeper gauges | McClellan, up and down volume and others.
h:Sector participation | - | By sector | Which sectors have the most stocks above their average.

@breadthan | breadthan
lab:Parent | - | The index | The whole you want to take apart.
lab:Constituents | - | Its parts | Sectors, sizes or countries.
seg:1D | - | The periods | Pick one or several.
table | - | Who moved it | How much of the index's move came from each part.
h:Reverse CCR | - | Day by day | The end date stays put and the start steps back.

@newstv | newstv
.newstv-main || .content .card | point | Watch | Live news channels, played here.
tabs || seg:Live | - | Live or recorded | Live now, recent clips, or everything.

@xasset | xasset
seg:My picks | - | What to compare | Shares, property, commodities, crypto, currencies or bonds.
seg:1 year | - | How far back | Every line starts at 100, so you compare the growth and not the price.
h:Returns | - | All in one table | Every asset over every period.
h:Correlation | - | Do they move together? | Near 1 means they rise and fall together. Near 0 means they go their own way.

@chart | chart/{id}
in:Search stock | - | Pick any instrument | Stocks, ETFs, indices, commodities or currencies. Just start typing on the page to change it.
lab:Chart type | - | Choose the drawing | Candles, bars, a line, Heikin-Ashi, Renko and others.
seg:1M | - | How far back | From one month to everything we hold.
tab:Indicators | click | Open the indicators | All of them are here.
.cl-ind select || lab:Select indicator | - | Pick one | Choose it, change the period or colour, then press Add to chart. Add the same one twice with different settings if you like.
tab:Drawings | click | Draw on it | Lines, levels, channels, Fibonacci and text. A line can set an alert.
tab:My formulas | click | Your own indicator | Write it like a small sum, such as close - ema(close, 20).
tab:Projections | click | What if | Draw possible paths ahead. They are yours, not a forecast.
tab:Replay | click | Practise | Go back in time and reveal one candle at a time, with practice orders.
tab:Seasonality | click | Month by month | How each month has usually gone.
tab:Technical rating | click | The count | How many indicators lean up or down now.
in:Index or stock || lab:Compare | - | Compare | Lay a second line over the first.
btn:Save as template | - | Keep your setup | Use the same look on any stock later.

@screens/RSIACC | screens/RSIACC/s:{id}
in:Instrument | - | Pick the instrument | Or press C and type.
seg:RSIMMA | - | Four screens in one | Switch between price strength and strength against a benchmark.
.anl | point | Two windows | The same stock on two candle sizes. Price on top, RSI rows below.
seg:Daily | - | Change both candles | Pairs such as daily with weekly, or monthly with quarterly.
btn:Averages only | toggle | Clear the clutter | Hides the price line and leaves the averages.
btn:What-if price | toggle | Test a price | Type a price for tomorrow and see how every line would change. Nothing is saved to the data.
btn:Full screen | - | Use the whole screen | Press Escape to come back.
@screens/RSCACC | screens/RSCACC/s:{id}
in:Instrument | - | Pick the instrument | Or press C and type.
.anl | point | Strength against a benchmark | Rising means the stock is beating it. Falling means it is lagging.
seg:Daily | - | Change both candles | Pairs such as daily with weekly.
btn:Averages only | toggle | Clear the clutter | Leaves only the averages.
@screens/RSIMMA | screens/RSIMMA/s:{id}
in:Instrument | - | Pick the instrument | Or press C and type.
.anl | point | The ribbon | Twelve averages, six short and six long. When the short ones rise above the long ones the trend is up.
lab:Log scale | - | Fair distances | On a log scale the same percentage move looks the same size anywhere.
btn:Indicators | - | Add your own | More panes below the first.
@screens/RSCMMA | screens/RSCMMA/s:{id}
in:Instrument | - | Pick the instrument | Or press C and type.
.anl | point | The ribbon on relative strength | The same twelve averages, drawn on the stock divided by its benchmark.
btn:Averages only | toggle | Clear the clutter | Leaves only the ribbon.

@brp | brp
in:Add a stock | - | Add names | Up to 30 stocks, ETFs or indices.
btn:10 largest India | click | Or start quickly | One press fills in the ten largest.
seg:1M | - | Pick the start | Every line begins at zero on that day.
chart || .empty | - | Who is ahead | The higher the line, the better it has done since the start.
lab:Basket line | - | Your basket | One line for all of them together, with equal money in each.

@tiles | tiles
.tiles-builder | - | Say what you want | A country, a sector and how many. Then press Show tiles.
btn:Or type | toggle | Or just type it | For example: top 8 US semiconductor companies.
seg:Daily | - | One candle for all | Change every tile at once, or each on its own.
.layout-toggle | - | How many across | From one to four in a row.
seg:Scrip | - | Move together | Zoom or change one, and the rest follow.

@orb | orb
tab:One stock | click | One stock today | The high and low of the first minutes, and whether price has closed outside them.
seg:5 min | - | How long is the opening? | From 5 to 60 minutes.
tab:Watchlist scan | click | Your whole list | Which of your stocks have broken out of their opening range.
tab:Market sessions | click | Who is open | The main exchanges with their usual hours.

@workspace | workspace
btn:+ Panel | - | Add a chart | Each panel has its own stock, candles and indicators.
seg:1 col | - | Arrange them | One, two or three across.
seg:Scrip | - | Link them | Change the stock or the dates once for all.
in:Layout name | - | Save the desk | Name it and load it again tomorrow.

@indicators | indicators
in:Search indicators | - | Find one | By name or by what it measures.
btn:Essential | toggle | Start with these | Sorted by importance and by level.
table || .content .card | point | What it tells you | With links to chart it or screen for it.
lab:Capital | - | Position size | Enter your risk and your stop, and see how many shares fit.

@scores | scores
seg:Rank by | - | Choose the score | Technical, fundamental, both, or your own mix.
.content input[type=range] || lab:Technical | - | Your own weights | Drag to decide what matters more to you.
table | - | The ranking | A summary of stored signals from 0 to 100. It is not advice.

@research | research
in:Pick a company | - | Choose a company | Any stock we hold.
seg:Brief | - | How long | A short note or a full report.
lab:Company snapshot | - | Choose the parts | Untick what you don't need.
btn:✦ Generate || btn:Generate | - | Write it | The GQ Agent writes from our own numbers and public sources. It never says buy or sell.

@results | results
tab:Results filed | click | As they are filed | Sales and profit against a year ago and the last quarter.
lab:Filed in | - | Narrow it | By days, sector, size or your own watchlist.
seg:Cards | - | Cards or a table | Cards read well. A table sorts well.
tab:By sector | click | The season so far | Every sector added up against the same companies a year ago. Click a sector for its companies.
tab:Results calendar | click | What is coming | Dates companies have announced, and our own estimates marked as such.
tab:Dividends | click | Payouts and splits | With the date you must own the share by.

@filings | filings
tab:Special | click | The rare ones | Buybacks, open offers, mergers and demergers.
tab:Search inside filings | click | Find any words | Looks inside the documents themselves and opens the PDF at the right page.
tab:Annual reports | click | Read a report | Pick a company and a year, or upload a DRHP. Every result shows its page.
tab:New capacity | click | Who is building | New plants, expansions and spending plans from the last 90 days.
tab:My watchlists | click | Your own stocks | Every filing from companies you follow.
tab:All filings | click | Everything | Search by company or by words.
tab:Bulk | click | Large trades | Who bought or sold in size. Follow a name to be told next time.
tab:Investor stakes | click | Who owns 1% or more | New, raised and cut stakes since the last quarterly filing.

@interviews | interviews
seg:Look at first | click | Where to start | Companies that pass three plain checks.
lab:Period | - | How far back | From two days to a year.
.iv-head || .empty | - | Open a line | The summary, the good points, the problems and a year of prices.

@findco | findco
tab:By what they make | click | Search by product | Type what the company makes, in plain words.
tab:Themes | click | Ready-made themes | Defence, electric vehicles, solar and more.
tab:Business groups | click | Families of companies | See a group such as Tata together, with its total size.

@aireads | aireads
tab:Walk the talk | click | Promises against delivery | What management said on older calls, and what happened after.
tab:Quarter in depth | click | One quarter, read fully | The result, the business lines and the call together.
tab:Risks | click | What could go wrong | Each risk with the words it comes from.
tab:IPO documents | click | New share issues | The offer document in plain words.
tab:Ask with sources | click | Your own question | Every line of the answer shows where it comes from.

@supply | supply
in:Pick a company | - | Choose a company | Any stock we hold.
btn:Make the map || btn:Look again || title | - | Make the map | It reads the company's own filings, then the web. It takes a minute or two.
.legend-note | - | Confirmed or Possible | A solid line is in the company's own filing. A dashed one is only on a web page.

@assistant | assistant
in:Ask about | - | Ask in your own words | For example: how has Nifty IT done against the market this year?
btn:Ask | - | Send it | The answer comes with links to the pages it used.

@backtest | backtest
lab:Rule | - | Choose a rule | What has to happen on the chart.
seg:Daily | - | On which candle | Daily, weekly or monthly.
btn:Run | pick | Test it | See how often it worked, and by how much.
tab:Signal scorecard | click | Every signal ranked | Their record side by side.
tab:Custom | click | Entry and exit | Your own rules for both.
tab:Walk-forward | click | Did it last? | Tuned on one period, tested on the next.
tab:Pattern library | click | Combine rules | Save your own patterns.
tab:Inflection | click | Turning points | Where past trends began and ended.

@method | method
h:How fresh | - | How fresh it is | The latest date of each kind of data.
h:Where the data | - | Where it comes from | The source of every figure.
h:How each number | - | How it is worked out | Open any line for the rule.
h:Found a mistake | - | Tell us | How to report something that looks wrong.

@alerts | alerts
tab:Indicator | click | One rule | Pick a rule and a stock or a whole watchlist.
tab:Combination | click | Several at once | An alert only when all of your conditions are true.
tab:Watchlist | click | A whole list | Moves, targets, stops, new highs, results and filings.
tab:Derivatives | click | Futures and options | Open interest, volatility and expiry.
tab:Inbox | click | What fired | Every alert so far.
tab:Telegram | click | Where they go | Your phone, Telegram, and quiet hours.
tab:Report card | click | Were they useful? | What the price did after each alert.

@tasks | tasks
lab:Job | - | Give it a job | Something to check once, or every day.
btn:Add task | - | Add it | The answer waits here when it is done.

@notes | notes
lab:Attach to | - | About what? | A stock, sector, country or nothing.
in:Observation | - | Write it | Then press Save. Only you can read it.
table | - | Find it later | All your notes in one list.

@community | community
.wa-side || .empty | - | Your chats | People, groups and rooms.
.wa-main || .empty | - | Talk | Send words, files, charts and watchlists. Add a bot to a group if you want one.

@telegram | telegram
btn:Link || .content .card || .empty | - | Link it once | Opens our bot in Telegram. Press Start there and you are done.
btn:Send || .content .card || .empty | - | Test it | Send yourself a message to be sure.

@finxray | finxray
in:Phone || .content .card || .empty | - | Register once | With the phone number you use for FinXray.
.content .card || .empty | - | Your alerts | The same ones you get on WhatsApp and Telegram, all kept here.

@connect | connect
.content .card || .empty | - | The address | Copy it and paste it into Claude, ChatGPT or Cursor as a new connector. Then press Allow here.
table || .content .card || .empty | - | What it can do | It reads XRayDar and answers with its numbers. It can never change anything.

@settings | settings
tab:Appearance | click | The look | Film or paper, typeface, text size and your usual market.
tab:Left menu | click | The menu | Order it, hide what you don't use.
tab:Notifications | click | Sounds | Choose a sound for messages and alerts, and quiet hours.
tab:Home page | click | Home | The welcome, the strips under the top bar and what Home shows.
tab:Features | click | What you see | Switch buttons and explainers on or off.
tab:Charts | click | Every chart | Periods and colours used on all charts.
` };

/** Pages whose demonstration covers them although the menu entry is another key. */
const SAME = { analysis: "analysis?view=tf", stocks: "analysis?view=tf", "market?m=C:India": "market", "market?m=C:United States": "market", "market?m=G": "market", "macro?m=India": "macro", "macro?m=Global": "macro",
  "dmacro?m=India": "dmacro", "dmacro?m=US": "dmacro", "dmacro?m=Global": "dmacro", idx: "idx?t=ex", dmf: "dmf?m=India", screens: "screens/RSIMMA" };
const HELP = { "analysis?view=fa": "stock", "analysis?view=ta": "stock", "analysis?view=tf": "stock", "screens/RSIACC": "screens", "screens/RSCACC": "screens", "screens/RSIMMA": "screens", "screens/RSCMMA": "screens" };
/** What a demonstration may change on the person's own charts: read before, put back after. */
const KEEP = { chart: ["chartlab", "chartlab.toolTab"], stock: ["stock.studies", "stock.tab", "stock.view"], "analysis?view=fa": ["stock.studies", "stock.tab", "stock.view"], "analysis?view=ta": ["stock.studies", "stock.tab", "stock.view"], "analysis?view=tf": ["stock.studies", "stock.tab", "stock.view"], brp: ["brp.last"] };
const EMPTY = {
  portfolio: "This shows once you have a portfolio with a trade in it. Make one with New Portfolio.", pms: "This shows once you have a portfolio in Your Portfolio Manager.", pmsledger: "This shows once a portfolio is set up in the ledger.",
  watchlists: "This shows once you have a watchlist with a stock in it.", drisk: "This shows once you have saved a position in the Strategy Builder.", community: "Sign in to see your chats.",
};

export const TOURS = {};
for (const block of PAGE.src.split(/\n(?=@)/)) {
  const lines = block.trim().split("\n").filter(Boolean);
  if (!lines[0]?.startsWith("@")) continue;
  const [key, route] = lines[0].slice(1).split(" | ").map((x) => x.trim());
  TOURS[key] = { key, route, help: HELP[key] || key.split("?")[0], keep: KEEP[key], empty: EMPTY[key], also: key.startsWith("analysis") ? ["stock"] : [],
    steps: lines.slice(1).map((l) => { const [target, act, title, ...body] = l.split(" | "); return { target, act: act === "-" ? null : act, title, body: body.join(" | ") }; }) };
}
for (const [k, to] of Object.entries(SAME)) if (!TOURS[k] && TOURS[to]) TOURS[k] = { ...TOURS[to], key: k, route: k.includes("?") ? k : TOURS[to].route, alias: to };
for (const [, items] of NAV) for (const [k, , l] of items) if (TOURS[k]) TOURS[k].name = l;
if (typeof window !== "undefined") window.__gqTours = Object.keys(TOURS).filter((k) => !TOURS[k].alias); // read by the headless check
TOURS.stock.name = "Stock page"; TOURS.analysis.name = "Analysis Centre"; TOURS.stocks.name = "Analysis Centre"; TOURS.screens.name = "RSI and RSC screens";

/** The address a demonstration runs on, with the example stock filled in. */
export function routeOf(key, stock) {
  const r = TOURS[key]?.route || key;
  return r.includes("{id}") ? (stock ? r.replace("{id}", stock.id) : r.split("/{id}")[0].split("/s:")[0]) : r;
}
/** The demonstration of the page on screen. */
export function tourKeyFor(route) {
  const page = route.page === "screens" ? `screens/${route.args[0] || "RSIMMA"}` : route.page;
  const withQ = Object.keys(TOURS).filter((k) => k.startsWith(`${page}?`)).find((k) => [...new URLSearchParams(k.split("?")[1])].every(([a, v]) => (route.query[a] || "") === v));
  return withQ || (TOURS[page] ? page : page);
}

const norm = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}&% ]+/gu, " ").replace(/\s+/g, " ").trim();
const STOP = new Set(["i", "want", "to", "the", "a", "my", "me", "on", "work", "show", "see", "how", "do", "open", "go", "take", "of", "for", "in", "and", "with", "is", "where", "find", "look", "at", "section", "page", "please", "some"]);
/** Pages and the parts inside them that match what was typed: a page name first, then a tab or section, then words. */
export function searchGuide(q, hidden = () => false, noGlocom = false) {
  const s = norm(q), toks = s.split(" ").filter((t) => t && !STOP.has(t));
  if (!toks.length) return [];
  const out = [];
  const score = (name, extra) => {
    const n = norm(name), x = norm(extra);
    if (n === s || n === toks.join(" ")) return 0;
    if (n.startsWith(toks.join(" "))) return 1;
    if (toks.every((t) => n.split(" ").some((w) => w.startsWith(t)))) return 2;
    if (toks.every((t) => (t.length > 2 ? `${n} ${x}`.includes(t) : ` ${n} ${x}`.includes(` ${t}`)))) return 5;
    return null;
  };
  for (const [group, items] of NAV) for (const [k, , l] of items) {
    if (hidden(k)) continue;
    const words = WORDS[k] || WORDS[k.split("?")[0]] || "";
    const sc = score(l, words);
    if (sc != null) out.push({ key: k, label: l, sub: group === "Start" || group === "Main" || group === "More" ? "Page" : group, score: sc });
    const t = TOURS[k];
    if (!t || t.alias) continue;
    t.steps.forEach((st, i) => {
      if (!/^(tab|h):/.test(st.target) || (noGlocom && /GLOCOM|LOCOM/i.test(st.title + st.body))) return;
      const part = st.target.split("||")[0].replace(/^(tab|h):/, "").trim(), full = part.length > 2 ? part : st.title;
      const sp = score(full, `${st.title} ${l}`);
      if (sp != null && sp < 6) out.push({ key: k, step: i, label: `${l}, ${full}`, sub: st.title, score: sp + 0.6 });
    });
  }
  const seen = new Set();
  return out.sort((a, b) => a.score - b.score || a.label.length - b.label.length).filter((x) => { const id = `${x.key}#${x.step ?? ""}`; if (seen.has(id)) return false; seen.add(id); return true; });
}
const WORDS = {
  connect: "mcp connector claude chatgpt cursor grok ai apps api key model context protocol",
  chart: "chart study charts draw drawing indicator candles technical", "analysis?view=ta": "chart study indicators technical rating stock", "analysis?view=fa": "accounts balance sheet profit loss cash flow pe valuation annual report company", "analysis?view=tf": "stock company chart results",
  portfolio: "xirr holdings returns investments money trades broker import", watchlists: "favourites follow list", alerts: "notify notification telegram phone price alert", screener: "filter find stocks scan conditions", scanners: "ready scans breakouts new highs oversold overbought rsi",
  heatmap: "tiles colours sectors market map movers", dmf: "sip nav amc funds", results: "earnings quarterly profit", filings: "announcements bulk deals buyback merger", dchain: "calls puts strikes open interest pcr greeks", dstrat: "payoff spread iron condor straddle", glocom: "locom bands percentile",
  market: "summary today overview", briefs: "summary written report week", settings: "font typeface theme dark light colour text size menu", community: "message talk chat group", research: "report write", backtest: "test strategy history win rate", timemachine: "past date history", learn: "tutorial help demo training",
  xasset: "gold oil bonds bitcoin crypto currency dollar correlation", orb: "opening range intraday", paper: "practice virtual trading", macro: "rates inflation economy", screens: "analyst rsi rsc", explorer: "drill down country sector", funnel: "sky eye shortlist", method: "source how calculated",
};

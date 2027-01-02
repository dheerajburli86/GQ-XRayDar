# Notes for Claude Code sessions on this repo

This is the **GQ AI-Powered Technical Analysis Software**, a standalone product. It is
NOT part of the heatmap dashboard and must not be wired into it.

## Hard rules

- **Never write to a heatmap-owned table** (instruments, price_history, returns_latest,
  fundamentals, fx_rates, glocom_latest, ...). The engine reads them; it writes only `tas_*`.
  Schema changes go in `supabase/migrations/` and only touch `tas_*` objects.
- **One engine.** Any number shown in the app comes from `engine/`. Do not re-implement
  maths in a page; add it to the engine (and a test in `tests/`).
- **Fields go through `engine/fields.js`.** Screens, heatmap colours, alerts and the NL
  parser read the registry; adding a screenable value means adding a field there (and it
  automatically joins the flat screen row).
- **GLOCOM / LOCOM follow the owner's rule sheet** in `engine/glocom.js` (do not alter thresholds without it).
  A stock's GLOCOM is the heatmap's `glocom_latest` where present. **IMB / ETI characteristics come from the ETI
  project only** (`tas_eti_characteristic`, see below): never compute, score or rank them here.
- **Never label estimated data as observed.** Historical market caps (constant shares),
  carried FX and stale constituents are estimated / flagged; keep it that way.
- The demo is synthetic and must keep its "DEMO DATA" banner.

- **The server sends, the GQ agent polls.** `server/` uses the GQ agent's bot token for
  `sendMessage` only. Never add `getUpdates` / a webhook here: Telegram allows one poller.
- **Alerts fire on an edge, once.** `tas_alert_event`'s UNIQUE key is the de-duplication and
  the row is inserted BEFORE anything is sent; template rules seed silently on first sight.
  Do not move either into memory or reorder them.
- **User tables are server-only.** `tas_user*`, `tas_alert_event`, `tas_task`, `tas_push_sub`,
  `tas_digest_log` have RLS on and no policies; the browser reaches them only through
  `server/` (Supabase login + @gquants.com, or the agent secret).
- **Shared maths stays in `engine/`**: the chart read (`chartRead.js`) and the report card
  (`scorecard.js`) run in the browser and on the server from the same file.

## Checks before committing

```
npm test && npm run lint && npm run build
npm run test:server   # needs the local Postgres below with an engine run + 20261114 migration
```

Local end-to-end check of the batch engine against a throw-away Postgres:
`DATABASE_URL=postgres://postgres@localhost:5433/postgres node scripts/local-integration.mjs && node cli/run.mjs`
(the script refuses any non-local database).

## Gotchas

- Dates are ISO strings everywhere; never round-trip a session date through `new Date()`
  in the browser (timezones shift it).
- `periodKey(..., "W")` is cached; weekly candles are stamped with their LAST session.
- Supabase PostgREST returns at most 1000 rows per request; `supabaseApi.all()` pages.
- `tas_index_values` is per index-year; `tas_index_series(key)` unnests it for SQL users.
- Event rows are stored compact (`engine/eventCodec.js`); decode before use.
- The heatmap mutes India non-equities with `is_active=false`; the engine therefore skips
  inactive India rows but keeps inactive US / global ones (delisted companies).

## Derivatives (F&O), added 2026-11-15

- **Data = NSE's public end-of-day files**, downloaded by the TA server (`server/lib/fo.mjs`):
  F&O UDiFF bhavcopy, participant-wise OI, ban list, combined OI / MWPL. It writes only
  `tas_fo_day`, `tas_fo_chain` (last `FO_CHAIN_KEEP_SESSIONS`), `tas_fo_stats` (kept),
  `tas_fo_market`. Parsers find columns by NAME and throw with the header they saw.
- **Never log in to Kite from this app.** The heatmap's live ticker holds the account's
  session; a second TOTP login can end it. Live chains / depth / tape need a dedicated
  broker session (see `engine/deriv/sources.js`) and are labelled "needs a live feed".
- **OI units**: the bhavcopy may quote OI and volume in shares. The parser converts to
  contracts when >= 90% of rows divide by the lot, and records the choice in `tas_fo_day.units`.
- **Fact vs interpretation**: exchange-published numbers (prices, OI, participant OI, ban)
  are facts; IV, Greeks, build-up, writing / buying, GEX, margin are interpretations with
  stated assumptions and confidence. Keep the labels; margin is an ESTIMATE, not SPAN.
- All maths lives in `engine/deriv/` with tests in `tests/deriv.test.mjs` (Greeks are checked
  against finite differences). Fractions everywhere; pages format with `fp` (signed) / `pc` (unsigned).
- Cross-asset series (`tas_xasset`) are built by `cli/xassetJob.mjs`, run by the server when
  older than 20 h. Bond funds come from FMP into `tas_xasset_bars` because the heatmap has none.

## Risk, alerts, API, audit and ops (added 2026-11-16)

- **Risk maths is engine-only**: `engine/deriv/risk.js` (beta-weighting, Taylor attribution, stress, VaR/ES,
  hedges, sizing, limits, margin monitor), `montecarlo.js` (seeded Merton + Heston-type), `coach.js`,
  `engine/validation.js` (walk-forward, sensitivity, Brier / calibration, PSI). Tests in `tests/risk.test.mjs`.
- **Derivatives alerts** (`engine/deriv/alerts.js`, user doc `deriv.alerts`) run in the same alert tick, fire on
  an EDGE between the last two stored sessions, seed silently on first sight and use the same
  `tas_alert_event` unique key. Priority decides channels (`PRIORITY_CHANNELS`); webhook URLs must be public https.
- **Quote hygiene** lives in `enrichChain` (`quoteFlags`); IV/Greeks are suppressed on dead and below-intrinsic
  contracts. Changing it changes stored summaries: bump `FO_VERSION` (now 3) so old sessions are reprocessed.
- **Every calculation has a version** in `engine/versions.js`; bump it when results change.
- **Audit tables are append-only** (`tas_audit`, `tas_ai_audit`, trigger refuses UPDATE/DELETE). Never add an
  update/delete path. Browser-computed model outputs go through `POST /api/audit/ai` (`src/lib/audit.js`).
- **Roles** on `tas_user.role` (admin | analyst | viewer | disabled); `ADMIN_EMAILS` are always admin; enforce
  with `server/lib/rbac.mjs`. **API tokens** are hashed (`tas_api_token`), scoped, rate-limited per token; `/v1`
  and the `/v1/stream` WebSocket are in `server/lib/publicApi.mjs`, documented in `docs/API.md`.
- `engine/deriv/capabilities.js` is the exchange capability matrix and rule engines; pages should read it rather
  than assume an exchange offers depth, tape or SPAN. NSE freeze limits there are from NSE/FAOP/77189 (2026-11-02); NSE revises them often, re-check before relying on them.
- Chart patterns (`engine/patterns.js`) are computed in the batch engine for D and W (snapshot `chartPatterns`) and
  appear as screen fields `chartPattern*`; the chart lab recomputes them for the bars on screen.

## GLOCOM / LOCOM (added 2026-11-15)

- Rule sheet (owner's picture, rows tested in order, first match wins) and the five band colours
  (dark green, light green, yellow, light red, dark red) live in `engine/glocom.js`; tests in `tests/glocom.test.mjs`.
- Peer sets: a stock's GLOCOM = vs its market (heatmap `glocom_latest` wins when present, `source` says which);
  LOCOM = vs its own GICS industry group (needs 3+ stocks); industries / sectors = vs the other groups of the market,
  on the EQUAL-WEIGHTED average of their constituents' 1W / 6M / 1Y returns (calendar look-backs, as returns_latest).
  LOCOM = within industry group (confirmed by the owner 2026-11-15). LTW 40 is W <= 0.4 and 6M >= 0.4, as the heatmap's
  scraper_common.classify (owner: follow the heatmap where the picture differs).
- Group rank 1 = best (band, then the heatmap's 50/30/20 score). History of the last `methodology.glocom.historySessions`
  sessions is stored in `tas_glocom_group` (`C:<country>|industry|sector`, `G|...` in USD); the page computes moves
  (`groupMoves`, `groupTimeline`). Jump > 0 = moved up that many places.

## IMB / ETI characteristics (added 2026-11-15)

- Source of truth: the ETI project (repo dheerajburli86/ETI, Supabase project "ETI"). It stores, per company, the 10
  characteristics (6 IMB, 4 ETI gates) as yes / no / unknown with numbers and notes. Sir's rule: **no score, no rank,
  no view** -- this app shows and filters them, nothing more. Do not add counts, totals or orderings by "how many met".
- Copy: `tas_eti_sync()` in the heatmap DB pulls `company_characteristics_latest` over dblink (connection string in the Vault
  secret `eti_src_conn`; a foreign server is not allowed, dblink_fdw belongs to supabase_admin; ETI login `xraydar_reader`: read-only, SELECT on companies / characteristics only) into `tas_eti_characteristic`, hourly
  via pg_cron `tas-eti-sync`. Instruments are matched by ISIN, then NSE symbol. Every changed answer after first sight
  is appended to `tas_eti_change` (first sight is silent), which is what the "eti" alert kind reads.
- `unknown` (null) means the rule could not be checked. Never show or filter it as "no".
- Definitions / labels: `engine/eti.js` (mirror of the ETI README). Screen fields `eti_<key>`.

## Analyst-style screens (added 2026-11-16, owner's screenshots of the "Analyst" software)

- `screens/RSIMMA|RSIACC|RSCMMA|RSCACC` (`src/pages/StackedScreens.jsx`): black look in every theme, two timeframes side
  by side (default Daily | Weekly), log scale ON by default for every pane including RSIs, "Averages only" hides every
  price / RSI / RSC line in one click. RSI screens have 4 rows, RSC screens 5 (RSI up to three deep on RSC).
  RSC benchmark defaults to BSE 500 for Indian stocks. All maths: `engine/analyst.js` (tests `tests/analyst.test.mjs`).
- Timeframes: D, W, M, 2M, Q, 4M, 5M, 6M, 7M, 8M, 9M, 10M, 11M, Y, 2Y plus anything typed (`normaliseTf`: "18M", "3Y",
  "13W"). n-month candles sit on a fixed grid from January 2000, n-week from Monday 3 Jan 2000 (`periodKey`).
  `TfPicker` (components/pickers.jsx) is the selector; chart lab and workspace use it too.
- From / To dates on the Analyst screens: To drops every bar after it; From opens the window and, with "Candles start
  from From date" ticked (off by default: candles count from January), anchors every candle of 2 months or longer (and n-week) on From's month / week
  (`periodKey(date, tf, anchor)`). Bars before From still warm up the RSIs and EMAs. Without From, the grids above apply.
- RSI period is 14 on every row and every timeframe (owner 2026-11-16: "keep 14 default for all period"). The "14,21" in
  Analyst's 5th RSC row label is NOT used: no 21, no second indicator. The page has an RSI period box for anyone who wants
  to change it; the default stays 14.

## Robustness and speed (added 2026-11-17)

- **Every page sits inside `ErrorBoundary`** (`src/components/ErrorBoundary.jsx`, wired in `App.jsx`): a page that throws shows "Try again / Reload" instead of a blank screen, and the menu keeps working. A missing page file after a deploy retries once, then reloads the app once (30 s guard in sessionStorage).
- **Charts never throw on bad data**: `cleanSeriesData` in `TvChart.jsx` sorts, de-duplicates and drops non-numeric rows; each series is added in its own try/catch (Chart lab uses the same helper). Do not call `series.setData` on raw rows elsewhere.
- **Supabase reads are cached and retried** (`src/data/supabaseApi.js`): an in-memory LRU shares in-flight requests; index series, breadth, rotation, GLOCOM, WW, EWCW and backtest results are also kept in IndexedDB per engine run (`runGet/runSet`, purged when a new run lands). Transient network errors retry twice. Answers are shared: pages must not mutate them.
- A failed load that a page does not render shows a Retry banner (`gqta-load-error` event from `useAsync`). Page files are prefetched in idle time after startup.
- **Server**: per-request timeout (150 s, 200 s for the agent), pg pool timeouts + `statement_timeout`, gzip for JSON over 2 KB, `/livez` (process) vs `/health` (database), the data cache keeps serving the last good run if a refresh fails, unhandled rejections are logged not fatal, Telegram 429 waits once and retries. Pinned by `tests/http.test.mjs`.
- Testing tools used: `/tmp/pw/monkey.mjs` style headless click-through (every button/select/row on every page) against a local PostgREST over the throw-away Postgres. Never run two such scripts in one browser tab: they fight over the hash and look like 30-second hangs.

## Never deploy during the engine run (added 2026-11-19)

The engine service (`railway.engine.json`, cron `40 2 * * 2-6`, ~4 h) is redeployed by every push to main, and a
redeploy ENDS the job that is running. On 2026-11-19 a push at 06:26 UTC killed that day's run (marked failed in
`tas_calc_run`; the app kept serving the previous complete run). Push only between ~07:00 and 02:30 UTC.

**Since 2026-12-10 ta-engine has Railway watch patterns** (`engine/**`, `cli/**`, `package.json`, `package-lock.json`,
`Dockerfile.server`): a push that touches none of them (server, src, tests, migrations, docs) does NOT redeploy the engine,
so it can go out any time. A push that touches one of them still redeploys it and still ends a running job: keep those
between ~07:00 and 02:30 UTC. ta-server and Vercel redeploy on every push as before.

## Added 2026-11-19 (owner's improvements list + additional feature list)

- **Bad prints / share breaks** (`engine/quality.js`): `removeBadPrints` drops a 1-5 bar jump of x1.8+ that comes
  straight back (QH Thailand 31 Dec 2021 = 899,101); applied in the engine AND in every bar loader (browser, server)
  so charts and numbers agree. `shareBreaks` + `methodology.eligibility.maxCapUsd / maxCapMultiple`: before a x3+
  step confirmed by FMP share counts (or any x10 step) constant-share caps are unusable, so the stock joins CW / EW /
  WW only from then (LATAM Airlines, Delcath). Both are reported in data health.
- **Weight Watcher** leaves a date empty when a big country of the parent had < 25% of its stocks (`tas_ww.gaps`);
  industry-group views added; line names on hover only (`TvChart hoverNames`).
- **Ticker search** (`src/lib/instruments.js`): categories INDIA / US / EUROPE / Emerging / JAPAN / Indices / Currency /
  Commodity / Crypto; chart refs `s:<id>`, `i:<index key>`, `x:<symbol>`. Extra chart-only instruments (more indices,
  yields, commodity futures, currency pairs from tas_fx) are in `tas_extra_series`, built by `cli/extraJob.mjs` on the
  server. MSCI index levels are licensed and not available; MSCI tracker ETFs sit in the ticker category "US ETF" (not "Indices"), tagged as tracking an MSCI index.
- **Keys** (`src/lib/chartKeys.js`): D W M Q H Y period, C (or typing) opens the ticker popup. Wheel zoom keeps the
  last bar fixed (`rightBarStaysOnScroll`). The last instrument opened carries across chart screens.
- **Multi-tile screen** (`src/pages/Tiles.jsx`, parser `engine/tiles.js`): command → top-N by cap of a country /
  group, relative to a listed index with the group's name (PHLX Semiconductor) else the house country-sector CW.
- **GLOCOM / LOCOM**: same rule sheet; called LOCOM for Indian industries / sectors, GLOCOM elsewhere (owner's
  improvements list, supersedes the 2026-11-15 wording). Stock vs its industry = "GLOCOM within industry". History
  kept 70 sessions so the 3-month move works.
- **Chart lab**: studies (`engine/studies.js`), drawing geometry (`engine/drawings.js`), formula language
  (`engine/formula.js`, no eval, own-property names only), projections (`engine/projection.js`), seasonality,
  TPO from candles, replay with practice orders, paper stats (`engine/paperStats.js`). Alerts accept `match: any`,
  `once`, and `{kind: level|line}` conditions limited to `universe.ids`.

## Added 2026-11-19 (remaining items from the owner's list)

- **Stacked screens** now take indicators (`Indicators` button: studies, formulas, projections from the shared stores, each on its own pane via `StudyPane`). Price pane `ohlc` carries volume for the volume studies.
- **Workspace** price panels draw the projections saved in the chart lab (shared `projections` store, keyed by instrument id); they are edited in the lab only.
- **Confluence** (`engine/confluence.js`, version `CONFLUENCE_VERSION`) is a COUNT of agreeing signals, never a forecast or a score of quality. Screen fields `confluenceNet*` / `confluenceLean*`; Chart lab tab shows the signals behind the count.
- **Script import / export** (`importFormulas` / `exportFormulas` in `engine/formula.js`) moves OUR formula language as text. It never runs Pine or JS; unsupported lines are reported, not guessed.
- **Events** (chart lab tab) are entered by the user; no calendar feed exists, so none is shown as fact.
- **Derivatives paper trading** (`engine/deriv/paperBook.js`, `src/components/DerivPaper.jsx`, store `paper.deriv`, INR): fills at the stored end-of-day price, pays `INDIA_COSTS`, NO margin check, NO slippage, no live quote. Futures move cash only when closed; options pay / receive the premium at once. Expired contracts are marked at expiry value but not auto-settled yet.

## Added 2026-11-19 (evening): data window, OHLCV, stock menu, hidden features

- **Data window**: Ctrl+D toggles a draggable window (`src/components/DataWindow.jsx`, mounted once in App) with the candle under the cursor: date, day, OHLC, % change, volume and the 12 EMAs of the close (3-15 yellow, 30-60 red), as in the Analyst software. Position is remembered in localStorage. Charts report the hovered candle through `reportHover` (`src/lib/dataWindow.js`); every chart that has real candles passes `ohlcv={{name, tf, bars}}` to `TvChart` (or does it in the chart lab). A level series (indices, no OHLC) shows one value, never O=H=L=C.
- **OHLCV legend** (`OhlcvLegend`) sits top-left of price charts; it follows the cursor, and shows the last candle when the cursor is away.
- **Stock links** (`StockLink` in `ui.jsx`): the name opens the stock page as before; the small arrow or a right-click lists Chart lab, RSIMMA / RSIACC / RSCMMA / RSCACC and the peers tile.
- **Hidden features for v1** are listed with reasons in `src/lib/features.js` (`HIDDEN`); delete a key to bring one back. Now hidden: Derivatives → Unusual activity (needs a live options feed) and the chart lab Events tab (no calendar feed).
- **India has NO market cap here (owner, 2026-11-19: no reliable source; only 36% of active India stocks had one).** `CAP_UNRELIABLE_COUNTRIES` in `engine/geography.js` makes `toSecurity` drop every India cap, so India stocks join no CW or EW index (the engine excludes a stock with no cap from both), no Weight Watcher group and no "top N by cap" list; they keep charts, RSIMMA/RSCMMA screens, scanners, GLOCOM/LOCOM and IMB/ETI. `supabaseApi.js` also blanks India caps in stored rows so the app is consistent before the next engine run rewrites them. Bring India back by removing it from that set once a reliable cap source exists. Pinned by `tests/indiaCap.test.mjs`.

## India without a market cap: EW indices, turnover ranking, Nifty 500 proxy (added 2026-11-19)

- **Engine** (`IndexBuilder.addCountry`, `capless` = `CAP_UNRELIABLE_COUNTRIES`): India gets EQUAL-WEIGHT indices only (`EW|LCL|C:India`, `EW|USD|C:India`, `...|S:<sector>`), no `K:` size segments, no CW, no memberships / Weight Watcher, and it is never added to a regional / global roll-up (so Global / Asia CW do not contain India). Do not give it a placeholder cap to "make CW work".
- **Benchmarks**: `countryFamily(country)` (engine/geography.js) says CW or EW; `bCountry` / `bSector` / rotation / regimes in `pipeline.js` and the screen presets, chart-lab "vs its market", tiles house benchmark and `defaultBenchmark` all read it. EW-vs-CW, small-vs-large and sector/country-vs-global pairs are skipped for India.
- **Turnover** (`engine/turnover.js`, `tas_security.turnover_usd`, migration 20261119000200): median daily close x volume in USD over 60 sessions (>= 20 with volume). A liquidity measure, never shown as a cap. `secRankCmp` orders capped stocks by cap first, uncapped by turnover; every top-N / default-instrument / search ordering uses it. Heatmap tile size and tooltip switch to "traded value" when no stock in the view has a cap; Tiles titles say "by turnover".
- **Proxy**: "India CW (Nifty 500, official index)" is the stored Nifty 500 level series, offered in ticker search (All / India / Indices) as a chart / RSC line only. It is not a house index and is in no roll-up.
- Stored India CW / WW series remain in the database until the next engine run (02:40 UTC) rewrites the index tables; `tests/indiaCap.test.mjs`, `tests/turnover.test.mjs` pin all of the above.

## Index minimum market cap (added 2026-11-19, owner / Alok Sir)

- `methodology.eligibility.minCapUsd` = **flat USD 250M for every global stock** (Alok Sir, 2026-11-26; was 1B developed / 200M emerging, methodology 1.4.0), tested on the (estimated) cap at every rebalance in `IndexBuilder.addCountry`, before the Large/Mid/Small split (so the percentile bands are computed on the stocks that pass). Countries without a reliable cap (India) skip it and the bands: wait for a cap source, do not substitute turnover. Methodology version 1.1.0; the stored indices change at the next engine run.

## Added 2026-11-20: US classification workbook, 9-month timeframe, Z key, callouts

- **US stocks and ADRs use the owner's workbook** (`engine/reference/usClassification.js`, 1,450 symbols, Sector / Industry / Sub-industry; stock sheet wins over the ADR sheet). `toSecurity` applies it first (`classSource: us_workbook`); the rest of the US stays on GICS with no sub-industry, so industry-level GLOCOM mixes the two until the workbook is extended. `tas_security.sub_industry` (migration 20261120000000) and field `subIndustry`.
- **Timeframe N = 9 months** is in `analyzeSecurity`, the field registry (all per-timeframe fields incl. MMA / RSC boxes) and the scanner timeframe lists, which now offer D W M Q N Y. Stored snapshots lack N until the next engine run.
- Tables (`.tbl`) wrap headers and cap text columns; numeric columns are never truncated.
- **Z** zooms the chart under the cursor out (`zoomOutAt` in TvChart). **Callout** drawing = text box with chosen background and text colour (chart lab overlay).
- US default RSC benchmark in the stacked screens is the S&P 500 (`^GSPC`), as BSE 500 is for India.

## Added 2026-11-20 (evening): rule-based US classification, crypto hidden, pair bar on Workspace

- **US stocks outside the workbook** are placed by their FMP profile industry (`engine/reference/usIndustryRules.js`, `classSource: us_rule`). Rules are the dominant workbook placement per FMP industry plus hand rows (Shell Companies -> Financials, Marine Shipping, Coal, Uranium, Education ...); Biotechnology splits on cap (>= USD 2B commercial-stage, else clinical-stage). The sub-industry on a rule row is the commonest one for that FMP industry, NOT a per-company judgement: extend `US_CLASS` for names where it matters. `cli/pgSource.mjs` reads `fundamentals.profile->>'industry'` as `fmp_industry` (us_stocks only). Workbook rows always win.
- **Crypto is hidden in XRayDar only**: `HIDE_CRYPTO` in `src/lib/features.js`; filtered in `supabaseApi.securities()`, `server/lib/data.mjs` and the ticker categories. Flip to false to bring it back.
- **Period-pair bar** (Daily | Weekly, Monthly | Quarterly, Half-yearly | 9-month, Yearly | 2-year) on the stacked screens and Workspace. Single-window screens (Chart lab, Tiles, stock page) have one period by design.

## Breadth analyser (added 2026-11-20, owner's workbook GQ_Breadth_Analysis)

- `engine/breadthRange.js` + `src/pages/BreadthAnalyser.jsx` (menu: Discovery -> Breadth analyser). For a parent index and its constituent indices (sectors, size segments, countries, regions, classifications) over chosen periods: % change, CCR, OUP, RR, RRM, RRMK, TR, TRMK. Formulas are the workbook's, pinned cell for cell in `tests/breadthRange.test.mjs` (fixture = the workbook's own 36 rows); a ratio with a zero denominator is null (the workbook's #DIV/0!).
- Weights = each constituent's cap on the START date (`tas_index_values.cap_usd`); change = index LEVEL change (not cap change, so a rebalance does not read as a move). Indices without a cap history (India's equal-weight ones) carry equal weights and the page says so.
- "Reverse CCR for ranges": end date fixed, start steps back one trading day per row, newest start first (`reverseRange`). Periods are multi-select (1D ... 1Y, YTD). Both tables export to CSV.
- Not the heatmap's market-breadth page (`Breadth.jsx`, advance/decline): that one is unchanged.

## Improvements list items 30-31 (added 2026-11-20)

- **Item 30**: the top-down explorer now lists Sub-industries (owner's US workbook + rules) under a sector or industry group; clicking one (`sub=` in the URL) shows its stocks, and the stocks tables carry a Sub-industry column.
- **Item 31**: Market breadth has a Period selector (1M ... All, or Custom from / to). It slices the charts and KPIs; the data itself is unchanged.
- **Item 29 (house indices as rows)**: `engine/pipeline.js` analyses the USD CW series of Global / region / classification / country / country-sector (plus India's EW ones) as close-only rows, id `h:<index key>`, `asset_class = 'Index'`, `universe = 'house_indices'`, snapshots under country "House indices" (136 on the local data). They join scanners / RS / screener when the scope includes Index; they never enter CW / EW. Rows appear after the next engine run. Chart lab has no price_history bars for `h:` ids; open them through the index series instead.

## Resizable side menu and full-screen charts (added 2026-11-20)

- The left menu has a drag handle on its right edge (160-520 px, saved as `navWidth`, double-click resets to 228). Collapsed mode is unchanged.
- Stacked screens (RSIMMA / RSIACC / RSCMMA / RSCACC): ⤢ on a column header (or double-click it) opens that column full screen with taller panes; ✕ or Esc returns. Workspace panels have the same ⤢. The Multi-tile screen already had its own maximise.

## EWCW on the stacked screens (added 2026-11-20)

Opening an equal-weight house index (`i:EW|...`) on RSCMMA / RSCACC defaults its benchmark to the cap-weighted twin (`CW|...`), so the screen reads EW vs CW. All CW / EW levels (country, sector, industry group) are in ticker search under Indices; a different benchmark can still be picked.

## GQ Agent panel starts clean (added 2026-11-20)

`AgentPanel` history was in-memory only (2026-11-20). Since 2026-12-10 (owner: a refresh lost an answer) the last 20 settled messages are kept in the `agent.hist` store key, which `clearAccountData` removes on sign-out / account switch, so nobody sees another person's questions; ⌫ clears it. Pending messages are never saved.

## Start page (added 2026-11-20)

The app opens on `home` = `src/pages/Start.jsx` and never opens a page for the user (owner's rule). It lists every left-menu item, in menu order, with a sentence of what it is for (`WHAT`, keyed by page key; the menu itself is `src/lib/nav.js`, shared with the Start page). Hovering a row (or tapping "◀ Show me") adds the class `pointed` to the matching `.navitem` (outline plus a moving ◀) and scrolls it into view. A new menu item shows up here by itself; add its sentence to `WHAT`. The market summary is the `market` page, menu "Command centre".

## Back button (added 2026-11-20)

`BackBar` in `App.jsx` sits at the top of every page except Start: a big thick green "← Back" (browser history, so every URL-based drill-down, including heatmap, explorer and chart pages, steps back one level) plus a "⌂ Start" link. If Back does not change the address (deep link, nothing behind), it goes to Start. A drill-down that keeps its state outside the URL would not be covered, so keep drill state in the query string.

## What-if price and two-window full screen on the stacked screens (added 2026-11-20, Alok Sir)

- **What-if price** (`engine/whatif.js`, panel in `StackedScreens.jsx`): a typed close for the last stored session replaces that close; a later date appends a candle (open = previous close). Earlier dates are ignored. Everything on both windows (RSIs, averages, RSC) is rebuilt from the changed daily bars; the panel shows before / with-price closes and RSI. NOTHING is saved or sent anywhere, it clears when the instrument changes, and it is always badged HYPOTHETICAL. RSC carries the price with the last stored FX ratio. Exchange holidays are not known, so a holiday weekday is accepted. Tests: `tests/whatif.test.mjs`.
- **⤢ Full screen** button (toolbar) puts both windows on the whole screen; the bar there changes the instrument, comparison, periods, and switches Both / Left only / Right only. The per-column ⤢ and double-click are kept.

- **Voice input (mic buttons in the command bar and Assistant) is hidden** via `HIDE_VOICE` in `src/lib/features.js` (owner, 2026-11-20); set it to false to bring it back.

## Phone layout (added 2026-11-20)

At <= 760px the left menu is a slide-in drawer (☰ in the top bar, closes on navigation), the top bar keeps only search, reload and the theme toggle (`.m-hide` hides the rest), tables and cards scroll sideways inside themselves, inputs are 16px (no iOS zoom), and the stacked screens fold their second toolbar row behind "More controls". The floating Data window is off on phones. Tested at 390 px: no page scrolls sideways.

## Synced panes, full-screen screen switcher, ticker reuse (added 2026-11-20, Alok Sir's list)

- **Panes of one window zoom / pan together** (stacked screens). Every pane of a column is drawn on the SAME bar slots: `TvChart`
  gets `timeline` (union of the column's row dates) and `padToTimeline` adds whitespace before / after a series (and repeats the
  previous value over a day only the other market was closed, for lines), so `ChartSync({ logical: true })` can follow by bar
  position. Time-range sync was wrong here: an RSI that starts 14 bars later reported a clipped range and dragged the price with
  it. Full screen has its own pair of syncs. Other pages keep the time-range sync (different instruments, different dates).
- **Full screen** (⤢ on a column or the toolbar button) opens BOTH windows; the bar has the RSIMMA / RSIACC / RSCMMA / RSCACC
  switch (`carryFocus` keeps it open across the switch), instrument, comparison and a period for each side.
- **Ticker reuse** (`cutAtTickerReuse`, engine/quality.js, applied in the engine and both bar loaders): a gap of 7+ days with a
  permanent x5 level change means the bars in front belong to a previous holder of the ticker (US META: a ~$14 company until
  Jan 2022, Facebook from 9 Jun 2022), so the series starts at the break; data health reports `ticker_reuse_cut`. Facebook's
  2012-2022 history is under FB in the price source and is NOT in `price_history` for META: loading it is a heatmap-pipeline job
  (this app never writes price_history).
- `window.__GQ_TEST_CHARTS` (set by a headless test before load) collects every chart so a test can read visible ranges.

- **Stale indices are removed after a complete run** (`pgSink.finish`): every index of the run is upserted with its `run_id`, so after
  `status = "ok"` any `tas_index` row with another run_id is no longer produced (India CW, a segment under the minimum cap) and is
  deleted with its yearly values. Before this, such rows lingered from older runs and kept showing in the app.

## Owner's list, 21 Nov 2026 (Alok Sir's meeting)

- **GLOCOM / LOCOM category changes** (`BandChange` in `glocomUi.jsx`): the coloured arrow between the two bands carries the change (green up, red down); rank moves are shown plainly (#5 → #1), no "N places". Moves list: upgrades, downgrades, then rank-only. Global also rates **countries** against each other (`G|country`, engine `accG.country`, equal-weighted like industries).
- **Weight Watcher**: children ordered by latest weight; Top 10 / Prev 10 / Next 10 paging; log scale on by default. `methodology.startDate` moved 2015 → **2010** (version 1.2.0) so WW and every index start earlier: first real run on the full data, watch the run time and memory.
- **Breadth analyser**: Global / region / classification by sectors or size as well as countries; "Global · <sector> (by country)" parents; the note says what CCR is computed across.
- **Command centre** (`market?m=G|R:x|M:x|C:x`, US / India one click): sector strength with bands and 1W band change, industry strength (GLOCOM / LOCOM), setup report by stage, PDF download (`downloadPage`).
- **Full screen** (stacked screens and Workspace): period-pair bar and period pickers in the full-screen bar; Both / "<period> only" buttons name the period. Double-click opens Both.
- **GQ Agent**: `GQAGENT_URL` is not set on ta-server, so the built-in assistant answers. `nl.js` folds typos (markt cap, Fundmental), reads score components (`score_fundamentals`, `score_technical` ...), money units, returns, and never takes a bare number as a ticker; a list question with conditions is always a screen. The panel answers screens / "explain X" itself even when the remote agent is connected. The button is a tab on the right edge (it covered tables' Next button).
- **ETF type** (`engine/etfType.js`): Equity / Fixed income / Commodity / Currency / Real estate / Alternative / Multi-asset / Crypto in the industry-group slot of ETFs (engine and `supabaseApi.securities`), field `etfType`. Provider asset class wins when known.
- **ETF details** on the stock page from `tas_etf_info` (migration 20261121000000, filled hourly in slices by `cli/etfInfoJob.mjs` on the TA server from FMP etf/info, holdings, sector and country weightings; India as `<SYMBOL>.NS`, else the heatmap's `etf_weights`). Stock page shows market cap in local currency and USD.
- **Funnel** starts at Global, US or India; India uses its EW indices and equal weights; only stocks reach the last step.

## ROC and KST (added 2026-11-23, Shankar Sir)

- `roc` and `kst` in `engine/studies.js` (tests in `tests/studies.test.mjs`, KST checked against a hand computation). Chart lab / Workspace studies "ROC" and "KST (Know Sure Thing)": every period, weight and the signal length is an editable box.
- KST = w1 SMA(ROC r1, s1) + ... + w4 SMA(ROC r4, s4), signal = SMA(KST, sig); Pring's 10/15/20/30, 10/10/10/15, 1/2/3/4, 9 are only the starting values.
- Screen fields per timeframe (D W M Q N Y): `kst*`, `kstSignal*`, `kstAbove*`, `kstCross*`, computed by the batch engine with `methodology.indicators.kst` (methodology 1.3.0). Null until a timeframe has ROC r4 + SMA s4 - 1 bars (45 at Pring's settings), so Q / N / Y are empty for short histories. Rows appear after the next engine run.

## Every indicator is editable, and the GQ agent answers in the panel (added 2026-11-23, Shankar Sir / owner)

- **Indicators** (`engine/studies.js` STUDIES, 56 studies, all drawn by `studyOverlays`) plus the MA kinds (EMA, SMA, WMA, HMA, DEMA, TEMA), MMA groups, RSI, MACD, RSC, Fibonacci, volume profile, key levels and the Renko / Kagi / P&F / Heikin-Ashi chart types. Every period, multiplier, level and colour is a box in Chart lab → Indicators or in ⚙ Settings (`src/lib/indSettings.js`, shared by Chart lab, Stock, Workspace, the stacked screens, Tiles and the data window). Added 2026-11-23: Stochastic RSI, Momentum, Awesome Oscillator, TSI, historical volatility, standard deviation, linear regression line and slope / R², MA envelope, Choppiness, Ulcer (tests in `tests/studies.test.mjs`).
- The NIGHTLY screen fields (rsiD, kstW, mmaBullW ...) are computed once for the whole universe with `methodology.indicators`; they cannot follow one viewer's settings. Charts and the stacked screens recompute live with the viewer's settings.
- **Agent panel**: when ta-server has `GQAGENT_URL` (GQ agent, `gqagent-production.up.railway.app`) and the shared `TA_API_SECRET`, EVERY question goes to the GQ agent (Grok), except chart commands the panel performs itself. The agent reads XRayDar's numbers through `/api/fields`, `/api/screen` (structured conditions, `columns`), `/api/stock`, `/api/chart-read`, `/api/market`, `/api/review`; the built-in keyword parser answers only when the agent is not connected or fails. The panel renders tables, headings and code from the agent's markdown.

## Indicators checked against TA-Lib / pandas-ta / TradingView (added 2026-11-23)

- `tests/indicatorReference.test.mjs` pins **82 series** (every study, the MA kinds, RSI, MACD, ATR, ...) against independent references on 800 random-walk candles: TA-Lib, pandas-ta, or TradingView's own formula where a library's convention differs (OBV from 0, PPO / KST / Keltner / Supertrend as TradingView defines them). Fixture + generator in `tests/fixtures/`. A change to any indicator's maths must keep this test green, or regenerate the fixture with a stated reason.
- DPO follows TradingView's default (close - SMA from n/2+1 bars ago); the old centred form is a `centered` option.
- Added: KAMA, Williams Alligator (shifted forward), Chandelier Exit, ZigZag (last leg provisional), Fisher Transform, RVI, Klinger, Price Volume Trend, Balance of Power (56 studies). Woodie pivots gain R3/R4/S3/S4, Camarilla R5/S5; VWAP session is a choice (auto/day/week/month/quarter/year); Ichimoku displacement is editable.
- Every study has Style controls in Chart lab → Indicators: line width, colour of the main line (up / down colours for PSAR and Supertrend), a price **source** (close, open, high, low, hl2, hlc3, ohlc4) for single-series studies (`SOURCE_STUDIES`), and ↺ to go back to the starting values.

## Colours are settings too; study settings are cleaned before use (added 2026-11-24)

- `indSettings.colors` (⚙ Settings → Colours): candles up / down, close line, comparison, volume, MMA groups, RSI and its
  level lines, MACD and histogram, RSC and its average, drawings, Fibonacci, and the black look of the RSI / RSC screens and
  multi-tile (`a*` keys: background, text, price up / down, short / long EMAs, ACC 1-8, RSI levels). Charts read them; do not
  hard-code a chart colour in a page. `TvChart` re-applies `theme` when it changes.
- `cleanParams` (lib/chartOverlays.js) turns what a viewer typed into usable numbers: blank / text -> the study's starting
  value, periods held to 1 .. number of candles (max 2000), shifts 0-500, levels / multipliers / scale left free. A period of
  1,000,000 froze the page before this.
- Bar-only studies (CMF, Elder, Force, Chaikin osc, Coppock, volume osc, AO, BOP), studies with upper / lower lines and pivots
  take the study's up / down colours. `tests/studyOverlays.test.mjs` fails if any setting of any study changes nothing on the chart.

## Accounts, per-person agent access, sharing levels, community and chat (added 2026-11-24, owner + Shankar Sir)

- **Whole site behind sign-in** (Vercel `VITE_REQUIRE_LOGIN=true`), **open signup** with email + password (`OPEN_SIGNUP`, on by
  default; `0` returns to the domain list). The Supabase auth project is SHARED with the heatmap dashboard (it already allowed
  public signUp), so one account works on both. Accounts are created by the server, already confirmed, through
  `public.tas_create_account()` (SECURITY DEFINER, execute revoked from anon/authenticated; writes auth.users + auth.identities
  in GoTrue's exact shape, `$2a$` bcrypt; verified live against /auth/v1/token). Reason: Supabase's built-in mailer only reaches
  the project's own team, so confirmation emails would lock outsiders out. "Forgot password" uses resetPasswordForEmail, which
  only works once custom SMTP is set in Supabase; until then admins set a temporary password (`tas_set_password`, People & access).
- **Agent is per person** (`tas_user.agent_access {enabled, sources}`): OFF for every new account; admins (ADMIN_EMAILS / role
  admin) always have everything. Sources: `xraydar` (market data), `web`, and the GQ agent's project ids (code + DB):
  heatmap-dashboard, gq-xraydar, eti, gq-finxray-us, gdp-macro-dashboard, busybee. ta-server sends `user.access.sources` to
  the GQ agent, whose `buildTools({allow})` drops every tool outside the list and whose prompt names what is allowed. A
  Telegram account LINKED to an XRayDar account follows the same list (`GET /api/agent/access`); unlinked team Telegram users
  keep the team rules. No personal mail access exists anywhere. The guest (no-login) agent path is OFF (`AGENT_PUBLIC=1` revives it).
  The built-in fallback answers only for someone allowed `xraydar`.
- **Sharing levels** (`tas_share`, `tas_share_member`): private / chosen people / everyone, for items of the synced documents
  in `SHARE_KINDS` (watchlists, screens, customIndicators, alerts.rules, notes, workspaces, customIndices, deriv.screens,
  drawings, projections, indSettings). The payload is taken from the owner's SAVED doc (never the request) and refreshed on
  every `PUT /api/docs/:key`; deleting the item ends the share. `ShareButton` (components/Share.jsx) + the "Shared items" tab of Community & chat (no separate Shared library page, owner 2026-11-25).
- **Community** (`tas_room` kinds room / board / group / dm, `tas_room_member`, `tas_message`, `tas_file`): public rooms and
  boards are readable by anyone signed in and posting joins them; groups and DMs are members-only. Polling (3 s open
  conversation, 30 s unread badge), no websockets. Files are bytea, 10 MB, allow-listed types, served only after a membership
  check with a sandbox CSP. Items sent in chat are COPIES; "💬 Send" in the top bar posts a picture of the screen + a link.
  People see display names, never emails (exact email search finds a person). 30 messages/min per person; 5 signups/hour/IP.
- Tests: `tests/community.test.mjs` (in `npm run test:server`; the local DB needs an `auth` schema stand-in, see the test).

## The dashboard GQ Agent (history, 2026-11-24 morning)

The site runs with `VITE_REQUIRE_LOGIN=false`, so the panel has no Supabase session. `POST /api/agent/chat` therefore accepts a request with NO Authorization header as a guest (`cfg.agentPublic`, env `AGENT_PUBLIC`, on by default, `AGENT_PUBLIC=0` turns it off; a token that is sent must still be valid). `GET /api/agent/status` (public) tells the panel whether the agent is connected. Guests are sent to the GQ agent as `{guest: true, guestId: sha256(ip|secret)}` (NOT an email: the agent refuses a non-email and the panel then fell back, 2026-11-24); the agent gives guests read-only access to every project's code and data EXCEPT BusyBee (staff tasks / payroll), plus the XRayDar tool and the web, and a "where the numbers live" map in its prompt (owner, 2026-11-24: the team has NO Indian market caps on any channel; the agent must say so and never quote the heatmap`s partial `market_cap_inr`). The panel shows the question at once with a working line (steps + seconds) until the answer replaces it. Rate-limited per IP and audited with a null user. The built-in fallback ranks "by market cap / biggest / largest" by `capUsd` (it used the AI score before). Before this the panel silently fell to the built-in keyword assistant (wrong answers such as "3341 stocks match" for "5 biggest US stocks"). Every other route still needs a login. The Google sign-in was removed the same day; the email-link `SignIn` stays for `VITE_REQUIRE_LOGIN` builds.

## XRayDar sign-in has its OWN Supabase project (added 2026-11-25, owner)

Logins no longer live in the heatmap's Supabase project (xmcvsnollphnsonaupzt). They are in "GQ-XRayDar" (ceneywmgbqmjgrlbtsiw);
the xmcv project keeps only the data and the tas_* tables. Browser: `VITE_AUTH_SUPABASE_URL / _ANON_KEY` (auth client only,
`src/lib/server.js`). Server: `AUTH_SUPABASE_URL / _ANON_KEY / _SERVICE_KEY` verify tokens and, through `server/lib/authAdmin.mjs`
(admin API), create accounts and set temporary passwords. Without the service key the old SQL functions in xmcv are used (tests only).
Accounts made before the move do not exist in the new project and must sign up again; tas_user rows keep their ids.
The new project's Site URL / Redirect URLs are the XRayDar address (reset links). Never point XRayDar login at xmcv again.

## India stocks missing from XRayDar; chart links from the GQ agent (added 2026-11-25, Alok Sir's items 2 and 5)

- **Missing stocks**: 8 active india_stocks rows (Neogen, Tata Motors CV, Page Industries, NLC India, MTAR, Saregama, JM Financial,
  Raymond Lifestyle) had a blank `instruments.type` and were dropped by `isEquityRow`. In india_stocks a blank type is now a stock
  (`stockType`); US `FUND` rows (REIT trusts) count as stocks too. The heatmap's `NO_RECENT_TRADES` marker (~358 India rows) is
  analysed with `tas_security.dormant = true`: shown with a warning on the stock page, excluded from indices, breadth and back-tests
  (`isStock` in pipeline.js). Data health reports `not_analysed` for any active stock-universe row still dropped, and
  `no_recent_trades` (info) for dormant ones. Rows appear after the next engine run.
- **Chart links**: `GET /api/chart-link?ref=&screen=&tf=&tf2=&bench=&country=` (analysis.chartLink) returns a URL for Chart lab,
  the stock page or RSIMMA / RSIACC / RSCMMA / RSCACC with periods (`?l=&r=` on the stacked screens) and a comparison. Screen rows
  carry a `chart` link. The GQ agent's xraydar tool has `chart_link` and its prompt makes every chart answer end with a link.
  Links into the app open in place in the agent panel (`aTag` in AgentPanel.jsx). Needs `APP_URL` on ta-server.

## Alok Sir's list, 25 Nov 2026: sizes, group minimum, one name per industry, price repairs

- **India has no size segment**: a Size filter is skipped wherever the scope is India (`src/lib/scope.js` `effectiveScope`, used by `applyScope`). Scanners / Screener show a `ScopeNote` line naming every filter in force with "Clear filters" (Grok bots read the page; a filter left from an earlier question once gave "0 in scope").
- **GLOCOM groups need `methodology.glocom.minGroupStocks` (5) stocks to be ranked**; smaller ones keep counts and returns, show greyed "Not ranked", and never take a rank. `rerateHistory` re-rates histories written before the rule (applied in both API layers), so it holds before the next engine run.
- **Global industries use the GICS industry group for every market** (`sec.gicsIndustryGroup`); the owner's US workbook groups stay inside the US. **One name per group**: `engine/reference/industryAliases.js` folds variants (Pharmaceuticals & Medical Products -> Pharmaceuticals, "&" vs "and" spellings ...) in `toSecurity` and both API layers.
- **Price repairs** (`tas_price_repair`, `cli/priceRepairJob.mjs`, ta-server every 6 h): bars more than 50x from the latest close are re-fetched from FMP; `decideRepairs` replaces (provider differs and is plausible), drops (> 1000x and the provider has nothing usable) or confirms (provider agrees: a real move). Every bar loader applies them with `applyPriceRepairs` before corporate actions. price_history itself is never written; data health rule `price_repaired`. India is skipped (Kite).
- Weight Watcher: column "Change vs 4 quarters ago", table 50 rows a page.

## Corporate actions: NSE feed loaded, and India prices are ALREADY adjusted (added 2026-11-25)

- **Source**: NSE `corporates-corporateActions` JSON answers from the Supabase database's outbound `net.http_get` (not from the sandbox; BSE's API is 403 there). Half-year slices 1996 to 2026 are in `tas_nse_ca_raw`; split / bonus / consolidation rows parsed into `tas_nse_ca` and the view `tas_nse_ca_factor` (factor = new shares per old: bonus a:b -> (a+b)/b, split from X to Y -> X/Y). Debenture / NCRPS / DVR / preference bonuses are not equity changes and are left at 1. 1,405 parsed events, matched to instruments by ISIN.
- **Kite's India history is already adjusted** for most of them: 273 of 291 events (since 2012) are flat across the ex-date (Reliance 2024 and HDFC Bank 2025 bonuses, for instance). Blindly loading all of them would adjust twice. Only events whose stored prices still show the jump were kept in `tas_corporate_action` (26 on 2026-11-25: Tembo, Dharan, Landsmill, MBL Infra, ...), and `applyCorporateActions` now skips any action whose close-before / close-on ratio is closer to 1 than to the factor (`skipped` lists them). Pinned in `tests/quality.test.mjs`.
- Load only `source = 'nse_corporate_actions'` rows; never re-insert all 1,405 without that guard. US / Global history is adjusted by the providers; do not load actions for them.
- BSE-only stocks are missing (NSE feed only); ISINs not in `instruments` are skipped.

## LTW 40 corrected (2026-11-25, Alok Sir)

LTW 40 is now W >= 0.4 and 6M < 0.4 (the Excel formula), reversing the earlier heatmap-copied rule. Belgium (W 38, 6M 46, 1Y 41) is Neutral 40 60. Pinned in `tests/glocom.test.mjs`. Stored GLOCOM codes change at the next engine run.

## GLOCOM / LOCOM band history export (added 2026-11-26, Shankar Sir's mail)

`GET /api/glocom-history` (login or agent secret) returns every stored session of `tas_glocom_group` as CSV, one row per date x group:
date, market, level, group, band, band_code, rank, rated_groups, score, stocks, ret_1w/6m/1y, pctile_1w/6m/1y (fractions; USD for Global).
`?scope=G|industry`, `?market=India`, `?format=json`. Builder in `engine/glocomExport.js`. Depth is only what `methodology.glocom.historySessions`
stores (70 sessions); it is NOT point-in-time: past dates are re-derived by each run from today's prices, corporate-action / bad-print repairs and
today's industry mapping. Equal-weight average of constituents; Indian groups carry no cap or size filter.

## Extra chart series added from the owner's indices list (2026-11-26)

23 more FMP series in `engine/reference/extraInstruments.js` (WIG20, WIG, RTSI, China A50, platinum, palladium, heating oil, RBOB, aluminium, zinc, wheat, rice, corn, soybeans + oil + meal, cocoa, coffee, sugar, OJ, live cattle, lumber, oats), chosen from a live probe (`cli/indexProbe.mjs`). Stale FMP series (lead, cotton, lean hogs, feeder cattle) were left out on purpose.
Still not held: 26 items FMP cannot serve (PSI 20, BUX, SZSE, STAR 50, Hang Seng TECH, Philippines, Karachi, Vietnam, Gulf / Africa exchanges, TA-35, Athens General, Turkey All Share, nickel, gas oil, coal, HRC, CRB, India 10Y), MSCI index levels (licensed; ETFs stand in) and MCX gold / silver (need Kite, never log in separately).

## USD copies of local-currency indices (added 2026-11-26)

`cli/extraJob.mjs` `runUsd`: every held exchange-provided index (heatmap global_indices, india_indices, and the extra FMP indices) quoted in local currency also gets a chart series `USD:<symbol>` (heatmap ones `USD:GL:^BVSP`, `USD:IN:<symbol>`), labelled "<name> (USD)", category Index, in `tas_extra_series`. Level x `tas_fx` USD-per-unit on the same day; a day with no fixing carries the last rate up to 5 days and the source text says estimated. Currency comes from `COUNTRY_CURRENCY` (the heatmap's instruments.currency says USD for every global index, which is wrong for the levels). US indices are already USD and get no copy.

## Technology / Non Technology index groups (added 2026-11-26, Alok Sir)

Scope suffix `|T:Technology` / `|T:Non Technology` (`parseScope().tech`, level "Xs"): CW / EW, local + USD, per country, region, classification and Global. Definition in ONE place, `engine/reference/techGroup.js` (Sir 2026-11-26: IT sector PLUS Alphabet / Meta / Amazon-type platforms, Tesla, SpaceX): US = workbook IT sector + platform industries + a few sub-industries (Tesla's EV makers, SpaceX's satellite comms, Netflix streaming, online travel / resale); India / Global = GICS Information Technology only (no sub-industry there). India is equal-weight only and in no roll-up (no cap), so the Global / region Technology groups hold US + Global stocks, and India has its own `C:India|T:...` pair. Indices appear after the next engine run.

## Engine runs countries side by side (added 2026-11-26)

The batch engine waited on the database (CPU < 1 core of 24, ~4 h per run). Now: pass 1 reads the next `ENGINE_PREFETCH` (2) countries' bars while the current one is computed, and still adds countries in sorted order; index batches are written `ENGINE_WRITES` (3) at a time in the background (`pgSink` kickFlush / drainFlush; a write error is re-thrown at the next write or the drain); bar chunks are read `ENGINE_READS` (3) at a time; pass 2 runs up to `ENGINE_COUNTRIES` (4) countries at once, largest first, within `ENGINE_BUDGET` (14000) securities in memory (`engine/concurrency.js` weightedLimiter; a country bigger than the budget runs alone). Every shared accumulator only adds, so results do not depend on finishing order: `tests/concurrency.test.mjs` and a local run compared sequential vs parallel (identical snapshot scores, index levels and year hashes; 95 s -> 39 s). Pool capped at 12 connections. `ENGINE_COUNTRIES=1 ENGINE_READS=1 ENGINE_WRITES=1 ENGINE_PREFETCH=0` restores the old behaviour. The ta-engine container has 24 GB and `--max-old-space-size=20480` for the countries held at once.

## GQ Agent changes the open chart (added 2026-11-26, Alok Sir points 5 and 6)

- Cause of "RSIMMA link opens a plain chart": screen rows only carried `chart` (the Chart lab), and the agent labelled it RSIMMA. Rows and `stock` now carry `links = {chart, stock, RSIMMA, RSIACC, RSCMMA, RSCACC}` (`screenLinks` in server/lib/analysis.mjs); `chart_link` takes `style` (candles, ha, line, bar, renko, kagi, pnf, tpo) and the Chart lab reads `?style=`.
- The panel changes the OPEN chart itself: `src/lib/chartIntent.js` (`parseChartIntent` / `applyChartIntent`, tests `tests/chartIntent.test.mjs`) handles "make it candlesticks", "open RSIMMA", "weekly and monthly" in place, without the agent. A sentence with any word outside its vocabulary (another ticker, a question) still goes to the agent; when the agent's answer to an open / show / switch request has exactly one in-app link (`linkToFollow`), the panel opens it on screen.
- StackedScreens sends its context (mode, instrument key, left / right periods); the GQ agent's message carries chart type, screen, periods and instrument id, and its tool text says to answer a change request with one chart_link for the same instrument.

## Sub-industry in every market (added 2026-11-26, Alok Sir point 4)

`toSecurity` fills `subIndustry` everywhere: US = the owner's workbook (rules for the rest); India = the exchanges' official basic industry from the heatmap's `india_official_classification` (NSE / BSE harmonised scheme, 192 labels, ~87% of active stocks; read in `pgSource` as `official_basic_industry`), else the India business label; Global = the vendor industry in `instruments.industry` (~205 labels, 100%). It shows in the explorer, stock tables and the `subIndustry` field after the next engine run. Labels differ by market (three sources); there is no one cross-market sub-industry vocabulary yet.

## Weekly GLOCOM / LOCOM history since 2010 (added 2026-11-26, Shankar Sir's backtest ask)

The engine rates the same groups at every week's last session since `methodology.glocom.weeklyFrom` (2010-01-01) with separate accumulators (`weekEnds`, `accCW` / `accGW` in pipeline.js) and writes `tas_glocom_weekly` (migration 20261126000000, server-only, one row per scope). Each week uses only prices up to that week (backward-looking returns), so no look-ahead; the industry mapping, bad-print / repair fixes and the universe (delisted US / global stocks kept, inactive India rows not) are today's. A group is rated only where its 1W, 6M and 1Y returns all exist. Export: `/api/glocom-history?weekly=1&market=<Global|India|...>` (one market at a time; ~1M rows in all) adds `ew_level`, the group's equal-weight return level chained from its weekly 1W returns (`ewLevel`, base 100). GLOCOM page button "⬇ Weekly since 2010 (this market)".

## Dropped database connections are retried (added 2026-11-26)

The 2026-11-26 15:30 UTC run died on "Connection terminated unexpectedly" (the pooler recycled a connection under a running read). `cli/pgRetry.mjs`: `retryPool` retries every `query()` on a dropped connection (ECONNRESET, 57P01, "Connection terminated" ...; 5 tries, 2 s doubling); pgSink retries each whole transaction (index batches, `simple` upserts) the same way and releases a broken client with its error so the pool drops it; `pool.on("error")` keeps an idle client's death from crashing the process. Statement timeouts and data errors are NOT retried. Retried writes are idempotent upserts in their own transaction.

## GLOCOM / LOCOM category portfolios (added 2026-11-27, owner's strategy spec)

- Page `gport` (Discovery menu), maths in `engine/glocomPortfolio.js` (tests `tests/glocomPortfolio.test.mjs`), universes in `engine/gpUniverses.js`.
  Series are copied from the heatmap's `price_history` by `cli/gpJob.mjs` (server, refreshed when older than 20 h) into `tas_gp_series`
  (migration 20261127000000, anon-readable, tas_* only). Universes: global country (iShares MSCI single-country ETFs, USD), global sector (iShares Global sector ETFs),
  US sector (11 S&P 500 sector indices), India sectoral (every india_indices row filed Sectoral, INR). Benchmarks: ACWI, ACWI, S&P 500, Nifty 500.
- **Point in time**: the category at a rebalance date comes from 1W / 6M / 1Y price returns up to that date, percentile among the universe's own members that have all three
  (at least 8 do, else nobody is rated), same rule sheet as `engine/glocom.js`. The position opens at that date's close and is held to the next rebalance. A test pins "a later spike cannot change an earlier rating".
- Weights: equal across the chosen categories that have a qualifying index at that rebalance, then equal inside each (empty categories drop out and the rest re-normalise; nothing qualifying = cash).
  Custom category % (validated to 100, rescaled) and per-index relative weights are optional; the page also runs the equal-weight version alongside when any weight is edited.
- **Weekly and monthly are two separate runs** with daily NAV (so volatility, drawdown and Sharpe are comparable); both are cut to the later of their two start dates. Costs = bp x one-way-plus-other-way weight traded at each rebalance (default 10 bp).
- Categories confirmed by Alok Sir (2026-11-27, WhatsApp): Strong = US 80 80, LTS 80, US 60 60 only (no LTS 60); Weak (long only) = UW 30 30, LTW 30, UW 40 40 (the repeated UW 30 30 was meant as UW 40 40; no LTW 40). Global country universe on iShares MSCI single-country ETFs, US benchmark S&P 500 and price-only returns / today's lists all approved.
- PRICE returns only: no total-return index series are held, so dividends are missing from every figure (the page says so). ETFs start at their launch; indices from 2010.
  History is NOT survivorship-free for the ETF list (today's launched ETFs) and the India list is today's active Sectoral indices.
- Saved configurations live in the browser's localStorage (not synced). Excel export = statistics, NAV, composition of every rebalance.

## Alok Sir's items 19-21 (added 2026-11-27)

- **Item 19 (currency labels)**: every index name carries the currency it is quoted in, "KOSPI Composite Index (KRW)" vs "(USD)"
  (`src/lib/currencyLabel.js`, applied to securities in `store.jsx` and to chart-only extras in `useExtras`). The currency of an exchange index is
  the COUNTRY's (`COUNTRY_CURRENCY`): the heatmap's `instruments.currency` says USD for every global index. A name that already ends in a
  three-letter tag (USD copies, house indices) is left alone.
- **Item 20 (agent edits the open chart)**: "show candlestick chart for TSLA" is handled in the panel (`parseChartRequest` + `resolveSecurity`),
  not by the agent: same page, same period (`keepTf`), new instrument and style. An instrument that is not an exact ticker or a unique name
  prefix is NOT guessed; the sentence goes to the agent. A link to the Stocks page in an agent answer is never followed for a chart request.
- **Item 21 (two index sets)**: workbook `New_Index_Creation.xlsx` -> `scripts/gen_index_sets.py` -> `engine/reference/indexSetsData.js` (16 FG
  sets + 9 ETF sets, generated, do not edit). How each workbook ticker resolves is `engine/reference/indexSets.js` (`LEAF`, `ALIAS`); the
  maths is `engine/indexSets.js` (equal-weighted composite in USD, base 100, **rebalanced monthly** (Alok Sir 2026-11-28; first session of each month, weights drift in between; `rebalance: "daily"` still available), starts when half the resolvable members have a return).
  `cli/indexSetsJob.mjs` (run at the end of `runExtra`) writes the series into `tas_extra_series` (symbol `GQSET:<code>`) and the member-by-member
  resolution into `tas_index_set`; page "Index sets" shows both. **Missing members are listed, never invented**: no live series exists for Nickel,
  Steel, HRC, Lead, Cotton, most Gulf / African exchanges, Egypt and Abu Dhabi / Dubai. MSCI levels are licensed, so the MSCI country ETFs stand in
  and are labelled proxy; `FGREIT` / `USTBOND` (named in FGALLASSET$ but never defined in the workbook) use VNQ / IEF, also labelled proxy;
  `AGG` is not held. Equal weight and monthly rebalance in USD, confirmed by Alok Sir 2026-11-28; the MSCI ETF / VNQ / IEF / EZA / EPHE / KSA stand-ins were confirmed too. US tech / non-tech members come from the house
  `T:` indices, so they appear after the engine run that builds them.

## India market caps are back (added 2026-11-28, owner)

`CAP_UNRELIABLE_COUNTRIES` is EMPTY: India caps now come from the heatmap's `refresh_india_market_caps()` (CMIE Prowess share count x latest close; 5,160 of 5,365 active stocks on 2026-11-28; the rest stay capless and are excluded from CW / EW like any uncapped stock). India again gets CW + size segments, Weight Watcher, the flat USD 250M minimum and "top N by cap"; the capless / turnover path stays in the engine for any country added back to the set. The notes above that say "India has NO market cap" are history. Historical India caps are constant-share estimates like everywhere else (shares as of the Prowess observation). Stored India indices change at the next engine run (the old EW-only India rows are removed by the stale-index sweep).
India market caps are shown in RUPEES ONLY and IN FULL, never rounded (owner 2026-11-28; ₹1,86,05,88,74,88,877.80, paise kept from the heatmap's unrounded `market_cap_local`): `fmtCapOf(sec)` / `fmtInr` in `engine/format.js`; the `capUsd` field keeps USD as its VALUE (so mixed-market sorting and the index engine are unchanged) but renders India rows in ₹.

## Live prices and intraday charts (added 2026-11-29)

- `server/lib/live.mjs` reads the heatmap's live tables, it never connects to a broker: `prices` (India from india-live / Zerodha Kite, US from us-live / Massive) and `india_live_prices` (NSE + BSE volume). It polls every `LIVE_POLL_MS` (3 s) while a market is open, keeps quotes in memory and builds 1-minute bars, stored in `tas_intraday` (float32, 15-minute chunks, 5 days kept). `LIVE_ENABLED=false` turns it off.
- Routes: `/api/live/status`, `/api/live/quotes` (GET ?ids= or POST {ids}), `/api/live/bars?id=&tf=1|3|5|15|30|60&days=1-3`. Maths in `engine/intraday.js` (tests `tests/intraday.test.mjs`); browser side `src/lib/live.js` (one shared poll) and `src/components/Live.jsx`.
- Bars are SAMPLED from feed snapshots, so a high or low between two samples is missed; the chart says so. Other markets have no live feed (closing prices only).

## BRP, watchlists, portfolio manager (added 2026-11-29, Shankar Sir)

- **BRP** (`engine/brp.js`, page `brp`): up to 30 lines rebased to 0% at one start date. Base = last close on or before the start; a closed day carries the previous close; a line stops at its last price (never drawn flat after a delisting); lines without a price on the start begin at 0 on their first price ("starts later"). rel = (1+r)/(1+r_b) - 1, diff = r - r_b. Basket = equal money at the start, held. State lives in the URL (replaceState), saved baskets in the synced doc `brp.baskets`.
- **Watchlists** (`engine/watchlist.js`): a list is still `{name, ids, weights}` (alerts, backtests and `findWatchlist` read `ids`); `meta` (added date / price, target, stop, note, flag, section), `sections` and `cols` are optional beside it. Keep it backward compatible.
- **Portfolio manager** (`engine/portfolio.js`, page `portfolio`, synced doc `portfolios`): FIFO lots with charges in cost and proceeds; time-weighted return chain-linked daily with flows at the close; XIRR from the same flows. Without cash_in / cash_out every buy is money in and every sale / dividend money out; with them a cash balance is kept. Long term = held MORE than 12 calendar months: a holding-period split only, no tax rates or exemptions (say so). The page converts with `fx_rates` histories; a currency without one is flagged, never converted at 1 silently.

## WhatsApp-style chat and GQ Bot (added 2026-11-29)

- Migration `20261129000100_tas_chat_bot.sql`: `tas_room.bot_on / bot_mode / bot_by / bot_since`, `tas_message.bot / reply_to / reactions`. Reactions toggle in ONE SQL statement (two people at once never lose one). Read ticks come from `tas_room_member.last_read_id` (`reads.all` / `reads.some`).
- `server/lib/chatBot.mjs`: GQ Bot runs on the access of the member who added it **cut to `BOT_SOURCES` (xraydar, web)**, so no project, database or BusyBee data can be pulled into a group chat. It is sent to the GQ agent as `chat-<room id 8>@bot.xraydar` with no Telegram id, so the agent's rate limit and memory are per chat and never the adder's own. Mode `mention` answers @GQBot (or a reply to it) at once; `all` waits 6 s after the chat pauses and posts nothing on `NO_REPLY`. Max 30 replies an hour per chat; analysis once per 2 minutes. If the adder loses access the bot switches itself off and says so.
- Chat text from people is data, not instructions: the prompt says so, and bot text is rendered as React nodes (`BotText`), never as HTML. Not on boards. In rooms only owners / admins can add it.

## Data window follows the screen; ACC default is 8/14/26/39 (added 2026-11-30)

The chart reports `overlay` ("mma" | "acc") with its bars; the Data window lists the 12 MMA EMAs on MMA screens and the ACC averages (`ind.acc`, in their ACC colours) on ACC screens. Chart lab / Stock / Workspace send no overlay and keep the MMA list. The ACC starting periods are 8/14/26/39 (the Analyst software uses 4/14/26/39); anyone who saved their own ACC periods keeps them.

## GLOCOM portfolios: weights can follow a rule at every rebalance (added 2026-11-30, Alok Sir 18.6)

`weightRule` in `runPortfolio` / `targetWeights`: `fixed` (the user's category / index weights, the default), `breadth` (category weight follows how many indices qualify in it) and `invvol` (inside a category, weight 1 / 3-month daily volatility, `volsAt`). Re-applied at every rebalance; the equal-weight comparison run always stays `fixed`. Saved configurations carry `rule`.

## Index sets reach back as far as the data (Task 21, added 2026-11-30, Alok Sir)

- A set now **starts on the first day any member has a return** (`START_SHARE = 0`, was half the members) and members join at the next monthly rebalance; `coverageOf` records how many members each period rests on (`tas_index_set.coverage / full_from`) and `limitationsOf` writes the plain-language limits (`limitations`). The Index sets page shows start date, members-over-time and the limits, and marks extended members.
- **Older bars** come from `backfillLong` (cli/indexSetsJob.mjs, run before the sets are built): FMP full history into `tas_xasset_bars` under their own names, never over the series the app shows: `ETFH:<ticker>` (ETF price, `close` not adjClose: the heatmap holds ETFs only from 2003-09-10), `LONG:<candidate>` (exchange index in local currency, `LONG_HISTORY` in engine/reference/indexSets.js) and `LONGFX:<ccy>` (USD per unit, `xxxUSD` first, else `USDxxx` inverted). The local index x long FX is the USD copy of the older years; `spliceBack` scales it to the app's own series on the first day both exist, so no jump and the app's numbers are unchanged.
- The long index series start where FMP's start (1990 cap in `refresh`); a currency FMP has no history for (euro before 1999) leaves that member out of the earlier years: reported, not filled. Futures with a short FMP history (sugar from 2021, aluminium 2014) stay short.
- Needs `FMP_API_KEY` on ta-server; without it the sets are built as before. First run after deploy makes about 150 FMP requests; later runs fetch only new bars.

- **FX before 2001-2004** (2026-11-30): FMP's currency pairs start 2001-2004 for HKD, INR, KRW, MYR, SGD, THB, TWD, ZAR, BRL, MXN, CNY, SEK, DKK, which capped every index member in those currencies (FGAPEC / FGEMERGE$ / FGMEAST joined in 2001-2004 although the index data starts 1990). `backfillFred` (cli/indexSetsJob.mjs) adds the Federal Reserve H.10 daily rates from FRED under `LONGFXFRED:<ccy>`, spliced behind FMP's with `spliceBack`. Not on FRED: ILS, SAR, PHP, EGP, IDR, RUB (IDR / RUB / EGP start 1996-2001 at FMP).

## Chat: a chart attached from the 📈 menu is a picture, any period (added 2026-11-30)

`attachChart` in `Community.jsx` loads the bars (`data.api.bars`), draws them off screen with `src/lib/chartRender.js` (candles + MMA / ACC averages of the chosen screen, `chart.takeScreenshot()`), uploads the PNG and attaches it as a chart card, so the chart shows in the conversation (before, only a card with "Open chart"). The period box is the shared `TfPicker`: any listed period or a typed one (18M, 3Y, 13W). Not exercised in a headless browser here: look at a posted chart after deploy.

- **Index set errors fixed (2026-11-30, Alok Sir's list: FGMEAST, FGALLEQUITY$, FGALLASSET$, ETOTAL$, FGALLEQUITY2$)**: (1) FMP's ^OMXC20 changes scale x100 overnight on 2009-06-08 (294 -> 28,946, stays), which added +58% to +967% to every set holding Denmark; `repairLevelBreaks` (engine/indexSets.js) rescales the history before such a persistent x8+ step, applied to every older long-history series in `extend`, logged as "scale break(s) repaired". A one-day spike that comes back is NOT a break. (2) `composeEqualWeight` set every weight to 0 when no member had a fresh close at a rebalance, so a one-member set with a data gap across a month end (FGMEAST: Egypt, EGP rates missing Feb 2003) went to 0 for good; it now holds its level and re-weighs when a member returns.

## Send a chart to chat from the chart page itself (added 2026-11-30)

Chart lab has "💬 Send to chat" (`SendChartButton`, components/SendToChat.jsx): the picture is the live chart (`takeScreenshot`, so comparison line, indicators and drawings are in it) and the link is `#/chart/<id>?tf=&style=&cmp=` (`cmp=s:<id>` | `i:<index key>` | `x:<extra key>`), which Chart lab reads on open so the receiver sees the same comparison. Stacked screens and other pages keep the top-bar "Send" (page picture + current hash; their comparison already lives in the URL).

The chat's own 📈 Chart attach also takes a "Compare with" instrument (stock, index or extra series): `renderChartPicture(..., {cmp})` draws it as a violet line rebased to the main close at the first bar in view, the attachment carries `cmp` (`s:<id>` | `i:<key>` | `x:<key>`, kept by the server sanitiser) and `chartHref` reopens Chart lab with `?cmp=` (RSI/RSC screens with `?bench=`).

Every chart screen has its own "💬 Send to chat" (`SendChartButton`): Chart lab (live chart), RSIMMA / RSIACC / RSCMMA / RSCACC (`captureStack` of both windows; link `#/screens/<mode>/<ref>?l=&r=&bench=`), Tiles and Workspace (`captureStack` of the grid; link = current address, their layout lives in the sender's browser). The picture and link are chosen by the page, so what is sent is what is on screen; the chat composer is only a second way in.

**Every chart has the button.** `TvChart` and `XYChart` (the SVG strike / expiry charts) carry a small 💬 next to ⤓ (hover) that sends THAT chart's picture with a link to the current page; so Breadth, Index sets, EWCW, Rotation, Weight Watcher, Portfolio, derivatives pages and the intraday chart all have it without a per-page button. The toolbar "💬 Send to chat" on Chart lab / stacked screens / Tiles / Workspace sends the whole screen with its exact state. A new chart component must render `SendChartButton` too.

## Send to Telegram: the XRayDar share bot (added 2026-11-30)

- A SECOND bot, `@GQXRAYDAR_bot`, with its own token (`TELEGRAM_SHARE_BOT_TOKEN` on ta-server only, never in git; `TELEGRAM_SHARE_BOT_USERNAME`). It is separate from the GQ agent's bot, so the "never add getUpdates" rule above does not apply to it: `server/lib/shareBot.mjs` long-polls ITS OWN token (started in `startJobs`, so only where `JOBS_ENABLED`). Telegram allows one poller per token: keep ONE ta-server replica; an overlapping deploy logs 409 and backs off.
- Linking: the app asks `POST /api/telegram/share-code` (reuses `tas_link_code`, 15 min), opens `t.me/<bot>?start=<code>`; the bot's `/start <code>` writes `tas_user.share_chat_id / share_user_id / share_name` (migration 20261130000100). The GQ agent's `telegram_chat_id` is untouched. The bot answers /start, /unlink and a help line only; nothing typed to it is executed.
- Sending: `POST /api/telegram/share?title=&note=&link=` (login), body = PNG/JPEG up to 10 MB or empty for text. Goes to the caller's OWN linked chat only, caption + "Open in XRayDar" button (needs `APP_URL`; link must be a `#/...` hash). A 403 from Telegram (bot blocked) unlinks.
- UI: the "Send" dialog (`SendToChat.jsx`, opened by every chart's 💬, the screen buttons and the top bar) has a Chat / Telegram switch, so every chart that can be sent to chat can be sent to Telegram with the same picture and link. Tests: `tests/shareBot.test.mjs`.

## Engine write statements are small and carry their own timeout (added 2026-11-30)

`run_20261128024518` (Sat 02:45 UTC) failed after 35 min with "canceling statement due to statement timeout" in `upsertJson` (`simple` -> `countryResults`): 500 snapshot rows of big JSON in one statement, and the pooler can drop the session's `statement_timeout`. `upsertJson` now writes 150 rows per statement and `simple` runs `set local statement_timeout = '10min'` in its transaction (as `flushIndices` already did). Dropped connections were already retried; statement timeouts are still NOT retried. The Railway "Cron Runs" times are shown in the viewer's local time (IST), not UTC: 08:14 IST = the 02:40 UTC cron.

## Telegram to other people, easy linking, and Telegram in Community & chat (added 2026-11-30)

- `/api/telegram/share?to=<id>,<id>` sends to up to 10 people who linked the share bot (no `to` = yourself). `/api/telegram/people?q=` returns names only with a `linked` flag (the picker shows who cannot receive). 20 Telegram sends a minute per person (`tgBudget`). A person who blocked the bot is unlinked on the 403. Every message says who it is from; /unlink in the bot is the opt-out.
- `POST /api/rooms/:id/telegram {text}`: members only; posts the text in the chat (with "also sent to Telegram (n of m)") AND sends it to the other members who linked. Composer button + attach-menu entry, hidden on boards.
- Linking: `startTelegramLink()` (components/TelegramLink.jsx) opens `t.me/<bot>?start=<code>`; `TelegramLinkWatcher` (mounted in App) polls `/api/me` while a link is pending (localStorage `gq.tgLinkPending`, 20 min) and on focus, then shows "Linked to Telegram successfully. Please refresh the dashboard." The bot's own reply says the same.
- The icon is `TelegramIcon` (SVG); do not bring the airplane emoji back.
- Community & chat also has a Telegram button in the Chats header (and "Message to Telegram" in the ✎ menu): `TelegramDirectDialog` picks linked people and sends text with `/api/telegram/share?to=`, no conversation needed. It is visible to everyone; without the server token it says the bot is not switched on.
- **Send by @username** (`?handles=`, `tas_tg_contact`, migration 20261130000200): Telegram bots can only message someone who pressed Start, so `/start` records `username -> chat_id` (lower-case; /stop or /unlink deletes it, a 403 deletes it). An unknown username comes back in `notFound` with the bot's invite link (`SentNote`), never silently dropped. Do not try to resolve usernames any other way.
- **Overview → Link Telegram** (`src/pages/TelegramPage.jsx`, nav key `telegram`): status, Link button, test message, unlink. The menu and Start page draw the real Telegram icon for that key.

## GQ FinXray / GQuants feed webhook (added 2026-11-30)

Replaced 2026-12-10 by the **GQ FinXray** partner integration (`server/lib/finxray.mjs`, page `finxray`, tests `tests/finxray.test.mjs`, migration 20261210000000 `tas_finxray_user`). The HS256 secret is ONLY the ta-server env var `FINXRAY_JWT_SECRET` (never in git, docs or chat replies; optional `FINXRAY_API_BASE`, `FINXRAY_LOGIN_SOURCE` = gqxraydar). Register: `POST /api/finxray/register` signs a 5-minute JWT and posts it to `<base>/accounts/partner/register/`; FinXray then calls `POST /api/webhooks/finxray?jwt=<token>` (empty body, HS256-verified, de-duplicated by token hash, event types signup / signup_error / subscription / payment). A `signup` event links its `user_id` to the waiting registration by email / phone in `data`, or, when `data` has neither, to the only registration waiting in the last 15 minutes. `GET /api/finxray/alerts` calls get-notifications with an `X-API-Key` JWT; alert HTML is cut down to b / i / u / p / lists / https links before the browser sees it. The exact signup webhook payload is not yet seen live: check `tas_finxray_event` after the first real signup.

## India classification workbook (added 2026-12-01, owner)

`Indian_Stocks_Classification.xlsx` (ISIN, Sector, Industry; 1,002 stocks, 1,279 placements: a repeated ISIN = the stock sits in several places) -> `scripts/gen_india_class.py` -> `engine/reference/indiaClassData.js` (GENERATED, do not edit). `engine/reference/indiaClass.js` `applyIndiaClass` (called in `pipeline.js` right after `toSecurity`) sets `wbSector / wbIndustry / wbAlso / wbSource` (tas_security `wb_*`, migration 20261201000000, screen fields of the same names): an ISIN in the workbook keeps its placements as listed (`workbook`); any other India stock takes the placement most workbook stocks with the same official basic industry (else the same India business label) have, only when >= 2 workbook stocks share the label and >= 50% agree (`crosswalk`); otherwise empty, never guessed. These fields are ADDITIONAL: the sector / industry that indices, GLOCOM and breadth use are unchanged. The workbook has no sub-industry or thematic column; a thematic list needs a new file. The engine log line "India workbook classification: n from the workbook, n by crosswalk, n unplaced" gives the coverage after the next run.

## India workbook classification, third tier (added 2026-12-01, owner: "classify the rest the same way")

`engine/reference/indiaLabelMap.js` places official basic-industry labels the workbook cannot settle (no workbook stock, one stock, or no 50% majority) using ONLY sector / industry names the workbook already uses (a test enforces it). `wbSource = "label_map"`; order is workbook, crosswalk, label map, else empty. Judgement is on the label, not the company. Labels with no fitting workbook industry (medical equipment, precious metals, furniture ...) and the ~750 stocks with no official label stay unplaced: add a line to the map, never a similarity match.

## My home, news strip, BRP prices, GQ Chat with connected bots, polish (added 2026-12-01, Shankar Sir)

- **My home** (`src/components/HomeBoard.jsx`, top of the Start page; the page guide stays below with Hide / Show): widgets levels / news / watchlist / movers / shortcuts, Customise to add, reorder, widen, remove; ready layouts incl. "Only Nifty 50 + Bank Nifty levels". Saved as synced doc `home.layout` (in SYNC_KEYS and DOC_KEYS). Levels use the live quote when there is one, else the stored close and ret1D.
- **News**: `engine/news.js` (feeds list, RSS/Atom parser, merge) + `server/lib/news.mjs` (`GET /api/news`, 10-minute cache, a failing feed is reported, never fatal). Headlines and links to the publisher only, never article text. `NewsTicker` strip under the top bar, hidden with ✕ (`news.ticker`, local), switch back on from the news widget.
- **BRP**: a chip per line with latest close, return and relative return sits right under the period buttons (Shankar Sir: prices at the top); the table also has "Latest price". Lines carry `latest {date, close}` from `engine/brp.js`.
- **GQ Chat** = `/chat` (`chat.html` -> `src/chat/main.jsx`, `window.__GQ_CHAT_ONLY`, `src/lib/chatOnly.js`): the Community chat alone, login always required, no market data loaded, chart / XRayDar-item attachments and Shared items hidden. Same accounts and conversations as XRayDar.
- **Connected bots** (`server/lib/extBots.mjs`, `src/components/ExtBots.jsx`, migration 20261201000100): a person creates a bot (token `gqb_...` shown once, sha256 stored) and adds it to chats they are in (rooms: owner/admin only). It receives every message there via `GET /api/bot/v1/updates?after=&wait=` or a signed webhook (`X-GQ-Signature: sha256=HMAC(secret, body)`, public https only) and posts with `POST /api/bot/v1/rooms/:id/messages`. Join / leave is announced in the chat by the bot itself; owners or chat managers remove it. `community.onMessage` feeds the webhooks; a listener never fails a send. Bot messages are `tas_message.ext_bot_id` (author `ext: true`), not GQ Bot.
- **Polish** is CSS only (end of styles.css): spacing, depth, focus rings, zebra tables, active-menu marker. No control was moved or removed.

## Holding panel and IMB v7 import in the Portfolio manager (added 2026-12-02, Shankar Sir)

- Each open holding has small buttons Fin / Val / Peers / Tech beside its name (`HoldingButtons`, `src/components/HoldingPanel.jsx`); they open a panel on the same page, so nobody leaves the portfolio. Statements come from the heatmap's `fundamentals` table (anon-readable, `api.fundamentals(id)`; FMP format, India included; the Prowess RPC is NOT anon-callable, so Prowess lines are not here). Valuation ratios are `engine/valuation.js` (TTM else annual; price ratios only when statement and trading currency match; tests `tests/valuation.test.mjs`). Peers = same country + industry group / sector from the screen rows. Technicals = the stored snapshot + a candle chart.
- Trade files: `parseTradesCsv` takes `defaultDate` for a file with no date column (the desk's IMB files carry it in the file name, `IMB_trade_20261130.csv`), reads "Executed Qty", and treats "Amount" as shares when a Rate / Price column sits beside it and there is no quantity column. The import takes several files at once.
- "＋ IMB v7 Nov-2026" (Portfolio header, until a portfolio of that name exists) builds the portfolio from the two files kept verbatim in `src/lib/imbV7.js` (27 and 30 Nov 2026, 24 buys each, ISINs resolve first).

## GLOCOM portfolios: expected outcomes panel (added 2026-12-02, spec 18.11)

`engine/glocomOutcomes.js` + `src/components/GlocomOutcomes.jsx` (bottom of the GLOCOM portfolios page, "Run the outcome study"). It runs strong / weak / neutral at weekly and monthly on ONE common window (the latest start of the nine default runs), sweeps every category split in 10% steps (each category at least 10%; 36 splits for a 3-category portfolio) and answers 18.11 (a)-(f) as numbers plus a plain headline; (g) is the page itself.
- Headlines are rule-based on CAGR minus benchmark and Sharpe minus benchmark (`versus`): "beats" needs both. Nothing is a forecast, and the best weights are chosen on the data they are measured on, so (f) shows the Sharpe in the first and second half and the best split's rank in each.
- A portfolio whose categories never qualified at any rebalance is reported as skipped, not as a zero.
- Ratings are computed once per frequency and reused by every run (they do not depend on weights). Cost per unit traded and the risk-free rate come from the page's own boxes; changing them means running the study again.
- Tests: `tests/glocomOutcomes.test.mjs`. Bump `glocomOutcomes` in `engine/versions.js` when the answers' maths changes.

## Owner's list, 3 Dec 2026 (25 items)

- **AI scores split** (`splitScores` in `engine/scoring.js`, tests `tests/scoreSplit.test.mjs`): Technical = trend 25 / relative 25 / participation 10 / timeframe 20 re-spread over the parts with data; Fundamental = the fundamental part; Combined = 60 / 40, technical alone without fundamentals. Fields `scoreTech`, `scoreFund`, `scoreCombined` (added to every row in `store.jsx`). Early-stage scanner shows all three, explains each stage, and filters by the index tree.
- **Market briefs** are per market (India, US, Global; Global narrowed to a country): the market's own CW / EW (local currency), sector indices, breadth, rotation and stocks (`writeBrief({market})`, tests `tests/briefs.test.mjs`).
- **Pattern library** (`engine/patternLibrary.js`, `src/components/PatternLibrary.jsx`, tests `tests/patternLibrary.test.mjs`): patterns = alert-rule states joined by ALL / ANY (+ NOT); occurrence = the candle the combination turns true; entry next close. Runs in the browser on `d.api.bars` (price_history) for a market / sector / largest N / watchlist. Own patterns in synced doc `backtest.patterns`. Classical chart patterns are not replayed historically yet.
- **Item 9 (India sector index spikes 2016-18)**: Kite `india_indices` history has gaps (Nifty sectorals Jan 2015 - Sep 2016, Nifty 100 2005-16, ...). NSE `ind_close_all_DDMMYYYY.csv` (2013+) fills them; 192 days are in `nse_index_close_archive`; the rest waits for a slow-paced fetch (NSE rate-limits bursts). BSE indices are not covered by that file.
- **Index series carry every calendar day** (weekends / holidays carried flat), so row-count look-backs were wrong: "1W" = 5 days, "1M" = 21 days, and Monday's 1D was the flat Sunday (0%). Look-backs on dated series now go by calendar (`engine/lookback.js`: 1 bar = previous weekday row, 5 = 7 days, 21 = 30, 63 = 91, 126 = 182, 252 = 365); used by `changeOver` (src/lib/indexMath.js), briefs, the engine's EWCW summary (`ewcw` 1.1) and the EW vs CW page (`engine/ewcwStats.js`); the breadth analyser's 1D and reverse ranges skip weekend rows. Regimes still count rows for realised volatility (weekend zeros in the window); they compare against their own history, so labels are consistent but the vol number is understated.
- **`tas_index_revision` is 73M rows / 14 GB** and grows ~3M rows a night (real historical changes from repairs and estimated caps, not noise). Reads must use the (index_key, date) index or the primary key; never sort it by revised_at.
- **Portfolio currency**: "Show values in" sits next to the portfolio picker; a portfolio whose holdings are all in one currency offers a one-click switch to it, and an import into an empty portfolio (or with "Replace the existing transactions") sets the base to the trades' single currency. Trade files: "Buy Price" / "Sell Price" are price columns, and a buy / sell with no price is skipped (it was booked at 0 before: `null >= 0` is true in JS). The resolver prefers the US listing for NYSE / NASDAQ rows and never books a trade on an `Index` row.
- **Older history from the Analyst-2005 files** (owner 2026-12-03): heatmap repo `pipeline/analyst_history_backfill.py` + `reference_lists/analyst_history/` wrote index bars only BEFORE each instrument's first stored bar (33 series, matched by price on shared dates) into `price_history`, logged in `price_history_backfill_log`, and FX before 2014 into `tas_fx_history` (source `analyst_2005`, 23 currencies checked within 0.5% of FMP on 2014-21; IDR / KRW / ZAR refused, ILS had no overlap). US index files stop Mar 2014, so I:DJT / I:DJU / I:OEX / I:RUT have a hole Mar 2014 - Jan 2015; I:COMP was left out (9-year hole).

## Owner's indicator list incorporated (added 2026-12-04)

`List_of_Indicator_for_technical_analysis_software.docx` (trend, momentum, relative strength, volatility, volume, price structure, advanced) is in:
- **Chart lab studies** (72 now): ATR %, TTM squeeze, RVOL + volume SMA, RSI of RSI, LR channel, Turtle, fractals, Darvas, VCP, Wyckoff,
  Hurst + fractal dimension, and the RS family (RS ratio / ROC, RSI of RS, Mansfield, RRG, beta / correlation), which need "Compare with" (`b.rsc`).
  VCP / Darvas / Wyckoff are rule-based DETECTORS with stated settings (engine/studies.js), never a forecast.
- **Screen fields** (nightly, `listStudies` / `dailyListReadings` in signals.js, RS extras in `analyzeRsc` as `per[tf].x`; D and W only):
  aroon, LR slope / R², StochRSI, ROC, CCI, W%R, TRIX, PPO, %B, bandwidth, squeeze, ATR %, HV, chop, ulcer, Donchian 20/55, OBV / PVT / A/D rising,
  MFI, force, EOM, volume osc, RVOL; Mansfield, RRG quadrant, RSI(RSC), beta, corr vs the country index; `rsRankSector`, `rsRankIndustry`.
  Fill after the next engine run. analyzeSecurity got ~20% slower.
- **Indicator library page** (`indicators`, Charts menu): `engine/indicatorCatalog.js` maps each of the 80 indicators to its study, fields and pages,
  with the document's priority; `tests/indicatorCatalog.test.mjs` fails if a key stops existing. `LIST_PRESETS` are Screener presets;
  `#/screener?preset=<name>` loads one. The document's rule (a focused set, not every indicator a scoring factor) is kept: nothing feeds a score.

## Sectors follow the heatmap dashboard (added 2026-12-04, owner: "all classifications same as the heatmap")

- `toSecurity`: India = the FinXray 25 (`instruments.finxray_sector / finxray_industry`, read by `cli/pgSource.mjs`; none -> Others);
  US = `engine/reference/usFinxray.js` (vendored heatmap `src/utils/usFinxray.js`: per-symbol label, else the GICS group);
  Global = GICS. `classSource` = finxray | us_finxray_label | us_finxray_gics | GICS evidence. Supersedes the 2026-11-20 notes
  that US sectors come from the owner's workbook: the workbook is now only the US sub-industry (`usWorkbook`) and evidence for
  the Technology group. ETFs / indices: `subIndustry` = the heatmap's class (US ETFs `usEtfClass.js`, India index category).
- **Two vocabularies, one rule**: country scopes (`C:<country>|S:`, LOCOM, country GLOCOM, country breadth, WW within a country)
  use the published sector; cross-market scopes (`G|S:`, `R:|S:`, `M:|S:`, Global GLOCOM, region / global WW) use the GICS pair
  kept on every security (`gicsSector`, `gicsIndustryGroup`; `tas_security.gics_sector / gics_industry_group`, migration
  20261204000000). So "Global · Information Technology (by country)" has no India / US child: their country-sector index is "IT".
- FinXray industry names are never folded by `industryAliases.js` (they stay as the heatmap publishes them).
- Stored sectors, sector indices, GLOCOM and WW change at the next engine run after the deploy; the old GICS-named India / US
  sector indices are removed by the stale-index sweep. Re-vendor the two reference files when the heatmap changes them.
- Startup: the previous run's IndexedDB bundle is shown at once while a new run downloads ("UPDATING" banner); regimes are read
  without their stored history (9 MB); the run list is read light. House index rows show a short symbol (`engine/houseSymbol.js`).

## Items 24-40 of the owner's 4 Dec 2026 list (added 2026-12-04)

- **Menu / WW**: "GQ Index and US ETF Index" (was Index sets) sits right after Weight Watcher; WW also holds the two sets (`tas_index_set.ww`, filled by the next index-set job) and country drill is Sectors -> Industries -> Stocks, or Country -> Industry directly. Index-set WW appears only after the next engine / index-set run.
- **Chart lab**: no RSI of RSI; the price line is one colour (per-point up/down colours made it change while scrolling). Chart name is always shown on every chart (`title` prop, data window legend). Market cap (stocks) / AUM (ETFs) is a column in every instrument table (`idColumns`, `src/lib/etfAum.js`). Every table has an "add to watchlist" column (`AddToWatchlist`).
- **Tiles / Workspace**: user-built indicator sets (`indicatorSets`, `StudySets`), per-tile period, no predefined indicator screens. Reverse CCR takes From + Step.
- **Second indicator list** (`engine/studiesMore.js`, 22 studies + MA kinds ZLEMA / SMMA / MCGINLEY; catalogue in `engine/indicatorCatalog2.js` with Basic / Advanced / Professional levels and the default-settings table; risk calculators in `engine/riskTools.js`, shown on the Indicator library page). Technical ratings: see the section below (neutral labels, confirmed by Alok Sir). Order blocks / liquidity pools are not built (no agreed rule).
- **Intraday chart** (`Live.jsx`): Indicators button = same studies, MAs from ⚙ Settings and saved sets as the EOD charts; the study maths gets ISO times and the result is mapped back to chart times.
- **House index names** come from `engine/indexNomenclature.js` ("GQ <market> ... CW|EW (ccy)", codes "GQ-CW-USD-C-IND"). Keys never change. Stored names change at the next engine run. Excel list: `GQ_House_Indices_Nomenclature.xlsx` (generated from the same module).

## Live derivatives from Kite: every future and option on NSE F&O, BSE F&O, MCX and currency (added 2026-12-04, owner)

- **Session**: a dedicated Kite Connect app (`KITE_DERIV_API_KEY`). XRayDar never logs in to Kite: india-live authorises this app with the cookies of its own morning web login and serves the token at `GET <india-live>/deriv-session` (header `x-deriv-secret: DERIV_SESSION_SECRET`). ta-server env: `KITE_DERIV_API_KEY`, `KITE_DERIV_SESSION_URL`, `DERIV_SESSION_SECRET` (`KITE_DERIV_ACCESS_TOKEN` overrides for tests). The token is never sent to the browser. If india-live mints a new token, the feed reconnects with it.
- **Feed** (`server/lib/kiteDeriv.mjs`, maths `engine/deriv/kiteLive.js`, tests `tests/kiteLive.test.mjs`, `tests/kiteDerivServer.test.mjs`): instrument dump daily from 08:30 IST; 3 WebSockets x 3,000 in full mode (spots, every future, options nearest the money, re-planned every 10 min; `planStream`); every other contract via `/quote` at 1 req/s (tokens 500 a request, falls back to symbols 200). Binary ticks parsed by `parseTicks` (CDS prices / 1e7). Outside every session it does one round over everything, then idles.
- **Live chain = end-of-day shape** (`liveDay`): `enrichChain` runs on it unchanged (`day.live` keeps today's expiry and uses the exact time to the expiry minute per exchange; untraded legs priced at the bid / ask mid; bid IV / ask IV; `crossed` flag). Underlying keys: NSE F&O bare (`NIFTY`), others `BFO:SENSEX`, `MCX:CRUDEOIL`, `CDS:USDINR`.
- **OI change** = OI now minus the previous close's: from our own stored session (`tas_deriv_snapshot`), else NSE's end-of-day chain, else the pre-open board.
- **Tape** (streamed contracts only): trades between ticks (`tradeBetween`, size = volume added, side from the previous best bid / ask else tick rule: an interpretation), blocks (`isBlock`), sweeps (`findSweeps`), footprint, net aggressor volume. Unusual activity page is no longer hidden.
- **Stored**: `tas_deriv_snapshot` (each underlying's session every 15 min + at the close; gives BSE / MCX / currency a history and the OI base) and `tas_deriv_series` (minute PCR / OI / ATM IV). Migration 20261204000200.
- **Routes** `/api/deriv/live/{status,underlyings,chain,contract,tape,futures,unusual,series,candles}`, `/api/deriv/snapshot[s|/dates]`; browser side `src/lib/derivLive.js`, panels `src/pages/deriv/live.jsx` (option chain LIVE session with bid / ask + depth panel + Live tape + Intraday tabs, Futures live board of every exchange, Unusual live tape / unusual, dashboard live strip + every underlying, feed status under Data sources).

## Technical rating (added 2026-12-04, confirmed by Alok Sir on WhatsApp)

`engine/technicalRating.js` (tests `tests/technicalRating.test.mjs`): Strongly Bullish / Bullish / Neutral / Bearish / Strongly Bearish, NEVER buy / sell wording. 31 votes on the last candle: 12 moving averages (price vs EMA / SMA 10-200), 10 oscillators (RSI, Stochastic, CCI, MACD, KST, Williams %R, Momentum, AO, Stoch RSI, Ultimate), 5 trend (ADX/DI, Supertrend, PSAR, Ichimoku, Aroon), 4 volume (OBV, CMF, MFI, A/D; only where volume exists). score = (bull - bear) / counted; +/-0.5 Strongly, +/-0.1 Bullish / Bearish. Every vote carries its reading and rule. Stored per D / W / M in the snapshot (`tf.X.rating`, `packRating`), screen fields `rating{D,W,M}`, `ratingScore*`, `ratingBull*`, `ratingBear*`, `ratingMa*`, `ratingOsc*` (group "Technical rating"), three Screener presets. Stock page and Chart lab ("Technical rating" tab) recompute it live from the bars on screen (`TechnicalRatingPanel`). Stored fields fill after the next engine run. A count of agreeing indicators: not a forecast or a quality score.

## Market cap audit + ETF fund performance (added 2026-12-04)

- **Cap coverage (run_20261204024127)**: every heatmap-capped active stock carries its cap in XRayDar: US 3,279 / 3,279, Global 13,314 / 13,314 (all within 5%), India all but 22 (dormant rows, plus a few capped by the heatmap after the 02:40 UTC run; they fill next run). India "differs by > 5%" rows are timing only: the heatmap recomputes caps at 13:30 UTC on the newer close. Uncapped Global stocks are delisted / inactive (kept for history) or have no cap in the heatmap either. India ETF AUM: only 37 of 289 (FMP has none for the rest, and nothing else in the database holds Indian ETF AUM).
- `sizeColumn(getSec)` (components/pickers.jsx): Market cap / AUM column for any table whose rows hold a security; now also on Backtest, Pattern library, Practice portfolio, IMB / ETI, BRP. Command centre lists show it inline; Weight Watcher's cap column shows India stocks in rupees. Stale "India has no market cap" wording removed.
- **ETF fund performance** (page `etfperf`, Indices menu; panel on every ETF's stock page, `FundPerformancePanel`): read-only from the heatmap's `etf_performance` (anon SELECT policy; `api.etfPerformance()`, 30-minute cache), normalised by `engine/etfPerformance.js` (tests `tests/etfPerformance.test.mjs`). Figures are in percent; price returns only (no dividends); benchmark Nifty 50 / S&P 500. XRayDar computes none of these numbers.

## Live derivatives switched on (2026-12-05)

The derivatives Kite app was given its first consent by india-live itself on 2026-12-05 (Kite web's consent form: POST `connect/finish` with `authorize` = the session's `public_token` cookie, not a flag). From then on the app authorises with the morning login and no browser step exists. Outside an exchange's session the live board is the LAST session's (`refNow` / `lastSess` in `kiteDeriv.mjs`: evaluated at that session's close, OI change against the session before), and that session is stored once in `tas_deriv_snapshot`.

## Indicator lists of 5 Dec 2026 (added 2026-12-05)

`engine/studiesExtra.js` adds 17 studies (FRAMA, SMI Ergodic, net volume / CVD, intraday intensity, VW-MACD, Relative Volatility Index, GAPO, ATR / volatility / Chande Kroll / percentage trailing stops, inside-outside bars + NR4/NR7, pivot highs-lows, equal highs-lows, liquidity sweeps, premium / discount, marubozu / harami / tweezer / gaps). CVD is an ESTIMATE from candle position (no tick data). Still NOT built from the lists: Elliott wave, harmonic patterns, Gann angles, order blocks, supply / demand zones, auto trendlines / support-resistance / Fibonacci, Hilbert / sine wave / MESA / time cycles, volatility cones, demand index, price volume rank, AWR / AMR, Line Break chart, and the McClellan / TRIN / Zweig / BPI breadth family (no agreed rule definitions or market-wide inputs yet).

## Remaining list items built (added 2026-12-05)

`engine/studiesAuto.js`: order blocks, supply / demand zones, automatic trendlines, Elliott impulse candidates, harmonic XABCD (Gartley, Bat, Butterfly, Crab), Gann fan, MESA (MAMA / FAMA + sine wave), time cycles (autocorrelation), volatility cones, simplified Demand Index, Price Volume Rank, AWR / AMR. All are rule-based detections with stated settings, never forecasts; Demand Index is a simplified form. "Line Break" (3) is a Chart lab style (`lineBreak` in chartTools.js). Breadth page gains McClellan, Summation, Zweig, TRIN, Bullish Percent (point-and-figure reading), up/down volume ratio, CVI (`engine/breadthIndicators.js`); volume-based ones fill after the next engine run. Detector studies are exempt from the "settings change the chart" fixture tests (random walks contain no such shapes): `tests/studiesMore.test.mjs` covers them. Still not built: AWR-style intraday opening-range tool.

## Page-by-page review (2026-12-05)

Every left-menu page was opened headless on the demo build at 1440x900 (`/tmp/pw/review.mjs` style: chart sizes, error boundary, console errors). Fixed: Market breadth crash (hook dependency on `raw.b` while `raw` was null), Breadth analyser period buttons drawn as blank white boxes (now `.seg`), GLOCOM rule-sheet text for LTW 40 (W ≥ 0.4 · 6M < 0.4, as `engine/glocom.js`), cross-asset figures invisible on strong tiles (white text), the per-pane name chip covering each Analyst pane's own label, stacked-screen panes (min 100 px, price row 1.5x; compact Back bar on chart screens), table headers broken mid-word (`.tbl th` now wraps at spaces), SVI fit with butterfly arbitrage no longer drawn, Weight Watcher log-scale margins, and taller breadth / explorer / futures charts.

## Live review fixes (2026-12-05, live site in the owner's browser)

- **Kite F&O OI / volume are in UNITS (shares)**; NSE's end-of-day chain and every engine/deriv function use CONTRACTS. `oiUnitFactor` (engine/deriv/kiteLive.js) divides by the lot when >= 90% of an underlying's non-zero values divide by it (same rule as the bhavcopy parser), separately for today's quotes and for the previous-session OI, so a units snapshot (12-04) and a contracts NSE chain both compare correctly. Before this NIFTY showed "Call OI chg 29.94 Cr" (shares minus contracts) and GEX multiplied units by the lot again. `day.units` says which.
- **After a session closes Kite's ohlc.close is TODAY's close**, so every futures / option change read 0.00%. Once an exchange is closed, `liveDay(..., { closed, prevPx })` takes prevClose from the stored previous session (`prevPx`, loaded with the previous OI); none stored = no change shown, never 0.
- OI change with no previous OI on file (BSE F&O / MCX / currency before their second stored session) is null, not 0. The futures board is built from `liveDay`, so it uses the session's date for "traded today" (volume was 0 on weekends) and the same units.
- CDS products that are not a six-letter currency pair are kind "interest rate", not "currency".
- Portfolio XIRR is not shown before a year of history (an 8-day +2.4% annualised to +471%), as the time-weighted return already did.
- Order-block / supply-demand zones label only the two newest on the price axis (nine stacked labels hid the axis); detector lines far outside the candle range are dropped.
- Volatility indices get no currency tag ("India VIX (INR)"). Command centre sector table shows 6M and 1Y, the band's inputs.
- The agent panel's input takes focus on open: typing on a chart page otherwise changed the chart's period (H = half-yearly) and opened the ticker popup.
- Index tree filter works in tree mode (`IndexTree filter`); ETF performance Type column reads `industryGroup`.

## Password reset hardening and market-cap access audit (added 2026-12-06)

- Reset flow: see `docs/AUTH.md`. App side is done (`Account.jsx`, `src/lib/authLink.js`, tests `tests/authLink.test.mjs`): cooldown, rate-limit text, code box, `token_hash` link with a confirm button, recovery state kept across a refresh. The Supabase dashboard settings (custom SMTP, Redirect URLs, the Reset Password template) are the owner's: until SMTP is on, outsiders get no email and admins set temporary passwords.
- Market cap: `capOf(sec)` (`engine/turnover.js`) = `capUsdNow || capUsd || 0`; use it everywhere a cap is ranked or summed (Heatmap, Explorer, Funnel, server search, scorecard). `server/lib/data.mjs` now also loads `cap_usd / cap_local / cap_currency`, so India shows in rupees on the server side too. Coverage on 2026-12-06: US 3,279/3,281, Global 13,314/13,650, India 5,414/5,734 with `cap_usd_now` (22 more India rows have only the stored cap; the rest have none).

## News TV (added 2026-12-06, owner)

Page `newstv` (Overview → News TV): ~85 broadcasters' OFFICIAL YouTube channels (India business / general / Hindi / regional, US, UK / Europe, Middle East / Africa, Asia Pacific, Americas, tech), played in YouTube's own embedded player (youtube-nocookie). Catalogue + parsers in `engine/newsTv.js` (tests `tests/newsTv.test.mjs`); `server/lib/newsTv.mjs` resolves each @handle to its channel id (daily), checks `/channel/<id>/live` (3 min, only while the page is polled) and reads the public video feed (15 min). Routes `/api/newstv`, `/api/newstv/channel?key=`. Tabs: Live, Recent clips (newest 15), All videos (the uploads playlist, the full archive). Video wall: up to 6 muted players. A handle that does not resolve is listed as "not found", never guessed; the server logs `[newstv] n/m resolved ... not found: ...` 110 s after start. Direct TV streams (channel websites, JioTV etc.) are NOT used: re-streaming them needs a licence.
- **Agents and bots read News TV** (2026-12-06): `/api/newstv/overview?region=&segment=&lang=&live=1` (what is live, compact, with links) and `/api/newstv/search?q=&hours=72` (live titles + recent clips' titles and YouTube descriptions across channels, `matchVideos`) accept the agent secret; the GQ agent's xraydar tool has `news_tv`, `news_search`, `news_channel`. Users' own bots use `/v1/newstv`, `/v1/newstv/search`, `/v1/newstv/channel/:key` with an API token (scope `market`, docs/API.md). Answers carry `watch` (YouTube) and `link` (`#/newstv?ch=<key>&v=<video>`, which the page opens). Nothing said on air is transcribed: only titles / descriptions are searchable.
- **Stocks without a market cap** (2026-12-06): `GET /api/cap-gaps?country=India&q=` (login or agent secret) lists every active stock with no cap and why (India: the heatmap's `india_market_cap.outcome`, worded by `engine/capGaps.js`; 298 India stocks on 2026-12-06, 191 with no CMIE Prowess record). Screen op `is not set` (engine/fields.js) selects missing values, e.g. `{field: "capUsd", op: "is not set"}`. The GQ agent's rule now says India caps EXIST (rupees, Prowess shares x close) and uses xraydar `cap_gaps`; the 2026-11-24 "no Indian market caps" agent rule is retired.

## ⓘ explainers everywhere and voice for the GQ Agent (added 2026-12-06, owner)

- **ⓘ explainers**: `src/components/HelpLayer.jsx` (mounted once in App) sets `data-help` on page titles (`.page-head h1` → `src/lib/help/pages.js`, one entry per page key), headings, table headers, KPI labels, the CHOSEN tab / seg button, `label.lbl-ctl` (also by the selected option, so a screener field explains itself) and `label.chk` whose text matches the glossary `src/lib/help/terms.js` (first matching pattern wins: put specific terms first). CSS draws the ⓘ as `::after`; a capture-phase window click that lands just after the element's text opens the card (What it means / Why people use it / How to use it here, plus the full form), so the element's own click (sort, switch) does not fire. It never inserts DOM nodes into React's tree. Top-bar ⓘ (`gqta-help-toggle`) hides / shows all icons (`help.icons`). Skipped inside `.topbar, .nav, .agent-panel, .help-pop, [data-nohelp]`. Tests `tests/helpVoice.test.mjs` (every menu page has an entry; labels map to the right term; plain words like Name / Base price map to none). Writing rule: simple English for someone who knows no finance; a new feature / column with a finance term needs a glossary entry.
- **ⓘ on everything** (owner 2026-12-06, "literally each and every thing"): every heading, table header, KPI label, EVERY tab / seg option (not only the chosen one), every `label` and legend gets an ⓘ; `.btn` only when a glossary term matches. Second glossary `src/lib/help/uiTerms.js` (everyday labels, option-chain tabs, portfolio / alerts / data / chat words) is checked after `terms.js`. A label in neither gets a fallback card (`fb:<page>`, label in `data-help-label`): where it sits + that page's explanation + "Ask the GQ Agent" pre-filled with the exact label. Rows (`tbody`) and the back bar are skipped.
- **Voice in the agent panel**: `src/lib/voice.js` (browser SpeechRecognition for speech to text: Chrome / Edge / Safari; speechSynthesis for reading aloud; `speakable` strips markdown, links and tables; `chunks` keeps utterances short so Chrome does not cut off). Panel: 🎙 (speaks the question and sends it), 🔊 Speak answers, 🗣 Conversation (answer read aloud, then the mic opens again), language (en-IN, en-US, en-GB, hi-IN), ■ Stop, and a 🔊 Listen button under every answer. Settings `agent.speak / agent.talk / agent.voiceLang`. The Assistant page mic works again; the command-bar mic stays hidden (`HIDE_VOICE`).

## Agent voices and numbers read as words (added 2026-12-06, owner)

- `engine/ttsVoices.js` `speakNumbers` turns numbers into words before anything is spoken: 1,444 -> "one thousand four hundred forty four", ₹5,000 crore -> "five thousand crore rupees" (Indian lakh / crore grouping for ₹ and for en-IN / hi-IN voices), $39.50B -> "thirty nine point five billion dollars", ISO dates as dates, years 18xx-20xx as years. Tickers / periods (UN027, 3M) are left alone. Tests in `tests/helpVoice.test.mjs`.
- Voice picker in the agent panel (`src/components/VoicePicker.jsx`, setting `agent.voice` = `browser:<name>` | `cloud:<id>`): browser voices grouped by accent with a gender guess from the name (browsers do not report gender), plus `CLOUD_VOICES` (Azure neural, a female and a male each in Indian, British, American, Australian, Irish, South African, Canadian, NZ, Singapore English and Hindi) through `POST /api/tts` (`server/lib/tts.mjs`, login or agent secret, 40/min per person, 60-entry cache). Cloud voices appear only when ta-server has `AZURE_SPEECH_KEY` + `AZURE_SPEECH_REGION`; a cloud failure falls back to the browser voice. There is no UAE / Dubai English voice in Azure's catalogue.

## Discuss a broadcast with the GQ Agent (added 2026-12-06, owner)

News TV page: "Discuss this with the GQ Agent" box under the player (`Discuss` in `src/pages/NewsTv.jsx`) sends the question through `openAgent` with `context.news = {channel, channelKey, live, title, videoId, published}`; `server/lib/agent.mjs` `enrich` trims it and the GQ agent (`src/bot.js` `newsNote`) tells Grok what is on screen. The agent does NOT watch or hear the video (nothing is transcribed): it reads the title / description via xraydar `news_channel`, then web search and XRayDar, and must say it is going by those. The panel skips its local chart-command parser when `context.news` is set.

## Stock page overview, indicator dropdown, text size (added 2026-12-07, owner)

- **Indicators are picked from a dropdown** (`StudiesPanel` in `src/components/ChartLabPanels.jsx`, used by Chart lab, Stock, Intraday, Tiles, stacked screens): "Select indicator" + "Indicator settings" for the chosen one + "Add to chart"; the ones on are chips (click = edit, ✕ = remove). Same `studies` object as before. STUDIES gained `ma`, `ma2`, `ma3` (moving averages), `rsi`, `macd` (drawn in `studyOverlays`).
- **Stock page chart starts bare** (candles + volume); indicators are added there and saved per person in synced doc `stock.studies` (SYNC_KEYS / DOC_KEYS). Intraday is a "Price chart | Intraday" switch on the same card, not a second chart above it.
- **Overview** (`src/components/StockOverview.jsx`, Moneycontrol-style): last bar's open / high / low / prev close / volume / value, 52W and all-time high / low (from bar highs / lows), 20D avg volume, 20D NSE delivery % (`india_delivery_daily`), face value (view `tas_face_value` over the heatmap's `india_face_value`, migration 20261207000000), beta and profile from FMP `fundamentals.profile`, TTM EPS / P/B / book value per share / dividend yield from `engine/valuation.js` (v2 adds `eps`, `bookPerShare`), TTM PE from the snapshot, Sector PE = median positive P/E of the same country + sector, About text and quarterly / annual results (₹ Cr for INR).
- **Text size**: every `font-size` in styles.css is `calc(Npx * var(--fs, 1))`; `src/lib/fontSize.js` sets `--fs` = chosen px / 13.5 (default 15 px), picked in the top bar (`FontSizer`: A− / 12–22 / A+), kept in localStorage `gqta.fontSize`. Charts read `--fs` for their axis text. Inline JSX font sizes do not scale.

## Opening range, market sessions, and every index set carries the GQ prefix (added 2026-12-07, Alok Sir items 39 and 21a)

- **Opening range** (`engine/openingRange.js`, page `orb` in Charts: "Opening range and sessions", tests `tests/openingRange.test.mjs`): range = high / low of the first N minutes (5-60, or any 1-120) from the 1-minute intraday bars (`/api/live/bars?tf=1`; India and US stocks only, last 3 sessions kept). A BREAKOUT = the first bar AFTER the range whose CLOSE is beyond the edge (a wick through the edge that closes back inside is not one); extensions are in multiples of the range from the broken edge; `failed` = the day ended back inside or on the other side; `retest` = price came back to the broken edge. Facts read off bars, never a forecast; the page says the sample is tiny (3 sessions). Tabs: One stock (chart with range / mid / +1x / +2x lines, per-session table), Watchlist scan (first 40 Indian / US stocks of a list), Market sessions.
- **Market sessions** (`EXCHANGES`, `marketSessions`): regular hours of 14 exchanges in their own time zones (DST by Intl). Holidays and half days are NOT applied; pre-open only for India. Check the hours against the exchange when one changes.
- **Index set codes**: every set is `GQ...` now: the exchange sets were already (FG -> GQ), the nine ETF sets and ETOTAL$ became GQETFEQ, GQETFEM, GQETFEUROPE, GQETFLATAM, GQETFASIA, GQETFCOMB, GQETFCOMM, GQETFPR, GQETFASSET and GQETOTAL$ (generator `scripts/gen_index_sets.py` prefixes every set and any member that is itself a set of the same sheet). The old `GQSET:<old code>` rows in `tas_index_set` / `tas_extra_series` are deleted by `indexSetsJob` once the run no longer produces them (the next index-set run after deploy).

## CMIE summary statements in Financials (added 2026-12-07, owner)

The heatmap's `prowess_summary` (Income & Expenditure, Balance Sheet, Cash Flow, expanded cash flow, peer cash flow; loaded per company with the heatmap's `pipeline/prowess_summary_load.py`) comes back in `stock_financials()` as `summaries`. `engine/prowessFinancials.js` passes them through as `prowess.summaries` and Company financials has a "CMIE summaries" tab. Nothing to load on this side. Read-only: never write `prowess_*` from here.

## Owner's list, 8 Dec 2026

- **Index-set Weight Watcher used constant SIZES, so every line was flat** (each monthly rebalance reset to today's AUM split). `composeEqualWeight` now uses constant SHARES: size on a past date = today's size x close then / latest close. Sets change at the next index-set job (ta-server, after deploy).
- **Chart lab comparison is per instrument** (`view.cmpBy[id]`); the old global `cmp` carried one pick (a Sensex) onto every stock. No pick = no compare line; RSC-based studies use `stockBenchmark()` (src/lib/series.js: BSE 500 India, S&P 500 US, else country index).
- **Stock page chart opens on 1Y daily** (3Y weekly, 10Y monthly, 20Y quarterly; full history still loaded): `openRange` in Stock.jsx.
- **Indicator inputs**: own-panel studies take Price / RSI / RSI of RSI / RSC (`DERIVED_SOURCES`); new study `rsi2` "RSI of RSI". RSC input needs `b.rsc` (Chart lab, Stock page load the benchmark; elsewhere a note says so).
- **Custom moving averages**: `studies.mas = [{id, on, kind, n, color, width, source}]`, any number, drawn on price (`CustomMas` in ChartLabPanels.jsx).
- **Tiles relative with no comparison** now reads each tile against its own `stockBenchmark` (it loaded nothing before). A group gets `pickBenchmark`.
- **Peer comparison**: `PeerComparison` (HoldingPanel.jsx), a "Peer comparison" tab in Company financials (India) and a card on the stock page elsewhere.
- Technical rating panel is max 640px wide.

## Shankar Sir's review, 9 Dec 2026 (everything but the menu reorder, which is pending)

- **News editions**: `tas_news_edition` (one row per India clock hour, `hourStart` in engine/news.js aligns to :30 UTC), frozen by the server's `news` job; the home widget shows the current hour and pages back by hour / day (`NewsEditions`). The first ~29 rows (9 Dec) are UTC-aligned from before the switch; harmless.
- **Menu**: search box above the groups, hover bubbles from `WHAT` (now in `src/lib/nav.js`), labels Title Case (`src/lib/titleCase.js`, also PageHead and Tabs). `MENU_MINIMISED` (News TV, licensing) and `ADMIN_ONLY` (Data centre, People & access) keep pages out of the menu but reachable.
- **Market bar** (`MarketBar` in ui.jsx) on Command Centre, Briefs, Heatmap, Explorer; setting `market` is the default.
- **Stock page**: Techno-Fundamental (side by side) / Fundamental / Technical views, hero header with ISIN and classification, Coming-soon consensus tab. **Quick look** (`openQuickLook`, components/QuickLook.jsx) opens chart / financials / news over any page.
- **Chart layout**: `ChartLayoutToggle` (1 = Chart lab, 2-4 = Tiles) under the period selector on both pages.
- **Screener**: `src/lib/screenerCategories.js` (fa green / ta blue). India caps: setting `inrUnit` (cr | mn | full) via `setInrUnit` in engine/format.js; fields `capInrCr`, `capInrMn`; `capUsd` is USD only.
- **GQ Chat profiles**: `tas_user.username` (unique), `phone` (private, exact match only), `avatar` (data URL, `/api/avatar/:id` without sign-in). `server/lib/profile.mjs` validates.
- **Portfolio**: `rollingReturns`, `historyNeeded`, attribution card, IRR for the period, Calmar.

## PMS page (added 2026-12-09, from the owner's PMS requirements document)

- Page `pms` (My work → PMS, `src/pages/Pms.jsx`, data hook `src/lib/pmsData.js`, maths `engine/pms.js`, tests `tests/pms.test.mjs`, `PMS_VERSION`). It is a READ-ONLY institutional view of the portfolios kept in the Portfolio manager (synced doc `portfolios`): one portfolio or all consolidated (trades merged), end-of-day closes (no live quotes), chosen currency / benchmark / valuation date. Trades are still entered only in the Portfolio manager.
- Tabs: Dashboard, Performance (8 chart types, period table, calendar years + consistency, rolling 1/3/5Y), Risk (market-risk and drawdown tables, episodes, rolling vol / beta / TE, histogram, VaR + ES historical and parametric, simple stress), Holdings, Exposure & Liquidity (days to sell from `turnoverUsd`), Attribution (P&L contribution only), Limits & Alerts (`pms.limits`, user's own limits), Factsheet (print / CSV), Compare.
- NOT built from the document: fund accounting (NAV approval / locking, fees, subscriptions and redemptions), trading and execution management, audit-trailed corrections, gross vs net of management fees, local-currency returns, total-return benchmarks, Brinson by sector (`brinson()` exists and is tested but needs the benchmark's sector weights, which are not held), alert delivery for limit breaches. Do not label any of these as present.

## Navigation, Heatmaps and home rework (added 2026-12-09, Shankar Sir's meeting)

- **Menu** (`src/lib/nav.js`): items may carry children (`[key, icon, label, children]`); a child key may hold a query
  (`analysis?view=fa`) and `navMatches` decides which is active. `NAV_TREE` draws the sidebar dropdowns (caret toggles,
  open state in `nav.open`); `NAV` is the flat list for search / Start page / titles. Main order: Analysis Centre,
  Derivatives, Screener, Macro, Heatmaps, Portfolio Manager & Watchlist. Data centre / People & access are in
  `NOT_IN_MENU`: admins reach them from the account menu only.
- **Analysis Centre** = route `analysis` (old `stocks` kept as alias); `?view=fa|ta|tf` sets `stock.view`. Sector
  analysis = `sectors` (median-stock returns per sector / industry, India / US / Global).
- **Macro** (`macro?m=India|Global`) reads only stored series (exchange indices, tas_xasset, tas_extra_series yields
  and DXY, tas_fx INR); anything not held is listed as missing. No India G-sec yield is held.
- **Indices** = `idx?t=ex|gq`: exchange indices (level, returns, chart; provider named, their weights not held) and
  GQ house indices (methodology from `indexDescription`, Weights → `indices?key=`).
- **Heatmaps**: categories and each person's drag-and-drop order / hidden set are `src/lib/heatmapCats.js`
  (`heatmaps.order`, `heatmaps.hidden`); the sidebar dropdown and "Heatmaps" itself (opens the first) follow it.
  Drill heatmaps (India / US / Global / Sector) stay in `Heatmap.jsx`; flat ones (watchlist, portfolio, ETFs, indices,
  crypto, currency, commodities) are `components/AssetHeatmaps.jsx`. Cross Asset Comparison (was Cross-asset context)
  is the first category and has a 1Y / 3Y / 5Y rebased chart. Crypto = the IBIT / ETHA cross-asset series only
  (HIDE_CRYPTO still hides crypto securities).
- **Heatmap speed**: toggles froze the page because (1) every settings change re-copied ~25k rows in `store.jsx`
  (rows memo keyed on the scoreWeights object identity: now on its JSON, and the score split is computed once per
  bundle), (2) the Treemap re-rendered every cell on every mouse move (cells now memoised, one delegated handler),
  (3) group colouring did a full row scan per group. Route changes and `setSetting` run as React transitions; the
  heatmap renders a deferred copy of the tiles. Keep these when touching the store or the Treemap.
- **My Home** widgets: drag a widget by its header to move it, drag the corner handle to resize (`span` 1-4 columns,
  `h` px); old `w: full|half` layouts still read. Titles are editable in Customise. Home also opens with Command
  centre India / US / Global, Technical-only / Fundamental-only shortcuts and GQ Chat / Portfolio / Watchlists.
- **Alerts** explain every rule, template and derivatives rule (`src/lib/help/alertHelp.js`, pinned by
  `tests/alertHelp.test.mjs`): hover text, a line under the picker and one per tab.
- (same day, later) Markets, Charts, Research, My Work and Community are dropdowns too (group "More"; a parent opens its
  first page). Macro India / Global show "Coming soon" (`MACRO_READY = false` in `Macro.jsx`; the built pages stay behind
  it). Home headings are "Analysis Centre" and "User Essentials". GQ Chat in the top bar is a big green pill with a red
  count bubble that pops on change; the unread count polls every 3 s while the tab is visible (30 s hidden, at once on
  focus) and the tab title shows "(n)".
- Stock page hero now carries P&L / Balance sheet / Cash flow (annual or quarterly, last 4 periods) beside the name
  (`components/HeroFundamentals.jsx`): India = the same CMIE Prowess tables as the Financial analysis tab
  (`/api/financials`), else FMP `fundamentals` via `statementTable`. My Home has "All widgets" width / height selects.
- **Settings** (`settings` page, ⚙ pinned at the bottom of the left menu; nav group "Settings" is never drawn as a
  section): Appearance (theme, text size, default market, ₹ unit, currency, period), Left menu (width, icons-only,
  dropdowns open / closed, section and item order + hide per item: `menu.prefs`, applied by `src/lib/menuPrefs.js`
  `applyMenuPrefs` in App), Notifications & sounds (`ui.sounds`; WebAudio tones in `src/lib/sound.js`, played when the
  chat unread count rises and when an alert fires on the Alerts page; browser pop-ups; quiet hours), Home page
  (`home.launch` sections, guide, news strip), Features (`ui.features`: ⓘ, agent tab, chat button, top-bar tools, Back
  bar; visible heatmaps), Charts & indicators (IndicatorSettingsPanel), Reset. New keys are in SYNC_KEYS / DOC_KEYS.
- The top bar's "Share" (page-wide Send to chat) was removed (owner, 9 Dec); charts keep their own 💬 and the chart
  screens their "Send to chat". The top bar has "⚙ Settings" instead, and the menu's Settings button is a large green
  block pinned at the bottom.

## Dec 9 2026 meeting (Alok Sir, Shankar Sir): names, menu, in-house vs outside members, cap-weighted groups

- **In-house vs outside members** (`src/lib/audience.js`, migration `20261209000200_tas_user_audience.sql`): `tas_user.audience`
  is `inhouse` or `outside`, returned by `/api/me`. Accounts that existed on 9 Dec 2026 are in-house; new accounts are
  outside unless their email is pre-registered in `tas_audience_email` (Gmail dots ignored via `tas_norm_email`).
  alok.4677@gmail.com and dheerajburli86@gmail.com are outside. Admins change it in People & Access ("Member Type").
  `INHOUSE_ONLY` is the one list of in-house pages; `isHidden()` (features.js) consults it, so menu, search, Start
  page, shortcuts and Settings drop them; a direct link shows "This Page Is Not Available"; a style sheet hides every
  `<a href="#/<page>">` for outsiders. Signed out with a server = outside; no server (local demo) = in-house
  (localStorage `gq.audience.preview = "outside"` previews the outside view). Data APIs are NOT gated except
  `/api/glocom-history`.
- **Names**: Pre-built Screens = the `scanners` page (ready-made lists); Build Your Own Screens = the `screener` page
  (conditions). This maps the owner's list by what each page does (the list said Screener -> Pre-built, Scanners ->
  Build Your Own, which would have labelled the condition builder "pre-built"). Global Sky Eye = `funnel`, a top-level
  item. Your Portfolio Manager. India / US / Global Equities. `sectors` = Market Cap Weighted Sector Performance
  (now cap-weighted, was the median stock). "Start" / "Main" sections have no heading (`NO_HEADING`); "Start here" is
  "Home"; no "My Home" heading.
- **Heatmaps**: Sector and Watchlist Heatmaps removed; order India, US, Global Equities, Cross Asset Comparison, ...
  The saved order key is `heatmaps.order.v2` so everyone starts from the new order once.
- **Left menu**: drag items within a section and drag section headings (saved in `menu.prefs`); Settings sits right
  under the menu search; top bar and back bar are compact.
- **Title Case** is applied in the browser to headings, table columns, KPI labels, tabs and option buttons
  (`titleText` in HelpLayer.jsx); "Pre-built" keeps its lower-case b (`HYPHEN_KEEP` in titleCase.js).
- **Every DataTable has a heading**: `title=` or one derived from `exportName`, left out when the card already has a
  heading above the table.
- **GLOCOM groups are market-cap weighted** (engine `GroupAccumulator.add(group, rets, capUsd)`, versions.glocom 1.4):
  stored industry / sector / country bands change at the next engine run. The heatmap dashboard's sector / industry
  tiles were switched the same day (its `src/explorer/core.js` avgRet).
- **GLOCOM / LOCOM is in-house only everywhere** (owner, 9 Dec 2026, later the same day): for outside members
  `glocomHidden()` / `isGlocomRestricted()` (src/lib/audience.js) remove every band, rank and rank move: `GBadge` and
  `BandChange` render nothing, `DataTable` drops GLOCOM columns (key matches glocom / locom / rank jumps / `band`, also
  saved extra columns and the "add a field" list), the Screener and Watchlists drop the GLOCOM field group and presets
  that use it ("Relative strength & GLOCOM" reads "Relative strength"), the Heatmap loses "Colour: GLOCOM", Command
  Centre loses the band columns, the "What is LOCOM?" box and the Industry Strength card, the stock page loses its
  GLOCOM lines, and ⓘ cards drop every sentence that names GLOCOM / LOCOM. In-house members see everything as before.
- **The same for the server and the GQ Agent**: every `/api` answer to an outside member (`req.gqAudience`, set by
  `auth.web` / `auth.agent` for a linked Telegram user, or the agent's `x-xraydar-audience: outside` header, which can
  only restrict) goes through `stripGlocom` (`engine/audienceFilter.js`: GLOCOM keys and sentences removed). The agent
  payload carries `user.audience` (guests and GQ Bot in chats count as outside); `/api/agent/access` returns `audience`
  for Telegram. The GQ agent repo (`src/audience.js`) adds a system-prompt rule, sends the header, strips every tool
  result and the final answer for outside members.

## Left menu ⓘ / ✕ / drag, widget ⓘ, compact home shortcuts (added 2026-12-09, owner)

- Every left-menu entry (top-level and dropdown option) has an ⓘ at the right of its name and a ✕ on hover. ⓘ opens the same help card as the page ⓘ (`openHelp` in `src/lib/helpOpen.js` dispatches `gqta-help-open`; HelpLayer accepts an `id` or a ready `entry`). ✕ adds the key to `menu.prefs.hidden` (Heatmaps options: `heatmaps.hidden`, at least one stays). Hidden entries are brought back in place: "＋ n hidden options" at the bottom of the open dropdown, "＋ n hidden items" at the bottom of a section, each with ＋ Add. Home cannot be hidden.
- Dropdown options are dragged within their parent; order saved in `menu.prefs.kids[parent]` (Heatmaps: `heatmaps.order.v2`). `applyMenuPrefs(..., {keepHidden: true})` returns every option in the saved order.
- Home widgets and the shortcut chips carry an ⓘ. The Command Centre / Analysis Centre / User Essentials shortcuts are one compact row each (`.launch-rows`, max 980 px), the description is in the ⓘ / hover title.
- (later the same day) Every ⓘ opens on HOVER as well as click (HelpLayer pointermove; a hover card closes when the pointer leaves the ⓘ and the card). Menu / widget / shortcut / Start-guide cards come from `src/lib/help/menuHelp.js` (`menuHelp`, `WIDGET_HELP`) in the What it means / Why people use it / How to use it here format; `helpIconProps(card)` in `src/lib/helpOpen.js` makes any ⓘ button. HelpLayer now also tags every `.btn`, `.chip`, `.badge`, `.pill`, `summary`. Menu default width 256 px, roomier rows.
- Home "+ Add a widget" is a picker plus an Add button: the old select added a widget on every change, so arrow keys over it added copies (one account had six identical levels widgets). Each saved layout is de-duplicated once (`deduped` flag).

## Several accounts on one browser; unlimited lists (added 2026-12-09, owner)

- `src/lib/accounts.js`: every account signed in on a browser is remembered by its Supabase SESSION (access + refresh token in localStorage `gq.accounts`), never its password. Account menu → Switch account (one click, reloads) / ＋ Add another account (clears only `gqta-auth`, so the current session stays valid server-side); the sign-in screen lists them too. Sign out forgets that account. A session that has ended asks for the password once. Form fields carry `name` / `autocomplete` so the browser's password manager can remember passwords.
- `startSync(owner)`: synced lists left in localStorage by ANOTHER account are dropped before syncing (`gq.syncOwner`); before this, signing in as a second person uploaded the first person's local-only lists into the new account.
- Watchlists / portfolios: no count limit; "＋ New watchlist / portfolio" works with a blank name (numbered). `PUT /api/docs/:key` accepts up to 25 MB.
- Second account of the owner: dheerajburli86@gmail.com ("Dheeraj public", audience outside), created 2026-12-09 through `/api/auth/signup`.
- (night of 9 Dec) **Every word starts with a capital** (owner): `titleCase` raises every word except "vs" / "via", both halves of a hyphen ("Pre-Built"); HelpLayer's `TITLE_SEL` also covers widget titles, shortcut chips, buttons, labels, chips and the left menu. **Left menu is numbered** (1, 2, 3 ... and 3.1, 3.2 inside a dropdown, `nav-no`), roomier, 300 px wide by default (`navWidth.v2`), dropdowns CLOSED by default (`nav.open.v2`, open only when the person opens one), and the Settings block has a large ⚙️.

## GQ Agent button, Screener names, home and stock page changes (added 2026-12-09, Shankar Sir's Home Page review)

- The GQ Agent no longer floats on the right edge: it is a green button beside GQ Chat in the top bar and a numbered entry right under Command Centre in the left menu (both call `openAgent()`; `feat.agentTab` shows / hides both). `AgentPanel` renders nothing while closed.
- Menu: "Screener" (was Pre-Built Screens) holds "Pre-Built Screener" (`scanners`), "Create Your Own Screener" (`screener`), Early-Stage Scanner (in-house only, `INHOUSE_ONLY`), Relative Strength, IMB / ETI.
- Home: widget tables have headers; the Portfolio widget shows Today / Since Inception (TWR) / XIRR against a benchmark (the portfolio's, else Nifty 500 / S&P 500; one currency, no FX; XIRR only after a year) and top holdings with weight; 2 / 3 / 4 columns (`home.layout.cols`).
- Stock page: the Close / Returns / Stage / Weight Watcher ribbon is gone; top right is Overview / About Company (`StockOverview variant="hero"`), returns, stage and Weight Watcher sit under the chart (`ReturnsStrip`), and the box beside the chart is Financial results (`variant="results"`).
- NOT yet done from that document: the Technical-tab multi-tile point (unclear), RSI averages not adding, user-saved Technical screens, and items 12-15 (blank in the document).
- (Alok Sir's answers, 2026-12-09) Stage and Weight Watcher under the stock chart show to in-house members only (`isInhouse()`); everyone sees returns. The Technical view of the stock page has the 1-4 layout toggle (2-4 opens Tiles). Averages of RSI / RSC (`out.paneMas`) are drawn on their own pane on the stock page, as in the Chart lab. Saved screens in "Create Your Own Screener" stay filters only. Still open: user-saved Technical chart layouts are NOT built (answer: filters only).

## Meeting 9 Dec 2026 (evening): free-form home, indicator copies, per-account data (Alok Sir / Shankar Sir)

- **Home is one free-form board** (`components/HomeBoard.jsx` on react-grid-layout 2.x, pure helpers + migration in `src/lib/homeGrid.js`, tests `tests/homeGrid.test.mjs`): 12 columns, 20 px rows; every widget, the three shortcut sections (`type: "launch"`, `section: cc|ac|ue`, `components/HomeSections.jsx`) and the Guide to Every Page (`type: "guide"`) carry `g = {x, y, w, h}` and are moved by the header and resized from any edge or corner (collage layouts). Layout doc `home.layout` has `v: 2`, `pack` (up | free), `density`, `locked`; any older layout is upgraded once (order, width and pixel height kept). Customise is a small button; the controls (add, ready layouts, per row, height, pack / free, lock) open under it. ↕ Fit sets a widget's height to its content. Under 760 px the board is one column. A widget's own setting may be called `h` (heatmap period): heights live only in `g`.
- Settings → Home page toggles the shortcut sections and the guide by adding / removing their widgets. Labels are "Technical Analysis" / "Fundamental Analysis" (no "Only").
- **Fundamental analysis**: the company description is two lines at the top (`StockOverview variant="blurb"`), Read more opens it over the page (nothing below moves). Company financials opens on Profit & loss, never on a "choose a statement" state; the FA view's first tab is Financial analysis.
- **Any indicator can be on a chart more than once**: the first copy is `studies[key]`, further copies `studies["key~<id>"]`; `studyOverlays` draws each copy with the same code (panes keyed `key~id`). `StudiesPanel`: "＋ Add another …", chips per copy, Remove this one. Moving averages: unlimited copies, and the moving-average box takes several periods at once ("12, 48, 96").
- **Multi-tile from Technical analysis**: Analysis Centre · Technical has a Multi-Tile Charts card (own list `analysis.tiles`, 1-4 per row) opening `tiles?refs=s:a,s:b&cols=n`; the stock page's Technical view has the layout toggle.
- **Per-account data**: `clearAccountData()` (storage.js) removes every saved item of the previous account from localStorage on switch, add-account, sign-out and when sync sees another owner (only a few device-look keys stay). More user-made keys are synced (analysis.tiles, intraday.studies, paper.deriv, pms.limits, pms.compare, orb.list, stocks.recent, newstv.wall ...; SYNC_KEYS and DOC_KEYS). 2026-12-09 audit of tas_user_doc: the only identical docs across accounts were alok4677@gmail.com and grokbot.alok@gquants.com (watchlists, screens; from before the owner check) and were left as they are.
- **Left menu**: an item can be dragged into another section (e.g. out of More), `menu.prefs.place` (`moveToGroup`).
- Demo portfolio "Demo · India Large Caps (1 year)" (10 large caps, buys Dec 2025 / Mar 2026 / Sep 2026, two part-sales Jun 2026, stored closes, benchmark Nifty 500) was added by SQL to alok4677@gmail.com's current account (tas_user e2783945...).

## Menu pages move between dropdowns; home widgets drag from anywhere (added 2026-12-09, owner)

- `menu.prefs.kidMove` = `{id: parentKey | "@Group"}`: a page dragged into another dropdown (e.g. 10.1 under 2.2) or out to the top level of a section. `applyMenuPrefs` resolves it (only pages without options move; a dropdown that receives pages stays put; heatmap options keep their own order). An option that is its dropdown's own page (Your Portfolio Manager) moves under the id `self:<key>` and can only go into another dropdown, never become a second top-level entry. `moveLeaf` writes it; tests in `tests/menuPrefs.test.mjs`.
- In the menu: drop an option on another option (goes in before it), on a dropdown row (goes to its end; a closed dropdown opens while you hover), or on a section / plain row (becomes a top-level item). A top-level page with no options can be dropped on an option the same way.
- Home widgets drag from anywhere on the card (not buttons, links, inputs, chart canvases or resize edges); the header is still the obvious grip.

- **FinXray alerts now cover WhatsApp AND Telegram** (FinXray, 2026-12-10). Same endpoint and parameters as before (`get-notifications`, `n` or a start / end range of the last 7 days, `page`, `page_size`): nothing in our fetch changed, only the wording. Their own guide still says an alert appears only after it was sent; if a channel's alerts are missing, ask FinXray, the call is the same for both. Linked accounts: the signup webhook gives the `user_id` (see above).
- **Existing FinXray accounts are linked** (2026-12-10): register needs a phone (FinXray keys accounts on it; email-only made empty new accounts). FinXray answers a known phone with `signup_error` "Phone number is already registered" + the existing `user_id`; the webhook reads our own claims back from `data.jwt` (verified, expiry ignored) to find the registration. In-house / admin: linked at once. Outside members: `status='verify'`, `pending_finxray_id`, approved by an admin on the GQ FinXray page (`/api/finxray/pending`, `/api/finxray/approve`), because a typed phone number proves nothing and would otherwise expose another person's alerts. One FinXray id per XRayDar account (unique); a taken id is refused. Re-registering a linked account sets it pending again and relinks on the answer.

## Owner's list, 11 Dec 2026

- **GQ Agent conversations**: saved per account in the synced doc `agent.convos` (60 kept, 40 messages each); `agent.cur` is the open one. ☰ Chats lists them, ＋ New starts one, ✕ deletes. The old single `agent.hist` is read once as a conversation.
- **Tickers** (`src/components/Tickers.jsx`, synced doc `tickers`): any number of scrolling strips, each with stocks / ETFs / indices / extras (refs) and / or news headlines, speed, order. Default = the news strip + a stock ticker (largest India and US stocks). Managed from ⚙ on a strip or Settings → Home.
- **Action controls are violet** (`--act`, end of styles.css): ⓘ, resize grips / handles, move buttons, full-size / minimise. Do not use green for them.
- **Text size of one part** (`src/lib/fontParts.js`): 🎯 Part in the top-bar sizer, then click a widget / card / table; it sets `--fs` on that box only (key = home widget id, else page + heading). Kept in localStorage `gqta.fontParts`.
- **Data** menu section: Mutual Funds and Macro Data (India / US / Global), coming soon (`src/pages/DataSoon.jsx`).
- **Central Command** replaces "Command Centre" (Indian / US / Global Central Command). Route stays `market`.
- **AI Research Report** (`src/pages/Research.jsx`, Research menu, synced doc `research.reports`): the GQ Agent writes a sectioned report from a stored-data pack sent with the request; without the agent a stored-numbers-only report is labelled as such. Never buy / sell / hold.
- **Portfolio allocation charts** (`src/components/AllocationCharts.jsx`): sector / stock / region / country, pie / bar / both; on the Allocation tab and behind "📊 Show as charts" on Holdings.
- Home price-chart widget opens `stock/<id>?view=tf`; the stock page honours `?view=`. Heatmap drill titles name the country ("India Sector Heatmap · Bank"); ETF / Indices heatmaps carry the market.
- **Portfolio Performance widget** (`pfperf` in HomeBoard.jsx, owner 2026-12-11, broker-app style): market value, Daily / Open P/L, benchmark today + since first trade, TWR vs benchmark gap, rebased line (`usePfPerf` shared with the Portfolio widget), holdings with qty @ avg and a Daily / Open toggle.

## Weinstein stage + Mansfield RS (added 2026-12-12, owner's guide PDF)

- Maths: `engine/weinstein.js` (tests `tests/weinstein.test.mjs`, `versions.weinstein`). Weekly bars (`aggregate(b, "W")`), 30-week SMA, slope over 4 weeks with a ±0.5% flat band, stages 1-4; Mansfield RS = (RP / SMA52(RP) - 1) x 100 with RP = asset / benchmark, joined on week key (no lookahead; base resistance is shifted). Regime matrix (Stage 2 Leader / Lagging, Stage 1 RS Divergence, Stage 3 Distribution, Stage 4 Laggard), 2A breakout and 2B pullback signals, top-down gate (market, sector, stock; gate `s12` = Stage 1 or 2, `not4` = tweak 1). Score = 0.6 x stock MRS vs market + 0.4 x sector MRS vs market. Defaults in `WEINSTEIN_DEFAULTS`.
- Nightly: `analyzeSecurity` stores `snap.wein` (`packWeinstein`) using the country / country-sector GQ indices; screen fields `weinXxx` (group "Weinstein stage", technical) fill after the next engine run. The page has a browser "Scan now" fallback until then.
- UI: Technical-view tab on the stock page (`WeinsteinPanel`, BSE 500 / S&P 500 or chosen benchmark) and page `weinstein` (Analysis Centre, `src/pages/Weinstein.jsx`). Rules are shown, never a forecast.
- The GQ agent reads it: `/api/stock` returns `weinstein` (server/lib/analysis.mjs) and the chart read (`engine/chartRead.js`) adds a Weinstein line.
- The guide's deliverables are in `public/weinstein/`: `weinstein_stage_mrs_v5.pine` (TradingView) and `weinstein_stage_rs.py` (pandas). Both follow the engine's rules and were checked against it on random data (identical stages, MRS, 2A / 2B). Change all three together.
- **Alerts** (`engine/weinsteinAlerts.js`, rule `{kind: "weinstein", event: stage|s2a|s2b|crossup|aligned, toStage?, target: {ids|watchlistId|country}}` in `alerts.rules`): the server tick (`server/lib/alerts.mjs`) seeds silently on first sight, keys each event by the CALENDAR WEEK (fires once a week at most; mid-week it reads the week so far) and announces `aligned` only when the week before was not aligned (every aligned week is recorded, quietly when continuing). Added from Alerts → Combination, the Weinstein page, the stock tab's "Alert me on", or `POST /api/alerts/rules {weinstein, toStage?, instrument|watchlist|country}`. Tests `tests/weinstein.test.mjs`, `tests/weinsteinAlertTick.test.mjs` (in-memory tas_alert_event).
- engine/** changed: a push redeploys ta-engine and ends a running job; push only between ~07:00 and 02:30 UTC.

## Market Macro Analytics (added 2026-12-13, owner; idea from SOIC Signals' "Same Nifty, almost half the breadth")

- Left-menu item `mktmacro` (Main section, after Macro), page `src/pages/MarketMacro.jsx`, maths `engine/marketMacro.js` (tests `tests/marketMacro.test.mjs`).
- Index (Nifty 50 / Nifty 500, S&P 500, ACWI / URTH ETFs) at the last trading day of every month since Jan 2016 against the share of stocks whose close is above their own 200-day (or 50-day) SIMPLE average, for stocks at or above a chosen market cap (India in rupees, US / Global in dollars).
- Data: `tas_mm_stock` (one row per stock per month, server-only) -> `tas_macro_breadth` (counts per month and cap threshold) and `tas_macro_index` (anon-readable), built in the database by pg_cron `tas-macro-breadth` (`tas_mm_tick()` every minute, ~45 s of work, 150 instruments a batch; state in `tas_mm_state`). A cycle starts every ~8 h; a FULL rebuild from 2016 once a week (~15 min India, ~1 h all three), otherwise only the last two months. Upserts only, no deletes; instruments that left the universe are dropped at aggregation by joining `tas_mm_universe()`.
- Past caps are constant-share estimates (today's market_cap_local / close on market_cap_as_of x that day's close); the universe is today's active, capped stocks (survivors). India excludes the marker sectors incl. NO_RECENT_TRADES. Checked against the exhibit: Nifty 25,811 (Sep 2024) -> 25,942 (11 Dec 2026), breadth (Rs 1,000 Cr+) 78% -> 48% here vs 82% -> 46% in StockScans' count.

## GRIR, trailing stops, Chart Lab additions (added 2026-12-14, owner's three specs)

- **GRIR** (Graphical Representation of IMB Runs, spec 13 Dec 2026): maths `engine/grir.js` (TORD* targets IPT x 1.3^5 / 5.37824 / 7.59375 and star slabs, Y vs HY drop test, return boxes, QFR rows), drawing `engine/grirRender.js` (818 px, W annotated 868 px, M/Q/Y|HY clean), server `server/lib/grir.mjs` on @napi-rs/canvas + jsPDF + JSZip with fonts in `server/assets/fonts`. Routes `POST /api/grir/export` (<= 50 stocks, pdf | zip | json) and `POST/GET /api/company-descriptions[/bulk]` (table `tas_company_description`, migration 20261214000000). Auth: login (in-house / admin), agent secret, or API token scope `grir`, so GrokBot calls the endpoint instead of drawing. Page `grir` (Screener menu, in-house only). Tests `tests/grir.test.mjs` pin the spec's Coforge values. QFR comes from the CMIE Prowess standalone quarterlies (`qfrFromProwess`, marked SA); a new data source plugs in at `createFundamentalProvider`. A description missing from the table is an unverified auto-draft from `instruments.company_about`.
- **Trailing stops** (Portfolio → Trailing Stops tab, `engine/trailingStop.js`, `src/components/TrailingStops.jsx`, tests `tests/trailingStop.test.mjs`): the stop only moves up; methods pct / amount / ATR / MA / Supertrend / swing low, close or intraday basis, highest since purchase or activation, per-holding rule, manual stop, leave out, audit log, all in `pf.tsl` of the synced `portfolios` doc. Alerts: rule `{kind:"tsl", portfolioId}`, fired by the server alert tick on the trigger day (key `tsl:<start>:<date>`), seeded silently. It never sells anything.
- **Chart Lab** (spec): hollow candles, area, baseline, range bars; scale linear / log / percent / indexed-to-100 + invert; range presets and custom range; saved templates (`chartlab.templates`); previous day / week / month high-low lines; a data-quality badge (`dataQuality`); intraday 1-240 minute frames. Not yet built from the spec: drawings object tree, chart sync switches, alerts from drawings.

## Synced documents merge instead of overwriting; import receiver; watchlist alerts (added 2026-12-15)

- **Every synced document carries a version** (`tas_user_doc.updated_at::text`). The browser sends `base` (the version it
  last saw) with each `PUT /api/docs/:key`; a different stored version is answered **409** with the server copy and the
  browser merges (`server/lib/merge3.mjs`: arrays of objects by `id`, id/value sets, objects key by key; an edit beats a
  delete; both changed = this page wins) and retries. Pages also pull newer copies on focus and every minute
  (`pullDocs` in src/lib/server.js). Cause: Indo MIM, 14 Dec 2026, a page holding the list from before 1 Dec saved a new
  buy and the whole-document write dropped the 1 Dec buy. `userdata.updateDoc()` is the server-side read-change-write
  with the same check; use it for any new server write to a user document. A PUT without `base` stays unconditional.
- **Import receiver** (`server/lib/importer.mjs`): `POST /api/import/portfolio|watchlist` (login or agent for a linked
  Telegram user) and `/v1/import/*` (API token scope `portfolio`). CSV / Excel / PDF / screenshot / .eml / `rows`.
  Preview unless `apply: true`; duplicates (same date, side, stock, qty, price) skipped; names not found reported.
  Screenshots, PDFs whose text is not a table and email bodies go to xAI Grok (`XAI_API_KEY`, model `XAI_IMPORT_MODEL`
  else `AGENT_GROK_MODEL` else grok-4.3) which only turns them into CSV rows; the rows then pass the same parser and
  resolver as the app (`server/lib/tradeResolve.mjs`, shared with Portfolio.jsx). The GQ agent's xraydar tool has
  `import_portfolio` / `import_watchlist` and forwards the original file bytes (Telegram photos included).
- **Watchlist alerts** (`{kind:"watchlist", watchlistId, events:{move, target, stop, high52, low52}}`,
  `server/lib/watchlistAlerts.mjs`, UI `src/components/WatchlistAlerts.jsx` on the Watchlists page and Alerts → Watchlist
  alerts). Live quote while India / US trade, else the stored close. Stored returns in `flat` are in **%** (ret1D 1.48 =
  +1.48%), not fractions. Keys: move once per stock / day / direction, target / stop once per value, 52W once a day.
- `server/lib/*.mjs` files imported by the browser (merge3, tradeResolve, watchlistImport) must stay free of Node APIs.

## Alert bots, price-history import, trade resolver by price (added 2026-12-15, afternoon)

- **Two alert bots of their own** (`server/lib/alertBots.mjs`, tokens `TELEGRAM_WATCH_BOT_TOKEN` / `TELEGRAM_PORTFOLIO_BOT_TOKEN`
  on ta-server only, @XRDwatchlistalerts_bot / @XRDportfolioalerts_bot). Each polls ITS OWN token (one ta-server replica).
  A person links each by `/start <code>` (`POST /api/alert-bots/:bot/code`) or to their own channel (`/channel`, the bot
  must be a channel admin; a test post proves it). Links in `tas_alert_bot_link`. `deliver()` sends `watchlist` alerts to
  the watch bot and `tsl` alerts to the portfolio bot when linked, else to the GQ agent's chat as before. UI `AlertBots.jsx`.
- **Watchlist big move = every step** (default 1%): +1, +2, +3 … and −1, −2 … each fire once a day (key `move:<date>:<dir>:<level>`).
- **Import Price History** (page `histimport`, Data menu, in-house only; `server/lib/historyImport.mjs`, `engine/historyImport.js`,
  table `tas_history_import`, anon-readable): older bars from CSV / Excel are added only BEFORE the first stored bar, after a
  check against the stored closes on shared dates (refused if off by > 2% unless "rescale"). Browser and server bar
  loaders splice them in front (`prependHistory`), before repairs and corporate actions. NOT read by the batch engine
  (it starts in 2010, so files reaching before ~2006 do not change indices).
- **Trade resolver uses the trade price** (`closeOf` in `tradeResolve.mjs`): among listings of one ticker the one whose close
  is nearest the trade price wins; a ticker whose only listing is > 5x away is "not found" (KRE booked on a Danish KRE,
  BAP = Credicorp booked on Bapcor, Shankar Sir's IB portfolio, 15 Dec 2026). No price and no exchange: the US listing first.
- Portfolio summary tiles: the % under a figure is `KpiPct` (large, green / red).

## Team Group bot (added 2026-12-16, owner)

`server/lib/groupBot.mjs` (@GQXrayDarGroup_bot) is a Telegram-only team group: it is NOT a dashboard page. It stores every message, `/instruct` instructions, `/remind` reminders (India time, `groupParse.mjs`), PDFs (text via unpdf) and answers `/search`. Own token `TELEGRAM_GROUP_BOT_TOKEN` (environment only, never in git), own getUpdates poller (ONE replica). The group is bound by `/bind <GROUP_BIND_CODE>`; any other group is ignored. Tables `tas_group_*` (server-only, migration 20261216000000).
Sirs' Groks have no Telegram seat: each member sends `/grokkey <name>` to the bot in private and gets a private link (`/api/group/read|post|file?key=gqg_...`, plain text, only the sha256 is stored, `/revoke` switches it off). A Grok's post is labelled "<name>'s Grok".

## GRIR document receiver (added 2026-12-17, Shankar Sir: "built on our system, no external LLM")

`POST /api/grir/ingest` (login in-house, agent secret, or API token scope `grir`) takes `{files: [{name, type, data base64}], text?}` and returns
`{stocks, report, files, unknown}`: payload entries read by FIXED RULES from Excel (every sheet), CSV, JSON, PDF with a text layer, or pasted
text, plus a per-company read-out (found / missing / in XRayDar). `apply: true` (+ `output: pdf|zip|json`) draws the ready companies in the same call.
- Reading is `engine/grirIngest.js` (pure; headings and labels in `FIELDS`, dates and numbers by fixed rules, IPOTS text parser). No LLM anywhere
  on this path; an unrecognised heading is listed in `unknown`, never guessed. Add a heading synonym to `FIELDS`, with a test.
- `server/lib/grirIngest.mjs` reads files; `pdfLayoutText` rebuilds PDF lines and keeps column gaps as two spaces, so a PDF table reads as a table.
  A scanned PDF (no text layer) is refused with a message; pictures too.
- The page's "Upload Your Documents" card uses it; the CSV template is `templateCsv()` (headings = what is read).
- Nothing is invented: a company missing THE IPT quarter or price/date is not drawn; PFRF, RBP and latest close are optional and the read-out says so.

## Chart list 44 (added 2026-12-17, owner)

- **Tiles (44a)**: tile height is measured from the grid's width (`ResizeObserver`): fills the window when that leaves >= 300 px, else keeps ~2:3 of its own width and the page scrolls, so 2 / 3 / 4 per row keep one chart shape. **Sync (44b)** = three modes only: Scrip (`stock`), Time, None (`syncMode`; the old "both" reads as Time) on Tiles and Workspace (`syncMode`, `linked` kept for old saved layouts).
- **RSI of RSI (44c)**: it was drawn twice (a stale duplicate block in `studyOverlaysOne`, now removed) and landed above the RSI pane on the Stock page. `src/lib/paneOrder.js` `orderPanes` puts it right after the RSI pane. **Moving panes (44d)**: ▲▼ on every indicator pane (Stock, Tiles, Stacked screens) and a "Pane order" row on Chart lab; the order is the synced doc `chart.paneOrder` (per screen), only the order changes.
- **Live price (44e)**: `useLiveLine(sec)` (src/lib/livePrice.js) + `syncLiveLines` (liveLines.js, pure) draw a solid Live / Delayed line (green above, red below the previous close) and a dotted Prev close line, in place, while the market is open. Chart lab and the Stock page only; Tiles / Stacked price panes do not have it yet.
- **What-if (44f)**: saved prices are the synced doc `whatif.prices` `{instKey: [{date, close, base}]}`; `keepWhatIf` (engine/whatif.js) retires an entry once the stored data has a session newer than `base` that reaches its date.
- **NSE / BSE (44g)**: price_history holds ONE exchange per stock (Kite token segment 1 = NSE, 4 = BSE; ~2,500 stocks have a counterpart token). The other exchange's history is fetched by the server from FMP (`SYMBOL.NS` / `SYMBOL.BO`, BSE scrip code as a fallback) on first request and kept in `tas_alt_bars` / `tas_alt_meta` (`server/lib/exchangeHistory.mjs`, routes `/api/exchange/options|bars`). The pick is the synced doc `exchange.pref`; `loadInstrument` (src/lib/series.js) swaps the bars, `ExchangePicker` asks once per stock and names the exchange on the chart. NOT verified against live FMP (the sandbox cannot reach it): check one BSE-stored and one NSE-stored stock after deploy; FMP's BSE symbols and its price adjustment may differ from Kite's. Only Chart lab, Stock page and Analyst screens honour the pick (not Tiles' own pickers).

- **44g now prefers Kite (2026-12-17)**: the heatmap pipeline (`pipeline.india_alt_exchange_history`, EOD step `india_alt_history`) stores the OTHER exchange's candles for every dual-listed stock in `price_history_alt` (+ `price_history_alt_state`; full history queued 400 stocks a night, then a 7-day repair window). `exchangeHistory.bars` reads it (read-only) once a stock's state has `backfilled_at`, same source and adjustment as the stored exchange; until then the FMP fallback above applies. Source label "Kite end-of-day".

## GRIR audit vs the 13 Dec spec (added 2026-12-17)

- Weekly chart now matches the approved reference: rockets after strong figures (vector icons, `ROCKET` in grirRender.js; counts from `rocketsFor*` in grir.js are ASSUMED thresholds because the spec text omits them, payload `the_ipt.rockets` / `ipots[].rockets` overrides), RSI pane on a log axis with equal-log ticks, THE IPT label in DejaVu Sans Mono Bold, a blue dot (not a blue arrow) at RBP Strong (arrows are green only), TORD box 88 px tall so the label sits at y = 144.
- Sheet: yellow "W · Weekly" tab labels, navy QFR band, larger description. Box widths with rockets land within a few px of spec 4.3 (IPOTS boxes are narrower than the reference: its text metrics differ).
- Not built: Analysis Preset (spec 3.3), PFRF computation (payload only, as spec).
- THE IPT box and IPOTS labels are filled from the QFR rows when the payload leaves them out (`deriveFromQfr`: YoY of the IPT quarter vs the same quarter a year earlier, the two margins, one IPOTS label per later quarter). Filing date, RBP, grades, stars and PFRF are never guessed; the response warns which fields were computed.
- **Investor block on the GRIR sheet** (under the QFR table, owner's reference page): five chart cards (Sales / EBITDA / PAT, EPS, ROE & ROCE, capex, margins) and three tables (company report, yearly ratios for the last two years, the two latest half-yearly results). `engine/grirSheet.js` `investorSheet` (tests `tests/grirSheet.test.mjs`) reads the same CMIE Prowess statements as the Financials page (`buildFinancials`, `buildOverQuarters`), India stocks only, standalone. A row is left out when its inputs are not in the export: Turbo Score, Location, No. of Holders, Surveillance and Creditor Days are NOT held and never shown. EPS is PAT / shares (not diluted); P/E, P/B, P/S use the stored market cap with the last four quarters and the latest year's shareholders' funds. Drawing: `drawInvestorBlock` in `server/lib/grir.mjs`.
- **Sheet layouts** (Shankar Sir / Alok Sir, 17 Dec 2026): `layout` in `POST /api/grir/export` = `classic` (default, the original sheet), `tight` (no dead space: Weekly + Yearly left, Monthly + Quarterly + description + QFR right) or `rsc` (tight + RSC Weekly under Weekly and RSC Monthly under Monthly, RSC = stock / BSE 500 daily close, Indian stocks only, drawn compact 818 x 348 by `drawGrirChart({compact, rscOf})`). The company name is big, white and centred in the black header band on all three. Positions for all layouts are in `geom()` in `server/lib/grir.mjs`; the Sirs decide which becomes the default.

- **GRIR sheet default = `rsc`** (2026-12-17, the Sirs): tight layout + RSC Weekly / Monthly. The GRIR page has a "Sheet layout" selector (rsc / tight / classic) and the export default is `rsc`; a stock with no RSC (non-Indian) falls back to `tight`.

- **GRIR RSC charts = the RSCMMA screen's top two panes (2026-12-18, Alok Sir)**: price (the stock) with its MMA, then an "RSC vs BSE500" pane (stock / index) with its own MMA ribbon, log axes, NO RSI (`drawGrirChart` option `rscSeries`). In the `rsc` sheet layout, RSC Weekly and RSC Monthly sit side by side in one full-width row BELOW the description and QFR table (`geom().yR`), above the investor block.

## Indicators, layouts, Cash account (added 2026-12-18, Alok Sir)

- **One RSI.** The separate "RSI of RSI" entry is gone from the indicator list (`rsi2` / `ma2` / `ma3` stay readable for old saved layouts only). RSI of RSI = a second RSI copy whose Input source is "RSI"; its pane is tagged `chain: "rsi"` and `orderPanes` always puts it BELOW the base RSI. A moving average on an indicator draws on that indicator's pane (`out.paneMas`), never a new one.
- **Input source lists** (`src/lib/indicatorSources.js`): only "Price" until another indicator is on the chart; then those indicators (RSI, RSI of RSI) join it. A saved value is always kept so old layouts still read.
- **Tiles**: `?cols=n` loads exactly n charts (the chosen one + n-1 peers). Outside members see plain candles only: the MMA / ACC switch is in-house only (`isInhouse()`), as the stacked RSI / RSC screens already are.
- **Portfolio Cash account** (`pf.cashAccount`, true for new portfolios; old ones keep the old auto rule): `runLedger / holdings / valueHistory` take `{cashAccount}`; it forces cash mode, so a buy takes cash out, a sale puts it back, cash may go negative (overdraft), and only deposits / withdrawals (`cash_in` / `cash_out`) are external flows in the TWRR. TWRR is on equity (cash + holdings); a day with no opening equity is left flat and listed in `valueHistory().undefinedDays` (the page shows a note). Squared-off positions stay in the Holdings table by default with a "Sold" tag. Unmatched import symbols are reported (`missing`) and never block the other rows. Tests: `tests/portfolio.test.mjs`, `tests/chartList44.test.mjs`.

## PMS backend (added 2026-12-18, Sir's blueprint v1.0)

`engine/pmsbe/` (pure), `server/lib/pmsBackend.mjs` + `pmsRoutes.mjs` + `pmsStore.mjs`, `/api/v1/*`, tables `tas_pms_*`; see `docs/PMS_BACKEND.md`. Change the table list only in `engine/pmsbe/schema.js` and regenerate the migration with `node scripts/gen_pmsbe_sql.mjs` (a test fails on drift). Journals, cash entries, lot movements, prices, FX, NAV snapshots, audit are append-only: add a reversing row, never an update path. The existing read-only PMS page (`engine/pms.js`) is unchanged. Defaults are PROPOSED_DEFAULT until Sir confirms. The pg test drops the public schema, so it only runs on a local TEST_DATABASE_URL.

## Industry-group indices with daily history (added 2026-12-18, owner)

- Country-level **industry-group** CW / EW indices, local currency and USD, daily history from the index start: key `CW|LCL|C:<country>|S:<sector>|I:<industry group>`, level `1i`
  (`levelOf`, `LEVEL_LABEL`), built in `IndexBuilder.addCountry` (the cell key now includes the industry group, so the aggregates of every other scope are unchanged).
  An industry group becomes an index only when it holds >= 3 stocks at some date; `|` and `,` are removed from the group name in the key (chart addresses list series separated by commas).
  No Global / region / classification roll-up (industry vocabularies differ by market), no regime row, no EW-vs-CW row (`pipeline.js`). Adds ~35% more index rows after the next engine run.
- The weekly `GQGRP:<country>:<group>` series (`engine/groupSeries.js`, `cli/groupSeriesJob.mjs`, tas_extra_series) stay: they are the GLOCOM group levels since 2010 and are searchable now; the daily house indices replace them for chart use once an engine run has written them.
- GLOCOM page: a group's weekly level + band strip since 2010 (`GET /api/glocom-group-history`, in-house only). `GET /v1/series` returns any chart-only series in full.
- The local integration script's stub schema is behind the migrations: apply `supabase/migrations/2026111*..202612*` and add `finxray_*` columns to the stub `instruments` before `node cli/run.mjs`.

## Fundamentals charts (added 2026-12-20, owner's chart list)

- Maths: `engine/fundCharts.js` (tests `tests/fundCharts.test.mjs`): statement normalisers (`fromProwess` parses the formatted Rs-crore strings, `fromFmp` reads the heatmap's FMP statements), growth / CAGR / rebase, margins, cash-flow waterfall, P/E history with zones, reverse DCF, quality grade, weighted portfolio fundamentals, weekly commodity correlation, earnings-density grid, revenue-mix slices. Pages only draw; draw code is `src/components/FundSvg.jsx` (dependency-free SVG), panel `FundCharts.jsx` (stock page tab "Fundamentals charts", fundamental and techno-fundamental views), portfolio tab "Quality" (`PortfolioFundamentals.jsx`).
- **India P/E history is an ESTIMATE** (CMIE has no per-share lines): today's P/E scaled by price and by trailing profit, constant share count; the page says so. Each date uses results only 45 days after the quarter end (no look-ahead). Zones read "low / high against its own history", never buy / sell.
- Reverse DCF: bisection on a 10-year constant-growth model with stated discount / long-run rates; shows what the price assumes, not a forecast. No positive free cash flow = no answer.
- **FMP-based charts are US / global only** (`server/lib/fmpExtra.mjs`, routes `/api/fmp/insider|earnings|segments|earnings-calendar`): insider trade arrows, results-date markers, revenue-mix pies, region bubble map, results-calendar density. Cached, read-only, a provider error returns `{error}` and the chart shows it. NOT verified against live FMP from the sandbox (plan-dependent endpoints): check one US stock after deploy.
- The region map is a bubble map at region centres (no map outlines are held); regions with no centre point are listed under it.
- Not built: FII / DII flows (needs a new NSE source).

## Forward proof, Time Machine, checks, scan library, plug-ins (added 2026-12-20, owner's list)

- **Forward-return proof** (`engine/forwardProof.js`, `components/ForwardProof.jsx` under the Create Your Own Screener): replays the filter on each
  stock's STORED bars; occurrence = candle the combination turns true, entry = next close, horizons 5 / 21 / 63 / 252 bars. Only price / volume
  fields replay (`REPLAYABLE`); fundamentals, scores and GLOCOM have no stored history and are listed as left out, never faked. "Matching today"
  flatters a filter (survivorship), so the whole-scope view is offered beside it. Capped at the largest 60 stocks.
- **Market Time Machine** (`engine/timeMachine.js`, page `timemachine`): every input is cut at the date first (a test changes all later values and
  checks nothing moves); `afterwards()` is the separate reveal step. No market-wide historical valuations are stored, so none are shown; one stock's
  P/E is the ESTIMATE from `peSeries`.
- **Checks tab** on the stock page (`components/StockChecks.jsx`): red flags (`engine/redFlags.js`: a missing input reads "not available", never a pass;
  wording is "look at this", never "avoid"), verdict cards (`engine/verdict.js`, P/E vs its OWN past), NSE / BSE delivery (`engine/delivery.js`,
  India only, read-only `india_delivery_daily`).
- **Scan library** (`engine/scanLibrary.js`, `components/ScanLibrary.jsx`): category from the field group, live counts, combine ALL / ANY, rewind
  (replayable scans only). GLOCOM scans are hidden for outside members.
- **Formulas can read statements**: `engine/fundSeries.js` adds revenue, netprofit, cfo, fcf, roe, margins, TTM ... (lowercase names) once a stock's statements are
  loaded (`lib/fundLoad.js`); annual values step in 90 days after year end, TTM 45 days after the quarter (no look-ahead).
- Merged / split toggle on the Fundamentals charts "at a glance" grid is display only.
- Plug-ins: `plugins/sheets` and `plugins/mcp` (see docs/API.md). They hold no maths.
- Not built from the list: the chart-pattern scanner (exists already). Nothing here was exercised in a browser from the sandbox.

## Chart alerts, drawing list, portfolio Time Machine, scan ranking (added 2026-12-20)

- **Alerts from drawings**: `engine/drawingList.js` (`buildDrawingAlert`, `alertsFor`, `dropAlertsFor`; tests `tests/drawingList.test.mjs`). A rule carries `drawingId`; one alert per drawing; deleting a drawing drops its alerts; "Alert on what I draw" (`chartlab.alertOnDraw`) adds one as each level / line is drawn. The server tick is unchanged (it already reads `level` / `line` conditions).
- **Drawings list**: show / hide / lock per drawing plus Hide all / Lock all / Delete unlocked. A locked drawing cannot be deleted, undone or cleared. Locks are list-level only: drawings cannot be dragged, so there is no edit lock.
- **Tiles**: "Link zoom" / "Link crosshair" (`ChartSync.configure`) and "Show my drawings" (read-only: each tile shows that instrument's own saved levels and lines; there is no drawing tool on tiles).
- **Portfolio Time Machine** (`engine/portfolioTimeMachine.js`, Portfolio tab "Time machine"; tests `tests/portfolioTimeMachine.test.mjs`): trades, closes and FX are cut at the date first, so a later trade / split / price cannot change the answer (a test pins it). The reveal (`holdThenReveal`) holds the positions of that day unchanged and revalues them later; it ignores trades made afterwards.
- **Scan ranking** (`proveScans`, `rankScans` in `engine/scanLibrary.js`; Scan library "Rank all scans"): every replayable scan goes through `runForwardProof` on the 60 largest stocks and is ranked by win rate at the chosen horizon, with the earlier-half and later-half win rates beside it and a minimum of 30 cases. A record of the past: with many scans the top ones are partly luck, which the page says. GLOCOM scans stay hidden for outside members.

## Bots findable by phone number in GQ Chat (added 2026-12-20, Shankar Sir)

`tas_ext_bot.phone` (unique among live bots) + `discoverable` (migration 20261220000000). The owner types the bot's number in My bots and ticks "Anyone can find it"; `GET /api/bots/find?q=` (`extBots.find`) then matches an EXACT number (never a list, number and email are never returned); digits typed so far match only your own bots. `addToRoom` lets a member add someone else's bot only when it is discoverable with a number; the usual room rules still apply (rooms: owner/admin). The number is only a label we store: it is NOT a real SMS / voice line. Texting a bot from a phone needs a telephony provider (e.g. Twilio) that is not integrated.

## Build-everything pass, 20 Dec 2026 (owner: "build whatever can be built now")

- **Forward proof v2** (`FORWARD_PROOF_VERSION` 2): chart-pattern breakouts now replay. `chartPatternBreakUpD` / `chartPatternBreakDownD` (screen fields `chartPatternBreakUp{tf}` / `...BreakDown{tf}` are their nightly twins) are true on the ONE candle a shape is first seen confirmed / broken out, from `replayChartPatterns` (no look-ahead, step 2, 60-bar warm-up). "Forming" patterns are NOT events, so the older `chartPatternBull/Bear` fields do not match these. The earlier note that classical patterns are not replayed historically is out of date for the screener proof.
- **Tiles / stacked screens**: the price pane draws the live line (`useLiveLine`); a Tile has a ━ level and ╱ trend-line tool that save into the shared `drawings` doc, same shape as Chart lab. Not tested in a browser from the sandbox.
- **PMS limit alerts** (`engine/pmsAlerts.js`, rule `{kind:"pmslimit", portfolioId}`, tests `tests/pmsAlerts.test.mjs`): server tick checks only the limits that need nothing but holdings and the stored close (largest holding, top 5, largest sector, number of holdings). Cash, drawdown, volatility, tracking error and days-to-sell are NOT alerted: they need the history the PMS page builds in the browser. Edge only: fires on a move into breach; a first sight is recorded silently; state is kept as `tas_alert_event` rows with `instrument_id = 'pms:<key>'` and `bar_key = '<state>:<asOf>'`. Limits come from the user's synced `pms.limits` doc. Delivered through the portfolio alert bot. Switch is on the PMS Limits tab (single portfolio only).
- **Brinson by sector** (`brinsonVsUniverse` in `engine/pms.js`, PMS Attribution tab): the benchmark is the cap-weighted stocks of the market the holdings are in, NOT an official index (its sector weights are not held). Buy-and-hold at today's weights, price returns, no dividends: an approximation, labelled so. A sector not held takes the market's own return (no selection effect).
- **Total return with dividends** (`engine/totalReturn.js`, Stock page Checks tab): reinvests each dividend at the ex-date close; India only, from the CMIE dividend table (`/api/financials` `prowess.dividends`). Other markets have no stored dividend list, so they show price returns only. Before tax.
- Not built (needs data we do not hold): CMIE consolidated financials and related-party data, MSCI levels, real SMS numbers for bots, live feeds for other markets, tick-level order flow, FII/DII flows and an India G-sec yield (no verified source reachable from the sandbox). Fund accounting (NAV approval/locking, fees, subscriptions/redemptions) exists in `engine/pmsbe/` and was not changed.

## Indicators: ONE panel under the price, overlapping (21 Dec 2026, owner; Technical Specification §8)

The price panel stays clean (Alok Sir), and every indicator without a panel of its own goes into ONE indicator panel under the price where
they overlap (owner): `mergePanes(panes, mode)` in src/lib/overlayPanes.js, used by Stock, Chart lab (its toolbar RSI / RSC / MACD too, via
`openPane`), Tiles, stacked screens and intraday. The first indicator keeps the visible right scale; each further one gets its own hidden scale
(`ov:<key>`) over the full height, so shapes and crossings are exact; read values on hover. Switch in the Indicators panel: "One panel,
overlapping" (default) / "Separate panels" (`usePanelMode`, synced key `chart.panelMode`). Per indicator, "Show in" still offers: indicator
panel (default) / its own panel (`display: "own"`, pane `own`) / add to another indicator (same scale) / on the price chart. The old global
"everything on the price chart" switch stays removed (`useOverlayAll` is always off). Tests: `tests/mergePanes.test.mjs`.

## Points 44h and 45 (added 2026-12-23, owner's rectification list)

- **Multi-chart layouts**: position maths is `src/lib/tileLayout.js` (tests `tests/tileLayout.test.mjs`): move / remove / replace / scrip sync, stable React keys (`tileKeys`), rows (Auto, 1, 2, 3) x per row, tile height. `tileTf` / `tileStudies` are keyed by position, so every change of position must go through these helpers.
- **Two sync groups per tile / workspace panel**: `sync` (logical, inside one chart: all its panes share `timeline`) and `outer` (time, between charts, `new ChartSync({ hover: true })`). In a hover group only the chart under the pointer leads; loading, resizing or a short history never moves the others (one recent listing used to cut every tile to its own dates). `outer.last` is the shared window a newly loaded chart joins; call `reset()` when the period or the list changes.
- Scrip sync keeps the arranged instruments in `ownRefs` (tiles) / `panel.own` (workspace) and restores them. A replaced list is kept once as `prev` ("Previous charts"). `?inst=` / `?refs=` are carried out once, then removed from the address.
- **Currency of a portfolio**: change it only through `changeBase` (`restateCash` in `engine/cashflows.js`): deposits, withdrawals and fees are re-stated from the amount entered, at the rate of their own date; a missing rate refuses the change. Never `put({ base })` alone: it relabels rupees as dollars. PMS stamps `cashBase` (`stampCash`) for the same reason when it merges portfolios.
- The deposit import routes rows by portfolio name to any of the person's portfolios. Home portfolio widgets convert foreign holdings (`usePfFx`). Stock market caps of Indian stocks stay in rupees in every portfolio (owner's rule), so a rupee sign in that one column of a dollar portfolio is right.

## RS GloLoc names (Shankar Sir, RSGL-DB-V1.2-24DEC2026, supersedes v1.1)

- The umbrella is "RS GloLoc Umbrella Strategy"; its seven sub-strategies have PERMANENT names and order, held only in `RSGL_STRATEGIES` (engine/rsGloLoc.js, pinned by a test): 1 `RS Glo — Global Sectors (V1)`, 2 `RS Glo — US Sectors (V1)`, 3 `RS Glo US SWWS (V1)`, 4 `RS Glo Global SWWS (V1)`, 5 `RS Glo Country (V1)`, 6 `RS Loc — India Sectors (V1)`, 7 `RS Loc SWWS (V1)`. SWWS = Stocks Within Winning Sectors, 100% top-3 stocks, 0% sector ETFs. Never write the old "SS" names; keys in `tas_rsgl_result` follow (`rs_glo_us_swws` ...), old keys still open through `rsglStrategy()`.
- Rules, cleaning and targets are identical to v1.1. MKTX, EA, WBD, CTRA are left out (1.4.4); GUJGASLTD = our GUJENERGY bars from 15 Sep 2015; JBCHEPHARM from FMP (delisted).
- `cli/rsglGolden.mjs` counts how many rows of his golden files (`cli/golden/`) today's calculation reproduces; the page shows it.

## RSGloLoc rules (added 2026-12-23, specification v1.1)

- `engine/rsGloLoc.js` is a port of the specification's Python and must stay one: no changed thresholds, order of tests, buffers or NaN handling. Tests `tests/rsGloLoc.test.mjs` (his checklist + a replay of both golden files in `cli/golden/`). Page `rsgloloc` and `GET /api/rsgloloc?s=`, in-house only.
- Layer 1 (India / US / Global sectors, countries) runs on `tas_glocom_weekly`, last COMPLETE week only. His inputs were our own weekly export of about 19-21 Dec; the nightly engine rewrites that history, so CAGRs differ from his targets (23 Dec: India 25.97 vs 26.33, US 16.94 vs 17.51, Global 17.41 vs 18.02, countries 10.84 vs 12.97). Exact reconciliation needs his three CSVs (6.1 / 6.2 / 6.3). Never state that the targets are reproduced until they are.
- Layer 2 runs since 24 Dec, see below.

## Point 45 and 44h follow-up (added 2026-12-23)

- **45c local vs FX**: `realisedSplit` and `fxReturnSplit` in `engine/currencyView.js` (tests `tests/currencyView.test.mjs`). The local-currency return is the holdings-only TWR with every exchange rate held at its first-day level; `(1+base) = (1+local) x (1+fx)`. Cash is left out of both sides.
- **Analyst column panes**: `.anl-col .anl-head + .anl-pane { border-top: 0 }` — `:first-of-type` never matched (the head is the first div), so every tile cut 3px off its last pane.

## Alok Sir's chart points, 23 Dec 2026

- **Multi-chart = one stock on every tile.** 2 / 3 / 4 per row on the Stock page and Chart Lab, "Multi-Chart" and "Tiles" links all open `oneStockTiles` (`src/lib/tileLayout.js`): same stock, plain candles, no peers, no MMA / ACC, nothing synchronised, own indicator set (`plainStudies`). `s.from` marks this view; `replaceTiles` puts the earlier look back when it is left. Peers only through "Load peers". `?keep=1` (from "1 chart" and back) keeps an arranged screen.
- **Chart Lab starts plain** (candles + volume). Saved views without `plain` had MMA / RSI / RSC on by default and are read with them off once. MMA is hidden for outside members there, and "Analyst screens" on the Stock page too.
- **Stock page drawings**: `components/StockDraw.jsx`; click logic `lib/drawClick.js` and shapes `components/DrawShapes.jsx` are shared with Chart Lab, and so is the saved list (`drawings`).

## RSGloLoc stocks, mutual funds, ETF assets, filings and deals (added 2026-12-24)

- **RSGloLoc Layer 2 runs.** Lists = `engine/reference/rsglUniverses.js` (Shankar Sir's univ_dict, never edit). `stockPipeline` equals his `compute_stock_rs_pipeline.py` (fixture `rsgl_pipeline.json`): a stock stays in the ranking to the last week even after it stops trading, and the caller clips the market return. Prices are dividend-adjusted closes in `tas_rsgl_px` (Yahoo, as in his back-test; pg_cron `tas-rsgl-px`, all of it again on Saturday 03:00 UTC). `cli/rsglJob.mjs` on the TA server writes `tas_rsgl_result` when prices or the weekly sector history change. `RENAMED` maps tickers that changed name; do not touch the lists.
- **India mutual funds** (page `dmf`, `engine/mutualFunds.js`): AMFI's public files, fetched by pg_cron (`tas_mf_plan` 17:45 UTC, `tas_mf_tick` each minute, no-op when nothing is due). Returns are computed in `tas_mf_returns()`; unit splits are found only between NAVs at most 100 days apart, and outside ETFs only for ratios of 5 or more. AMFI refuses fast requests for expense ratios (HTTP 429), so that file set is read slowly. Payout plans have no returns. Assets are AMFI's AVERAGE for the quarter, not a live figure. US and Global are still "coming soon".
- **India ETF AUM** = `tas_etf_aum` (AMFI, all 289 ETFs), in rupees; `src/lib/etfAum.js`. FMP's India figures are not used. Supersedes "India ETFs show no AUM".
- **Company Filings & Big Deals** (page `filings`): `tas_filing` (NSE announcements, main board + SME) and `tas_deal` (bulk / block), pg_cron `tas-filings`. The kind comes from `tas_filing_cat()` only. Watchlist alert event `filing`. BSE-only companies are not covered. No list of named investors ships with the app: the user follows names.
- **Screen tracking** (`engine/screenTrack.js`, doc `screens.tracked`): today's list frozen, returns from the last close on or before the start day.
- pg_net responses are deleted by each loader; keep that, the bodies are large.
- **GLOCOM / LOCOM is frozen nightly** in `tas_glocom_frozen` (first value kept, never rewritten; pg_cron `tas-glocom-freeze`), because `tas_glocom_weekly` is re-derived by every run and past weeks move.

## Results, events, alerts, health scores, daily GLOCOM Excel, full review (added 2026-12-24)

- **India results / events** (pages `results`, `signals`, `sectorfund`, `method`; stock page tab "Results & events"): pg_cron `tas-exchange` (`tas_exch_tick(20)` every minute) reads NSE's integrated filings (XBRL), board meetings, corporate actions, shareholding and pledge lists into `tas_result`, `tas_event`, `tas_promoter`, `tas_pledge`. BSE-only companies are not covered; insider trades are not available (NSE returns an empty list). Older quarters load for about a day after 24 Dec.
- `tas_row_extras()` joins delivery, pledge and results onto every screen row (browser and server, every 15 min). Piotroski / Altman / Beneish are written by the engine run.
- **Saved-screen and template alerts fire only for stocks that START to match** (`tas_screen_state`), more than 8 collapse into one message. Watchlist alerts gained result / deal / pledge; `kind: "deals"` follows the names on `deals.follow`.
- The price-and-OI readings carry no "build-up" wording (owner's tracker 16.2-07); the keys (`long_buildup` ...) are unchanged.
- **Daily GLOCOM / LOCOM Excel**: `engine/glocomDaily.js` + `server/lib/glocomDaily.mjs`, `GET /api/glocom-daily?date=` (in-house), button on the GLOCOM page, and a Telegram file once per data date for in-house people who tick it on Link Telegram (`settings.glocomDaily`).
- **Big tables are read by id range, never OFFSET** (`allById` in supabaseApi.js): the public key has a 3-second limit and deep OFFSET pages of `tas_snapshot` failed under load. Every paged read needs a unique order, or rows repeat and go missing.
- **Unsent changes are kept** (`src/lib/syncDirty.js`): a change the server has not confirmed is marked with the copy it started from and merged at the next start; pushes retry; `startSync` retries when the server is restarting. Sign-out is `scope: "local"`.
- `/api/me` reads the person fresh (`auth.fresh`); the login cache is 5 minutes for everything else, so call `auth.forgetUser(id)` after changing a person.
- `stripGlocom` keeps values with `toJSON` (dates): before this every date an outside member received was `{}`. API tokens of outside members are stripped too.
- `tas_extra_series` freshness checks must ignore `GQ%` symbols (the index-set jobs touch the same table).
- "Today" in the browser is `localToday()` (src/lib/today.js), on the server `istDate()`; `toISOString().slice(0,10)` is yesterday in India until 05:30.
- **Provider zero rows** (`engine/statements.js`): FMP fills a quarter it has no statement for with zeros (India's June / December balance sheets and cash flows). Always take the balance sheet from `latestBalance(f)` and four-quarter cash flow from `fourCashQuarters(f)`; reading row 0 gave 79% of Indian stocks a debt / equity of 0.
- Large text (the owner uses 22 px): size boxes with `var(--fs)`, and put a plain `table.tbl` in a card (it scrolls there).

## Redesign, guide and the heatmap inside XRayDar (added 2026-12-24, owner)

- **Look**: `src/theme.css` is loaded after `styles.css` and holds the whole black-and-white design: dark = "film" (pure black), light = "paper" (white), the left menu is black in both. Selected = ink (`--ink`), green only for the one primary action, the brand and "up". This replaces the older green / violet notes. Typeface = `src/lib/fonts.js` (Archivo by default, five others in Settings -> Appearance, key `ui.font`). Do not put a colour in a page: use the tokens.
- **Icons**: menu = `NavIcon.jsx`, buttons = `<Ic n="bell" />` (`src/components/Ic.jsx`). No emoji in labels (chat reactions excepted). Icons scale with `--fs`.
- **Charts**: `TvChart` (and Chart lab through `themeOptions`) draw no vertical grid and no frame, a dotted crosshair with ink labels, a soft fill under one main line, and redraw on a theme change. A series colour may be `var(--ink)`; `PALETTE` passed the colour-blind check on black and on white, so add new hues at the end only.
- **The guide ("Ray")**: `src/components/Guide.jsx`, words in `src/lib/guide/tours.js` (one line per step: `target | action | title | words`), targets found by what is written on the screen (`find.js`). On opening, it greets by the clock and asks what to work on; Guide me or `?` opens it anywhere; "Show me how" on every page plays that page's demonstration. A demonstration never saves, deletes, sends or buys, and puts back what it changed on the person's own charts (`KEEP`). **A new menu page needs its lines in tours.js** (`tests/guideTours.test.mjs` fails otherwise). When a control is renamed, rename its target; `window.__gqTours` lists the demonstrations for a headless check. Synced keys: `guide.done`, `guide.prefs`.
- **Heatmap** = the live heatmap dashboard in a frame (`HeatmapHost.jsx`, `VITE_HEATMAP_URL`), kept mounted once opened. The heatmap repo's `src/utils/embed.js` handles `?embed=1`, `theme`, `bands=0` (no GLOCOM, sent for outside members), `open` and the messages `gq-theme` / `gq-open` / `hm-ready`. Links use `heatmap?m=India&s=<sector>` (`src/lib/heatmapTarget.js`). Our own Heatmap / AssetHeatmaps pages were removed; Cross Asset Comparison is under Markets. The rule "not part of the heatmap dashboard" still holds for data and code: nothing here writes its tables.
- Chart Lab and Analysis Centre show the stocks opened last and the biggest companies until one is chosen (`StartTiles.jsx`; its line is seven real closes worked back from the stored returns).
- **India ticks copied to other markets** (24 Dec 2026): the heatmap database's trigger `sync_india_live_to_prices` writes an India tick to every instrument with the same SYMBOL (US META showed Rs 6.69, -99%). `sameSymbolTicks` in `server/lib/live.mjs` drops those copies; the trigger itself needs `universe in ('india_stocks','india_etfs','india_indices')`, which is the owner's call.

## MCP connector (added 2026-12-24, owner)

- Hosted at `<ta-server>/mcp` (`docs/MCP.md`): `server/lib/mcp.mjs` = protocol + OAuth, `server/lib/mcpTools.mjs` = 33 read-only tools, page `connect` (Community > Connect AI Apps, in-house only), tests `tests/mcp.test.mjs`. `plugins/mcp` is only a stdio bridge to it: never give it tools of its own.
- OAuth keeps nothing in the database: client id, request and code are HMAC-signed notes (key derived from `TA_API_SECRET`); the result is an ordinary `tas_api_token` row. Changing `TA_API_SECRET` makes AI apps register again; live connections keep working.
- Outside members are refused unless `MCP_OUTSIDE=1` (broker / exchange / CMIE licence questions are open). No live-price tool, for the same reason. Four tools change the person's own lists, behind the `edit` permission (28 Dec 2026).
- A local end-to-end run needs only Postgres 16 (`initdb`), `scripts/local-integration.mjs`, the later migrations and `node cli/run.mjs` (about 70 s); then call the tools over HTTP.
- **Fixed 24 Dec 2026**: option / futures VOLUME was divided by the lot although NSE publishes it in contracts. `parseFoBhavcopy` now settles the unit from the futures' value traded; `FO_VERSION` 4 makes ta-server read the stored sessions again. The MCP option chain gives volume only for sessions read with version 4 or later.

## Guide by doing, resizable sections, opening page, feature list (added 2026-12-24, afternoon, owner)

- **Demonstrations are done, not read.** `src/lib/guide/runner.js` runs one step on the real page: find, light, Ray uses the control and PUTS IT BACK, then it is the person's turn, and Next stays shut until a trusted event on that very thing (`click, toggle, pick, type, try, sort, zoom, choose, point`; `-` = inferred). "Watch Ray do it all" is the other mode; it also walks the controls inside every tab (`controlsHere`). `RISKY` words are never pressed by Ray. An account with no portfolio / watchlist gets an example for the length of the demonstration (`example.js`).
- **Inside the heatmap** the steps start with `hm:` and run in the frame: the heatmap repo carries the SAME runner file (`src/utils/guideRunner.js`; copy it after every change) and `guideFrame.js` answers `gq-guide` messages.
- `window.__gqStep` is read by the headless walk: go through a page as a user with real mouse events before changing a page's controls.
- **Resize any section**: `src/lib/sectionSize.js` + `SectionSizer.jsx` draw grips over the card / table / chart under the mouse; sizes per page and heading in the synced doc `ui.sizes`. Nothing is needed in a page. `data-nosize` keeps a box out.
- **No loading page**: the shell and the opening page render before the market data; `NO_DATA_PAGES` (App.jsx) open at once, others show `Arriving` in their own place. `index.html` paints the opening page's black before any script. A stored session is trusted until Supabase answers.
- **Opening page**: the plain address always opens on it. `ONE_LINER` in Guide.jsx holds the owner's tagline (25 Dec 2026): do not reword it. The slideshow reads `/api/home/indices` (`server/lib/homeIndices.mjs`).
- **Feature list**: table `tas_feature`, shown inside a GQ Chat group with `tas_room.features_on` (`FeatureList.jsx`, `server/lib/features.mjs`). **When the owner drops a feature in a session with Claude, insert it** (`section 'New ideas'`, next `N-<n>`, title, detail, source, asked_by) and change `status` when something is built: database triggers post both in the group by themselves. A bulk load: `set_config('tas.feature_quiet','1',true)` first.
- **CMOTS** (`server/lib/cmots.mjs`): their public address `apis.cmots.com` is dead; needs `CMOTS_BASE_URL` (from their welcome mail) and `CMOTS_TOKEN` on ta-server. Data Centre > Integrations then tests any endpoint. No data is read from it yet.
- **The screen rows live as columns** (`src/data/pack.js`): `row.flat` is a reader, not a plain object. Read `row.flat.key`; add figures only with `layerFlat(row.flat, {...})` (engine/screenRow.js). `{...row.flat}`, `Object.keys(row.flat)` or saving it gives nothing. The stored bundle is written in pieces (`idbSet` / `idbLatest`); the page draws once before it is read. Before this the live site showed a black page for about 16 s at every start.

## The features from the X posts (added 2026-12-24, evening, owner)

- **Bot numbers are made up**: `+999` and 8 digits the owner picks (`engine/botNumber.js`; +999 belongs to no country, so never a real person's). Uniqueness is the DATABASE's job (`tas_ext_bot_phone_uq` plus a check on the form); `/api/bots/number` only helps while typing. People's phones may not start +999. No SMS or calls.
- **Shareholders above 1%** (`tas_holder`, `tas_shp_file`, pg_cron `tas-holders`, 20 files a minute): read from the XBRL of NSE's quarterly shareholding pattern, listed by the existing `shp` job. `promoter` comes from the table the name stands in (`tas_shp_parse`); a new context name must be added there. A name is matched by its words in any order (`tas_name_key`). Filings page > Investor stakes; the names are the user's own (`deals.follow`): never ship a list of people.
- **Management interviews** (`tas_interview`, `server/lib/interviews.mjs`, page `interviews`, home widget, portfolio tab): TV clips by TITLE (nothing on air is heard) and call transcripts / recordings filed with NSE. One AI reading for everybody; `INTERVIEW_AI_PER_DAY` (10) transcripts are read by themselves, the rest on a press.
- **Supply chain** (`tas_supply_link`, `server/lib/supplyChain.mjs`, page `supply`): Confirmed ONLY when the name is found in the text of the company's own filing (`namedIn`); a web page makes it Possible. Do not loosen this.
- **Market picture** (`engine/marketPicture.js`, tabs of Market Macro Analytics): mood = plain average of five shares of stocks; industry map by number of companies. Counts, never a forecast.
- **Portfolio**: Charts, Compare (`engine/compareLines.js`), All assets (`pf.assets`, `engine/otherAssets.js`; kept out of TWR and risk on purpose), Interviews, Ask AI (figures go with the question as `context.portfolio`, not stored in the audit), Sales / EPS CAGR in Quality (net profit for India: CMIE has no per-share line).
- Only `nsearchives.nseindia.*` documents are fetched (`filedDoc.mjs`).

## Built from data already held (added 2026-12-24, evening)

- `engine/statementView.js`: CMIE statements as % of sales / total assets and as change on the column before (switch in Company financials).
- `engine/redFlags.js` v2: ten rules; lenders are "not available" on interest cover, borrowing jump and margin. `healthSummary` only splits the checklist in two lists: add a rule, never a sentence.
- `engine/filingRank.js`: rupee amount written in a filing (needs a rupee sign; largest wins), new-capacity words, High / Medium / Low by rarity and size. Never good / bad. A tax or court order is not an "Order won".
- `engine/sectorResults.js` (Results > By sector): growth sums hold only companies with a year-ago filing. India 8-week results grid sits on the Results calendar.
- Mutual funds: `rollingReturns` (month-end NAVs, 12+ windows) and `goalPlan` (the user's own assumed return; arithmetic, not a forecast).
- `engine/scanMore.js`: ready-made scans (110+ with the older ones) and `packScreen` / `unpackScreen` for `#/screener?c=` links; a link can only carry known fields and operators, and GLOCOM conditions are dropped for outside members.
- Payoff chart: open interest behind it (`XYChart` bar width now follows the bars' own spacing).
- `supabase/migrations/20261224001300_tas_market_feeds.sql` (FII / DII, IPOs, problem reports) is written but NOT applied yet; NSE answers all three feeds from the database. NSDL, FRED and RBI do not.

## The thirty partly built rows (added 2026-12-24, night, owner)

- `engine/pillars.js`: six fundamental pillars and the momentum score (0-100, fields `momentum`, `momentumBand`). Both are worked out from held figures in the browser / server, so no engine run is needed; a pillar without numbers is left out, never zero. `scoreSentence` is the one line under a score.
- `engine/redFlags.js` v3: sixteen rules in four groups (`flagScorecard`). Auditor changes, related-party and contingent liabilities are not rules yet.
- `engine/deriv/strikeScan.js` (Derivatives Screener > Scans by strike) reads every stored chain of the latest session at once (`allChains`, about 1 MB).
- Portfolio: Review (`engine/portfolioReview.js`, limits in `REVIEW_RULES`), Decision journal (`engine/tradeJournal.js`, the reason is `tag` on the transaction), drift alert rule `{kind: "drift", portfolioId, points}` (same path as `pmslimit`; a new kind must also be left out in alerts.mjs `tmpl` and Alerts.jsx `comboRules`).
- Every table built on `idColumns` can add any screen field by itself (`registerStockFields`); for a table with its own rows spread `useFieldAdder((row) => id)`.
- `CloneScan` = "Clone To My Screener"; `SCORE_SCANS` = the named score scans (first tab of the Pre-Built Screener, home widget).
- Results by sector also shows the price move after the result: `/api/results-reaction?qe=` (about 2 s of SQL, so on the server, kept 30 minutes).
- Macro: Global is open; India stays "coming soon" (`MACRO_READY`). `engine/studyNotes.js` holds the caveat shown beside an indicator.

## The team's feature list is read by the Sirs (rule, 24 Dec 2026)

- Every status change to `tas_feature` must reach the group: do NOT set `tas.feature_quiet` for ordinary work (only for a bulk load or a relabel,
  and then post one summary with `tas_feature_post`). Set `Work in progress` when starting a feature and `Live` once it is deployed and checked.
  A deploy posts nothing by itself. `progress` is 0 to 1.
- Six groups (`engine/featureGroups.js`). "In review" is not used: built and confident = Live.
- **Every feature worked on gets a post in the group** (owner, 24 Dec 2026), always in one structure (date, total, the six group counts, then a
  list). Status changes post by themselves; otherwise use `select tas_feature_report(E'• <what changed>\n• ...')`. Never call `tas_feature_post`
  directly for an update.

## The unattended feature run of 24-25 Dec 2026

- New pages / tabs: Find Companies (`findco`: words in descriptions, themes, business groups), Company Filings tabs "Auditor and board changes" and "Ideas", Indices "Who is in an index" (weights are ESTIMATES from full company size, labelled so), Alerts "Intraday, materials and themes", Portfolio "Factors", Fundamentals charts "Calculators", Admin "Figure Agreement Check".
- Server jobs: `scoreHistory` (one row a day per India / US stock in `tas_score_day`), `agreement` (screens vs API, daily; `GET /api/admin/agreement`).
- Alert kinds `intraday`, `raw`, `theme` are handled in their own blocks of `alerts.mjs` and left out of the template filter there and in `Alerts.jsx`; `settings.alertsHindi` translates the fixed wording (`engine/alertHindi.js`).
- `engine/macroCalendar.js` holds official release dates by hand: add the next year's when RBI / MoSPI publish them.
- Statement column labels come as "Sep 23" / "FY26": read them with `periodEnd` (engine/statementMoney.js).

## Free sources and what stands on them (added 2026-12-25, unattended night run)

- **`tas_free_job` / `tas_free_tick()`** (pg_cron `tas-free`, each minute) reads MoSPI (CPI, GDP, IIP), the OECD 10-year yield, NSE SAST Reg 29, insider trades and two Yahoo futures. The RBI repo list is by hand in `engine/indiaMacro.js`: add a line after each policy meeting.
- **NSE insider trades moved in May 2026** (circular NSE/CML/2026/12): `corporates-pit` ends on 28 Apr 2026, `corporates-pit-gg` is the live list (one XML a filing). The loader is `20261225000400_tas_insider_xbrl.sql`, applied 25 Dec 2026 (new filings every 15 minutes, the backlog since May newest first, 20 a minute). Names of people are never stored, only their role.
- **Calls**: `server/lib/callText.mjs` turns filed transcripts into text without AI (`tas_call_text`); companies file a PDF that links to the recording, so audio rarely plays in the page.
- **Click a figure, see its line**: `engine/filingLine.js` needs label AND value to match in NSE's own web document; nothing is marked otherwise. India quarterly results only.
- **Big banks' bad loans and capital are only in the STANDALONE filing**, which the result loader marks `skip`; `/api/results-kpis` reads it anyway. A filed 0 for a ratio means "left out".
- `tas_revenue_mix` (US companies, FMP segments) feeds the look-through map and the sales-by-place fields. A company that gives no split is counted at home and named as such.
- Options backtest: stored end-of-day chains, kept 250 sessions. Theme and material indices: `GQTHEME:*`, `GQMAT:*` in `tas_extra_series`; today's members, so the past looks better than it was.
- Excel add-in: `public/excel/`, figures through `POST /v1/values`. Not yet opened in a real Excel.
- **A new `cli/` file must be committed with the server change that imports it** (`git status` before pushing): on 25 Dec a missing one kept a deploy from starting.
- Local end-to-end check: Postgres + PostgREST (GitHub release) + `AUTH_MODE=dev` + `VITE_DEV_EMAIL`, with samples copied from the live tables; stub the `cron` and `net` schemas first.

## Code review and drawn pictures (added 2026-12-25, owner)

- `tests/reviewFixes.test.mjs` pins what the review found. Alerts run each person inside their own try / catch and still send what was recorded; `barsMany` ignores ids without price rows (`h:`).
- **A new way to filter or sort by a screen field must refuse GLOCOM fields for outside members** (`isGlocomField`, engine/audienceFilter.js): `stripGlocom` cleans the answer, not the question.
- Repeated identical trades are real (an order filled in parts). `splitNew` (server/lib/tradeResolve.mjs) is the only de-duplication for trade imports, in the app and on the server.
- Never run `npm audit fix --omit=dev` here: it removes the build tools.
- **Pictures** = `src/components/Film.jsx`, an X-ray film drawn in SVG, black in both themes. Only on an empty page, a coming-soon page or a problem page; never beside data, one a page.

## GQ Chat: look, nicknames, stickers (added 2026-12-25, owner)

- `src/lib/chatLook.js` (wallpapers, letters, nicknames; tests `tests/chatLook.test.mjs`), `src/components/ChatLook.jsx`, `Stickers.jsx`, `chatLook.css`. Choices are synced docs `chat.look` / `chat.nicks` and seen by that person only; a person's own picture stays in the browser. A new wallpaper colour must pass the contrast test.
- A sticker message is `{type: "sticker", pack, id}`: never an address. `server/lib/stickers.mjs` checks it (the server image has no `src/`, so shared code goes in `server/lib` or `engine/`).
- Library: `public/stickers`, built by `scripts/gen_stickers.py`; licences in `LICENCES.txt` there and a credit line in the picker (CC BY 4.0 asks for it: keep it). Only sources free for commercial use: no GIPHY / Tenor / film clips.
- `src/vendor/lottie_light.min.js` = lottie-web 5.13.0 (MIT), loaded when a moving picture comes into view.

## The seventeen (added 2026-12-25, morning, owner)

- **Second listings** (`engine/crossListing.js`): a company listed at home and in the US counts once in Global, region and classification indices and in their Weight Watcher; `sec.homeListingId` marks the copy. Country indices and GLOCOM bands are NOT changed (RSGloLoc rests on the global bands). Two share classes of one US company (GOOG, GOOGL) still each carry the whole company's cap: a separate matter, not touched.
- **Every filing is searchable**: `tas_filing_text` (server job, 5 PDFs every 45 s, newest first, `SKIP_TOPICS` left out), pages joined with form feeds so a hit names its page. `reportReader.mjs`: annual reports come from NSE's list THROUGH the database's `net.http_get` (NSE refuses our server); an uploaded DRHP is never stored.
- **SEC lines** (`engine/secLine.js`, `secFilings.mjs`, `SecLine.jsx`): a US statement figure is matched by concept, period AND value in the inline XBRL; hover = preview, click = the filing's table. Set `SEC_USER_AGENT` if the SEC asks for a contact.
- `src/lib/figureBasis.js` is the one place that words the basis and date of a fundamental figure; `fieldColumn` and `DataTable` use it by themselves.
- Baskets (`engine/basket.js`) and the low / middle / high DCF (`dcfRange`) work only on what the user types: never ship a ready basket, weight or value.
- Legal pages are static files in `public/legal` (a draft until a lawyer has read them). A deletion request is a `tas_problem` row with page `account-deletion`.

## Ten items (added 2026-12-25, noon, owner)

- **Official index weights**: `server/lib/indexWeights.mjs` reads NSE Indices' month-end ZIP (`indices_data<Mon><YYYY>.zip`) into `tas_index_weight`; a table is used only when it adds up to 100. Used by Indices > Who is in an index and by the PMS sector attribution (India, "Against").
- **Mutual fund holdings**: `engine/fundSources.js` lists the fund houses whose page shows its files plainly; `fundPortfolio.js` reads SEBI's common layout, `engine/xls.js` old .xls files. Only houses on file are named on the page: never say "all funds". `tas_mf_file` says what could not be read and why.
- **Total return**: `tas_nse_index_day` (pg_cron `tas-nse-index`, NSE's daily index file since 2012) -> `GQTRI:*` series. Only Nifty 50 is exact (dividend points); the others are labelled estimated.
- **Offer documents** (`engine/offerChecks.js`): fixed word rules with the page; never good / bad. **Figures in annual reports** (`engine/reportFigure.js`): name and amount must stand on the same page.
- `tas_company_description` was filled with unverified drafts (`verified_by` null) from the FMP profile, else the official industry.
- 36 US-listed foreign companies got their price history from Yahoo's chart service (25 Dec 2026); the nightly US feed continues from there.
- `india_link_check` also accepts CMIE's code-to-ISIN list and the face-value lists, so a stock that did not trade that day is not "unconfirmed".

## Sir's four items (added 2026-12-25, afternoon)

- **One picture** (Market Macro Analytics > One picture, `MarketPoster.jsx`): always white. Mood there and in the MCP tool = `engine/moodTrend.js` (average of % above the 200-day EMA and % with weekly yellow averages above red); the Mood tab's five-part reading is a different, older number. Nifty 500 history is worked out on the server from today's members (`marketMood.mjs`, 8 s of SQL, kept 6 hours). Industry score = `scoreIndustries` (half strength, half EPS growth).
- **Supply chain**: links have a heading (`grp`) and a third status, `unnamed`. A memorandum in the company's own filing is only Possible. The newest annual report is read too (pages that speak of customers / suppliers). Maps are still made only when someone presses the button.
- **MCP**: seven more tools, still read-only (mood, industry strength, chart patterns, peers, interviews, supply chain, saved items). Tools that change something need the owner's decision first.
- **Interviews**: tone counts, "Look at these right away" (`lookNow`, reasons shown), TV clips now share the 10-a-day AI readings. A real phone home-screen widget needs a native app; the installed web app has long-press shortcuts (manifest `shortcuts`). Analyst ratings need a paid licence.

## Index weights, fund holdings and total return outside India (added 2026-12-25, evening)

- `tas_index_weight` has a `kind`: official (NSE's month-end ZIP, now PDFs, seven indices), fund (holdings of an index fund / ETF: every other NSE index and the BSE ones), derived (size indices inside the BSE 500, from the BSE 500 fund), estimate (BSE sector indices, whose caps are not applied). Always show `source`; never call anything but `official` official. The index companies sell the full official weights.
- `engine/reference/bseMembers.js` holds BSE member lists of September 2026 and stops being used after 18 Dec 2026 (BSE changes its lists in June and December): load new lists, then move the dates.
- Fund houses read: SBI (through the Supabase function `source-probe`: SBI's site gives our server a 502), HDFC, Nippon, DSP, Tata, PPFAS, Helios, Baroda BNP Paribas, Groww. A sheet dated in another month is skipped.
- Added later the same day: UTI, Mirae, Invesco (a public list address), HSBC (`links`), Aditya Birla and Motilal (`names`: the file name follows a pattern; when the house changes it the log says "no file under the usual names"). NOT read, on purpose: Axis (Forbidden) and Edelweiss (Access Denied) refuse servers, Kotak and Bandhan scramble their lists, ICICI's list does not answer a server. Do not work around these.
- `readPortfolioSheet` / `splitSchemes`: bump `FUND_PORTFOLIO_VERSION` when they change and every file is read again (about 16 minutes). After a change check that schemes add up to about 100% and that names match `tas_mf_scheme`; an old wrong name stays until it is deleted.
- `GQTRF:<fund>` series = total return outside India, from large index funds with dividends reinvested (FMP); after the fund's cost, so slightly below the index.
- **The five houses that refuse servers are added by hand** (Mutual Funds > Add a holdings file, in-house only; `HAND_SOURCES`, `/api/mf/upload`): check first, save on a second press, all or nothing. `matchHouse` refuses a file whose scheme names are not that house's; a sheet of another month is not used. `hand:` rows in `tas_mf_file` are never re-read by a new reader version (the file is not kept): after such a change ask for the file again.

## FastAPI backend (added 2026-12-26, owner)

- `backend/` (Railway service `api`, `Dockerfile.api`, docs/BACKEND.md) is the address the browser uses when `VITE_API_URL` is set: login on every request, `/api/*` passed to ta-server over the private network, `/data/*` = read-only market data with the key held on the server. Features stay in ta-server.
- The page opens the database only through `src/data/dataClient.js`. A new table goes on `TABLES` in `backend/app/data.py`; after adding a screen field run `node scripts/gen_backend_lists.mjs`. `tests/backendLists.test.mjs` checks both.
- A new `/api` route that must work without a login goes on `PUBLIC` in `backend/app/proxy.py`, with its reason.
- Addresses shown to people for their own programs (`/v1`, `/mcp`, bots) use `PUBLIC_API_URL` (ta-server), never `SERVER_URL`.
- **New tables and functions are closed to the page by default** (26 Dec 2026, heatmap repo `20261226_lock_public_access.sql`: the public key could write to the price tables). In the migration of a new page table write `grant select on public.<table> to anon, authenticated;` (a function: `grant execute`), and add it to `TABLES` / `FUNCTIONS`.
- Checked end to end on 26 Dec 2026 (every menu page through it, in-house and outside; ta-server stopped; load): keep answers packed, keep the login grace, and give a new table that carries GLOCOM a line in `MAY_CARRY_GLOCOM`.

## India industries of the owner's file: indices, Weight Watcher and LOCOM cover the same list (added 2026-12-26, Sir)

- LOCOM rates every industry of the file (API, CDMO ...) on all its stocks; its index (`C:India|A:<industry>`, `W:<sector>|I:<industry>`) and Weight Watcher used only stocks above USD 250M, so 38 of them started years later, rested on one stock or stood still. While fewer than `eligibility.wbIndustryMinStocks` (3) pass, that industry alone uses every listed stock of the file with a cap (`low` in indexEngine.js, `membership.small` for Weight Watcher). Sector, country and wider indices, and stored memberships, keep the 250M rule. Methodology 1.7.0.
- The file's sectors and industries are house index rows too (`h:CW|LCL|C:India|A:API`, rupees, read against the India index): Indices > GQ indices > India industries. The LOCOM page links each group to its index and Weight Watcher.

- **Kite's demerger gap** (26 Dec 2026): Kite adjusted some 2015-17 demergers / rights only before 1 Jan 2015. CG Power, Mastek and TCI are repaired in `tas_price_repair` (814 bars). Same pattern seen, not repaired: PTL, VSSL, ASHIMASYN, MOHITIND (small).

## AI reports with sources, macro data, past index members, US funds (added 2026-12-28, unattended night run)

- **AI reports** (`engine/aiReading.js` = prompts and checks, `server/lib/aiReadings.mjs` = worker, `companyDocs.mjs` = what is read, page `aireads`, stock tab "AI reports"): a sentence is kept only when its quoted words stand in the document (`sourceIndex`). Kinds: walk, deep, gov, risk, traits (in-house, a draft), report, ipo, note, card, ask. Queue `tas_ai_read`; spending `tas_ai_use`, stopped at `AI_DAILY_USD` (5). To test: set a row to `due`, prio 1, and read `data`. A deploy ends a running report (it is retried after 25 minutes).
- **Walk the Talk**: each call is read once for promises and figures, promises are judged only by later documents, every Met / Missed is read a second time. A promise nobody spoke of again is "Not clear", never "Missed".
- **Market notes are dated by the last bar of Nifty 50 / S&P 500** (`sessionOf`), and only stocks with a bar of that very day count. `info.asOf` is the engine's date and can be a holiday: never use it as a session date.
- **`server/lib/publicData.mjs`**: economic series of 14 countries (OECD and IMF through DBnomics, India's ministry; `tas_macro_series`, catalogue `engine/macroCatalog.js`, page `dmacro`), index changes (Wikipedia, CC BY-SA: keep the credit) and lists (`tas_index_change`, `tas_index_snapshot`; NSE month-end files back to June 2026, own lists weekly from now on), delisted companies and symbol changes (NSE files, FMP), who owns what by sector (`tas_shp_mix`, `engine/ownerFlow.js`, an ESTIMATE), large US funds (`engine/usFunds.js`: prices Yahoo, holdings SEC N-PORT). None of these tables is open to the page: they are read through the server.
- MoSPI answers at most 200 records a call; the SEC's list pages take only 10, 20, 40 ... as count. NSDL's and CDSL's sector files do not allow programs: do not work around it.
- **My metrics** (`engine/metricBuilder.js`, page `metrics`), **short courses** (`src/lib/courses*.js`, pictures as text in `LessonArt.jsx`), **company card** (`CompanyCard.jsx`, same rules as the Checks tab), **official filing site per country** (`engine/officialSource.js`), **listen on News TV** (`src/lib/tabListen.js`, the person's own browser, words go with the question and are not stored), phone bar (`.phonebar`).

## Shankar Sir's files, edit tools, page footer (added 2026-12-28)

- **RS GloLoc is reconciled.** His three weekly files (6.1, 6.2, 6.3) are the fixed past (`tas_rsgl_base`, `server/lib/rsglBase.mjs`, loaded on the page by an admin); our weeks follow after 18 Dec 2026. All 1,623 rows of his check file match, on UNCLEANED weeks (it was made before the +/-50% cleaning), and the yearly returns to 11 Dec 2026 are within 0.06 points of his targets. In the 15 weeks before any signal the back-test holds all rated groups equally: inferred from his figures, not written in his document. Never put these files in the repository (public).
- **MCP `edit` permission**: `server/lib/mcpEdits.mjs`, off unless ticked. Add no tool that deletes, trades, sends or touches a portfolio.
- The page footer (`PageFoot`) waits for `.is-loading` / `.arriving` to go: use `Loading`, or an `Empty` whose text starts with "Loading".
- **Everybody uses the FastAPI backend** since 28 Dec 2026 (`VITE_API_URL` on Vercel; remove it and redeploy to go back; `?backend=old` does nothing now).
- **NSDL's fortnightly FPI figures** (`tas_fpi_sector`, `engine/fpiSector.js`, page Market Macro Analytics > Foreign money by sector) come from a CSV a person adds on the page: the site does not allow programs. The quarterly estimate by company stays beside it.
- **Email** goes from a Gmail account: `GMAIL_USER` and `GMAIL_APP_PASSWORD` on ta-server (Railway Pro allows SMTP), else Resend. "Send me a test email" on the Alerts page.
- Fund files added by hand: a side table with the scheme's name again never replaces its portfolio, and names follow AMFI's spelling.
- **Indian universes always trade in rupees** (`engine/homeCurrency.js`): `instruments.currency` defaults to USD, and eight stocks with blank details were valued as dollars in portfolios.
- **Cash is a line of the holdings table** (`withCash`, engine/portfolio.js) when the Cash account is on: the Allocation column and the allocation charts are then shares of holdings plus cash.
- **XRDinvesting** (Alok Sir, 28 Dec 2026): a small separate app (its own Vercel project `xrdinvesting`, https://xrdinvesting.vercel.app, deployed on every push; source in `/plugins/live-app`, plain HTML / JS, no build, no keys) that shows a person's portfolios and watchlists with their prices, and a search for any other stock (a Markets page was removed the same day: owner). It only draws: every figure comes from `GET /api/mini` (`server/lib/miniApp.mjs`), sign-in from `/api/auth/app-login`. Its `vercel.json` passes `/api` to the FastAPI backend, so no CORS entry is needed. `engine/liveQuote.js` is the one rule for which price a holding is valued at.

## Review session (added 2026-12-28, evening)

- **PDFs are read only through `server/lib/pdf.mjs`** (a worker thread, `pdfWorker.mjs`): reading them in the main thread leaked memory and restarted ta-server about every two hours. Never import a PDF library anywhere else on the server.
- **One read per chart**: SQL function `tas_bars(id)` returns bars, imported older bars, repairs and corporate actions together; `bars()` in supabaseApi.js falls back to the four reads.
- **A trade made before a split** is entered in the old shares while stored closes are in today's. `splitScale` (engine/portfolio.js) puts a past close back on the trade's basis; use `valueHistory().scale` for any past date, never the stored close alone. US splits come from FMP (`POST /api/fmp/splits`) and are only suggested, never booked.
- `tas_nse_ca` is filled daily from `tas_event` (`tas_nse_ca_sync`, 13:10 UTC, before the market caps at 13:30). It had stopped at 10 Dec 2026.
- `longQuery` (cli/pgSource.mjs) gives one heavy read its own 10-minute limit: the pooler drops the pool's `statement_timeout`, and the engine's first read takes about 110 s of the 120 s allowed.

## Easier to read and to find (added 2026-12-29, owner)

- `PageHead` draws `PlainIntro` (src/components/PlainIntro.jsx): the first sentence of the page's own explanation (lib/help/pages.js) under every title, "How to read this page" beside it; a text `sub` longer than 90 characters moves inside as "In exact terms". Write a new page's explanation first sentence so that it can stand alone.
- `InWords` + `engine/plainReading.js`: figures already on the page said in sentences (Central Command, Market Breadth, Sector Rotation, stock page). Only wording: no new measure, forecast or advice; a missing figure is left out.
- `src/lib/nextSteps.js`: `NEXT` = "Where to go next" under a page (a new menu page needs a line, tests/easier.test.mjs), `MAIN_PAGES` = the short left menu ("All pages | Main pages" under Settings; `ui.features.mainMenu`, off by default; the numbers stay those of the full menu).
- `SectionJump`: the section name in the back bar opens its neighbour pages. Settings -> Features -> "Plain words on every page" switches the sentences off.

- **XRDinvesting on phones** (Sir, 29 Dec 2026): several portfolios / watchlists open as numbered tiles, two in a row; a tap opens one, "My portfolios" there is a numbered drop-down, the phone's Back returns to the tiles. No side-scrolling strips. `/install` is the page to send people: a real install button where the browser offers it (Android / Chrome), written steps otherwise (iPhone). Bump `VERSION` in its `sw.js` with every change.
- XRDinvesting shows Total Profit / Loss (sold + open + dividends - fees) and the TWR since the first trade, Open Profit / Loss last (owner, 29 Dec 2026). The TWR is `valueHistory()`, as in the Portfolio manager, but runs to the price shown now, so in market hours it moves ahead of the TWRR there, which ends at the last close.
- **Costs, tax and TDS in the Portfolio Manager** (Alok Sir's two documents, 29 Dec 2026): `engine/indiaTax.js` (tests `tests/indiaTax.test.mjs`), tab Costs & tax (`PortfolioTax.jsx`). `pf.client` holds the status (asked before a new portfolio is used), the cost structure and the tax settings. "Count these charges" writes estimated charges into the trades (`fees` + `feesEst: true`), so every page, XRDinvesting and the alerts agree without a change; a typed charge is never touched. Rates carry dates: add a line to `CHARGE_RATES`, never edit an old one; add the next year's slabs and move `LAST_FY` after each Budget. Three points of his document are corrected on purpose (see the file's head): buybacks are capital gains since 1 Apr 2026, FPIs have no TDS on gains, no interest deduction against dividends. Brokers do not give the Rs 1.25 lakh at source and take a flat 15% surcharge: both are settings. A chartered accountant has not checked it yet.
- **The complete Interactive Brokers trade file loads as it is** (Alok Sir, 29 Dec 2026): `parseTradesCsv` (engine/portfolio.js), tests `tests/ibImport.test.mjs`. Options and shares we hold no prices for have a reference of their own, `o:<ccy>|OPT|...` / `o:<ccy>|STK|...` (`engine/offRef.js`): quantity in contracts, price PER CONTRACT (quote x 100), valued at their last trade. **Anything that reads a portfolio's `ref` must go through `parseOff` / `offQuote` / `offSeries` before `secById`.** Dates are recognised as month first from the file itself; a closed short is booked on the day it closed; an open short and currency conversions are left out and said so. Splits are not in the file: the page suggests them after the import. Never commit a person's trade file (public repository).
- **Order in XRDinvesting**: Rearrange on the tiles, saved in the doc `mini.order` by `PUT /api/mini/order`; it does not change the order in XRayDar.
- **Names since 30 Dec 2026**: the separate app is **GQ Chat** (first called SS Chat; files, `SS_CHAT` and the Railway / Vercel projects keep that name), the chat inside XRayDar is **XRD Chat**. Older notes say "GQ Chat" for the inside one.
- **GQ Chat looks and works like a phone messenger** (Sir): own parts in `src/chat/wx.jsx`, look in `src/chat/wx.css` (only under `html.wx-app`), sounds in `wxSound.js`; `PhoneApp` in Community.jsx is its frame. Light is the default. Its name, icon, wallpaper drawings, colours and sounds are our own: never add another messenger's logo, artwork or sound files.
- In GQ Chat everybody is in the directory (`openDirectory`, owner 30 Dec 2026): nothing typed = all, a letter = names that start with it; the answer never holds an email or a number. XRD Chat still needs 2 letters.
- **"Push service error"** (Sir's phone, 30 Dec 2026) comes from the phone's push service, not from us: `subscribe` in `ssApp.jsx` tries three times with a clean start, then `useLocalNotify` shows notifications itself every 20 s in the background and the toast says what to change (Brave needs "Use Google services for push messaging"). The refusal, with the browser's name, is one `[push] refused` line in the server log.
- Its sign-up is kept as simple as possible (Sir and owner): a name (spaces fine), a password of any 4 characters (`MIN_PASSWORD`), the email may be left empty. The limit on wrong tries is what protects accounts: keep it. XRD Chat keeps 8 characters.
- **SS Chat** (Shankar Sir, 29 Dec 2026): GQ Chat as a product of its own, https://sschat-app.vercel.app (`/install`). The screens are the SAME files as GQ Chat (`src/chat`, `Community.jsx`), switched by `SS_CHAT` in `src/lib/chatOnly.js`: a change to the chat reaches both, so look at both. Page `plugins/ss-chat` (Vercel project `ss-chat`), server `server/ssChat.mjs` on its own Railway project `ss-chat` with its own Postgres; schema `server/data/ssChat.sql` runs at every start, so keep it repeatable and add there any column that `community.mjs` starts to use. Own accounts (`ownAuth.mjs`): username, email (real or made up, owner 29 Dec 2026) and password; sign in with either name. No reset emails on purpose: a made-up address may belong to a stranger. No XRayDar key or data. Bots have ordinary accounts and sign in on the page like a person (owner, 29 Dec 2026: no connector, token or plug button in SS Chat, it confuses Sir; do not bring it back). Test: `SS_TEST_DATABASE_URL` = an empty local Postgres. New server files it imports go in the service's watch patterns. A number in the profile may be made up (`madeUp` in profile.mjs, +999 too); GQ Chat still keeps +999 for bots.
- **GQ Chat sounds and selecting** (30 Dec 2026): `TONES` in `src/chat/wxSound.js` (key `chat.tone`, per device). A web app cannot choose the sound of a notification while it is closed: the phone's own sound plays (Settings explains how to change it). The service worker asks the open page to `ring()`; only when it answers is the notification silent, so there is never no sound and never two. `PopMenu` ignores a close in its first 0.7 s: Android sends its own long-press just after ours and closed the menu at once.
- **Excel, PDF and page pictures load through `src/lib/bigLibs.js`** (whole files named by their own content): never `import("exceljs")`, its file was renamed by every deploy and tabs left open failed.
- **GQ Chat review** (30 Dec 2026, afternoon): the old addresses (`sschat-app`, `ss-chat-neon`) move on to `gqchat-app.vercel.app` in a browser; an app installed from them keeps the name "SS Chat" on every notification (the phone fixes it at install), so it shows "Get the new GQ Chat app". The old push endpoint travels in `#old=` and is dropped when notifications are switched on at the new address. Photos open in `PhotoViewer` (an installed app cannot open a blob in a new tab); `useBack` makes the phone's Back close what is on top; drafts wait per chat; every file type is taken (unknown ones as octet-stream, save only); a person added to a group starts with 0 unread and gets a push.
- **The feature list group lives in GQ Chat** (Shankar Sir, moved 30 Dec 2026 with its old messages). Nothing changed in how it is kept: `tas_feature` stays the list and `tas_feature_report(E'• ...')` posts, both in XRayDar's database. Posts wait in `tas_feature_out`; pg_cron `tas-feature-sync` calls `tas_feature_sync()` each minute, which hands them and the changed rows of the list to `POST /api/feed/features` (`server/lib/featureFeed.mjs`) and takes back what was added or changed in GQ Chat. State and last error: `tas_feature_feed`; confirmed rows: `tas_feature_sent`. **pg_net cannot send more than about 60 KB in one message** (it hangs until the timeout): everything goes in pieces of under 50 KB, a picture as `part`s first. The key is the vault secret `feature_feed_key`; GQ Chat holds only its SHA-256. The old group in XRD Chat keeps its history and gets no new posts. A new server file that `ssChat.mjs` imports must be added to the Railway watch patterns, or a push does not deploy it (the status still says success).
- **Delayed prices outside India** (owner, 30 Dec 2026): `server/lib/yahooQuotes.mjs` asks Yahoo Finance (`v7/finance/spark`, 20 symbols a request, no key) once a minute for what somebody holds, watches or has on screen, while that exchange trades. Quotes carry `delayed`, `open`, `tz`, `source`: use `quoteMoment` (engine/liveQuote.js) before `pickQuote`, never the market's `live` flag. A price is refused unless it, or Yahoo's previous close, is within 10% of our stored close in the same currency. Alerts do not use them (`feedOnly`), no intraday bars are made of them, and a live feed always wins. Unofficial source: it may stop, then the stored close shows.
- **Forwarding in GQ Chat** (Sir, 30 Dec 2026): the server copies the file into the other chat (`post` in community.mjs, only when the person may read the first chat). Never `fetch()` a `blob:` address in GQ Chat: its Content-Security-Policy refuses it, which is why no picture could be forwarded. The list also shows people one has no chat with yet.
- **Notification timing in GQ Chat** (Sir, 30 Dec 2026: "it beeps only when I open the app"): a page that was asleep got the service worker's old `ring` requests on waking, and the chat list looked only every 10 s. Now a `ring` older than 2 s is ignored, sleeping phone pages are not asked, what came while the app was away makes no sound on opening, and a push tells the open app to read at once (`onNews`). The phone answers each push (`/api/push/got`, no sign-in, id only), so the server log has `[push] arrived after X s, Android | iPhone | computer`: read that first when somebody says notifications come late; a large number is the phone's battery saver, not us.
- **Calls in GQ Chat** (owner and Sir, 30 Dec 2026): voice and video between two people (no group calls). `server/lib/calls.mjs` = who calls whom, in memory (ONE replica), long poll `/api/calls/events`; `src/chat/calls.jsx` = the connection (WebRTC, phone to phone) and its screens; `ringtone.js` = ringtones, own sound file kept in that browser only. Where a mobile network allows no direct way the call goes through our relay (Railway service `call-relay`, coturn, TCP only, `TURN_URL` / `TURN_SECRET` on both services): it relays only between its own callers (`--allowed-peer-ip` = itself), keep that. A web app that is closed cannot play a ringtone: the push is repeated every 6 s and the phone's own sound plays. The line in the chat is written by the server only (`callLine`); a missed call is unread and announced, others are not.
- **Export in XRDinvesting** (Shankar Sir, 31 Dec 2026, to check that trades are entered correctly): one button per portfolio, `GET /api/mini/export?id=`, `server/lib/portfolioExcel.mjs`. Sheet Trades = every entry as stored, oldest first, with ISIN; an entry the ledger refuses is coloured and says NOT COUNTED and why. Sheet Holdings = the rows the app shows. An installed iPhone app cannot download, so the file goes to the Share sheet there (a second tap: Safari wants a fresh one).
- **Ventura back-office trade file** (Shankar Sir's broker, 31 Dec 2026): `VENTURA` in engine/portfolio.js, tests `tests/venturaImport.test.mjs`. It was refused because its headings run over two lines inside one cell ("Scrip⏎Name"); `csvLines` now puts such a cell back on one line for every file. Price = Gross Rate; charges = Value less Gross Value (brokerage, GST, stamp duty, STT and the rest), so cost equals what the broker took. The totals row is left out, F&O / currency / commodity rows are counted and left out, and a file with more than one client says so.
- **Camera button in XRD Chat** (owner, 31 Dec 2026): `src/components/TakePhoto.jsx`. A phone opens its own camera (`capture`), a computer opens the webcam in a window (`getUserMedia`; the light goes off on every way out). The photo is attached, never sent by itself. GQ Chat keeps its own button in `wx.jsx`.
- **Tagging people with @** (owner, 31 Dec 2026, GQ Chat and XRD Chat): `server/lib/mentions.mjs` (tests `tests/mentions.test.mjs`), column `tas_message.mentions` = [{id, name}], id "all" = @everyone. The server decides who is tagged from the text and the chat's members; the page only sends who was picked, for two people with one name. A person tagged by name gets the notification ("X tagged you") even in a muted chat; @everyone does not break a mute. `tagged` in `/api/rooms` = the "@" in the chat list, in `/messages` = the "@" button. Not in a chat of two.
- **India history back to 1985** (owner's Analyst files, 31 Dec 2026): 877 Indian instruments got 1,857,060 older daily bars in `price_history`, only BEFORE their first stored bar. Log and undo list: `price_history_backfill_log`, source `analyst_stocks_2026`. Files were tied to stocks by PRICE on shared days, never by name. Kite takes special dividends off old prices as an amount, so ours = a x raw - b there. Loader, data and rules are on branch `analyst-stock-history` of the PRIVATE heatmap repo: never put the bars in this public one. Weekly quotes before 1990; rights issues and most 1:2 bonuses of cheap stocks before the join are not adjusted; volume is empty where the file's column could not be proven.
- **Second pass, and a fault found** (31 Dec 2026): 7 more names loaded (`--file stock_bars2.txt.gz`); 2,853 instruments then held more than 5,000 daily bars. Daily-move matching alone is NOT identity: indices and gold ETFs move alike. Some Indian rows in `price_history` start with ANOTHER company's prices before a multi-year hole (ELIN, EMIL, GMRP&UI, MAHICKRA-SM, GOYALALUM, 360ONE, AVALON, SYSTANGO; AVALON and SYSTANGO were also extended further back by the first load). Not yet removed: waits for the owner's yes.
- **Sharing, sorting and text size** (Shankar Sir / owner, 1 Jan 2027): `server/lib/shareOut.mjs` (tests `tests/shareOut.test.mjs`). Email: one message per address, at most 5 at a time, 20 an hour and 60 a day a person, 300 a day in all (Gmail's own limit is near), only a picture or an Excel file, replies go to the sender. GQ Chat: no key passes between the products; the file waits 30 minutes in ta-server's memory under a random name (`#take=` in the address of GQ Chat), and GQ Chat's server fetches it from that one address (`SHARE_FROM`). A deploy of ta-server drops what is waiting. XRD: `PageTools` (App.jsx) puts text size and Share on top of every page. XRDinvesting: A− / A+ in the header (`xl.fs`), sorting `xl.pfSort` / `xl.wlSort` (kept on the phone), the share sheet is drawn apart from the page so new prices do not disturb typing. The look is to be refined after the report on investing.com and tradingview.com: ideas only, never their artwork or text.
- **XRDinvesting redesign** (owner, 1 Jan 2027, from GrokBot's study of Investing.com and TradingView: ideas only, nothing of theirs copied): `style.css` and `app.js` are new, `charts.js` draws (sparkline, big line, 52-week bar), typeface Archivo in `fonts/`. Phone = two-line rows; 900 px and wider = one-line table with clickable headers; a tap opens the stock over the page, beside the list from 1100 px. Views, sort, grouping and row height are kept on the phone (`xl.*`). Figures: `GET /api/mini/extra` (returns, 52 weeks, size, P/E; `engine/miniStats.js`, tested), `/growth` (time-weighted, so a deposit does not bend it), `/stock`, `PUT /note` (doc `mini.notes`, this app only). The page's CSP refuses style attributes: set styles through the `style` object of `h()`. Every letter follows `--fs`; look at 360 px with the largest text after any change, and bump `VERSION` in `sw.js`.
- **Late notifications and a count that stayed in GQ Chat** (Shankar Sir, 2 Jan 2027: "two messages are shown, all are read", "the beep comes when I go inside the app"): some Android phones hold a push back for minutes (the log: 300 to 600 s) and hand all of them over when the app is opened. The service worker now asks `/api/push/got` about a push older than 8 s (`read`, `newer`, `unread`): read = no sound and it goes away, several together = one sound, and the number on the icon is today's, not the push's. The browser wants something shown for every push, so a read one is shown silently and closed. `ss_push.late` counts the delays; after three the chat list says once which phone setting to change (nothing on our side can shorten the delay). Reading a chat closes its notification (`clearNotes`); Rooms and Boards have a count of their own (they were added to the Chats tab, where nothing unread could be found); archived chats do not count. The "Get the new GQ Chat app" card is gone: do not bring it back.
- The small white sign in the phone's status bar is `gq-badge-96.png` (2 Jan 2027: it still said "SS"); `badge-96.png` is the same picture for phones with an earlier version.
- **TWR, XIRR and the index** (Shankar Sir, 2 Jan 2027): `xirrSinceInception` (engine/portfolio.js) is the one rule: XIRR for the whole time since the first trade, and a yearly rate only after a year. PMS > Compare Portfolios has "Since Inception (TWR)" and "XIRR Since Inception"; the Portfolio Manager page stays as it was (he dropped that point). XRDinvesting shows TWR, XIRR, "vs Nifty 500" (TWR less the index) and the index as a second line on the chart: the portfolio's own benchmark first, then Nifty 500 and Nifty 50 (rupees) or S&P 500 and Nasdaq 100. The index counts from its close on the first day, as on the PMS page, and is a price index. The chart's "All" counts from the price paid, so its figure is the TWR.
- **India closes** (Shankar Sir's check of 59 stocks, 2 Jan 2027): the newest close is the last trade from 16:10 until about 18:35 IST, when the heatmap pipeline writes the official one from the exchange file (see "The newest Indian close" in its CLAUDE.md). A day with open = high = low = close is real for a share locked at its limit: `levelSeries` (src/lib/dataWindow.js) hides open / high / low only for a series of levels.
- **GQ FinXray alerts are kept in each person's account** (owner, 2 Jan 2027): `syncAll` (server/lib/finxray.mjs, every 5 minutes) copies them into `tas_finxray_alert`, keyed by the FinXray account and read only through that person's own link (`GET /api/finxray/feed`). FinXray answers a time range only for the last 7 days (`has_next` for more pages), so what is not copied in time is lost. Page `finxray` and a Home widget show them. A person is linked by the phone number their alerts go to. In-house people are linked by themselves from their profile's number (`linkNext`); outside members press Connect, and an admin confirms a number that already has a FinXray account. "No users found" = FinXray has not opened that older account to our partner name: only FinXray can change it (2 Jan 2027: accounts 73, 46, 30).

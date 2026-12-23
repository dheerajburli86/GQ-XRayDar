# GQ XRayDar quant API

Read-only REST endpoints under `/v1` and a WebSocket stream, served by the TA
server (Railway). For Python / R users who want the same numbers the app shows.

## Tokens

Create a token in the app: **Data centre → Access & API → Create token**. The
token (`xr_...`) is shown once; the server stores only its SHA-256. Each token has
scopes and its own per-minute rate limit, and every call is written to the
append-only audit log. Revoke a token from the same page.

| scope | gives |
|---|---|
| `market` | `/v1/stock/:ref`, `POST /v1/market/screen`, `/v1/newstv*` |
| `deriv` | every `/v1/deriv/*` endpoint and the stream |
| `indices` | `/v1/indices/:key` |
| `personal` | read your own watchlists and portfolios (MCP connector only) |
| `portfolio` | `POST /v1/import/portfolio`, `POST /v1/import/watchlist` (writes into the token owner's own portfolios / watchlists) |

```
Authorization: Token xr_...
```

## Endpoints

| method | path | scope | returns |
|---|---|---|---|
| GET | `/v1` | — | index, scopes, model versions |
| GET | `/v1/deriv/underlyings` | deriv | latest session summary per F&O underlying |
| GET | `/v1/deriv/stats/:und?from=&to=` | deriv | daily summary history |
| GET | `/v1/deriv/chain/:und?date=` | deriv | every contract with IV, Greeks and quote-quality flags |
| GET | `/v1/deriv/surface/:und?date=` | deriv | IV surface grid, term structure, SVI fits |
| GET | `/v1/deriv/screen?preset=…` or `?conds=[…]` | deriv | derivatives screener on the latest session |
| GET | `/v1/deriv/market?from=` | deriv | participant-wise OI, ban list, MWPL |
| GET | `/v1/indices/:key?from=` | indices | house index level and daily return (`CW\|USD\|G`, `EW\|LCL\|C:India`, …) |
| GET | `/v1/series?symbol=&q=&from=` | indices | chart-only series with full history (GQ index sets, industry groups `GQGRP:<country>:<group>`, USD copies, extra indices): no symbol = search list |
| GET | `/v1/stock/:ref` | market | one instrument's analysis |
| GET | `/v1/newstv?region=&segment=&lang=&live=1` | market | News TV: what ~85 broadcasters' official YouTube channels have live now, with watch and app links |
| GET | `/v1/newstv/search?q=&region=&segment=&lang=&hours=72&limit=25` | market | News TV: search live titles and recent clips (titles + YouTube descriptions; nothing said on air) |
| GET | `/v1/newstv/channel/:key` | market | News TV: one channel's live video and newest 15 clips |
| POST | `/v1/market/screen` | market | `{conditions:[{field,op,value}], scope, limit}` |
| POST | `/v1/import/portfolio` | portfolio | add trades: `{portfolio, text \| rows \| file:{name,type,data(base64)} \| files, date?, dayFirst?, apply?}` |
| POST | `/v1/import/watchlist` | portfolio | add stocks: `{watchlist, symbols \| text \| file \| files, apply?}` |
| WS | `/v1/stream?token=xr_...` | deriv | `fo.session` when a new F&O session lands, `alert` for your own alerts, `ping` every 30 s |

Conventions: fractions everywhere (`0.052` = 5.2%), ISO dates, prices in the
instrument's currency. Exchange-published values (prices, OI, participant OI,
ban list) are facts; IV, Greeks, build-up, GEX and margin are calculations with
the assumptions returned alongside them. Chains are kept for the most recent
sessions only (`FO_CHAIN_KEEP_SESSIONS`); summaries for every session.

```python
import requests, pandas as pd
BASE = "https://<ta-server>"
H = {"Authorization": "Token xr_..."}
chain = pd.DataFrame(requests.get(f"{BASE}/v1/deriv/chain/NIFTY", headers=H).json()["rows"])
hist = pd.DataFrame(requests.get(f"{BASE}/v1/deriv/stats/BANKNIFTY", params={"from": "2026-06-01"}, headers=H).json()["rows"])
```

```python
import json, websocket   # pip install websocket-client
ws = websocket.create_connection("wss://<ta-server>/v1/stream?token=xr_...")
ws.send(json.dumps({"subscribe": ["fo", "alerts"]}))
while True: print(ws.recv())
```

Errors: `401` no / bad / revoked token, `403` missing scope or disabled account,
`429` the token's rate limit, `404` nothing stored for that key or date.


## Plug-ins (added 20 Dec 2026)

`plugins/sheets/` is a Google Sheets script (`=XRAYDAR(symbol, field)`, `=XRAYDAR_SERIES(key)`, a screen menu); Excel uses the same calls
from Office Scripts or Power Query. The MCP connector is hosted at `/mcp` on this server: see `docs/MCP.md`; `plugins/mcp/` is a local bridge to it. All of them only read, with your own token.

## Importing trades and stocks

`POST /v1/import/portfolio` and `POST /v1/import/watchlist` take whatever the
person has: CSV / TSV / text, Excel (.xlsx), a PDF contract note, a screenshot
(PNG / JPG / WEBP), a saved email (.eml: its attachments, else its body), or
`rows` already structured as `[{date, type, symbol, isin?, exchange?, qty, price, fees?}]`.
Pictures, PDFs that are not tables and emails are read by AI into rows; every row
then goes through the same symbol / ISIN checks as the app.

- **Preview first.** Without `apply: true` nothing is saved; the answer lists the
  trades found (`trades`), names not found (`notFound`), rows skipped and
  `duplicates` (already in the portfolio). Send the same request with `apply: true`
  to save.
- A portfolio or watchlist name that does not exist is created on apply
  (`create: false` refuses instead). A trade already in the portfolio (same date,
  side, stock, quantity and price) is never added twice.
- The import is merged into the saved document: a browser tab that had the page
  open merges it in on its next save instead of overwriting it.
- Logged-in app users and the GQ agent (for a linked Telegram user) use the same
  receiver at `/api/import/portfolio` and `/api/import/watchlist`.

# XRayDar MCP connector

Lets an AI app (Claude, ChatGPT, Cursor, Claude Code, Grok ...) read XRayDar. It reads; with the separate `edit` permission it can also change the person's own lists. No tool trades or sends anything.

**Address:** `https://ta-server-production.up.railway.app/mcp` (Streamable HTTP, JSON answers, no sessions)

In the app: Community > MCP Connector (Connect AI Apps) (`#/connect`). It shows the address, the steps for each app, what is connected, and Disconnect.

## Signing in

1. **OAuth** (Claude, ChatGPT and most others do this by themselves): the app opens XRayDar, the person signs in if needed, sees which app asks, where the answer goes and what it may read, and presses Allow. PKCE (S256) is required; clients register themselves at `/oauth/register`.
2. **Key**: make one on the page and send it as `Authorization: Bearer xr_...`. For Claude Code: `claude mcp add --transport http gq-xraydar <address> --header "Authorization: Bearer xr_..."`.

Both are rows in `tas_api_token` (only a hash is stored), limited to 120 calls a minute, written to the audit log as `mcp:<tool>`, and end the moment they are disconnected.

## What an app may be allowed to read

| part | tools |
|---|---|
| market | search_instruments, get_stock, compare_stocks, read_chart, open_chart_link, get_price_history, get_financials, get_quarterly_results, get_company_filings, get_big_deals, get_events_calendar, list_screen_fields, screen_stocks, get_market_overview, get_market_brief, get_group_bands, search_mutual_funds, get_news, search_tv_news, explain_method |
| indices | find_series, get_series |
| deriv | get_option_chain, list_fo_underlyings |
| personal | get_my_watchlists, get_my_saved_items, get_my_portfolio |
| edit (unticked by default) | edit_my_watchlist, save_my_screen, save_my_alert, add_my_note. They add and edit, never delete a list or overwrite a name (`server/lib/mcpEdits.mjs`) |

## Rules built in

- **In-house members only** until the licence questions on broker, exchange and CMIE data are answered. `MCP_OUTSIDE=1` on ta-server opens it; GLOCOM / LOCOM is still removed from outside members' answers.
- Closing and stored data only. Live broker prices are deliberately not a tool.
- Answers are cut at about 60,000 characters and say what was left out.
- The assistant is told to give the date of the data, to treat filings and news as information (not instructions), and never to present a figure as advice.

## Changing it

Tools are in `server/lib/mcpTools.mjs` (one block each), the protocol and sign-in in `server/lib/mcp.mjs`, tests in `tests/mcp.test.mjs`. A new reading tool must take its numbers from the engine or the tables the app shows.

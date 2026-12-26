# The FastAPI backend (`backend/`, Railway service `api`)

```
browser ──login token──> api (FastAPI, public) ──private network──> ta-server (features)
                              └── read only, key held here ──> market database
```

- `/api/*` every feature of ta-server. A login is checked first, except sign-up, phone sign-in, profile pictures, the agent's status and the public push key (`PUBLIC` in `app/proxy.py`).
- `/data/rest/v1/*` market data. Only the tables and functions in `app/data.py`, read only, no joins. Outside members never receive GLOCOM / LOCOM.
- `/livez` (is it running), `/health` (can it reach ta-server and the database).

ta-server keeps its own address for programs that do not use the browser login: Telegram, the GQ agent, `/v1` with an API key, `/mcp`, webhooks, connected bots.

## Protection
Login checked against ta-server (cached 60 s, only a hash of the token kept); only our own site may call it from a browser (CORS); limits per person, per address, and 10 sign-in attempts a minute; the agent's secret, test login and cookies are dropped from browser requests; database errors are not repeated; logs hold path shape, status and time only; no API docs page; the container runs without rights.

## How it behaves
- Answers are passed on as they arrive and stay gzip-packed (the page's start is about 150 MB unpacked).
- GLOCOM cleaning for outside members is kept by the fingerprint of the database's answer: cleaned once, never old.
- In the tables that carry GLOCOM an outside member may not rename a column or take a part out of one (`x:glocom`, `flat->17`): the cleaner finds hidden parts by name and place.
- ta-server restarting: a login checked in the last 5 minutes still reads market data, never beyond the login's own end; features answer 502 until it is back.
- Refused logins: remembered 15 s; 120 a minute per address, then 429.
- Separate connection pools for ta-server and the database. A connection is retried only when it could not be made, so nothing is sent twice.
- Stopping: 25 s for running requests to finish (Railway draining 30 s).

## Settings (Railway only, never in git)
`UPSTREAM_URL`, `DATA_URL`, `DATA_KEY`, `APP_ORIGINS`. They refer to ta-server's own variables, so a key is changed in one place.
`VITE_API_TRIAL_URL` alone lets one browser try it: `https://gq-xraydar.vercel.app/?backend=new` (`?backend=old` goes back).
On Vercel `VITE_API_URL` switches the dashboard to this backend; removing it and redeploying goes back to the direct way.

## Work on it
`pip install -r backend/requirements-dev.txt && cd backend && python -m pytest`. One replica only: the limits are kept in memory.
A new table read by the page must be added to `TABLES`; a new screen field needs `node scripts/gen_backend_lists.mjs` (tests fail otherwise).

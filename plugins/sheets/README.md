# XRayDar for Sheets and Excel

`XRayDar.gs` adds `=XRAYDAR(symbol, field)`, `=XRAYDAR_SERIES(index key)` and an **XRayDar > Run a screen** menu to Google Sheets.
It only calls the read-only `/v1` API with your own token (scopes `market`, `indices`); nothing is calculated in the sheet.

1. Create a token in the app (Data centre, Access & API) with scopes market and indices.
2. Sheets: Extensions > Apps Script, paste `XRayDar.gs`, then Project Settings > Script properties: `XRAYDAR_URL`, `XRAYDAR_TOKEN`.
3. Excel: the same two calls work from an Office Script (`fetch` with header `Authorization: Token xr_...`) or Power Query
   (Web.Contents with that header). A ready add-in is not built; this is the thin route.

Fields are the screener's field names (see `/v1/stock/:ref` for what comes back). A cell shows blank when the value is not held.

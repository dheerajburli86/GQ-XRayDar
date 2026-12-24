/**
 * GQ XRayDar for Google Sheets (and Excel via Office Scripts: same calls, see README).
 * A thin layer over the read-only /v1 API: it holds no maths of its own, so a number in a cell is the number in the app.
 * Setup: Extensions > Apps Script > paste this file > Project Settings > Script properties:
 *   XRAYDAR_URL   = https://<your ta-server address>      XRAYDAR_TOKEN = xr_...  (scope: market, indices)
 * Never put the token in a cell. It is read from Script properties only.
 */
function _get(path) {
  var p = PropertiesService.getScriptProperties();
  var res = UrlFetchApp.fetch(p.getProperty("XRAYDAR_URL").replace(/\/$/, "") + path, { headers: { Authorization: "Token " + p.getProperty("XRAYDAR_TOKEN") }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error("XRayDar " + res.getResponseCode() + ": " + res.getContentText().slice(0, 120));
  return JSON.parse(res.getContentText());
}
function _dig(o, field) { return field.split(".").reduce(function (a, k) { return a == null ? a : a[k]; }, o); }

/**
 * One number about one stock.  =XRAYDAR("RELIANCE", "ret3M")  or  =XRAYDAR("AAPL", "pe")
 * @param {string} ref  symbol or XRayDar id
 * @param {string} field  a field name from the screener (ret1M, pe, roe, rsiD, score ...) or a dotted path
 * @customfunction
 */
function XRAYDAR(ref, field) {
  var p = PropertiesService.getScriptProperties();
  var res = UrlFetchApp.fetch(p.getProperty("XRAYDAR_URL").replace(/\/$/, "") + "/v1/values", { method: "post", contentType: "application/json", headers: { Authorization: "Token " + p.getProperty("XRAYDAR_TOKEN") }, payload: JSON.stringify({ items: [[ref, field]] }), muteHttpExceptions: true });
  var j = JSON.parse(res.getContentText());
  if (res.getResponseCode() !== 200) throw new Error("XRayDar " + res.getResponseCode() + ": " + (j.error || ""));
  var v = j.values[0];
  if (v && v.error) throw new Error(v.error);
  return v == null ? "" : v;
}

/**
 * Index or chart-only series as a two-column table (date, level).  =XRAYDAR_SERIES("GQ-CW-USD-C-IND")
 * @customfunction
 */
function XRAYDAR_SERIES(key, from) {
  var s = _get("/v1/indices/" + encodeURIComponent(key) + (from ? "?from=" + from : ""));
  var d = s.dates || [], l = s.level || [];
  return d.map(function (x, i) { return [x, l[i]]; });
}

/** Menu: run a screen written as JSON conditions into the active sheet. */
function runScreen() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt("Conditions as JSON, e.g. [{\"field\":\"rsiD\",\"op\":\"<\",\"value\":30}]");
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var p = PropertiesService.getScriptProperties();
  var res = UrlFetchApp.fetch(p.getProperty("XRAYDAR_URL").replace(/\/$/, "") + "/v1/market/screen", { method: "post", contentType: "application/json", headers: { Authorization: "Token " + p.getProperty("XRAYDAR_TOKEN") }, payload: JSON.stringify({ conditions: JSON.parse(r.getResponseText()), limit: 200 }), muteHttpExceptions: true });
  var out = JSON.parse(res.getContentText()), rows = out.rows || out.results || [];
  if (!rows.length) { ui.alert("No stocks matched."); return; }
  var cols = Object.keys(rows[0]);
  var sh = SpreadsheetApp.getActiveSheet();
  sh.getRange(1, 1, 1, cols.length).setValues([cols]);
  sh.getRange(2, 1, rows.length, cols.length).setValues(rows.map(function (x) { return cols.map(function (c) { return x[c] == null ? "" : x[c]; }); }));
}
function onOpen() { SpreadsheetApp.getUi().createMenu("XRayDar").addItem("Run a screen", "runScreen").addToUi(); }

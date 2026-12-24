// GQ XRayDar for Excel. Holds no figures of its own: every number is asked from the XRayDar API with your own token.
(function () {
  var KEY = "xraydar.settings", wait = null, queue = [];
  function settings() { return OfficeRuntime.storage.getItem(KEY).then(function (s) { var x = s ? JSON.parse(s) : {}; if (!x.url || !x.token) throw new CustomFunctions.Error(CustomFunctions.ErrorCode.notAvailable, "Open the XRayDar pane and save your token first."); return x; }); }
  function ask(method, path, body) {
    return settings().then(function (s) { return fetch(s.url.replace(/\/+$/, "") + path, { method: method, headers: { Authorization: "Token " + s.token, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new CustomFunctions.Error(CustomFunctions.ErrorCode.notAvailable, j.error || "XRayDar answered " + r.status); return j; }); });
  }
  // cells recalculated together go out as one request
  function flush() {
    var q = queue; queue = []; wait = null;
    for (var i = 0; i < q.length; i += 500) (function (part) {
      ask("POST", "/v1/values", { items: part.map(function (x) { return [x.ref, x.field]; }) }).then(function (r) { part.forEach(function (x, k) { var v = r.values[k]; v && v.error ? x.no(new CustomFunctions.Error(CustomFunctions.ErrorCode.notAvailable, v.error)) : x.ok(v == null ? "" : v); }); }, function (e) { part.forEach(function (x) { x.no(e); }); });
    })(q.slice(i, i + 500));
  }
  function VALUE(ref, field) { return new Promise(function (ok, no) { queue.push({ ref: String(ref), field: String(field), ok: ok, no: no }); if (!wait) wait = setTimeout(flush, 60); }); }
  function SERIES(key, from) { return ask("GET", "/v1/series?symbol=" + encodeURIComponent(key) + (from ? "&from=" + encodeURIComponent(from) : "")).then(function (s) { var d = s.dates || [], c = s.close || s.level || []; return d.length ? d.map(function (x, i) { return [x, c[i]]; }) : [["No such series", ""]]; }); }
  function SCREEN(field, test, value, country, limit) { return ask("POST", "/v1/market/screen", { conditions: [{ field: field, op: test, value: value }], scope: country ? { country: country } : {}, limit: Math.min(100, limit || 50), columns: [field] }).then(function (r) { var rows = r.rows || r.results || []; return [["Symbol", "Name", field]].concat(rows.map(function (x) { var v = x[field] != null ? x[field] : (x.columns || {})[field]; return [x.symbol, x.name, v == null ? "" : v]; })); }); }
  CustomFunctions.associate("VALUE", VALUE); CustomFunctions.associate("SERIES", SERIES); CustomFunctions.associate("SCREEN", SCREEN);
})();

// XRDinvesting: your portfolios and watchlists, with their prices, from XRayDar. Every figure is worked out by the XRayDar server; this file only draws it.
const XRAYDAR = "https://gq-xraydar.vercel.app";
const root = document.getElementById("app");
const saved = { get: (k, d = null) => { try { return JSON.parse(localStorage.getItem(`xl.${k}`)) ?? d; } catch { return d; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(`xl.${k}`) : localStorage.setItem(`xl.${k}`, JSON.stringify(v)); } catch { /* private window */ } } };
const S = { tab: saved.get("tab") === "wl" ? "wl" : "pf", pf: saved.get("pf"), wl: saved.get("wl"), mode: saved.get("mode", "day"), sort: saved.get("sort", "list"), theme: saved.get("theme"), session: saved.get("session"), data: null, error: null, q: "", found: null, last: new Map(), menu: false, pick: false, move: null, one: { pf: false, wl: false } };

// ---- drawing: text is always set as text, never as HTML
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) { if (v == null || v === false) continue; if (k.startsWith("on")) el.addEventListener(k.slice(2), v); else if (k === "class") el.className = v; else if (k === "value") el.value = v; else el.setAttribute(k, v === true ? "" : v); }
  el.append(...kids.flat(3).filter((x) => x != null && x !== false)); return el;
}
const SIGN = { INR: "₹", USD: "$", EUR: "€", GBP: "£", JPY: "¥" }, sym = (c) => SIGN[c] ?? (c ? `${c} ` : ""), loc = (c) => (c === "INR" ? "en-IN" : "en-US");
const num = (v, c, d = 2) => (v == null ? "—" : Math.abs(v).toLocaleString(loc(c), { minimumFractionDigits: d, maximumFractionDigits: d }));
const money = (v, c) => (v == null ? "—" : `${v < 0 ? "−" : ""}${sym(c)}${num(v, c, 0)}`), gain = (v, c) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${sym(c)}${num(v, c, 0)}`);
const pct = (v) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(2)}%`), side = (v) => (v > 0 ? "up" : v < 0 ? "down" : "");
const day = (d) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "");

// ---- the server
let refreshing = null;
async function call(path, { method = "GET", body, again = true, open = false, file = false } = {}) {
  if (!open && S.session && S.session.until < Date.now() + 60_000) await renew();
  let r; try { r = await fetch(path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(open ? {} : { authorization: `Bearer ${S.session?.access}` }) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30_000) }); } catch { throw new Error("No connection. Trying again by itself."); }
  if (r.status === 401 && !open && again) { await renew(); return call(path, { method, body, again: false, file }); }
  if (file && r.ok) return { blob: await r.blob(), name: /filename="([^"]+)"/.exec(r.headers.get("content-disposition") || "")?.[1] || "Portfolio.xlsx" };
  const j = await r.json().catch(() => null);
  if (!r.ok) { if (r.status === 401 && !open) signOut(); throw new Error(j?.error || j?.detail || "The server did not answer. Trying again by itself."); }
  return j;
}
const keep = (t) => { S.session = { access: t.access_token, refresh: t.refresh_token, until: Date.now() + (t.expires_in || 3600) * 1000 }; saved.set("session", S.session); };
function renew() {
  refreshing ||= (async () => { try { keep(await call("/api/auth/app-refresh", { method: "POST", body: { refresh_token: S.session?.refresh }, open: true })); } catch (e) { if (/sign in/i.test(e.message)) signOut(); throw e; } finally { refreshing = null; } })();
  return refreshing;
}
function signOut() { S.session = null; S.exp = null; S.move = null; S.data = null; S.error = null; S.found = null; saved.set("session", null); clearTimeout(timer); draw(); }

// ---- reading again: every 5 seconds while a market is open, every minute otherwise, never while the app is hidden
let timer = null, busy = false;
async function load() {
  if (!S.session || busy || document.hidden) return; busy = true; clearTimeout(timer);
  try { const d = await call("/api/mini"); if (!S.move) S.data = d; S.error = null; } catch (e) { S.error = e.message; } finally { busy = false; }
  if (!S.session) return; draw();
  timer = setTimeout(load, S.error || Object.values(S.data?.markets || {}).some((m) => m?.open || m?.live) ? 5000 : 60_000);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
window.addEventListener("online", load);

// ---- pieces
const set = (k, v) => { S[k] = v; saved.set(k, v); draw(); };
const ICON = { pf: '<path d="M3 8h18v12H3zM8 8V5h8v3M3 13h18"/>', wl: '<path d="M4 6h16M4 12h16M4 18h10"/>', more: '<circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/>', down: '<path d="M6 9l6 6 6-6"/>', back: '<path d="M15 5l-7 7 7 7"/>', move: '<path d="M8 4v16M4 8l4-4 4 4M16 20V4M12 16l4 4 4-4"/>', up: '<path d="M6 15l6-6 6 6"/>', grip: '<path d="M5 9h14M5 15h14"/>', get: '<path d="M12 3v12M7 11l5 5 5-5M4 20h16"/>' };
const ic = (k, n = 22) => { const e = h("span", { class: "ic" }); e.innerHTML = `<svg viewBox="0 0 24 24" width="${n}" height="${n}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`; return e; };
// Many portfolios (Sir, 29 Dec 2026): all of them first as tiles, two in a row; a tap opens one. Inside one, "My portfolios" drops down the numbered list.
// The phone's own Back button goes from one portfolio back to the tiles.
const WORD = { pf: "My portfolios", wl: "My watchlists" };
function open(key, id) { const first = !S.one[key]; S.pick = false; S.one[key] = true; S[key] = id; saved.set(key, id); if (first) history.pushState({ one: key }, ""); draw(); scrollTo(0, 0); }
const allTiles = () => { if (history.state?.one) history.back(); else { S.one[S.tab] = false; S.pick = false; draw(); } };
window.addEventListener("popstate", () => { S.pick = false; S.move = null; S.menu = false; S.one = { pf: false, wl: false }; draw(); scrollTo(0, 0); });
// Their own order (Sir, 29 Dec 2026): Rearrange turns the tiles into a list to drag by the handle, or to move with the arrows. Saved with the account, for this app only.
const listOf = (key) => S.data[key === "pf" ? "portfolios" : "watchlists"];
const startMove = (key) => { S.move = { key, ids: listOf(key).map((x) => x.id), busy: false, error: null }; draw(); scrollTo(0, 0); };
function shift(from, to) { const m = S.move; if (!m || to < 0 || to >= m.ids.length || from === to) return; const [x] = m.ids.splice(from, 1); m.ids.splice(to, 0, x); draw(); }
async function saveMove() {
  const m = S.move; m.busy = true; m.error = null; draw();
  try { await call("/api/mini/order", { method: "PUT", body: { [m.key]: m.ids } }); const l = listOf(m.key); l.sort((a, b) => m.ids.indexOf(a.id) - m.ids.indexOf(b.id)); S.move = null; draw(); scrollTo(0, 0); load(); } catch (e) { m.busy = false; m.error = e.message.replace(" Trying again by itself.", " Your order is not saved yet. Tap Done again."); draw(); }
}
function drag(e, id) { // the row follows the finger: it changes places with the row under it
  e.preventDefault(); const move = (v) => { const ol = main.querySelector(".move"); if (!ol || !S.move) return; const rows = [...ol.children], y = v.clientY, at = S.move.ids.indexOf(id); let to = rows.findIndex((r) => { const b = r.getBoundingClientRect(); return y >= b.top && y <= b.bottom; }); if (to < 0) to = y < rows[0].getBoundingClientRect().top ? 0 : y > rows.at(-1).getBoundingClientRect().bottom ? rows.length - 1 : at; if (to !== at) shift(at, to); if (y > innerHeight - 110) scrollBy(0, 12); else if (y < 90) scrollBy(0, -12); };
  const end = () => { S.drag = null; for (const [n, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) window.removeEventListener(n, f); draw(); };
  try { main.setPointerCapture(e.pointerId); } catch { /* the rows are drawn again while they move: the page itself keeps hold of the finger */ }
  S.drag = id; window.addEventListener("pointermove", move); window.addEventListener("pointerup", end); window.addEventListener("pointercancel", end); draw();
}
function movePage() {
  const m = S.move, by = new Map(listOf(m.key).map((x) => [x.id, x]));
  return [h("h1", { class: "ttl" }, "Rearrange"), h("p", { class: "dim" }, "Drag by the handle, or use the arrows. This order is only for XRDinvesting."), m.error && h("p", { class: "down", role: "alert" }, m.error),
    h("ol", { class: "list move" }, m.ids.map((id, i) => h("li", { class: S.drag === id ? "held" : "" }, h("span", { class: "grip", onpointerdown: (e) => drag(e, id) }, ic("grip")), h("span", { class: "n" }, `${i + 1}.`), h("b", null, by.get(id)?.name || ""),
      h("button", { class: "sq", "aria-label": `Move ${by.get(id)?.name} up`, disabled: i === 0, "data-f": `u${id}`, onclick: () => shift(i, i - 1) }, ic("up")), h("button", { class: "sq", "aria-label": `Move ${by.get(id)?.name} down`, disabled: i === m.ids.length - 1, "data-f": `d${id}`, onclick: () => shift(i, i + 1) }, ic("down"))))),
    h("div", { class: "done" }, h("button", { class: "btn line", onclick: () => { S.move = null; draw(); } }, "Cancel"), h("button", { class: "btn main", disabled: m.busy, onclick: saveMove }, m.busy ? "Saving…" : "Done"))];
}
const tiles = (key, list, body) => [h("div", { class: "head" }, h("h1", { class: "ttl" }, WORD[key], h("small", null, ` ${list.length}`)), h("button", { class: "re", "data-f": "move", onclick: () => startMove(key) }, ic("move", 18), "Rearrange")), h("section", { class: "tiles" }, list.map((x, i) => h("button", { class: "tile", "data-f": `t${x.id}`, onclick: () => open(key, x.id) }, h("small", { class: "n" }, String(i + 1)), h("b", { class: "nm" }, x.name), body(x))))];
const picker = (key, list, on, side1) => { if (list.length < 2) return h("h1", { class: "ttl" }, on.name); const n = list.indexOf(on) + 1;
  return h("div", { class: "pick" }, h("button", { class: "sq", "aria-label": "See all as tiles", "data-f": "all", onclick: allTiles }, ic("back")),
    h("button", { class: "drop", "aria-expanded": String(S.pick), "data-f": "drop", onclick: () => { S.pick = !S.pick; draw(); } }, h("span", null, h("small", null, `${WORD[key]} · ${n} of ${list.length}`), h("b", null, on.name)), ic("down")),
    S.pick && h("ol", { class: "menu list" }, list.map((x, i) => h("li", null, h("button", { class: x === on ? "on" : "", "aria-current": x === on ? "true" : null, "data-f": `p${x.id}`, onclick: () => open(key, x.id) }, h("span", { class: "n" }, `${i + 1}.`), h("b", null, x.name), side1(x)))))); };
const seg = (opts, on, key) => h("div", { class: "seg" }, opts.map(([k, l]) => h("button", { class: k === on ? "on" : "", "aria-pressed": String(k === on), onclick: () => set(key, k) }, l)));
const dot = (r) => r.live ? h("i", { class: "dot", title: "Live price" }) : r.delayed ? h("i", { class: "dot late", title: "Yahoo Finance, up to 20 minutes behind" }) : null;
function price(r) { // a price that has just changed is lit for a moment
  const k = r.id, was = S.last.get(k); if (r.price != null) S.last.set(k, r.price);
  const move = was != null && r.price != null && was !== r.price ? (r.price > was ? " flash-up" : " flash-down") : "";
  return h("b", { class: `mono${move}` }, r.price == null ? "—" : `${sym(r.ccy)}${num(r.price, r.ccy)}`, dot(r));
}
const isStock = (id) => /^[0-9a-f-]{36}$/i.test(id || "");
const row = (r, left, right) => h(isStock(r.id) ? "a" : "div", { class: "row", ...(isStock(r.id) ? { href: `${XRAYDAR}/#/stock/${r.id}`, target: "_blank", rel: "noopener" } : {}) }, h("span", { class: "l" }, left), h("span", { class: "r" }, right));
const quoteRow = (r) => row(r, [h("b", null, r.symbol), h("small", null, [r.name !== r.symbol && r.name, r.exchange].filter(Boolean).join(" · "))], [price(r), h("small", { class: `mono ${side(r.pct)}` }, r.pct == null ? "No price yet" : `${r.chg > 0 ? "+" : r.chg < 0 ? "−" : ""}${num(r.chg, r.ccy)} (${pct(r.pct)})`), !r.live && !r.delayed && r.date && h("small", { class: "dim" }, `Close ${day(r.date)}`)]);
const empty = (title, text) => h("div", { class: "empty" }, h("b", null, title), h("p", null, text), h("a", { class: "btn", href: XRAYDAR, target: "_blank", rel: "noopener" }, "Open XRayDar"));

// ---- Export: one Excel file with every trade and today's holdings (Sir, 31 Dec 2026: to check that the trades are entered correctly)
// An installed iPhone app cannot download, so the file goes to the Share sheet there (Save to Files, WhatsApp, Mail).
async function exportPf(p) {
  const X = S.exp = { id: p.id, busy: true, text: "Making the file…" }, end = (x) => { if (S.exp !== X) return; Object.assign(X, x); draw(); if (!X.file) setTimeout(() => { if (S.exp === X) { S.exp = null; draw(); } }, 8000); }; draw();
  try {
    const { blob, name } = await call(`/api/mini/export?id=${encodeURIComponent(p.id)}`, { file: true }), file = new File([blob], name, { type: blob.type });
    if (iPhone && navigator.canShare?.({ files: [file] })) { end({ busy: false, file, text: "The file is ready. Tap Save file." }); return; }
    const a = h("a", { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000); end({ busy: false, text: `Saved to your downloads: ${name}` });
  } catch (e) { end({ busy: false, bad: true, text: e.message.replace(" Trying again by itself.", " Please try again.") }); }
}
const shareFile = async () => { const X = S.exp; try { await navigator.share({ files: [X.file] }); S.exp = null; draw(); } catch (e) { if (e.name !== "AbortError") { X.text = "The file could not be opened. Tap Export again."; X.file = null; X.bad = true; draw(); } } };
const exportBox = (p) => { const X = S.exp?.id === p.id ? S.exp : null; return h("div", { class: "exp" }, X?.file ? h("button", { class: "btn main", "data-f": "exp", onclick: shareFile }, ic("get", 18), "Save file") : h("button", { class: "btn line", "data-f": "exp", disabled: X?.busy, onclick: () => exportPf(p) }, ic("get", 18), X?.busy ? "Making the file…" : "Export to Excel"), h("small", { class: X?.bad ? "down" : "dim", role: "status" }, X && !X.busy ? X.text : "All trades and holdings of this portfolio")); };
function portfolioPage() {
  const all = S.data.portfolios; if (!all.length) return empty("No portfolio yet", "Add one in XRayDar, under Your Portfolio Manager. It shows here by itself.");
  const one = (x) => h("small", { class: `mono ${side(x.dayPct)}` }, pct(x.dayPct));
  if (all.length > 1 && !S.one.pf) return tiles("pf", all, (x) => [h("span", { class: "mono v" }, money(x.value, x.ccy)), h("small", { class: `mono ${side(x.day)}` }, `Today ${pct(x.dayPct)}`), h("small", { class: `mono ${side(x.total)}` }, `Profit ${gain(x.total, x.ccy)}`), h("small", { class: `mono ${side(x.twr)}` }, `TWR ${pct(x.twr)}`)]);
  const p = all.find((x) => x.id === S.pf) || all[0], m = S.mode, k = m === "day" ? ["day", "dayPct"] : ["open", "openPct"];
  return [picker("pf", all, p, one),
    h("section", { class: "sum" }, h("small", null, `Value in ${p.ccy}`), h("div", { class: "big mono" }, money(p.value, p.ccy)),
      h("div", { class: "pair" }, h("div", null, h("small", null, "Today"), h("b", { class: `mono ${side(p.day)}` }, gain(p.day, p.ccy)), h("small", { class: `mono ${side(p.day)}` }, pct(p.dayPct))), h("div", null, h("small", null, "Total Profit / Loss"), h("b", { class: `mono ${side(p.total)}` }, gain(p.total, p.ccy)), h("small", null, "Sold and open together")),
        h("div", null, h("small", null, "TWR Return"), h("b", { class: `mono ${side(p.twr)}` }, pct(p.twr)), p.twr != null && p.since && h("small", null, `Since ${day(p.since)} ${p.since.slice(0, 4)}`)),
        h("div", null, h("small", null, "Invested"), h("b", { class: "mono" }, money(p.cost, p.ccy))), p.cash != null && h("div", null, h("small", null, "Cash"), h("b", { class: "mono" }, money(p.cash, p.ccy)), p.value > 0 && h("small", { class: "mono" }, `${((p.cash / p.value) * 100).toFixed(1)}% of value`)),
        h("div", null, h("small", null, "Open Profit / Loss"), h("b", { class: `mono ${side(p.open)}` }, gain(p.open, p.ccy)), h("small", { class: `mono ${side(p.open)}` }, pct(p.openPct)))),
      p.noDeposit && h("small", null, "Shares only: no cash deposit is entered for this portfolio in XRayDar."),
      p.unpriced > 0 && h("small", { class: "down" }, `${p.unpriced} holding${p.unpriced > 1 ? "s have" : " has"} no price and ${p.unpriced > 1 ? "are" : "is"} not in the value.`)),
    exportBox(p),
    h("div", { class: "bar" }, h("b", null, `Holdings (${p.rows.filter((r) => !r.cash).length})`), seg([["day", "Today"], ["open", "Open"]], m, "mode")),
    h("section", { class: "list" }, p.rows.length ? p.rows.map((r) => r.cash ? row(r, [h("b", null, "Cash"), h("small", null, "Balance")], [h("b", { class: "mono" }, money(r.mv, p.ccy)), h("small", { class: "dim" }, r.weight == null ? "" : `${(r.weight * 100).toFixed(1)}% of total`)])
      : row(r, [h("b", null, r.symbol), h("small", null, r.name), h("small", { class: "mono dim" }, `${num(r.qty, r.ccy, Number.isInteger(r.qty) ? 0 : 3)} × ${num(r.avg, r.ccy)}`)], [price(r), h("small", { class: `mono ${side(r[k[0]])}` }, `${gain(r[k[0]], p.ccy)} (${pct(r[k[1]])})`), h("small", { class: "mono dim" }, `${money(r.mv, p.ccy)}${r.weight == null ? "" : ` · ${(r.weight * 100).toFixed(1)}%`}`)])) : h("p", { class: "pad dim" }, "No open holdings."))];
}
function watchPage() {
  const all = S.data.watchlists; if (!all.length) return empty("No watchlist yet", "Make one in XRayDar, under Watchlists. It shows here by itself.");
  const ups = (x) => x.items.filter((r) => r.pct > 0).length, downs = (x) => x.items.filter((r) => r.pct < 0).length, upDown = (x) => h("small", { class: "mono" }, h("span", { class: "up" }, `${ups(x)} up`), " · ", h("span", { class: "down" }, `${downs(x)} down`));
  if (all.length > 1 && !S.one.wl) return tiles("wl", all, (x) => [h("small", null, `${x.items.length} tickers`), upDown(x)]);
  const w = all.find((x) => x.id === S.wl) || all[0], v = (r) => r.pct ?? -Infinity, items = [...w.items]; if (S.sort === "up") items.sort((a, b) => v(b) - v(a)); else if (S.sort === "down") items.sort((a, b) => (a.pct ?? Infinity) - (b.pct ?? Infinity));
  return [picker("wl", all, w, upDown), h("div", { class: "bar" }, h("span", null, h("b", null, `${items.length} tickers `), upDown(w)), seg([["list", "My order"], ["up", "Gainers"], ["down", "Losers"]], S.sort, "sort")),
    h("section", { class: "list" }, items.length ? items.map(quoteRow) : h("p", { class: "pad dim" }, "This list is empty."))];
}
let typing = null;
const box = h("input", { type: "search", placeholder: "Search any stock, ETF or index", "aria-label": "Search any stock, ETF or index", autocomplete: "off", oninput: (e) => { S.q = e.target.value.trim(); clearTimeout(typing); if (S.q.length < 2) { S.found = null; return drawMain(); } typing = setTimeout(search, 350); } });
async function search() { const q = S.q; try { const r = await call(`/api/mini/search?q=${encodeURIComponent(q)}`); if (q === S.q) S.found = r.items; } catch (e) { if (q === S.q) S.found = e.message; } drawMain(); }
const foundList = () => h("section", { class: "list" }, typeof S.found === "string" ? h("p", { class: "pad down" }, S.found) : S.found.length ? S.found.map(quoteRow) : h("p", { class: "pad dim" }, "Nothing found for that name."));

// ---- the frame
let main = null, state = null;
const TABS = [["pf", "Portfolio"], ["wl", "Watchlist"]];
const isLight = () => (S.theme || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")) === "light";
const modeBtn = h("button", { onclick: () => { S.menu = false; set("theme", isLight() ? "dark" : "light"); } });
const moreBtn = h("button", { class: "sq", "aria-label": "Menu", "aria-expanded": "false", onclick: () => { S.menu = !S.menu; draw(); } }, ic("more")), getBtn = h("button", { onclick: () => { S.menu = false; install(); } }, "Install app"), sheet = h("div", { class: "sheet list" }, getBtn, modeBtn, h("button", { onclick: () => { if (confirm("Sign out of XRDinvesting on this device?")) signOut(); } }, "Sign out"));
document.addEventListener("click", (e) => { if ((S.menu && !e.target.closest("header")) || (S.pick && !e.target.closest(".pick"))) { if (!e.target.isConnected) return; S.menu = S.pick = false; draw(); } });
matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => applyTheme());
const applyTheme = () => { modeBtn.textContent = isLight() ? "Dark mode" : "Light mode"; if (S.theme) document.documentElement.dataset.theme = S.theme; else delete document.documentElement.dataset.theme; };
function draw() {
  applyTheme();
  if (S.how) { main = null; return root.replaceChildren(installPage()); }
  if (!S.session) { main = null; return root.replaceChildren(loginPage()); }
  if (!main) {
    main = h("main"); state = h("small");
    root.replaceChildren(h("header", null, h("div", null, h("b", null, "XRDinvesting"), state), moreBtn, sheet), main, h("nav", null, TABS.map(([k, l]) => h("button", { "data-tab": k, onclick: () => { S.pick = S.menu = false; if (S.move) { S.move = null; draw(); } const again = S.tab === k; if (again && S.one[k]) return allTiles(); set("tab", k); scrollTo(0, 0); } }, ic(k), l))));
  }
  sheet.hidden = !S.menu; moreBtn.setAttribute("aria-expanded", String(S.menu)); getBtn.hidden = standalone();
  const d = S.data, late = d && (d.portfolios.some((p) => p.rows.some((r) => r.delayed)) || d.watchlists.some((w) => w.items.some((r) => r.delayed))), live = Object.entries(d?.markets || {}).filter(([, m]) => m?.live).map(([k]) => (k === "IN" ? "India" : "US"));
  state.className = S.error ? "down" : ""; state.textContent = S.error || (!d ? "Loading…" : `${[live.length && `${live.join(" and ")} live`, late && `${live.length ? "" : "Global prices "}${live.length ? "global " : ""}delayed`].filter(Boolean).join(", ") || "Markets closed, closing prices"} · ${new Date(d.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`);
  for (const b of root.querySelectorAll("nav button")) { const on = b.dataset.tab === S.tab; b.className = on ? "on" : ""; b.setAttribute("aria-current", on ? "page" : "false"); }
  drawMain();
}
function drawMain() {
  if (!main) return; if (!S.data) return main.replaceChildren(h("p", { class: "pad dim" }, S.error || "Loading your portfolios…"));
  const at = document.activeElement?.dataset?.f, x = main.querySelector(".menu")?.scrollTop || 0, page = S.move ? movePage() : S.tab !== "wl" ? portfolioPage() : S.found ? foundList() : watchPage(), holder = main.querySelector(".page");
  if (S.tab === "wl" && !S.move && box.isConnected && holder) holder.replaceChildren(...[page].flat(3).filter(Boolean)); // the search box keeps its cursor
  else main.replaceChildren(...(S.tab === "wl" && !S.move ? [h("div", { class: "find" }, box)] : []), h("div", { class: "page" }, page));
  const c = main.querySelector(".menu"); if (c) c.scrollTop = x; if (at) main.querySelector(`[data-f="${CSS.escape(at)}"]`)?.focus({ preventScroll: true }); // a redraw keeps the place
}
function loginPage() {
  const who = h("input", { name: "username", type: "text", autocomplete: "username", required: true, autocapitalize: "none" }), pass = h("input", { name: "password", type: "password", autocomplete: "current-password", required: true }), msg = h("p", { class: "down", role: "alert" }), go = h("button", { class: "btn main" }, "Sign in");
  // the eye: shows the letters being typed, and hides them again
  const eye = h("button", { class: "eye", type: "button", "aria-controls": "pw", "aria-pressed": "false" });
  const showPw = (on) => { pass.type = on ? "text" : "password"; eye.setAttribute("aria-pressed", String(on)); eye.setAttribute("aria-label", on ? "Hide password" : "Show password"); eye.title = on ? "Hide password" : "Show password";
    eye.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>${on ? '<path d="M3 3l18 18"/>' : ""}</svg>`; };
  pass.id = "pw"; pass.setAttribute("autocapitalize", "none"); pass.setAttribute("autocorrect", "off"); pass.spellcheck = false; eye.addEventListener("click", () => { showPw(pass.type === "password"); pass.focus(); }); showPw(false);
  return h("form", { class: "login", onsubmit: async (e) => { e.preventDefault(); showPw(false); go.disabled = true; msg.textContent = ""; go.textContent = "Signing in…"; try { keep(await call("/api/auth/app-login", { method: "POST", body: { login: who.value, password: pass.value }, open: true })); draw(); load(); } catch (x) { msg.textContent = x.message.replace(" Trying again by itself.", " Please try again."); go.disabled = false; go.textContent = "Sign in"; } } },
    h("h1", null, "XRDinvesting"), h("p", { class: "dim" }, "Your portfolios and watchlists, with live prices. Use your XRayDar account."), h("label", null, "Email or phone number", who), h("div", { class: "pw" }, h("label", { for: "pw" }, "Password"), h("div", null, pass, eye)), msg, go, !standalone() && h("button", { class: "btn line", type: "button", onclick: install }, ic("get"), "Install app on this phone"));
}
// ---- putting the app on the phone. Android / Chrome gives a real install window; iPhone has only the Share menu, so the steps are shown.
let ask = null;
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true, iPhone = /iphone|ipad|ipod/i.test(navigator.userAgent) || (/mac/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); ask = e; if (S.how) draw(); });
window.addEventListener("appinstalled", () => { ask = null; S.how = "done"; draw(); });
async function install() { if (!ask) { S.how = "steps"; return draw(); } const a = ask; ask = null; a.prompt(); const r = await a.userChoice.catch(() => null); if (S.how && r?.outcome !== "accepted") draw(); }
function installPage() {
  const steps = iPhone ? ["Open this page in Safari.", "Tap the Share button (a square with an arrow pointing up).", "Tap Add to Home Screen, then Add."] : ["Open this page in Chrome.", "Tap the three dots at the top right.", "Tap Install app or Add to Home screen, then Install."];
  const go = () => { S.how = null; if (location.pathname !== "/") history.replaceState(null, "", "/"); draw(); load(); }, icon = h("img", { src: "/icons/icon-192.png", width: "88", height: "88", alt: "" });
  if (S.how === "done") return h("div", { class: "login" }, icon, h("h1", null, "Installed"), h("p", { class: "dim" }, "XRDinvesting is now on your home screen with your other apps. Open it from there."), h("button", { class: "btn main", onclick: go }, "Continue here"));
  return h("div", { class: "login" }, icon, h("h1", null, "Get XRDinvesting on your phone"), h("p", { class: "dim" }, "Your portfolios and watchlists, one tap from your home screen."),
    ask && h("button", { class: "btn main", onclick: install }, ic("get"), "Install app"), h("b", null, ask ? "Or do it by hand" : "How to install"), h("ol", { class: "steps" }, steps.map((t) => h("li", null, t))), h("button", { class: ask ? "btn line" : "btn main", onclick: go }, "Open in the browser instead"));
}
if (location.pathname === "/install" && !standalone()) S.how = "steps";
if (history.state?.one) history.replaceState(null, ""); // opened again: the tiles come first
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
draw(); load();

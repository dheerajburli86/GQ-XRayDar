// XRDinvesting: your portfolios and watchlists, with their prices, from XRayDar. Every figure is worked out by the XRayDar server; this file only draws it.
import { spark, bigLine, rangeBar } from "/charts.js";
const XRAYDAR = "https://gq-xraydar.vercel.app";
const root = document.getElementById("app");
const saved = { get: (k, d = null) => { try { return JSON.parse(localStorage.getItem(`xl.${k}`)) ?? d; } catch { return d; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(`xl.${k}`) : localStorage.setItem(`xl.${k}`, JSON.stringify(v)); } catch { /* private window */ } } };
const S = { tab: saved.get("tab") === "wl" ? "wl" : "pf", pf: saved.get("pf"), wl: saved.get("wl"), pfSort: saved.get("pfSort", ["mv", -1]), wlSort: saved.get("wlSort", ["own", 1]), fs: saved.get("fs", 2), view: saved.get("view", "own"), wview: saved.get("wview", "price"), group: saved.get("group", "none"), rows: saved.get("rows", "normal"), shut: new Set(saved.get("shut", [])), span: saved.get("span", "All"), vs: saved.get("vs"), stock: null, sheet: null, extra: {}, growth: new Map(), theme: saved.get("theme"), session: saved.get("session"), data: null, error: null, q: "", found: null, last: new Map(), menu: false, pick: false, move: null, one: { pf: false, wl: false } };

// ---- drawing: text is always set as text, never as HTML
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) { if (v == null || v === false) continue; if (k.startsWith("on")) el.addEventListener(k.slice(2), v); else if (k === "class") el.className = v; else if (k === "value") el.value = v; else if (k === "style") Object.assign(el.style, v); else el.setAttribute(k, v === true ? "" : v); }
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
function signOut() { S.session = null; S.share = S.stock = S.sheet = null; S.extra = {}; S.growth.clear(); S.move = null; S.data = null; S.error = null; S.found = null; saved.set("session", null); clearTimeout(timer); draw(); }

// ---- reading again: every 5 seconds while a market is open, every minute otherwise, never while the app is hidden
let timer = null, busy = false;
async function load() {
  if (!S.session || busy || document.hidden) return; busy = true; clearTimeout(timer);
  try { const d = await call("/api/mini"); if (!S.move) S.data = d; S.error = null; } catch (e) { S.error = e.message; } finally { busy = false; }
  if (!S.session) return; draw(); figures();
  timer = setTimeout(load, S.error || Object.values(S.data?.markets || {}).some((m) => m?.open || m?.live) ? 5000 : 60_000);
}
// returns, 52-week range and the small lines: they move once a day, so they are read every 20 minutes
let figuresAt = 0, asking = false;
async function figures() {
  if (asking || !S.data || Date.now() - figuresAt < 1_200_000) return; asking = true;
  try { const x = await call("/api/mini/extra"); S.extra = x.stats; figuresAt = Date.now(); draw(); } catch { figuresAt = Date.now() - 1_140_000; /* again in a minute; the prices stand without them */ } finally { asking = false; }
}
async function growthOf(id) { const g = S.growth.get(id); if (g && (g.busy || Date.now() - g.at < 600_000)) return; S.growth.set(id, { ...g, busy: true, at: Date.now() }); try { const x = await call(`/api/mini/growth?id=${encodeURIComponent(id)}`); S.growth.set(id, { ...x, at: Date.now() }); } catch { S.growth.set(id, { dates: [], vals: [], at: Date.now() - 540_000, failed: true }); } draw(); }
async function refresh() { if (S.spin) return; S.spin = true; draw(); figuresAt = 0; S.growth.clear(); await load(); S.spin = false; draw(); }
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
window.addEventListener("online", load);

// ---- pieces
const set = (k, v) => { S[k] = v; saved.set(k, v); draw(); };
const ICON = { pf: '<path d="M3 8h18v12H3zM8 8V5h8v3M3 13h18"/>', wl: '<path d="M4 6h16M4 12h16M4 18h10"/>', more: '<circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/>', down: '<path d="M6 9l6 6 6-6"/>', back: '<path d="M15 5l-7 7 7 7"/>', move: '<path d="M8 4v16M4 8l4-4 4 4M16 20V4M12 16l4 4 4-4"/>', up: '<path d="M6 15l6-6 6 6"/>', grip: '<path d="M5 9h14M5 15h14"/>', get: '<path d="M12 3v12M7 11l5 5 5-5M4 20h16"/>' };
ICON.again = '<path d="M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6"/>'; ICON.tune = '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'; ICON.sort = '<path d="M4 7h16M4 12h10M4 17h5"/>'; ICON.tick = '<path d="M5 12l5 5 9-10"/>'; ICON.out = '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>'; ICON.plus = '<path d="M12 5v14M5 12h14"/>'; ICON.note = '<path d="M5 4h14v11l-5 5H5zM14 20v-5h5"/>';
ICON.share = '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 10.5l6.8-4M8.6 13.5l6.8 4"/>'; ICON.mail = '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>'; ICON.chat = '<path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z"/>'; ICON.x = '<path d="M6 6l12 12M18 6L6 18"/>';
const ic = (k, n = 22) => { const e = h("span", { class: "ic" }); e.innerHTML = `<svg viewBox="0 0 24 24" width="${n}" height="${n}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`; return e; };
// Many portfolios (Sir, 29 Dec 2026): all of them first as tiles, two in a row; a tap opens one. Inside one, "My portfolios" drops down the numbered list.
// The phone's own Back button goes from one portfolio back to the tiles.
const WORD = { pf: "My portfolios", wl: "My watchlists" };
function open(key, id) { const first = !S.one[key]; S.pick = false; S.one[key] = true; S[key] = id; saved.set(key, id); if (first) history.pushState({ one: key }, ""); draw(); scrollTo(0, 0); }
const allTiles = () => { if (history.state?.one || history.state?.stock) history.back(); else { S.one[S.tab] = false; S.pick = false; draw(); } };
window.addEventListener("popstate", () => { if (S.stock && !history.state?.stock) { S.stock = null; return draw(); } S.stock = S.sheet = null; S.pick = false; S.move = null; S.share = null; S.menu = false; S.one = { pf: false, wl: false }; draw(); scrollTo(0, 0); });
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
const tiles = (key, list, body) => [h("div", { class: "head" }, h("h1", { class: "ttl" }, WORD[key], h("small", null, ` ${list.length}`)), h("button", { class: "re", "data-f": "move", onclick: () => startMove(key) }, ic("move", 18), "Rearrange")), h("section", { class: "tiles" }, list.map((x, i) => h("button", { class: "tile", "data-f": `t${x.id}`, onclick: () => open(key, x.id) }, h("small", { class: "n" }, String(i + 1)), h("b", { class: "nm" }, x.name), body(x))), h("a", { class: "tile new", href: `${XRAYDAR}/#/${key === "pf" ? "portfolio" : "watchlists"}`, target: "_blank", rel: "noopener" }, ic("plus"), h("span", null, key === "pf" ? "Add a portfolio in XRayDar" : "Add a watchlist in XRayDar")))];
const picker = (key, list, on, side1) => { if (list.length < 2) return h("h1", { class: "ttl" }, on.name); const n = list.indexOf(on) + 1;
  return h("div", { class: "pick" }, h("button", { class: "sq", "aria-label": "See all as tiles", "data-f": "all", onclick: allTiles }, ic("back")),
    h("button", { class: "drop", "aria-expanded": String(S.pick), "data-f": "drop", onclick: () => { S.pick = !S.pick; draw(); } }, h("span", null, h("small", null, `${WORD[key]} · ${n} of ${list.length}`), h("b", null, on.name)), ic("down")),
    S.pick && h("ol", { class: "menu list" }, list.map((x, i) => h("li", null, h("button", { class: x === on ? "on" : "", "aria-current": x === on ? "true" : null, "data-f": `p${x.id}`, onclick: () => open(key, x.id) }, h("span", { class: "n" }, `${i + 1}.`), h("b", null, x.name), side1(x)))))); };
// ---- what can be shown and sorted: one list for the phone rows, the table on a wide screen and the Sort menu. [key, heading, word for high first, word for low first]
const GAIN = ["Highest gain first", "Biggest fall first"], HILO = ["Highest first", "Lowest first"];
const COL = { symbol: ["Name", "Z to A", "A to Z"], own: ["My order", "Last to first", "First to last"], price: ["Price", ...HILO], dayPct: ["Today %", ...GAIN], day: ["Today", ...GAIN], pct: ["Change %", ...GAIN], chg: ["Change", ...GAIN], qty: ["Quantity", ...HILO], avg: ["Buy price", ...HILO], mv: ["Value", "Largest first", "Smallest first"], weight: ["Share", "Largest first", "Smallest first"], open: ["Profit", "Highest profit first", "Biggest loss first"], openPct: ["Profit %", "Highest profit first", "Biggest loss first"],
  w1: ["1 week", ...GAIN], m1: ["1 month", ...GAIN], m6: ["6 months", ...GAIN], y1: ["1 year", ...GAIN], cap: ["Company size", "Largest first", "Smallest first"], pe: ["P/E", ...HILO], roe: ["ROE", ...HILO], at52: ["52-week range", "Nearest the high first", "Nearest the low first"] };
const TEXT = new Set(["symbol", "own"]), MENU = { pfSort: ["mv", "dayPct", "day", "openPct", "open", "m1", "y1", "price", "symbol"], wlSort: ["own", "pct", "chg", "m1", "y1", "price", "symbol"] };
const TABLE = { own: ["price", "dayPct", "qty", "avg", "mv", "weight", "day", "open", "openPct"], price: ["price", "chg", "pct"], perf: ["price", "w1", "m1", "m6", "y1"], key: ["price", "cap", "pe", "roe", "at52"] };
const val = (r, k) => { if (k in r) return r[k]; const x = S.extra[r.id]; if (k === "at52") return x?.hi > x?.lo && r.price != null ? (r.price - x.lo) / (x.hi - x.lo) : null; return x?.[k] ?? null; };
function sorted(list, key) {
  let [k, d] = S[key]; if (!COL[k] || (k === "own" && key === "pfSort")) [k, d] = key === "pfSort" ? ["mv", -1] : ["own", 1]; if (k === "own") return d < 0 ? [...list].reverse() : list;
  return [...list].sort((a, b) => { if (!a.cash !== !b.cash) return a.cash ? 1 : -1; const x = val(a, k), y = val(b, k); if (x == null || y == null) return (x == null) - (y == null); return d * (typeof x === "string" ? x.localeCompare(y) : x - y); });
}
const word = ([k, d]) => (COL[k] ? COL[k][d < 0 ? 1 : 2] : ""), big = (v, c) => (v == null ? "—" : c === "INR" ? `₹${num(v / 1e7, c, v >= 1e10 ? 0 : 2)} Cr` : v >= 1e12 ? `$${(v / 1e12).toFixed(2)}T` : v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : `$${(v / 1e6).toFixed(0)}M`);
const signed = (v, c) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${num(v, c)}`), share = (v) => (v == null ? "—" : `${(v * 100).toFixed(1)}%`), count = (r) => num(r.qty, r.ccy, Number.isInteger(r.qty) ? 0 : 3);
/** One figure as it is written everywhere: [text, sign for the colour]. base: the currency of the portfolio. */
function cell(r, k, base) {
  const v = val(r, k); switch (k) {
    case "price": return [v == null ? "—" : `${sym(r.ccy)}${num(v, r.ccy)}`]; case "avg": return [v == null ? "—" : `${sym(r.ccy)}${num(v, r.ccy)}`]; case "qty": return [v == null ? "—" : count(r)];
    case "mv": return [money(v, base)]; case "weight": return [share(v)]; case "day": case "open": return [gain(v, base), v]; case "chg": return [signed(v, r.ccy), v];
    case "cap": return [big(v, S.extra[r.id]?.capCcy)]; case "pe": return [v == null ? "—" : v.toFixed(1)]; case "roe": return [v == null ? "—" : `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}%`]; default: return [pct(v), v]; }
}
const dot = (r) => r.live ? h("i", { class: "dot", title: "Live price" }) : r.delayed ? h("i", { class: "dot late", title: "Yahoo Finance, up to 20 minutes behind" }) : null;
const moved = new Map(); // stock -> up or down, for one drawing: a price that has just changed is lit for a moment
function markMoves() { moved.clear(); for (const r of [...(S.data?.portfolios || []).flatMap((p) => p.rows), ...(S.data?.watchlists || []).flatMap((w) => w.items)]) { if (r.price == null || !r.id || moved.has(r.id)) continue; const was = S.last.get(r.id); if (was != null && was !== r.price) moved.set(r.id, r.price > was ? "flash-up" : "flash-down"); } for (const r of [...(S.data?.portfolios || []).flatMap((p) => p.rows), ...(S.data?.watchlists || []).flatMap((w) => w.items)]) if (r.price != null && r.id) S.last.set(r.id, r.price); }
const isStock = (id) => /^[0-9a-f-]{36}$/i.test(id || ""), flagOf = (id) => S.data?.notes?.[id] || {};
const marks = (id) => { const n = flagOf(id); return [n.flag && h("i", { class: `flag ${n.flag}`, title: `${n.flag} flag` }), n.note && h("i", { class: "noted", title: n.note }, ic("note", 13))]; };
const range52 = (r) => { const x = S.extra[r.id]; return x?.hi > x?.lo && r.price != null ? h("span", { class: "mini52", title: `Lowest ${num(x.lo, r.ccy)}, highest ${num(x.hi, r.ccy)}` }, rangeBar(x.lo, x.hi, r.price)) : h("span", { class: "mono" }, "—"); };
const quiet = (r) => (r.price != null && !r.live && !r.delayed && r.date ? `Close ${day(r.date)}` : null);
// a row on the phone: two lines, and under them the three or four figures of the chosen view
function listRow(r, view, base) {
  if (r.cash) return h("div", { class: "row" }, h("span", { class: "l" }, h("b", { class: "nm" }, "Cash"), h("small", null, "Balance")), h("span", { class: "r" }, h("b", { class: "px mono" }, money(r.mv, base)), h("small", { class: "mono" }, share(r.weight))));
  const own = base != null, p = own ? r.dayPct : r.pct, x = S.extra[r.id], foot = S.rows === "compact" && view === "own" ? null : view === "own" ? ["mv", "day", "open"] : view === "perf" ? ["w1", "m1", "m6", "y1"] : view === "key" ? ["cap", "pe", "roe", "at52"] : null;
  const body = [h("span", { class: "l" }, h("b", { class: "nm" }, r.symbol, marks(r.id)), h("small", { class: own && view === "own" ? "wrap" : null }, own && view === "own" ? `${count(r)} at ${sym(r.ccy)}${num(r.avg, r.ccy)}` : [r.name !== r.symbol && r.name, r.exchange].filter(Boolean).join(", "))), spark(x?.spark),
    h("span", { class: "r" }, h("b", { class: `px mono ${moved.get(r.id) || ""}` }, cell(r, "price")[0], dot(r)), h("span", { class: `chg mono ${side(p)}` }, p == null ? "No price yet" : own ? pct(p) : `${signed(r.chg, r.ccy)} (${pct(p)})`), quiet(r) && h("small", null, quiet(r))),
    foot && h("span", { class: `foot n${foot.length}` }, foot.map((k) => { const [t, s] = cell(r, k, base); return h("span", null, h("small", null, COL[k][0]), k === "at52" ? range52(r) : h("b", { class: `mono ${side(s)}` }, t), k === "mv" && r.weight != null ? h("small", { class: "mono" }, share(r.weight)) : k === "open" && h("small", { class: `mono ${side(r.openPct)}` }, pct(r.openPct))); }))];
  return isStock(r.id) ? h("button", { class: `row ${S.stock?.id === r.id ? "sel" : ""}`, "data-f": `r${r.id}`, onclick: () => openStock(r) }, body) : h("div", { class: "row" }, body);
}
// the same rows as one-line table on a wide screen; a heading sorts, and a second press turns it round
function table(groups, view, key, base) {
  const cols = TABLE[view], [sk, sd] = S[key], head = (k) => h("th", { scope: "col", class: k === "symbol" ? "" : `num c-${k}`, "aria-sort": sk === k ? (sd < 0 ? "descending" : "ascending") : null }, h("button", { title: sk === k ? word([k, sd]) : `Sort by ${COL[k][0]}`, "data-f": `h${k}`, onclick: () => set(key, [k, sk === k ? -sd : TEXT.has(k) ? 1 : -1]) }, COL[k][0], sk === k && ic(sd < 0 ? "down" : "up", 14)));
  const line = (r) => h("tr", { class: S.stock?.id === r.id ? "sel" : "", ...(isStock(r.id) ? { onclick: () => openStock(r) } : {}) },
    h("th", { scope: "row" }, r.cash ? h("span", { class: "who" }, h("b", null, "Cash")) : isStock(r.id) ? h("button", { class: "who", "data-f": `r${r.id}`, onclick: (e) => { e.stopPropagation(); openStock(r); } }, h("b", null, r.symbol, marks(r.id)), h("small", null, r.name !== r.symbol ? r.name : r.exchange)) : h("span", { class: "who" }, h("b", null, r.symbol), h("small", null, r.name))), h("td", { class: "c-line" }, !r.cash && spark(S.extra[r.id]?.spark)),
    cols.map((k) => { if (r.cash && k !== "mv" && k !== "weight") return h("td", { class: `c-${k}` }); const [t, s] = cell(r, k, base); return h("td", { class: `num mono c-${k} ${side(s)}` }, k === "at52" ? range52(r) : k === "price" ? h("b", { class: moved.get(r.id) || "", title: quiet(r) || null }, t, dot(r)) : t); }));
  return h("div", { class: "tablebox" }, h("table", { class: S.rows }, h("thead", null, h("tr", null, head("symbol"), h("th", { class: "c-line", scope: "col" }, "1 month"), cols.map(head))), groups.map((g) => h("tbody", null, g.name && h("tr", { class: "gr" }, h("th", { colspan: cols.length + 2, scope: "rowgroup" }, groupHead(g))), !(g.name && S.shut.has(g.name)) && g.rows.map(line)))));
}
const wide = matchMedia("(min-width: 900px)"); wide.addEventListener("change", () => draw());
// ---- groups: by sector or by country, each can be closed
function grouped(rows, base) {
  if (S.group === "none") return [{ rows }]; const m = new Map(); for (const r of rows) { const n = r.cash ? "Cash" : (S.group === "sector" ? r.sector : r.country) || "Others"; if (!m.has(n)) m.set(n, []); m.get(n).push(r); }
  const sum = (l, k) => l.reduce((a, r) => a + (r[k] || 0), 0), g = [...m].map(([name, l]) => { const mv = sum(l, "mv"), d = sum(l, "day"); return { name, rows: l, base, mv, weight: sum(l, "weight"), dayPct: mv - d > 0 ? d / (mv - d) : null, ups: l.filter((r) => r.pct > 0).length, downs: l.filter((r) => r.pct < 0).length }; });
  return g.sort((a, b) => (a.name === "Cash" ? 1 : 0) - (b.name === "Cash" ? 1 : 0) || (base ? b.mv - a.mv : b.rows.length - a.rows.length) || a.name.localeCompare(b.name));
}
function groupHead(g) { const shut = S.shut.has(g.name); return h("button", { class: "ghead", "aria-expanded": String(!shut), "data-f": `g${g.name}`, onclick: () => { if (shut) S.shut.delete(g.name); else S.shut.add(g.name); saved.set("shut", [...S.shut]); draw(); } }, ic(shut ? "right" : "down", 16), h("b", null, g.name), h("small", null, g.name === "Cash" ? "" : String(g.rows.length)), h("span", { class: "mono" }, g.base ? [share(g.weight), g.name !== "Cash" && h("i", { class: side(g.dayPct) }, pct(g.dayPct))] : [h("i", { class: "up" }, `${g.ups} up`), h("i", { class: "down" }, `${g.downs} down`)])); }
ICON.right = '<path d="M9 6l6 6-6 6"/>';
function holdingList(rows, view, key, base) {
  const g = grouped(sorted(rows, key), base); if (wide.matches) return table(g, view, key, base);
  return h("section", { class: `list ${S.rows}` }, g.map((x) => [x.name && groupHead(x), !(x.name && S.shut.has(x.name)) && x.rows.map((r) => listRow(r, view, base))]));
}
/** The views, and the Sort and Show menus, over a list. */
const tools = (views, vk, key) => h("div", { class: "tools" }, h("div", { class: "tabs", role: "group", "aria-label": "What to show" }, views.map(([k, l]) => h("button", { class: S[vk] === k ? "on" : "", "aria-pressed": String(S[vk] === k), "data-f": `v${k}`, onclick: () => set(vk, k) }, l))),
  h("div", { class: "acts" }, h("button", { class: "re", "data-f": "sort", "aria-haspopup": "dialog", onclick: () => { S.sheet = key; draw(); } }, ic("sort", 18), h("span", null, h("b", null, COL[S[key][0]]?.[0]), h("small", null, word(S[key])))), h("button", { class: "re", "data-f": "show", "aria-haspopup": "dialog", "aria-label": "Groups and row height", onclick: () => { S.sheet = "show"; draw(); } }, ic("tune", 18), h("span", { class: "lbl" }, "Show"))));
const empty = (title, text) => h("div", { class: "empty" }, h("b", null, title), h("p", null, text), h("a", { class: "btn", href: XRAYDAR, target: "_blank", rel: "noopener" }, "Open XRayDar"));

// ---- Share (Sir, 31 Dec 2026 and 1 Jan 2027): the Excel file of a portfolio (every trade and today's holdings) or of a watchlist, saved, sent by email, or sent in GQ Chat.
// An installed iPhone app cannot download, so the file goes to the Share sheet there (Save to Files, WhatsApp, Mail).
const again = (e) => e.message.replace(" Trying again by itself.", " Please try again.");
const openShare = (key, x) => { S.share = { key, id: x.id, name: x.name, step: "menu" }; draw(); };
const closeShare = () => { S.share = null; draw(); };
const step = (x) => { Object.assign(S.share, { busy: false, error: null }, x); draw(); };
async function work(run) { const X = S.share; if (X.busy) return; step({ busy: true }); try { const r = await run(); if (S.share === X) step(r); } catch (e) { if (S.share === X) step({ error: again(e) }); } }
const saveFile = () => { const X = S.share; return work(async () => {
  const { blob, name } = await call(`/api/mini/export?${X.key === "wl" ? "wl" : "id"}=${encodeURIComponent(X.id)}`, { file: true }), file = new File([blob], name, { type: blob.type });
  if (iPhone && navigator.canShare?.({ files: [file] })) return { step: "file", file };
  const a = h("a", { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000); return { step: "done", text: `Saved to your downloads: ${name}` };
}); };
const what = () => ({ [S.share.key === "wl" ? "watchlist" : "portfolio"]: S.share.id });
const mailBox = h("input", { type: "text", inputmode: "email", autocomplete: "email", autocapitalize: "none", placeholder: "name@example.com", id: "mail-to" }), noteBox = h("textarea", { rows: 3, maxlength: 1000, placeholder: "Add a note (optional)", "aria-label": "Note" });
function shareBox() {
  const X = S.share, line = (icon, t, sub, on) => h("button", { class: "opt", disabled: X.busy, "data-f": icon, onclick: on }, ic(icon), h("span", null, h("b", null, t), h("small", null, sub))), body = [];
  if (X.step === "menu") body.push(line("mail", "Email", "Send the Excel file to an email address", () => step({ step: "mail" })), line("chat", "GQ Chat", "Send it to a person or a group", () => work(async () => ({ step: "chat", url: (await call("/api/share/chat", { method: "POST", body: what() })).url }))), line("get", "Save as Excel", X.key === "wl" ? "Tickers with their prices" : "All trades and holdings of this portfolio", saveFile));
  else if (X.step === "mail") body.push(h("form", { class: "mail", onsubmit: (e) => { e.preventDefault(); work(async () => { const r = await call("/api/share/email", { method: "POST", body: { ...what(), to: mailBox.value, note: noteBox.value } }); noteBox.value = ""; return { step: "done", text: `Sent to ${r.sent.join(", ")}.${r.failed.length ? ` Not sent to ${r.failed.join(", ")}.` : ""}` }; }); } },
    h("label", { for: "mail-to" }, "Email address"), mailBox, h("small", null, "For several people, put a comma between the addresses (at most 5)."), noteBox, h("button", { class: "btn main", disabled: X.busy }, X.busy ? "Sending…" : "Send email")));
  else if (X.step === "chat") body.push(h("p", null, "The file is ready. Open GQ Chat and choose who gets it."), h("a", { class: "btn main", href: X.url, target: "_blank", rel: "noopener", onclick: () => setTimeout(closeShare, 300) }, ic("chat", 18), "Open GQ Chat"), h("small", null, "It waits there for 30 minutes."));
  else if (X.step === "file") body.push(h("p", null, "The file is ready."), h("button", { class: "btn main", onclick: async () => { try { await navigator.share({ files: [X.file] }); closeShare(); } catch (e) { if (e.name !== "AbortError") step({ step: "menu", error: "The file could not be opened. Please try again." }); } } }, ic("get", 18), "Save file"));
  else body.push(h("p", { role: "status" }, X.text), h("button", { class: "btn main", onclick: closeShare }, "Done"));
  return h("div", { class: "veil", onclick: (e) => { if (e.target === e.currentTarget) closeShare(); } }, h("section", { class: "share", role: "dialog", "aria-modal": "true", "aria-label": `Share ${X.name}` }, h("div", { class: "head" }, h("div", null, h("small", null, "Share"), h("b", null, X.name)), h("button", { class: "sq", "aria-label": "Close", onclick: closeShare }, ic("x"))), X.error && h("p", { class: "down", role: "alert" }, X.error), X.busy && X.step === "menu" && h("p", { class: "dim", role: "status" }, "Making the file…"), body));
}
let shareEl = null, shareAt = "";
function drawShare() { // drawn apart from the page: prices arriving do not disturb what is being typed
  const X = S.share, at = X ? [X.id, X.step, X.busy, X.error].join("|") : ""; if (at === shareAt && (!X || shareEl?.isConnected)) return; const was = shareEl, fresh = !shareAt; shareAt = at; shareEl = X ? shareBox() : null;
  const f = document.activeElement === mailBox ? mailBox : document.activeElement === noteBox ? noteBox : null; was?.remove(); if (shareEl) { document.body.append(shareEl); if (!fresh) shareEl.querySelector(".veil > *, .share")?.classList.add("still"); (f || (X.step === "mail" ? mailBox : shareEl.querySelector(".opt, .btn, .sq")))?.focus({ preventScroll: true }); }
}
document.addEventListener("keydown", (e) => { if (e.key !== "Escape") return; if (S.share) closeShare(); else if (S.sheet) closeSheet(); else if (S.stock) closeStock(); });
const shareBtn = (key, x) => h("button", { class: "re", "data-f": "share", onclick: () => openShare(key, x) }, ic("share", 18), "Share");
// ---- the Sort and Show menus: a sheet from the bottom on a phone, a window on a wide screen
let sheetEl = null, sheetAt = "";
const closeSheet = () => { S.sheet = null; draw(); };
function sheetBox() {
  const choice = (on, t, sub, act) => h("button", { class: "opt pickone", role: "radio", "aria-checked": String(on), onclick: act }, h("span", null, h("b", null, t), sub && h("small", null, sub)), on && ic("tick", 20)), key = S.sheet;
  const body = key === "show" ? [h("h3", null, "Group"), h("div", { role: "radiogroup", "aria-label": "Group" }, [["none", "One list"], ["sector", "By sector"], ["country", "By country"]].map(([k, l]) => choice(S.group === k, l, null, () => set("group", k)))), h("h3", null, "Rows"), h("div", { role: "radiogroup", "aria-label": "Rows" }, [["normal", "Normal", "Every stock with its figures"], ["compact", "Compact", "Shorter rows, more stocks on the screen"]].map(([k, l, t]) => choice(S.rows === k, l, t, () => set("rows", k)))), h("button", { class: "btn main", onclick: closeSheet }, "Done")]
    : [h("div", { role: "radiogroup", "aria-label": "Sort by" }, MENU[key].map((k) => h("div", { class: "pairopt" }, h("b", null, COL[k][0]), (TEXT.has(k) ? [1, -1] : [-1, 1]).map((d) => { const on = S[key][0] === k && S[key][1] === d; return h("button", { class: on ? "on" : "", role: "radio", "aria-checked": String(on), onclick: () => { S.sheet = null; set(key, [k, d]); } }, word([k, d])); }))))];
  return h("div", { class: "veil", onclick: (e) => { if (e.target === e.currentTarget) closeSheet(); } }, h("section", { class: "share", role: "dialog", "aria-modal": "true", "aria-label": key === "show" ? "Show" : "Sort by" }, h("div", { class: "head" }, h("h2", null, key === "show" ? "Show" : "Sort by"), h("button", { class: "sq", "aria-label": "Close", onclick: closeSheet }, ic("x"))), body));
}
function drawSheet() { const at = S.sheet ? [S.sheet, S.group, S.rows, S.fs].join("|") : ""; if (at === sheetAt) return; const fresh = !sheetAt, top = sheetEl?.querySelector(".share")?.scrollTop || 0; sheetAt = at; sheetEl?.remove(); sheetEl = S.sheet ? sheetBox() : null; if (!sheetEl) return; document.body.append(sheetEl); const box = sheetEl.querySelector(".share"); if (!fresh) { box.classList.add("still"); box.scrollTop = top; } (box.querySelector('[aria-checked="true"]') || box.querySelector("button")).focus({ preventScroll: true }); }

// ---- one stock: opens over the page on a phone, stays beside the list on a wide screen
const FLAG = [["red", "Red"], ["orange", "Orange"], ["green", "Green"], ["blue", "Blue"], ["violet", "Violet"]], SPANS = [["1M", 30], ["6M", 182], ["1Y", 365], ["5Y", 1830]];
function openStock(r) {
  const again_ = S.stock; S.stock = { id: r.id, row: r, span: "1Y" }; if (again_) history.replaceState({ ...history.state, stock: r.id }, ""); else history.pushState({ one: history.state?.one || null, stock: r.id }, ""); draw(); loadStock(r.id);
}
const closeStock = () => { if (history.state?.stock) history.back(); else { S.stock = null; draw(); } };
async function loadStock(id) { try { const x = await call(`/api/mini/stock?id=${id}`); if (S.stock?.id === id) { S.stock.full = x; S.stock.error = null; draw(); } } catch (e) { if (S.stock?.id === id) { S.stock.error = again(e); draw(); } } }
/** The newest quote of the open stock: the list may have read it a moment ago. */
function quoteNow() { const id = S.stock.id, rows = (S.data?.portfolios || []).flatMap((p) => p.rows), own = rows.find((r) => r.id === id), w = (S.data?.watchlists || []).flatMap((x) => x.items).find((r) => r.id === id); if (w) return w; const q = S.stock.full?.quote, n = own || S.stock.row; if (q && !own) return q; const before = S.stock.full?.before; return { ...(q || {}), ...n, pct: n.dayPct ?? n.pct ?? null, chg: n.price != null && before != null ? n.price - before : n.chg ?? null }; }
let side1 = null, sideFor = null, parts = null;
function drawStock() {
  const X = S.stock; document.documentElement.classList.toggle("locked", !!X && !roomy.matches || !!S.share || !!S.sheet); root.classList.toggle("beside", !!X);
  if (!X) { side1?.remove(); side1 = sideFor = null; return; }
  if (sideFor !== X.id || !side1?.isConnected) {
    const was = side1; sideFor = X.id; parts = { top: h("div"), line: h("div", { class: "lineholder" }), own: h("div"), facts: h("div") }; parts.note = noteForm(X.id);
    side1 = h("aside", { class: `stock ${was ? "still" : ""}`, role: roomy.matches ? "complementary" : "dialog", "aria-label": X.row.symbol }, h("div", { class: "stockbar" }, h("button", { class: "sq", "aria-label": "Close", "data-close": true, onclick: closeStock }, ic(roomy.matches ? "x" : "back")), h("b", null, X.row.symbol), h("a", { class: "re", href: `${XRAYDAR}/#/stock/${X.id}`, target: "_blank", rel: "noopener" }, "XRayDar", ic("out", 16))), h("div", { class: "stockin" }, parts.top, parts.line, parts.own, parts.facts, parts.note));
    was?.remove(); root.append(side1); if (!was) side1.querySelector("[data-close]").focus({ preventScroll: true }); X.drawn = null;
  }
  const q = quoteNow(), f = X.full, st = f?.stats || S.extra[X.id];
  parts.top.replaceChildren(h("small", null, [q.name !== q.symbol && q.name, q.exchange].filter(Boolean).join(", ")), h("div", { class: "big mono" }, q.price == null ? "No price yet" : `${sym(q.ccy)}${num(q.price, q.ccy)}`), h("div", { class: `change mono ${side(q.pct)}` }, q.pct == null ? "" : `${signed(q.chg, q.ccy)} (${pct(q.pct)}) ${q.live || q.delayed || !q.date ? "today" : `on ${day(q.date)}`}`), h("small", null, q.live ? "Live price" : q.delayed ? "Delayed price, up to 20 minutes behind" : q.date ? `Closing price of ${day(q.date)}` : ""));
  const key = `${X.span}|${f ? f.vals.length : X.error || "wait"}|${f?.vals.at(-1)}`; if (X.drawn !== key) { X.drawn = key; parts.line.replaceChildren(...stockLine(X, f, q)); }
  const mine = (S.data?.portfolios || []).map((p) => [p, p.rows.find((r) => r.id === X.id)]).filter(([, r]) => r);
  parts.own.replaceChildren(...mine.map(([p, r]) => h("section", { class: "block" }, h("h3", null, `In ${p.name}`), h("dl", null, [["Quantity", "qty"], ["Buy price", "avg"], ["Value", "mv"], ["Share", "weight"], ["Today", "day"], ["Profit", "open"]].map(([l, k]) => { const [t, s] = cell(r, k, p.ccy); return h("div", null, h("dt", null, l), h("dd", { class: `mono ${side(s)}` }, t, k === "open" && r.openPct != null && h("small", { class: `mono ${side(s)}` }, ` ${pct(r.openPct)}`))); })))));
  const R = { ...q, id: X.id }, facts = [["1 week", "w1"], ["1 month", "m1"], ["6 months", "m6"], ["1 year", "y1"], ["Company size", "cap"], ["P/E", "pe"], ["ROE", "roe"]], was = S.extra[X.id]; if (st) S.extra[X.id] = st;
  const range = (t, lo, hi) => h("div", { class: "ranges" }, h("small", null, t), rangeBar(lo, hi, q.price), h("div", { class: "ends mono" }, h("span", null, `${sym(q.ccy)}${num(lo, q.ccy)}`), h("span", null, `${sym(q.ccy)}${num(hi, q.ccy)}`)));
  parts.facts.replaceChildren(h("section", { class: "block" }, h("h3", null, "Key figures"), q.price != null && f?.day && f.day.hi > f.day.lo && range(`Lowest and highest of ${day(q.date)}`, Math.min(f.day.lo, q.price), Math.max(f.day.hi, q.price)), q.price != null && st?.hi > st?.lo && range(st.whole ? "Lowest and highest in 52 weeks" : "Lowest and highest since the first price", Math.min(st.lo, q.price), Math.max(st.hi, q.price)),
    h("dl", null, facts.map(([l, k]) => { const [t, s] = cell(R, k); return h("div", null, h("dt", null, l), h("dd", { class: `mono ${side(s)}` }, t)); }), (q.sector || X.row.sector) && h("div", null, h("dt", null, "Sector"), h("dd", null, q.sector || X.row.sector)), f?.industry && h("div", null, h("dt", null, "Industry"), h("dd", null, f.industry))))); if (!was && !st) delete S.extra[X.id];
}
const roomy = matchMedia("(min-width: 1100px)"); roomy.addEventListener("change", () => { sideFor = null; draw(); });
const spanSeg = (list, on, act) => h("div", { class: "spans", role: "group", "aria-label": "Period" }, list.map((k) => h("button", { class: k === on ? "on" : "", "aria-pressed": String(k === on), onclick: () => act(k) }, k)));
const longDay = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/** The part of a dated line inside the last `days` days, one point before it included so that the change is measured from there. */
function within(dates, vals, days) { const n = dates.length; if (!days) return [dates, vals]; const from = new Date(Date.parse(`${dates[n - 1]}T00:00:00Z`) - days * 864e5).toISOString().slice(0, 10); let i = dates.findIndex((d) => d > from); i = Math.max(0, i - 1); return [dates.slice(i), vals.slice(i)]; }
function stockLine(X, f, q) {
  if (!f) return [h("p", { class: X.error ? "down" : "dim chartwait" }, X.error || "Loading the chart…"), X.error && h("button", { class: "re", onclick: () => { X.error = null; draw(); loadStock(X.id); } }, "Try again")].filter(Boolean);
  if (f.vals.length < 2) return [h("p", { class: "dim" }, "No price history for a chart.")];
  const [dates, vals] = within(f.dates, f.vals, SPANS.find(([k]) => k === X.span)[1]), told = h("div", { class: "told mono" }), full = () => { const g = vals.at(-1) / vals[0] - 1; told.replaceChildren(h("span", { class: side(g) }, pct(g)), ` since ${longDay(dates[0])}`); }; full();
  return [told, bigLine({ dates, vals, base: vals[0], label: `Price of ${X.row.symbol} since ${longDay(dates[0])}`, dateText: longDay, read: (i) => { if (i == null) return full(); told.replaceChildren(h("b", null, `${sym(q.ccy)}${num(vals[i], q.ccy)}`), ` on ${longDay(dates[i])}`); } }), spanSeg(SPANS.map(([k]) => k), X.span, (k) => { X.span = k; draw(); })];
}
function noteForm(id) {
  const n = flagOf(id); let flag = n.flag || null; const text = h("textarea", { rows: 2, maxlength: 500, placeholder: "For example: check the results in January", "aria-label": "Note" }), msg = h("small", { role: "status" }), flags = h("div", { class: "flags", role: "group", "aria-label": "Flag" }); text.value = n.note || "";
  const save = async () => { msg.className = ""; msg.textContent = "Saving…"; try { const x = await call("/api/mini/note", { method: "PUT", body: { id, flag, note: text.value } }); S.data.notes = x.notes; msg.textContent = "Saved"; draw(); } catch (e) { msg.className = "down"; msg.textContent = `Not saved. ${again(e)}`; } };
  const paint = () => flags.replaceChildren(...FLAG.map(([k, l]) => h("button", { type: "button", class: `flagb ${k}`, "aria-pressed": String(flag === k), "aria-label": `${l} flag`, title: l, onclick: () => { flag = flag === k ? null : k; paint(); save(); } }, h("i", { class: `flag ${k}` })))); paint();
  return h("form", { class: "block notes", onsubmit: (e) => { e.preventDefault(); save(); } }, h("h3", null, "My flag and note"), flags, text, h("div", { class: "saverow" }, h("button", { class: "re" }, "Save note"), msg));
}
// ---- the growth line on top of a portfolio. The same node is kept while nothing in it changes, so a finger on it is not disturbed by new prices.
let heroKey = "", heroEl = null;
const benchOf = (p) => p.bench?.find((x) => x.id === S.vs) || p.bench?.[0] || null, ahead = (p) => { const b = benchOf(p); return p.twr != null && b?.ret != null ? p.twr - b.ret : null; };
function growthLine(p) {
  const g = S.growth.get(p.id), on = benchOf(p); growthOf(p.id); const key = `${p.id}|${S.span}|${on?.id}|${g?.dates?.length ?? "wait"}|${g?.at}|${g?.failed}`; if (key === heroKey && heroEl) return heroEl; heroKey = key;
  if (!g?.dates) return (heroEl = h("div", { class: "growth" }, h("p", { class: "dim chartwait" }, "Loading the chart…"))); if (g.dates.length < 2) return (heroEl = h("div", { class: "growth" }, h("p", { class: "dim" }, g.failed ? "The chart could not be loaded. It is tried again by itself." : "The chart starts when there are two days of prices.")));
  const spans = { "1M": 30, "6M": 182, "1Y": 365, All: 0 }, [dates, vals] = within(g.dates, g.vals, spans[S.span] ?? 0), base = vals.length === g.vals.length ? 1 : vals[0]; // the whole time: from the price paid, so it is the same figure as the TWR below
  const raw = (g.bench || []).find((x) => x.id === on?.id)?.vals.slice(-vals.length), other = raw && raw.every((v) => v != null) ? raw.map((v) => (v / raw[0]) * base) : null, told = h("div", { class: "told mono" });
  const tell = (i, when) => { const v = vals[i] / base - 1, o = other && other[i] / base - 1; told.replaceChildren(h("div", { class: "keys" }, h("div", null, h("i", { class: `key ${side(vals.at(-1) - base)}` }), "Portfolio ", h("span", { class: side(v) }, pct(v))), other && h("div", null, h("i", { class: "key o" }), `${on.name} `, h("span", { class: side(o) }, pct(o)))), h("div", null, when)); }, full = () => tell(vals.length - 1, `Since ${longDay(dates[0])}`); full();
  return (heroEl = h("div", { class: "growth" }, told, bigLine({ dates, vals, base, other, label: `Growth of ${p.name}${other ? ` and ${on.name}` : ""} since ${longDay(dates[0])}`, dateText: longDay, read: (i) => (i == null ? full() : tell(i, `On ${longDay(dates[i])}`)) }), spanSeg(Object.keys(spans), spans[S.span] == null ? "All" : S.span, (k) => set("span", k)),
    p.bench?.length > 1 && h("div", { class: "versus" }, h("small", null, "Against"), h("div", { class: "spans", role: "group", "aria-label": "Measured against" }, p.bench.map((x) => h("button", { class: x === on ? "on" : "", "aria-pressed": String(x === on), onclick: () => set("vs", x.id) }, x.name))))));
}
function portfolioPage() {
  const all = S.data.portfolios; if (!all.length) return empty("No portfolio yet", "Add one in XRayDar, under Your Portfolio Manager. You can type the trades or load a broker's file. It shows here by itself.");
  const one = (x) => h("small", { class: `mono ${side(x.dayPct)}` }, pct(x.dayPct));
  if (all.length > 1 && !S.one.pf) return tiles("pf", all, (x) => [h("span", { class: "mono v" }, money(x.value, x.ccy)), h("span", { class: `mono chg ${side(x.day)}` }, pct(x.dayPct), h("small", null, " today")), h("dl", { class: "mini" }, h("div", null, h("dt", null, "Profit"), h("dd", { class: `mono ${side(x.total)}` }, gain(x.total, x.ccy))), h("div", null, h("dt", null, "TWR"), h("dd", { class: `mono ${side(x.twr)}` }, pct(x.twr))), x.xirr && h("div", null, h("dt", null, "XIRR"), h("dd", { class: `mono ${side(x.xirr.period)}` }, pct(x.xirr.period))), ahead(x) != null && h("div", null, h("dt", null, `vs ${benchOf(x).name}`), h("dd", { class: `mono ${side(ahead(x))}` }, pct(ahead(x)))))]);
  const p = all.find((x) => x.id === S.pf) || all[0], fact = (t, v, s, sub) => h("div", null, h("dt", null, t), h("dd", { class: `mono ${side(s)}` }, v), sub && h("dd", { class: "sub mono" }, sub));
  return [picker("pf", all, p, one),
    h("section", { class: "hero" }, h("div", { class: "sumline" }, h("div", null, h("small", null, `Total value in ${p.ccy}`), h("div", { class: "big mono", style: { fontSize: `min(calc(clamp(33px, 10vw, 46px) * var(--fs, 1)), ${(165 / Math.max(8, money(p.value, p.ccy).length)).toFixed(1)}vw)` } }, money(p.value, p.ccy)), h("div", { class: `change mono ${side(p.day)}` }, `${gain(p.day, p.ccy)} (${pct(p.dayPct)}) today`)), shareBtn("pf", p)),
      h("div", { class: "herogrid" }, growthLine(p), h("dl", { class: "factlist" },
        fact("TWR", pct(p.twr), p.twr, p.twr != null && p.since ? `Since ${day(p.since)} ${p.since.slice(0, 4)}` : null), fact("XIRR", pct(p.xirr?.period), p.xirr?.period, p.xirr ? (p.xirr.yearly != null ? `${pct(p.xirr.yearly)} a year` : `For ${p.xirr.days} days, not per year`) : null),
        ahead(p) != null && fact(`vs ${benchOf(p).name}`, pct(ahead(p)), ahead(p), `TWR less the index (${pct(benchOf(p).ret)})`), fact("Total Profit / Loss", gain(p.total, p.ccy), p.total, "Sold and open together"), fact("Open Profit / Loss", gain(p.open, p.ccy), p.open, pct(p.openPct)), fact("Invested", money(p.cost, p.ccy)), p.cash != null && fact("Cash", money(p.cash, p.ccy), null, p.value > 0 ? `${((p.cash / p.value) * 100).toFixed(1)}% of value` : null))),
      p.noDeposit && h("small", null, "Shares only: no cash deposit is entered for this portfolio in XRayDar."),
      p.unpriced > 0 && h("small", { class: "down" }, `${p.unpriced} holding${p.unpriced > 1 ? "s have" : " has"} no price and ${p.unpriced > 1 ? "are" : "is"} not in the value.`)),
    h("h2", { class: "over" }, "Holdings", h("small", null, ` ${p.rows.filter((r) => !r.cash).length}`)),
    p.rows.length ? [tools([["own", "My holding"], ["perf", "Returns"], ["key", "Key figures"]], "view", "pfSort"), holdingList(p.rows, S.view, "pfSort", p.ccy)] : h("p", { class: "dim" }, "No open holdings.")];
}
function watchPage() {
  const all = S.data.watchlists; if (!all.length) return empty("No watchlist yet", "Make one in XRayDar, under Watchlists. It shows here by itself.");
  const ups = (x) => x.items.filter((r) => r.pct > 0).length, downs = (x) => x.items.filter((r) => r.pct < 0).length, upDown = (x) => h("small", { class: "mono" }, h("span", { class: "up" }, `${ups(x)} up`), ", ", h("span", { class: "down" }, `${downs(x)} down`)), breadth = (x) => { const n = ups(x) + downs(x); return n > 0 && h("span", { class: "breadth", "aria-hidden": "true" }, h("i", { class: "up", style: { flexGrow: String(ups(x)) } }), h("i", { class: "down", style: { flexGrow: String(downs(x)) } })); };
  if (all.length > 1 && !S.one.wl) return tiles("wl", all, (x) => [h("span", { class: "mono v" }, String(x.items.length), h("small", null, " tickers")), breadth(x), upDown(x)]);
  const w = all.find((x) => x.id === S.wl) || all[0];
  return [picker("wl", all, w, upDown), h("div", { class: "sumline watch" }, h("div", null, h("h2", null, `${w.items.length} ticker${w.items.length === 1 ? "" : "s"}`), upDown(w), breadth(w)), w.items.length > 0 && shareBtn("wl", w)),
    w.items.length ? [tools([["price", "Price"], ["perf", "Returns"], ["key", "Key figures"]], "wview", "wlSort"), holdingList(w.items, S.wview, "wlSort", null)] : h("p", { class: "dim" }, "This list is empty.")];
}
let typing = null;
const box = h("input", { type: "search", placeholder: "Search by name, ticker or ISIN", "aria-label": "Search any stock, ETF or index", autocomplete: "off", oninput: (e) => { S.q = e.target.value.trim(); clearTimeout(typing); if (S.q.length < 2) { S.found = null; return drawMain(); } typing = setTimeout(search, 350); } });
async function search() { const q = S.q; try { const r = await call(`/api/mini/search?q=${encodeURIComponent(q)}`); if (q === S.q) S.found = r.items; } catch (e) { if (q === S.q) S.found = e.message; } drawMain(); }
const foundList = () => h("section", { class: "list" }, typeof S.found === "string" ? h("p", { class: "pad down" }, S.found) : S.found.length ? S.found.map((r) => listRow(r, "price", null)) : h("p", { class: "pad dim" }, "Nothing found for that name."));

// ---- the frame
let main = null, state = null;
const TABS = [["pf", "Portfolio"], ["wl", "Watchlist"]];
const isLight = () => (S.theme || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")) === "light";
const modeBtn = h("button", { onclick: () => { S.menu = false; set("theme", isLight() ? "dark" : "light"); } });
// the text size, on top of every page (Sir, 1 Jan 2027); kept on this phone
const SIZES = [0.85, 0.92, 1, 1.1, 1.2, 1.32, 1.45], sizeAt = () => (SIZES[S.fs] ? S.fs : 2), smaller = h("button", { "aria-label": "Smaller text", title: "Smaller text", onclick: () => set("fs", Math.max(0, sizeAt() - 1)) }, "A−"), larger = h("button", { "aria-label": "Larger text", title: "Larger text", onclick: () => set("fs", Math.min(SIZES.length - 1, sizeAt() + 1)) }, "A+"), sizer = h("div", { class: "sizer", role: "group", "aria-label": "Text size" }, smaller, larger);
const applySize = () => { document.documentElement.style.setProperty("--fs", String(SIZES[sizeAt()])); document.documentElement.classList.toggle("large", SIZES[sizeAt()] >= 1.3); smaller.disabled = sizeAt() === 0; larger.disabled = sizeAt() === SIZES.length - 1; };
const againBtn = h("button", { class: "sq spin", "aria-label": "Read the prices again", title: "Read the prices again", onclick: refresh }, ic("again", 20));
const moreBtn = h("button", { class: "sq", "aria-label": "Menu", "aria-expanded": "false", onclick: () => { S.menu = !S.menu; draw(); } }, ic("more")), getBtn = h("button", { onclick: () => { S.menu = false; install(); } }, "Install app"), sheet = h("div", { class: "sheet list" }, getBtn, modeBtn, h("button", { onclick: () => { if (confirm("Sign out of XRDinvesting on this device?")) signOut(); } }, "Sign out"));
document.addEventListener("click", (e) => { if ((S.menu && !e.target.closest("header")) || (S.pick && !e.target.closest(".pick"))) { if (!e.target.isConnected) return; S.menu = S.pick = false; draw(); } });
matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => applyTheme());
const applyTheme = () => { modeBtn.textContent = isLight() ? "Dark mode" : "Light mode"; if (S.theme) document.documentElement.dataset.theme = S.theme; else delete document.documentElement.dataset.theme; };
function draw() {
  applyTheme(); applySize(); drawShare(); drawSheet();
  if (S.how) { main = null; return root.replaceChildren(installPage()); }
  if (!S.session) { main = null; side1 = sideFor = null; root.classList.remove("beside"); document.documentElement.classList.remove("locked"); return root.replaceChildren(loginPage()); }
  if (!main) {
    main = h("main"); state = h("small");
    root.replaceChildren(h("header", null, h("div", null, h("b", null, "XRDinvesting"), state), againBtn, sizer, moreBtn, sheet), main, h("nav", null, TABS.map(([k, l]) => h("button", { "data-tab": k, onclick: () => { S.pick = S.menu = false; if (S.stock) { S.stock = null; history.replaceState({ one: S.one[k] ? k : null }, ""); } if (S.move) { S.move = null; draw(); } const again = S.tab === k; if (again && S.one[k]) return allTiles(); set("tab", k); scrollTo(0, 0); } }, ic(k), l))));
  }
  sheet.hidden = !S.menu; moreBtn.setAttribute("aria-expanded", String(S.menu)); getBtn.hidden = standalone();
  const d = S.data, late = d && (d.portfolios.some((p) => p.rows.some((r) => r.delayed)) || d.watchlists.some((w) => w.items.some((r) => r.delayed))), live = Object.entries(d?.markets || {}).filter(([, m]) => m?.live).map(([k]) => (k === "IN" ? "India" : "US"));
  state.className = S.error ? "down" : ""; state.textContent = S.error || (!d ? "Loading…" : `${live.length ? "Live" : late ? "Delayed" : "Closing prices"}, updated ${new Date(d.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`); state.title = live.length ? `${live.join(" and ")} live${late ? ", other markets up to 20 minutes behind" : ""}` : ""; state.classList.toggle("islive", !S.error && live.length > 0);
  for (const b of root.querySelectorAll("nav button")) { const on = b.dataset.tab === S.tab; b.className = on ? "on" : ""; b.setAttribute("aria-current", on ? "page" : "false"); }
  againBtn.classList.toggle("on", !!S.spin); drawMain(); drawStock();
}
function drawMain() {
  if (!main) return; markMoves(); if (!S.data) return main.replaceChildren(h("p", { class: "pad dim" }, S.error || "Loading your portfolios…"));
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

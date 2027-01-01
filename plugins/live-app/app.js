// XRDinvesting: your portfolios and watchlists, with their prices, from XRayDar. Every figure is worked out by the XRayDar server; this file only draws it.
const XRAYDAR = "https://gq-xraydar.vercel.app";
const root = document.getElementById("app");
const saved = { get: (k, d = null) => { try { return JSON.parse(localStorage.getItem(`xl.${k}`)) ?? d; } catch { return d; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(`xl.${k}`) : localStorage.setItem(`xl.${k}`, JSON.stringify(v)); } catch { /* private window */ } } };
const S = { tab: saved.get("tab") === "wl" ? "wl" : "pf", pf: saved.get("pf"), wl: saved.get("wl"), pfSort: saved.get("pfSort", ["mv", -1]), wlSort: saved.get("wlSort", ["own", 1]), fs: saved.get("fs", 2), theme: saved.get("theme"), session: saved.get("session"), data: null, error: null, q: "", found: null, last: new Map(), menu: false, pick: false, move: null, one: { pf: false, wl: false } };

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
function signOut() { S.session = null; S.share = null; S.move = null; S.data = null; S.error = null; S.found = null; saved.set("session", null); clearTimeout(timer); draw(); }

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
ICON.share = '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 10.5l6.8-4M8.6 13.5l6.8 4"/>'; ICON.mail = '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>'; ICON.chat = '<path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z"/>'; ICON.x = '<path d="M6 6l12 12M18 6L6 18"/>';
const ic = (k, n = 22) => { const e = h("span", { class: "ic" }); e.innerHTML = `<svg viewBox="0 0 24 24" width="${n}" height="${n}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`; return e; };
// Many portfolios (Sir, 29 Dec 2026): all of them first as tiles, two in a row; a tap opens one. Inside one, "My portfolios" drops down the numbered list.
// The phone's own Back button goes from one portfolio back to the tiles.
const WORD = { pf: "My portfolios", wl: "My watchlists" };
function open(key, id) { const first = !S.one[key]; S.pick = false; S.one[key] = true; S[key] = id; saved.set(key, id); if (first) history.pushState({ one: key }, ""); draw(); scrollTo(0, 0); }
const allTiles = () => { if (history.state?.one) history.back(); else { S.one[S.tab] = false; S.pick = false; draw(); } };
window.addEventListener("popstate", () => { S.pick = false; S.move = null; S.share = null; S.menu = false; S.one = { pf: false, wl: false }; draw(); scrollTo(0, 0); });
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
// ---- sorting (Sir, 1 Jan 2027): one list of what to sort by, and a button that turns it round. The choice stays on this phone; a figure that is missing always stands last.
const SORTS = { pfSort: [["mv", "Value"], ["dayPct", "Today %"], ["day", "Today amount"], ["openPct", "Profit %"], ["open", "Profit amount"], ["price", "Price"], ["symbol", "Name"]], wlSort: [["own", "My order"], ["pct", "Change %"], ["chg", "Change amount"], ["price", "Price"], ["symbol", "Name"]] };
function sorted(list, key) {
  const [k, d] = S[key]; if (k === "own") return d < 0 ? [...list].reverse() : list;
  return [...list].sort((a, b) => { if (!a.cash !== !b.cash) return a.cash ? 1 : -1; const x = a[k], y = b[k]; if (x == null || y == null) return (x == null) - (y == null); return d * (typeof x === "string" ? x.localeCompare(y) : x - y); });
}
function sortBar(key) {
  const [k, d] = S[key], word = k === "symbol" ? (d > 0 ? "A to Z" : "Z to A") : k === "own" ? (d > 0 ? "First to last" : "Last to first") : d < 0 ? "High to low" : "Low to high";
  const pick = h("select", { "aria-label": "Sort by", "data-f": "sort", onchange: (e) => set(key, [e.target.value, e.target.value === "symbol" || e.target.value === "own" ? 1 : -1]) }, SORTS[key].map(([v, l]) => h("option", { value: v, selected: v === k }, l)));
  return h("div", { class: "sort" }, h("label", null, h("small", null, "Sort by"), pick), h("button", { class: "re", "data-f": "dir", "aria-label": `${word}. Turn round`, onclick: () => set(key, [k, -d]) }, ic("move", 18), word));
}
const dot = (r) => r.live ? h("i", { class: "dot", title: "Live price" }) : r.delayed ? h("i", { class: "dot late", title: "Yahoo Finance, up to 20 minutes behind" }) : null;
function price(r) { // a price that has just changed is lit for a moment
  const k = r.id, was = S.last.get(k); if (r.price != null) S.last.set(k, r.price);
  const move = was != null && r.price != null && was !== r.price ? (r.price > was ? " flash-up" : " flash-down") : "";
  return h("b", { class: `mono px${move}` }, r.price == null ? "—" : `${sym(r.ccy)}${num(r.price, r.ccy)}`, dot(r));
}
const isStock = (id) => /^[0-9a-f-]{36}$/i.test(id || "");
const row = (r, left, right, foot) => h(isStock(r.id) ? "a" : "div", { class: "row", ...(isStock(r.id) ? { href: `${XRAYDAR}/#/stock/${r.id}`, target: "_blank", rel: "noopener" } : {}) }, h("span", { class: "l" }, left), h("span", { class: "r" }, right), foot && h("span", { class: "foot" }, foot.map(([l, v, sub, sign]) => h("span", null, h("small", null, l), h("b", { class: `mono ${side(sign)}` }, v), sub && h("small", { class: `mono ${side(sign)}` }, sub)))));
const quoteRow = (r) => row(r, [h("b", { class: "nm" }, r.symbol), h("small", null, [r.name !== r.symbol && r.name, r.exchange].filter(Boolean).join(" · "))], [price(r), h("span", { class: `mono chg ${side(r.pct)}` }, r.pct == null ? "No price yet" : `${r.chg > 0 ? "+" : r.chg < 0 ? "−" : ""}${num(r.chg, r.ccy)} (${pct(r.pct)})`), !r.live && !r.delayed && r.date && h("small", { class: "dim" }, `Close ${day(r.date)}`)]);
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
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && S.share) closeShare(); });
const shareBtn = (key, x) => h("button", { class: "btn line share-go", "data-f": "share", onclick: () => openShare(key, x) }, ic("share", 18), "Share or save");
function portfolioPage() {
  const all = S.data.portfolios; if (!all.length) return empty("No portfolio yet", "Add one in XRayDar, under Your Portfolio Manager. It shows here by itself.");
  const one = (x) => h("small", { class: `mono ${side(x.dayPct)}` }, pct(x.dayPct));
  if (all.length > 1 && !S.one.pf) return tiles("pf", all, (x) => [h("span", { class: "mono v" }, money(x.value, x.ccy)), h("small", { class: `mono ${side(x.day)}` }, `Today ${pct(x.dayPct)}`), h("small", { class: `mono ${side(x.total)}` }, `Profit ${gain(x.total, x.ccy)}`), h("small", { class: `mono ${side(x.twr)}` }, `TWR ${pct(x.twr)}`)]);
  const p = all.find((x) => x.id === S.pf) || all[0];
  return [picker("pf", all, p, one),
    h("section", { class: "sum" }, h("small", null, `Value in ${p.ccy}`), h("div", { class: "big mono" }, money(p.value, p.ccy)),
      h("div", { class: "pair" }, h("div", null, h("small", null, "Today"), h("b", { class: `mono ${side(p.day)}` }, gain(p.day, p.ccy)), h("small", { class: `mono ${side(p.day)}` }, pct(p.dayPct))), h("div", null, h("small", null, "Total Profit / Loss"), h("b", { class: `mono ${side(p.total)}` }, gain(p.total, p.ccy)), h("small", null, "Sold and open together")),
        h("div", null, h("small", null, "TWR Return"), h("b", { class: `mono ${side(p.twr)}` }, pct(p.twr)), p.twr != null && p.since && h("small", null, `Since ${day(p.since)} ${p.since.slice(0, 4)}`)),
        h("div", null, h("small", null, "Invested"), h("b", { class: "mono" }, money(p.cost, p.ccy))), p.cash != null && h("div", null, h("small", null, "Cash"), h("b", { class: "mono" }, money(p.cash, p.ccy)), p.value > 0 && h("small", { class: "mono" }, `${((p.cash / p.value) * 100).toFixed(1)}% of value`)),
        h("div", null, h("small", null, "Open Profit / Loss"), h("b", { class: `mono ${side(p.open)}` }, gain(p.open, p.ccy)), h("small", { class: `mono ${side(p.open)}` }, pct(p.openPct)))),
      p.noDeposit && h("small", null, "Shares only: no cash deposit is entered for this portfolio in XRayDar."),
      p.unpriced > 0 && h("small", { class: "down" }, `${p.unpriced} holding${p.unpriced > 1 ? "s have" : " has"} no price and ${p.unpriced > 1 ? "are" : "is"} not in the value.`)),
    shareBtn("pf", p),
    h("div", { class: "bar" }, h("h2", null, "Holdings", h("small", null, ` ${p.rows.filter((r) => !r.cash).length}`)), p.rows.length > 1 && sortBar("pfSort")),
    h("section", { class: "list" }, p.rows.length ? sorted(p.rows, "pfSort").map((r) => r.cash ? row(r, [h("b", { class: "nm" }, "Cash"), h("small", null, "Balance")], [h("b", { class: "mono px" }, money(r.mv, p.ccy)), h("small", { class: "dim" }, r.weight == null ? "" : `${(r.weight * 100).toFixed(1)}% of total`)])
      : row(r, [h("b", { class: "nm" }, r.symbol), h("small", null, r.name), h("small", { class: "mono" }, `${num(r.qty, r.ccy, Number.isInteger(r.qty) ? 0 : 3)} at ${num(r.avg, r.ccy)}`)], [price(r), h("span", { class: `mono chg ${side(r.dayPct)}` }, pct(r.dayPct)), !r.live && !r.delayed && r.date && h("small", null, `Close ${day(r.date)}`)],
        [["Value", money(r.mv, p.ccy), r.weight == null ? "" : `${(r.weight * 100).toFixed(1)}%`], ["Today", gain(r.day, p.ccy), "", r.day], ["Profit", gain(r.open, p.ccy), r.openPct == null ? "" : pct(r.openPct), r.open]])) : h("p", { class: "pad dim" }, "No open holdings."))];
}
function watchPage() {
  const all = S.data.watchlists; if (!all.length) return empty("No watchlist yet", "Make one in XRayDar, under Watchlists. It shows here by itself.");
  const ups = (x) => x.items.filter((r) => r.pct > 0).length, downs = (x) => x.items.filter((r) => r.pct < 0).length, upDown = (x) => h("small", { class: "mono" }, h("span", { class: "up" }, `${ups(x)} up`), " · ", h("span", { class: "down" }, `${downs(x)} down`));
  if (all.length > 1 && !S.one.wl) return tiles("wl", all, (x) => [h("small", null, `${x.items.length} tickers`), upDown(x)]);
  const w = all.find((x) => x.id === S.wl) || all[0], items = sorted(w.items, "wlSort");
  return [picker("wl", all, w, upDown), h("div", { class: "bar" }, h("h2", null, "Tickers", h("small", null, ` ${items.length}  `), upDown(w)), items.length > 1 && sortBar("wlSort")),
    h("section", { class: "list" }, items.length ? items.map(quoteRow) : h("p", { class: "pad dim" }, "This list is empty.")), items.length > 0 && shareBtn("wl", w)];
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
// the text size, on top of every page (Sir, 1 Jan 2027); kept on this phone
const SIZES = [0.85, 0.92, 1, 1.1, 1.2, 1.32, 1.45], sizeAt = () => (SIZES[S.fs] ? S.fs : 2), smaller = h("button", { "aria-label": "Smaller text", title: "Smaller text", onclick: () => set("fs", Math.max(0, sizeAt() - 1)) }, "A−"), larger = h("button", { "aria-label": "Larger text", title: "Larger text", onclick: () => set("fs", Math.min(SIZES.length - 1, sizeAt() + 1)) }, "A+"), sizer = h("div", { class: "sizer", role: "group", "aria-label": "Text size" }, smaller, larger);
const applySize = () => { document.documentElement.style.setProperty("--fs", String(SIZES[sizeAt()])); smaller.disabled = sizeAt() === 0; larger.disabled = sizeAt() === SIZES.length - 1; };
const moreBtn = h("button", { class: "sq", "aria-label": "Menu", "aria-expanded": "false", onclick: () => { S.menu = !S.menu; draw(); } }, ic("more")), getBtn = h("button", { onclick: () => { S.menu = false; install(); } }, "Install app"), sheet = h("div", { class: "sheet list" }, getBtn, modeBtn, h("button", { onclick: () => { if (confirm("Sign out of XRDinvesting on this device?")) signOut(); } }, "Sign out"));
document.addEventListener("click", (e) => { if ((S.menu && !e.target.closest("header")) || (S.pick && !e.target.closest(".pick"))) { if (!e.target.isConnected) return; S.menu = S.pick = false; draw(); } });
matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => applyTheme());
const applyTheme = () => { modeBtn.textContent = isLight() ? "Dark mode" : "Light mode"; if (S.theme) document.documentElement.dataset.theme = S.theme; else delete document.documentElement.dataset.theme; };
function draw() {
  applyTheme(); applySize(); drawShare();
  if (S.how) { main = null; return root.replaceChildren(installPage()); }
  if (!S.session) { main = null; return root.replaceChildren(loginPage()); }
  if (!main) {
    main = h("main"); state = h("small");
    root.replaceChildren(h("header", null, h("div", null, h("b", null, "XRDinvesting"), state), sizer, moreBtn, sheet), main, h("nav", null, TABS.map(([k, l]) => h("button", { "data-tab": k, onclick: () => { S.pick = S.menu = false; if (S.move) { S.move = null; draw(); } const again = S.tab === k; if (again && S.one[k]) return allTiles(); set("tab", k); scrollTo(0, 0); } }, ic(k), l))));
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

// XRDinvesting: your portfolios and watchlists, with their prices, from XRayDar. Every figure is worked out by the XRayDar server; this file only draws it.
const XRAYDAR = "https://gq-xraydar.vercel.app";
const root = document.getElementById("app");
const saved = { get: (k, d = null) => { try { return JSON.parse(localStorage.getItem(`xl.${k}`)) ?? d; } catch { return d; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(`xl.${k}`) : localStorage.setItem(`xl.${k}`, JSON.stringify(v)); } catch { /* private window */ } } };
const S = { tab: saved.get("tab") === "wl" ? "wl" : "pf", pf: saved.get("pf"), wl: saved.get("wl"), mode: saved.get("mode", "day"), sort: saved.get("sort", "list"), theme: saved.get("theme"), session: saved.get("session"), data: null, error: null, q: "", found: null, last: new Map() };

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
async function call(path, { method = "GET", body, again = true, open = false } = {}) {
  if (!open && S.session && S.session.until < Date.now() + 60_000) await renew();
  let r; try { r = await fetch(path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(open ? {} : { authorization: `Bearer ${S.session?.access}` }) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30_000) }); } catch { throw new Error("No connection. Trying again by itself."); }
  if (r.status === 401 && !open && again) { await renew(); return call(path, { method, body, again: false }); }
  const j = await r.json().catch(() => null);
  if (!r.ok) { if (r.status === 401 && !open) signOut(); throw new Error(j?.error || j?.detail || "The server did not answer. Trying again by itself."); }
  return j;
}
const keep = (t) => { S.session = { access: t.access_token, refresh: t.refresh_token, until: Date.now() + (t.expires_in || 3600) * 1000 }; saved.set("session", S.session); };
function renew() {
  refreshing ||= (async () => { try { keep(await call("/api/auth/app-refresh", { method: "POST", body: { refresh_token: S.session?.refresh }, open: true })); } catch (e) { if (/sign in/i.test(e.message)) signOut(); throw e; } finally { refreshing = null; } })();
  return refreshing;
}
function signOut() { S.session = null; S.data = null; S.error = null; S.found = null; saved.set("session", null); clearTimeout(timer); draw(); }

// ---- reading again: every 5 seconds while a market is open, every minute otherwise, never while the app is hidden
let timer = null, busy = false;
async function load() {
  if (!S.session || busy || document.hidden) return; busy = true; clearTimeout(timer);
  try { S.data = await call("/api/mini"); S.error = null; } catch (e) { S.error = e.message; } finally { busy = false; }
  if (!S.session) return; draw();
  timer = setTimeout(load, S.error || Object.values(S.data?.markets || {}).some((m) => m?.open || m?.live) ? 5000 : 60_000);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
window.addEventListener("online", load);

// ---- pieces
const set = (k, v) => { S[k] = v; saved.set(k, v); draw(); };
const chips = (list, on, key) => list.length > 1 && h("div", { class: "chips", role: "tablist" }, list.map((x) => h("button", { class: x.id === on ? "chip on" : "chip", role: "tab", "aria-selected": String(x.id === on), onclick: () => set(key, x.id) }, x.name)));
const seg = (opts, on, key) => h("div", { class: "seg" }, opts.map(([k, l]) => h("button", { class: k === on ? "on" : "", "aria-pressed": String(k === on), onclick: () => set(key, k) }, l)));
const dot = (r) => r.live ? h("i", { class: "dot", title: "Live price" }) : null;
function price(r) { // a price that has just changed is lit for a moment
  const k = r.id, was = S.last.get(k); if (r.price != null) S.last.set(k, r.price);
  const move = was != null && r.price != null && was !== r.price ? (r.price > was ? " flash-up" : " flash-down") : "";
  return h("b", { class: `mono${move}` }, r.price == null ? "—" : `${sym(r.ccy)}${num(r.price, r.ccy)}`, dot(r));
}
const isStock = (id) => /^[0-9a-f-]{36}$/i.test(id || "");
const row = (r, left, right) => h(isStock(r.id) ? "a" : "div", { class: "row", ...(isStock(r.id) ? { href: `${XRAYDAR}/#/stock/${r.id}`, target: "_blank", rel: "noopener" } : {}) }, h("span", { class: "l" }, left), h("span", { class: "r" }, right));
const quoteRow = (r) => row(r, [h("b", null, r.symbol), h("small", null, [r.name !== r.symbol && r.name, r.exchange].filter(Boolean).join(" · "))], [price(r), h("small", { class: `mono ${side(r.pct)}` }, r.pct == null ? "No price yet" : `${r.chg > 0 ? "+" : r.chg < 0 ? "−" : ""}${num(r.chg, r.ccy)} (${pct(r.pct)})`), !r.live && r.date && h("small", { class: "dim" }, `Close ${day(r.date)}`)]);
const empty = (title, text) => h("div", { class: "empty" }, h("b", null, title), h("p", null, text), h("a", { class: "btn", href: XRAYDAR, target: "_blank", rel: "noopener" }, "Open XRayDar"));

function portfolioPage() {
  const all = S.data.portfolios; if (!all.length) return empty("No portfolio yet", "Add one in XRayDar, under Your Portfolio Manager. It shows here by itself.");
  const p = all.find((x) => x.id === S.pf) || all[0], m = S.mode, k = m === "day" ? ["day", "dayPct"] : ["open", "openPct"];
  return [chips(all, p.id, "pf"),
    h("section", { class: "sum" }, h("small", null, `${p.name} · value in ${p.ccy}`), h("div", { class: "big mono" }, money(p.value, p.ccy)),
      h("div", { class: "pair" }, h("div", null, h("small", null, "Today"), h("b", { class: `mono ${side(p.day)}` }, `${gain(p.day, p.ccy)} (${pct(p.dayPct)})`)), h("div", null, h("small", null, "Open Profit / Loss"), h("b", { class: `mono ${side(p.open)}` }, `${gain(p.open, p.ccy)} (${pct(p.openPct)})`)),
        h("div", null, h("small", null, "Invested"), h("b", { class: "mono" }, money(p.cost, p.ccy))), p.cash != null && h("div", null, h("small", null, "Cash"), h("b", { class: "mono" }, `${money(p.cash, p.ccy)}${p.value > 0 ? ` (${((p.cash / p.value) * 100).toFixed(1)}%)` : ""}`))),
      p.noDeposit && h("small", null, "Shares only: no cash deposit is entered for this portfolio in XRayDar."),
      p.unpriced > 0 && h("small", { class: "down" }, `${p.unpriced} holding${p.unpriced > 1 ? "s have" : " has"} no price and ${p.unpriced > 1 ? "are" : "is"} not in the value.`)),
    h("div", { class: "bar" }, h("b", null, `Holdings (${p.rows.filter((r) => !r.cash).length})`), seg([["day", "Today"], ["open", "Total"]], m, "mode")),
    h("section", { class: "list" }, p.rows.length ? p.rows.map((r) => r.cash ? row(r, [h("b", null, "Cash"), h("small", null, "Balance")], [h("b", { class: "mono" }, money(r.mv, p.ccy)), h("small", { class: "dim" }, r.weight == null ? "" : `${(r.weight * 100).toFixed(1)}% of total`)])
      : row(r, [h("b", null, r.symbol), h("small", null, r.name), h("small", { class: "mono dim" }, `${num(r.qty, r.ccy, Number.isInteger(r.qty) ? 0 : 3)} × ${num(r.avg, r.ccy)} · ${r.weight == null ? "—" : `${(r.weight * 100).toFixed(1)}%`}`)], [price(r), h("small", { class: `mono ${side(r[k[0]])}` }, `${gain(r[k[0]], p.ccy)} (${pct(r[k[1]])})`), h("small", { class: "mono dim" }, money(r.mv, p.ccy))])) : h("p", { class: "pad dim" }, "No open holdings."))];
}
function watchPage() {
  const all = S.data.watchlists; if (!all.length) return empty("No watchlist yet", "Make one in XRayDar, under Watchlists. It shows here by itself.");
  const w = all.find((x) => x.id === S.wl) || all[0], v = (r) => r.pct ?? -Infinity, items = [...w.items]; if (S.sort === "up") items.sort((a, b) => v(b) - v(a)); else if (S.sort === "down") items.sort((a, b) => (a.pct ?? Infinity) - (b.pct ?? Infinity));
  const up = items.filter((r) => r.pct > 0).length, down = items.filter((r) => r.pct < 0).length;
  return [chips(all, w.id, "wl"), h("div", { class: "bar" }, h("span", null, h("b", null, `${items.length} tickers `), h("small", null, h("span", { class: "up" }, `${up} up`), " · ", h("span", { class: "down" }, `${down} down`))), seg([["list", "My order"], ["up", "Gainers"], ["down", "Losers"]], S.sort, "sort")),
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
const modeBtn = h("button", { class: "ghost", onclick: () => set("theme", isLight() ? "dark" : "light") });
matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => applyTheme());
const applyTheme = () => { modeBtn.textContent = isLight() ? "Dark mode" : "Light mode"; if (S.theme) document.documentElement.dataset.theme = S.theme; else delete document.documentElement.dataset.theme; };
function draw() {
  applyTheme();
  if (!S.session) { main = null; return root.replaceChildren(loginPage()); }
  if (!main) {
    main = h("main"); state = h("small");
    root.replaceChildren(h("header", null, h("div", null, h("b", null, "XRDinvesting"), state), h("span", null, modeBtn, h("button", { class: "ghost", onclick: () => { if (confirm("Sign out of XRDinvesting on this device?")) signOut(); } }, "Sign out"))), main, h("nav", null, TABS.map(([k, l]) => h("button", { "data-tab": k, onclick: () => { set("tab", k); scrollTo(0, 0); } }, l))));
  }
  const d = S.data, open = Object.entries(d?.markets || {}).filter(([, m]) => m?.live).map(([k]) => (k === "IN" ? "India" : "US"));
  state.className = S.error ? "down" : ""; state.textContent = S.error || (!d ? "Loading…" : `${open.length ? `${open.join(" and ")} live` : "Markets closed, closing prices"} · ${new Date(d.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`);
  for (const b of root.querySelectorAll("nav button")) { const on = b.dataset.tab === S.tab; b.className = on ? "on" : ""; b.setAttribute("aria-current", on ? "page" : "false"); }
  drawMain();
}
function drawMain() {
  if (!main) return; if (!S.data) return main.replaceChildren(h("p", { class: "pad dim" }, S.error || "Loading your portfolios…"));
  const x = main.querySelector(".chips")?.scrollLeft || 0, page = S.tab !== "wl" ? portfolioPage() : S.found ? foundList() : watchPage(), holder = main.querySelector(".page");
  if (S.tab === "wl" && box.isConnected && holder) holder.replaceChildren(...[page].flat(3).filter(Boolean)); // the search box keeps its cursor
  else main.replaceChildren(...(S.tab === "wl" ? [h("div", { class: "find" }, box)] : []), h("div", { class: "page" }, page));
  const c = main.querySelector(".chips"); if (c) c.scrollLeft = x;
}
function loginPage() {
  const who = h("input", { name: "username", type: "text", autocomplete: "username", required: true, autocapitalize: "none" }), pass = h("input", { name: "password", type: "password", autocomplete: "current-password", required: true }), msg = h("p", { class: "down", role: "alert" }), go = h("button", { class: "btn main" }, "Sign in");
  // the eye: shows the letters being typed, and hides them again
  const eye = h("button", { class: "eye", type: "button", "aria-controls": "pw", "aria-pressed": "false" });
  const showPw = (on) => { pass.type = on ? "text" : "password"; eye.setAttribute("aria-pressed", String(on)); eye.setAttribute("aria-label", on ? "Hide password" : "Show password"); eye.title = on ? "Hide password" : "Show password";
    eye.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>${on ? '<path d="M3 3l18 18"/>' : ""}</svg>`; };
  pass.id = "pw"; pass.setAttribute("autocapitalize", "none"); pass.setAttribute("autocorrect", "off"); pass.spellcheck = false; eye.addEventListener("click", () => { showPw(pass.type === "password"); pass.focus(); }); showPw(false);
  return h("form", { class: "login", onsubmit: async (e) => { e.preventDefault(); showPw(false); go.disabled = true; msg.textContent = ""; go.textContent = "Signing in…"; try { keep(await call("/api/auth/app-login", { method: "POST", body: { login: who.value, password: pass.value }, open: true })); draw(); load(); } catch (x) { msg.textContent = x.message.replace(" Trying again by itself.", " Please try again."); go.disabled = false; go.textContent = "Sign in"; } } },
    h("h1", null, "XRDinvesting"), h("p", { class: "dim" }, "Your portfolios and watchlists, with live prices. Use your XRayDar account."), h("label", null, "Email or phone number", who), h("div", { class: "pw" }, h("label", { for: "pw" }, "Password"), h("div", null, pass, eye)), msg, go);
}
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
draw(); load();

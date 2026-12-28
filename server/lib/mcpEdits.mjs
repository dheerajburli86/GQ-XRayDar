// The tools of the MCP connector that change something: the person's own watchlists, screens, alerts and notes (owner's decision, 28 Dec 2026).
// Only with the separate "edit" permission, which starts unticked on the consent page, so nothing connected before can change anything.
// They add and they edit; none deletes a list, a screen, an alert or a note, and none touches a portfolio, trades or sends anything.
import { HttpError } from "./http.mjs";
import { FIELD, OPS } from "../../engine/fields.js";
import { RULES, normalizeParams, describeRule } from "../../engine/rules.js";
import { addToList, removeFromList } from "../../engine/watchlist.js";
import { isGlocomField } from "../../engine/audienceFilter.js";

const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const S = (description, extra = {}) => ({ type: "string", description, ...extra });
const list = (description, items = { type: "string" }) => ({ type: "array", description, items });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const words = (v, what, max) => { const t = String(v ?? "").trim(); if (!t) throw new HttpError(400, `${what} is empty`); return t.slice(0, max); };
const exactName = (all, name) => all.find((x) => String(x.name).trim().toLowerCase() === String(name).trim().toLowerCase());

export function editTools({ data, userdata, pick }) {
  const T = [], tool = (name, title, description, input, run) => T.push({ name, scope: "edit", title, description, input, run, writes: true });

  tool("edit_my_watchlist", "Add or remove stocks in a watchlist", "Add stocks to, or take stocks out of, one of the person's own watchlists. Only when the person asked for this change. A list that does not exist is made only with create = true. The answer says exactly what changed.",
    obj({ watchlist: S("Its full name"), add: list("Stocks to add: symbols, names or ids"), remove: list("Stocks to take out: symbols, names or ids"), create: { type: "boolean", description: "Make the list if there is none with this name" } }, ["watchlist"]),
    async (a, { user }) => {
      const name = words(a.watchlist, "watchlist", 80), adds = a.add || [], outs = a.remove || [];
      if (!adds.length && !outs.length && a.create !== true) throw new HttpError(400, "say what to add or remove");
      if (adds.length + outs.length > 100) throw new HttpError(400, "at most 100 stocks at a time");
      const find = async (refs) => { const ok = [], not = []; for (const r of refs) try { ok.push(await pick(String(r))); } catch (e) { if (!(e instanceof HttpError)) throw e; not.push({ asked: String(r).slice(0, 60), why: e.message }); } return { ok, not }; };
      const inn = await find(adds), gone = await find(outs), st = await data.get(), today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
      if ((adds.length || outs.length) && !inn.ok.length && !gone.ok.length) throw new HttpError(404, `nothing was changed: ${[...inn.not, ...gone.not].map((x) => x.why).join("; ")}`.slice(0, 900));
      let out;
      await userdata.updateDoc(user.id, "watchlists", (cur) => {
        const lists = { ...(cur || {}) }, all = Object.entries(lists).map(([id, l]) => ({ id, name: l.name }));
        let id = exactName(all, name)?.id; const made = !id;
        if (made) { if (a.create !== true) throw new HttpError(404, `no watchlist is called "${name}"; yours: ${all.map((x) => x.name).join(", ") || "none yet"}. Ask the person before making a new one (create = true)`); id = uid(); lists[id] = { name, ids: [], weights: {} }; }
        const before = new Set(lists[id].ids || []), removed = gone.ok.filter((s) => before.has(s.id));
        let l = removed.length ? removeFromList(lists[id], removed.map((s) => s.id)) : lists[id];
        const r = addToList(l, inn.ok.map((s) => s.id), { date: today, priceOf: (x) => st.rowById.get(x)?.flat?.close ?? null }); l = r.list;
        lists[id] = l; const got = new Set(r.added);
        out = { watchlist: l.name, made, added: inn.ok.filter((s) => got.has(s.id)).map((s) => s.symbol), already_there: inn.ok.filter((s) => !got.has(s.id)).map((s) => s.symbol), removed: removed.map((s) => s.symbol), was_not_there: gone.ok.filter((s) => !before.has(s.id)).map((s) => s.symbol), stocks_now: l.ids.length, ...(inn.not.length || gone.not.length ? { not_done: [...inn.not, ...gone.not] } : {}) };
        return lists;
      }, {});
      return out;
    });

  tool("save_my_screen", "Save a screen", "Save a stock screen under a name in the person's own list (Screener > Create Your Own Screener). Only when the person asked to save it. Look field keys up with list_screen_fields and try it with screen_stocks first. An existing name is refused, never overwritten.",
    obj({ name: S("Name to save it under"), conditions: list("The conditions", obj({ field: S("Field key"), op: S("Operator"), value: { description: "Number, text, or [low, high] for between" } }, ["field", "op"])), match: S("Must all hold, or any", { enum: ["all", "any"] }), country: S("Country"), sector: S("Sector") }, ["name", "conditions"]),
    async (a, { user }) => {
      const name = words(a.name, "name", 80), conds = a.conditions || [];
      if (!conds.length || conds.length > 30) throw new HttpError(400, "give 1 to 30 conditions");
      const conditions = conds.map((c) => {
        if (!c || !Object.hasOwn(FIELD, c.field)) throw new HttpError(400, `unknown field "${c?.field}"; look keys up with list_screen_fields`);
        if (user.audience === "outside" && isGlocomField(c.field)) throw new HttpError(403, "that field is not available");
        const ops = OPS[FIELD[c.field].type] || OPS.num; if (!ops.includes(c.op)) throw new HttpError(400, `"${c.op}" does not work on ${c.field}; use one of ${ops.join(", ")}`);
        const pair = c.op === "between"; if (pair && !(Array.isArray(c.value) && c.value.length === 2 && c.value.every((x) => Number.isFinite(+x)))) throw new HttpError(400, `${c.field}: between needs [low, high]`);
        if (!pair && !/^is (true|false|set|not set)$/.test(c.op) && (c.value == null || c.value === "")) throw new HttpError(400, `${c.field}: a value is missing`);
        return { field: c.field, op: c.op, ...(pair ? { value: +c.value[0], value2: +c.value[1] } : c.value !== undefined ? { value: c.value } : {}) };
      });
      const item = { id: uid(), name, conditions, scope: { ...(a.country ? { country: a.country } : {}), ...(a.sector ? { sector: a.sector } : {}) }, match: a.match || "all", source: "ai app" };
      await userdata.updateDoc(user.id, "screens", (cur) => { const l = cur || []; if (exactName(l, name)) throw new HttpError(409, `a screen called "${name}" exists already; choose another name`); return [...l, item]; }, []);
      return { saved: name, conditions, scope: item.scope, match: item.match, where: "Screener > Create Your Own Screener > Saved" };
    });

  tool("save_my_alert", "Save an alert", `Save an alert on one stock or on one of the person's watchlists. Only when the person asked for it. It reaches them the way they chose in XRayDar. Rules: ${Object.entries(RULES).map(([k, r]) => `${k}${Object.keys(r.params).length ? ` {${Object.keys(r.params).join(", ")}}` : ""}`).join(", ")}.`,
    obj({ rule: S("The rule", { enum: Object.keys(RULES) }), stock: S("Symbol, name or id; or give watchlist"), watchlist: S("Full name of a watchlist; or give stock"), timeframe: S("Daily, weekly or monthly candles", { enum: ["D", "W", "M"] }), settings: { type: "object", description: "The rule's own numbers, e.g. {\"level\": 70}; leave out for the usual ones" } }, ["rule"]),
    async (a, { user }) => {
      if (!a.stock === !a.watchlist) throw new HttpError(400, "give either a stock or a watchlist");
      const norm = normalizeParams(a.rule, a.settings || {}), tf = a.timeframe || "D"; if (norm.error) throw new HttpError(400, norm.error);
      let target;
      if (a.stock) { const s = await pick(a.stock); target = { instrumentId: s.id, symbol: s.symbol }; } else {
        const lists = (await userdata.getDoc(user.id, "watchlists", {})) || {}, w = exactName(Object.entries(lists).map(([id, l]) => ({ id, name: l.name })), a.watchlist);
        if (!w) throw new HttpError(404, `no watchlist is called "${a.watchlist}"; yours: ${Object.values(lists).map((l) => l.name).join(", ") || "none yet"}`);
        target = { watchlistId: w.id, watchlistName: w.name };
      }
      const rule = { id: `r${uid()}`, kind: "indicator", rule: a.rule, params: norm.params, tf, target, enabled: true, name: `${target.symbol || target.watchlistName}: ${describeRule(a.rule, norm.params)} (${tf})`, createdAt: new Date().toISOString(), source: "ai app" };
      let had = false;
      await userdata.updateDoc(user.id, "alerts.rules", (cur) => { const l = cur || []; had = l.some((x) => x.kind === "indicator" && x.enabled !== false && x.name === rule.name); return had ? l : [...l, rule]; }, []);
      return had ? { already_there: rule.name } : { saved: rule.name, where: "Alerts", note: "It can be switched off or deleted on the Alerts page" };
    });

  tool("add_my_note", "Add a research note", "Add a note to the person's own research notes, on a stock. Only when the person asked for it. Notes are private to them. It never changes or deletes an existing note.",
    obj({ stock: S("Symbol, name or id"), text: S("The note") }, ["stock", "text"]),
    async (a, { user }) => {
      const s = await pick(a.stock), text = words(a.text, "text", 4000);
      await userdata.updateDoc(user.id, "notes", (cur) => [{ id: uid(), target: `sec:${s.id}`, label: s.symbol, text, at: new Date().toISOString(), source: "ai app" }, ...(cur || [])], []);
      return { added_to: s.symbol, text, where: "Research Notes, and the Notes tab of the stock" };
    });
  return T;
}

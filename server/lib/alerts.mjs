// Alert engine. Two kinds of rule, both stored in each user's "alerts.rules"
// document so the web app, the agent and this engine share one list:
//
//   indicator  {kind:"indicator", rule, params, tf, target:{instrumentId|watchlistId}}
//              the 17 single-indicator rules; fires on an EDGE of its candle
//   template   {template:"rsc_mma"|...|"custom", conditions?, universe}
//              fires for a stock when it STARTS to match (tas_screen_state holds the last list); the first look is silent
//   deals      {kind:"deals"}  a name on the person's followed list (doc deals.follow) shows up in a bulk or block deal
//   weinstein  {kind:"weinstein", event, toStage?, target:{ids|watchlistId|country}}  once a week per event
//   watchlist  {kind:"watchlist", watchlistId, events:{move?,target?,stop?,high52?,low52?}}  every stock on a list (server/lib/watchlistAlerts.mjs)
//   drift      {kind:"drift", portfolioId, points}  a holding moved more than `points` from its Rebalance target
//   pmslimit   {kind:"pmslimit", portfolioId}  a PMS limit (largest holding / top 5 / largest sector / number of holdings) moved into breach (engine/pmsAlerts.js)
//   tsl        {kind:"tsl", portfolioId}  a trailing stop of an open holding of that portfolio was hit (engine/trailingStop.js)
//              multi-condition screens on the stored snapshot
//
// A (user, rule, instrument, candle) fires once: the UNIQUE key on
// tas_alert_event is the de-duplication, and the event row is written BEFORE
// anything is sent, so a crash or a second replica can never double-send.
// A template rule's first evaluation is a silent seed: conditions that already
// hold when the rule is created are recorded, not announced.
import { istDate } from "../../engine/deriv/kiteLive.js";
import { evaluateRule, describeRule, RULES } from "../../engine/rules.js";
import { evaluateAlerts, newMatches, ruleSignature } from "../../engine/alerts.js";
import { followedDeals } from "../../engine/deals.js";
import { resultText } from "../../engine/results.js";
import { esc } from "./telegram.mjs";
import { DERIV_ALERT_RULES, evaluateDerivRule, marketView, positionView, PRIORITY_CHANNELS } from "../../engine/deriv/alerts.js";
import { decodeDay } from "../../engine/deriv/codec.js";
import { enrichChain } from "../../engine/deriv/chain.js";
import { ETI_BY_KEY, etiAnswer } from "../../engine/eti.js";
import { weinAlertCheck, weinRuleRows } from "../../engine/weinsteinAlerts.js";
import { runLedger } from "../../engine/portfolio.js";
import { trailingStop, effectiveTsl, holdingStart, describeTsl } from "../../engine/trailingStop.js";
import { watchEvents, filingEvents, exchangeEventsFor, FILING_ALERT_CATS, WL_EVENTS } from "./watchlistAlerts.mjs";
import { evaluateDrift, evaluateLimits, limitTransitions } from "../../engine/pmsAlerts.js";
import { intradayEvents, INTRADAY_EVENTS, weekMove, touched, materialText } from "../../engine/eventAlerts.js";
import { hindiAlert } from "../../engine/alertHindi.js";
import { rawMaterialsOf, NAMES } from "../../engine/rawMaterials.js";
import { commonSubIndustry } from "../../engine/subIndustryCommon.js";
import { THEMES } from "../../engine/themes.js";
import { botForKind } from "./alertBots.mjs";

const TF = { D: "daily", W: "weekly", M: "monthly" };

export function createAlertEngine({ cfg, pool, data, telegram, push, channels = null, liveQuotes = null, liveBars = null, business = null, book = null, alertBots = {}, log = console.log }) {
  async function users() {
    const { rows } = await pool.query(
      `select u.*, r.value as rules, w.value as watchlists,
              case when r.value::text ~ '"kind": ?"(tsl|pmslimit|drift)"' then p.value end as portfolios,
              case when r.value::text ~ '"kind": ?"pmslimit"' then l.value end as "pmsLimits",
              case when r.value::text ~ '"kind": ?"deals"' then f.value end as follows
         from tas_user u join tas_user_doc r on r.user_id = u.id and r.key = 'alerts.rules'
         left join tas_user_doc w on w.user_id = u.id and w.key = 'watchlists'
         left join tas_user_doc p on p.user_id = u.id and p.key = 'portfolios'
         left join tas_user_doc l on l.user_id = u.id and l.key = 'pms.limits'
         left join tas_user_doc f on f.user_id = u.id and f.key = 'deals.follow'`);
    return rows;
  }

  async function record(userId, ruleId, instrumentId, barKey, payload, silent = false) {
    const { rows } = await pool.query(
      `insert into tas_alert_event (user_id, rule_id, instrument_id, bar_key, payload, delivered)
       values ($1, $2, $3, $4, $5, $6) on conflict (user_id, rule_id, instrument_id, bar_key) do nothing returning id`,
      [userId, ruleId, instrumentId || "", barKey, JSON.stringify(payload), JSON.stringify(silent ? { seeded: true } : {})]);
    return rows[0]?.id || null;
  }

  async function seeded(userId, ruleId) {
    const { rows } = await pool.query(`select 1 from tas_alert_event where user_id = $1 and rule_id = $2 and instrument_id = '__seed__' limit 1`, [userId, ruleId]);
    return rows.length > 0;
  }

  const stats = { deliveries: 0, errors: {}, lastRun: null, lastDeriv: null };
  const hooks = { onFired: null };
  const allowed = (f, ch) => (PRIORITY_CHANNELS[f.priority || "normal"] || PRIORITY_CHANNELS.normal).includes(ch);
  /** Result cards go as pictures after the message: five at most, and a picture that fails never stops the alert. */
  async function photos(bot, chatId, items) {
    if (!bot?.photo) return;
    for (const f of items.filter((x) => x.photo?.row).slice(0, 5)) try { const { resultImage } = await import("./cardImage.mjs"); await bot.photo(chatId, resultImage(f.photo.row, f.photo.lines)); } catch (e) { log(`[alerts] result picture: ${e.message}`); }
  }
  async function deliver(user, firedAll) {
    if (!firedAll.length) return;
    if (user.settings?.alertsHindi) firedAll.forEach((f) => { f.text = hindiAlert(f.text); });
    try { hooks.onFired?.(user, firedAll); } catch { /* stream is best-effort */ }
    const fired = firedAll.filter((f) => allowed(f, "telegram") || allowed(f, "push"));
    const status = {};
    // webhook and email first: they carry every item their tier allows
    const hook = user.settings?.webhookUrl, hookItems = firedAll.filter((f) => allowed(f, "webhook"));
    if (hook && channels?.webhook && hookItems.length) {
      try { await channels.webhook.send(hook, { app: "GQ XRayDar", at: new Date().toISOString(), alerts: hookItems.map((f) => ({ symbol: f.symbol, text: f.text, value: f.value, asOf: f.asOf, priority: f.priority || "normal", kind: f.kind || "stock" })) }); status.webhook = new Date().toISOString(); }
      catch (e) { status.webhook = `error: ${e.message}`; stats.errors.webhook = (stats.errors.webhook || 0) + 1; }
    }
    const mailItems = firedAll.filter((f) => allowed(f, "email"));
    if (user.settings?.emailAlerts && channels?.email?.enabled && mailItems.length) {
      try { await channels.email.send(user.email, `GQ XRayDar: ${mailItems.length} alert${mailItems.length > 1 ? "s" : ""}`, mailItems.map((f) => `• ${f.symbol}: ${f.text}${f.value != null ? ` (${f.value})` : ""}${f.asOf ? ` · ${f.asOf}` : ""}`).join("\n") + "\n\nSignals from stored data, not recommendations."); status.email = new Date().toISOString(); }
      catch (e) { status.email = `error: ${e.message}`; stats.errors.email = (stats.errors.email || 0) + 1; }
    }
    if (!fired.length) { await pool.query(`update tas_alert_event set delivered = delivered || $2::jsonb where id = any($1)`, [firedAll.flatMap((f) => f.eventIds || [f.eventId]), JSON.stringify({ ...status, app: "only (low priority)" })]); return; }
    // watchlist / portfolio alerts go to their own bots when the person linked them; the rest to the agent's chat
    let links = [];
    try { links = (await pool.query(`select bot, chat_id from tas_alert_bot_link where user_id = $1`, [user.id])).rows; } catch { links = []; }
    const fmt = (f) => `• <b>${esc(f.symbol)}</b> ${esc(f.text)}${f.value != null ? ` <i>(${esc(f.value)})</i>` : ""}${f.asOf ? ` · ${esc(f.asOf)}` : ""}`;
    const routed = new Set();
    for (const l of links) {
      const b = alertBots[l.bot];
      const items = fired.filter((f) => botForKind(f.kind) === l.bot);
      if (!b?.enabled || !items.length) continue;
      try {
        await b.send(l.chat_id, `🔔 <b>${b.title}</b>: ${items.length} new\n${items.slice(0, 30).map(fmt).join("\n")}${items.length > 30 ? `\n…and ${items.length - 30} more in the app` : ""}${cfg.appUrl ? `\n\n<a href="${cfg.appUrl}/#/alerts">Open alerts</a>` : ""}\n<i>Signals from stored data, not recommendations.</i>`);
        await photos(b, l.chat_id, items);
        items.forEach((f) => routed.add(f)); status[`tg_${l.bot}`] = new Date().toISOString(); stats.deliveries++;
      } catch (e) { status[`tg_${l.bot}`] = `error: ${e.message}`; log(`[alerts] ${l.bot} bot to ${user.email}: ${e.message}`); }
    }
    const forMain = fired.filter((f) => !routed.has(f));
    const lines = forMain.slice(0, 25).map((f) => `• <b>${esc(f.symbol)}</b> ${esc(f.text)}${f.value != null ? ` <i>(${esc(f.value)})</i>` : ""}${f.asOf ? ` · ${esc(f.asOf)}` : ""}`);
    const more = forMain.length > 25 ? `\n…and ${forMain.length - 25} more in the app` : "";
    const html = `🔔 <b>${forMain.length} new alert${forMain.length > 1 ? "s" : ""}</b>\n${lines.join("\n")}${more}${cfg.appUrl ? `\n\n<a href="${cfg.appUrl}/#/alerts">Open alerts</a>` : ""}\n<i>Signals from stored data, not recommendations.</i>`;
    if (forMain.length && user.telegram_chat_id && telegram.enabled) {
      try { await telegram.send(user.telegram_chat_id, html); await photos(telegram, user.telegram_chat_id, forMain); status.telegram = new Date().toISOString(); stats.deliveries++; } catch (e) { status.telegram = `error: ${e.message}`; stats.errors.telegram = (stats.errors.telegram || 0) + 1; log(`[alerts] telegram to ${user.email}: ${e.message}`); }
    }
    if (push.enabled) {
      try { const r = await push.notify(user.id, { title: `${fired.length} new alert${fired.length > 1 ? "s" : ""}`, body: fired.slice(0, 4).map((f) => `${f.symbol}: ${f.text}`).join("\n"), url: "/#/alerts" }); status.push = r.sent ? new Date().toISOString() : "no device"; }
      catch (e) { status.push = `error: ${e.message}`; }
    }
    await pool.query(`update tas_alert_event set delivered = delivered || $2::jsonb where id = any($1)`, [firedAll.flatMap((f) => f.eventIds || [f.eventId]), JSON.stringify(status)]);
  }

  // ---------------------------------------------------------------- derivatives
  async function derivContext(needChains) {
    const { rows: ds } = await pool.query(`select distinct date from tas_fo_stats order by date desc limit 2`).catch(() => ({ rows: [] }));
    if (!ds.length) return null;
    const dates = ds.map((x) => (x.date instanceof Date ? x.date.toISOString().slice(0, 10) : String(x.date).slice(0, 10)));
    const { rows } = await pool.query(`select date, und, s from tas_fo_stats where date = any($1::date[])`, [dates]);
    const cur = new Map(), prev = new Map();
    for (const r of rows) { const d = r.date instanceof Date ? r.date.toISOString().slice(0, 10) : String(r.date).slice(0, 10); (d === dates[0] ? cur : prev).set(r.und, r.s); }
    const { rows: mk } = await pool.query(`select date, ban, mwpl from tas_fo_market order by date desc limit 2`).catch(() => ({ rows: [] }));
    const mkt = mk.map((m) => ({ ...m, date: m.date instanceof Date ? m.date.toISOString().slice(0, 10) : String(m.date).slice(0, 10) }));
    const chains = new Map();
    if (needChains.size) {
      const { rows: cs } = await pool.query(`select date, und, kind, spot, lot, data from tas_fo_chain where und = any($1) and date = any($2::date[])`, [[...needChains], dates]);
      for (const c of cs) { const d = c.date instanceof Date ? c.date.toISOString().slice(0, 10) : String(c.date).slice(0, 10); try { chains.set(`${c.und}|${d}`, enrichChain(decodeDay({ ...c, date: d }))); } catch { /* bad row */ } }
    }
    return { dates, cur, prev, market: mkt[0] || null, marketPrev: mkt[1] || null, chains };
  }

  async function onCooldown(userId, ruleId, inst, days) {
    if (!(days > 0)) return false;
    const { rows } = await pool.query(`select 1 from tas_alert_event where user_id = $1 and rule_id = $2 and instrument_id = $3 and fired_at > now() - ($4 || ' days')::interval and not (delivered ? 'seeded') limit 1`, [userId, ruleId, inst, String(days)]);
    return rows.length > 0;
  }

  async function derivTick() {
    const { rows: list } = await pool.query(`select u.*, r.value as rules, p.value as positions from tas_user u join tas_user_doc r on r.user_id = u.id and r.key = 'deriv.alerts' left join tas_user_doc p on p.user_id = u.id and p.key = 'deriv.positions'`);
    if (!list.length) return { users: 0, fired: 0 };
    const needChains = new Set();
    for (const u of list) for (const r of (Array.isArray(u.rules) ? u.rules : [])) if (DERIV_ALERT_RULES[r.rule]?.scope === "position") for (const p of (u.positions || [])) if (!r.target?.positionIds?.length || r.target.positionIds.includes(p.id)) needChains.add(p.und);
    const ctx = await derivContext(needChains);
    if (!ctx) return { users: list.length, fired: 0, note: "no F&O sessions stored" };
    let total = 0;
    for (const u of list) {
      if (u.settings?.alertsPaused || u.role === "viewer" || u.role === "disabled") continue;
      const rules = (Array.isArray(u.rules) ? u.rules : []).filter((r) => r.enabled !== false && DERIV_ALERT_RULES[r.rule]);
      const fired = [];
      try {
      for (const r of rules) {
        const R = DERIV_ALERT_RULES[r.rule];
        const silent = !(await seeded(u.id, r.id));
        if (silent) await record(u.id, r.id, "__seed__", "seed", { seededAt: new Date().toISOString() }, true);
        const targets = [];
        if (R.scope === "position") for (const p of (u.positions || [])) { if (r.target?.positionIds?.length && !r.target.positionIds.includes(p.id)) continue; const c = ctx.chains.get(`${p.und}|${ctx.dates[0]}`), cp = ctx.dates[1] ? ctx.chains.get(`${p.und}|${ctx.dates[1]}`) : null; if (c) targets.push({ key: `pos:${p.id}`, symbol: p.name, cur: positionView(p, c), prev: cp ? positionView(p, cp) : null }); }
        else {
          const unds = r.target?.unds?.length ? r.target.unds : [...ctx.cur.keys()].filter((x) => !r.target?.kind || ctx.cur.get(x)?.kind === r.target.kind);
          for (const und of unds) {
            if (R.scope === "market") { const cur = marketView(ctx.market, und); if (cur?.pct == null && !cur?.banned) continue; targets.push({ key: und, symbol: und, cur, prev: marketView(ctx.marketPrev, und) }); }
            else if (ctx.cur.has(und)) targets.push({ key: und, symbol: und, cur: ctx.cur.get(und), prev: ctx.prev.get(und) || null });
          }
        }
        for (const t of targets) {
          const ev = evaluateDerivRule(r.rule, r.params, t.cur, t.prev);
          if (!ev.fired) continue;
          if (!silent && await onCooldown(u.id, r.id, t.key, r.cooldownDays)) continue;
          const eventId = await record(u.id, r.id, t.key, `F:${ev.session || ctx.dates[0]}`, { kind: "deriv", rule: r.rule, params: r.params, text: ev.text, value: ev.value, session: ev.session }, silent);
          if (eventId && !silent) fired.push({ eventId, symbol: t.symbol, text: ev.text, value: ev.value, asOf: ev.session || ctx.dates[0], priority: r.priority || "normal", kind: "deriv" });
        }
      }
      } catch (e) { stats.errors.user = (stats.errors.user || 0) + 1; log(`[alerts] derivatives rules of ${u.id} stopped early: ${e.message}`); }
      if (fired.length) { try { await deliver(u, fired); total += fired.length; } catch (e) { log(`[alerts] sending to ${u.id}: ${e.message}`); } }
    }
    stats.lastDeriv = { at: new Date().toISOString(), session: ctx.dates[0], fired: total };
    if (total) log(`[alerts] ${total} derivatives alert(s) delivered for session ${ctx.dates[0]}`);
    return { users: list.length, fired: total, session: ctx.dates[0] };
  }

  // the exchange's own files, read once a tick however many people follow them
  let dealsAt = 0, dealsRows = [];
  async function recentDeals() {
    if (Date.now() - dealsAt < 60_000) return dealsRows;
    dealsRows = (await pool.query(`select id, d::text, kind, symbol, client, side, qty, price, value_cr, instrument_id::text iid from tas_deal where d > (now() at time zone 'Asia/Kolkata')::date - 4 order by d`).catch(() => ({ rows: [] }))).rows;
    dealsAt = Date.now(); return dealsRows;
  }
  async function exchangeRows(ids, events) {
    const real = new Set(ids.filter((x) => /^[0-9a-f-]{36}$/i.test(x))), out = { results: [], deals: [], pledges: [], insiders: [] };
    if (!real.size) return out;
    if (events.result) { const { rows } = await pool.query(`select tas_results_since((now() at time zone 'Asia/Kolkata')::date - 2) x`).catch(() => ({ rows: [] })); const l = (rows[0]?.x || []).filter((x) => real.has(x.id)), keys = l.map((x) => `${x.id}:${x.qe}`);
      const cards = new Map((await pool.query(`select key, status, data from tas_ai_read where kind = 'card' and key = any($1)`, [keys]).catch(() => ({ rows: [] }))).rows.map((r) => [r.key, r]));
      // the card is written within a minute of the filing reaching us; until then the alert waits, ten minutes at most
      const age = (x) => Date.now() - Date.parse(`${String(x.at).slice(0, 19)}+05:30`);
      out.results = l.filter((x) => { const c = cards.get(`${x.id}:${x.qe}`); return !(c && ["due", "busy"].includes(c.status)) || age(x) > 45 * 60_000; }).map((x) => { const lines = (cards.get(`${x.id}:${x.qe}`)?.data?.lines || []).map((k) => k.text); return { ...x, text: [resultText(x), ...lines].join(" "), photo: { row: x, lines } }; }); }
    if (events.deal) out.deals = (await recentDeals()).filter((x) => real.has(x.iid));
    if (events.insider) out.insiders = (await pool.query(`select id, instrument_id::text iid, at::text, cat, side, mode, qty, value from tas_insider where instrument_id = any($1::uuid[]) and at > now() - interval '5 days' and mode ~* '^(market (purchase|sale)|(block|bulk) deal)$' and value >= 1000000`, [[...real]]).catch(() => ({ rows: [] }))).rows;
    if (events.pledge) out.pledges = (await pool.query(`select iid, seen, now_pct, was_pct from (select instrument_id::text iid, seen::text, pct_promoter now_pct, lag(pct_promoter) over (partition by instrument_id order by seen) was_pct from tas_pledge where instrument_id = any($1::uuid[])) q where seen::date > current_date - 5 and was_pct is not null and now_pct >= was_pct + 1`, [[...real]]).catch(() => ({ rows: [] }))).rows;
    return out;
  }

  async function tick() {
    const st = await data.get();
    const list = await users();
    const barCache = new Map();
    let total = 0;
    for (const u of list) {
      if (u.settings?.alertsPaused || u.role === "viewer" || u.role === "disabled") continue;
      const rules = Array.isArray(u.rules) ? u.rules.filter((r) => r.enabled !== false) : [];
      const wls = u.watchlists || {};
      const fired = [];
      // one person's broken rule or list item must not stop the people after them, and what was already recorded for this person is still sent
      try {
      // ---- indicator rules (edge on the newest candle) ----
      const ind = rules.filter((r) => r.kind === "indicator" && RULES[r.rule]);
      const targets = new Map();
      for (const r of ind) {
        const ids = r.target?.instrumentId ? [r.target.instrumentId] : (wls[r.target?.watchlistId]?.ids || []);
        targets.set(r.id, ids.slice(0, cfg.alertMaxInstruments));
      }
      const need = [...new Set([...targets.values()].flat())].filter((id) => !barCache.has(id));
      if (need.length) { const m = await data.api.barsMany(need, "2010-01-01"); for (const id of need) barCache.set(id, m.get(id) || null); }
      for (const r of ind) {
        for (const id of targets.get(r.id)) {
          const b = barCache.get(id);
          if (!b) continue;
          const ev = evaluateRule(r.rule, r.params, b, r.tf || "D");
          if (!ev.ok || !ev.fired) continue;
          // stale-data guard: never announce a candle older than 7 days
          if ((Date.now() - Date.parse(ev.barTime)) / 86400000 > 7) continue;
          const sec = st.secById.get(id);
          const text = `${describeRule(r.rule, r.params)} (${TF[r.tf || "D"]})`;
          const eventId = await record(u.id, r.id, id, `${r.tf || "D"}:${ev.barKey}`, { rule: r.rule, params: r.params, tf: r.tf, text, value: ev.value, close: ev.close, barTime: ev.barTime });
          if (eventId) fired.push({ eventId, symbol: sec?.symbol || id, text, value: ev.value != null ? Math.round(ev.value * 100) / 100 : null, asOf: ev.barTime, priority: r.priority || "normal" });
        }
      }
      // ---- template / custom rules on the snapshot ----
      // ---- IMB / ETI: a stock's answer to a characteristic changed (tas_eti_change, written by tas_eti_sync) ----
      for (const r of rules.filter((x) => x.kind === "eti" && ETI_BY_KEY[x.characteristic])) {
        const { rows: seed } = await pool.query(`select fired_at from tas_alert_event where user_id = $1 and rule_id = $2 and instrument_id = '__seed__' limit 1`, [u.id, r.id]);
        if (!seed.length) { await record(u.id, r.id, "__seed__", "seed", { seededAt: new Date().toISOString() }, true); continue; } // first sight: nothing older is announced
        const want = r.to === "no" ? false : r.to === "unknown" ? null : true;
        const ids = r.target?.watchlistId ? new Set((wls[r.target.watchlistId]?.ids || []).map(String)) : null;
        const { rows: ch } = await pool.query(`select id, company_id, instrument_id::text iid, from_meets, to_meets, as_of::text as_of from tas_eti_change where characteristic = $1 and to_meets is not distinct from $2 and at > $3 order by at limit 500`, [r.characteristic, want, seed[0].fired_at]).catch(() => ({ rows: [] }));
        for (const c of ch) {
          if (ids && !ids.has(c.iid)) continue;
          const sec = c.iid ? st.secById.get(c.iid) : null;
          const C = ETI_BY_KEY[r.characteristic];
          const text = `${C.framework.toUpperCase()} ${C.label}: ${etiAnswer(c.from_meets)} → ${etiAnswer(c.to_meets)}`;
          const eventId = await record(u.id, r.id, c.iid || `eti:${c.company_id}`, `eti:${c.id}`, { kind: "eti", characteristic: r.characteristic, text, asOf: c.as_of });
          if (eventId) fired.push({ eventId, symbol: sec?.symbol || `ETI #${c.company_id}`, text, asOf: c.as_of, priority: r.priority || "normal", kind: "eti" });
        }
      }
      // ---- Weinstein: stage change / 2A / 2B / RS cross / became aligned, once per week (engine/weinsteinAlerts.js) ----
      for (const r of rules.filter((x) => x.kind === "weinstein")) {
        const silent = !(await seeded(u.id, r.id)); // first sight: what already holds is recorded, not announced
        if (silent) await record(u.id, r.id, "__seed__", "seed", { seededAt: new Date().toISOString() }, true);
        for (const row of weinRuleRows(r, st.rows, wls)) {
          const m = weinAlertCheck(r, row, st.info.asOf);
          if (!m) continue;
          let quiet = silent;
          if (!quiet && m.prevKey) {
            const { rows: was } = await pool.query(`select 1 from tas_alert_event where user_id = $1 and rule_id = $2 and instrument_id = $3 and bar_key = $4 limit 1`, [u.id, r.id, row.sec.id, m.prevKey]);
            quiet = was.length > 0; // aligned the week before too: still aligned, not new
          }
          const asOf = row.flat?.asOf || st.info.asOf;
          const eventId = await record(u.id, r.id, row.sec.id, m.key, { kind: "weinstein", event: r.event, text: m.text, asOf }, quiet);
          if (eventId && !quiet) fired.push({ eventId, symbol: row.sec.symbol, text: m.text, asOf, priority: r.priority || "normal", kind: "weinstein" });
        }
      }
      // ---- trailing stops: a stop of an open holding was hit (closing basis or the daily low), once per holding period ----
      for (const r of rules.filter((x) => x.kind === "tsl" && x.portfolioId)) {
        const pf = (Array.isArray(u.portfolios) ? u.portfolios : []).find((p) => p.id === r.portfolioId);
        if (!pf?.tsl) continue;
        const silent = !(await seeded(u.id, r.id)); // first sight: stops already hit are recorded, not announced
        if (silent) await record(u.id, r.id, "__seed__", "seed", { seededAt: new Date().toISOString() }, true);
        const ledger = runLedger(pf.txs || []);
        const open = [...ledger.positions.values()].filter((p) => p.qty > 0 && String(p.ref).startsWith("s:"));
        const need = open.map((p) => p.ref.slice(2)).filter((id) => !barCache.has(id));
        if (need.length) { const m = await data.api.barsMany(need, "2010-01-01"); for (const id of need) barCache.set(id, m.get(id) || null); }
        for (const p of open) {
          const id = p.ref.slice(2), b = barCache.get(id), eff = effectiveTsl(pf.tsl, p.ref);
          if (!b || !eff) continue;
          const buy = holdingStart(pf.txs || [], p.ref);
          const start = eff.config.from === "activation" && eff.config.activation && eff.config.activation > (buy || "") ? eff.config.activation : buy;
          if (!start) continue;
          const res = trailingStop(b, { start, entry: eff.config.from === "activation" ? null : p.costLocal / p.qty, config: eff.config, manual: eff.manual });
          if (res.status !== "triggered" || (Date.now() - Date.parse(res.trigger.date)) / 86400000 > 10) continue;
          const sec = st.secById.get(id);
          const text = `Trailing stop hit (${pf.name}): closed ${Math.round(res.trigger.price * 100) / 100} on ${res.trigger.date}, at or below the stop ${Math.round(res.trigger.stop * 100) / 100}. Rule: ${describeTsl(eff.config).split(";")[0]}. Review the holding; nothing was sold.`;
          const eventId = await record(u.id, r.id, id, `tsl:${start}:${res.trigger.date}`, { kind: "tsl", portfolioId: pf.id, text, asOf: res.trigger.date, stop: res.trigger.stop }, silent);
          if (eventId && !silent) fired.push({ eventId, symbol: sec?.symbol || id, text, value: res.trigger.price, asOf: res.trigger.date, priority: r.priority || "high", kind: "tsl" });
        }
      }
      // ---- PMS limits: a limit set on the PMS page moved into breach (edge only; first sight is recorded silently) ----
      for (const r of rules.filter((x) => (x.kind === "pmslimit" || x.kind === "drift") && x.portfolioId)) {
        const pf = (Array.isArray(u.portfolios) ? u.portfolios : []).find((p) => p.id === r.portfolioId);
        if (!pf) continue;
        const prows = [];
        for (const p of runLedger(pf.txs || []).positions.values()) {
          if (!(p.qty > 0) || !String(p.ref).startsWith("s:")) continue;
          const row = st.rowById.get(p.ref.slice(2)), px = row?.flat?.closeUsd;
          if (px > 0) prows.push({ ref: p.ref, usd: p.qty * px, sector: row.sec?.sector, name: row.sec?.symbol });
        }
        const drift = r.kind === "drift";
        const results = drift ? evaluateDrift(prows, pf.targets, (+r.points || 5) / 100) : evaluateLimits(prows, u.pmsLimits && typeof u.pmsLimits === "object" ? u.pmsLimits : {}, book ? await book(u.id, pf, st) : null);
        if (!results.length) continue;
        const { rows: seen } = await pool.query(`select distinct on (instrument_id) instrument_id, payload->>'state' as state from tas_alert_event where user_id = $1 and rule_id = $2 and instrument_id like 'pms:%' order by instrument_id, fired_at desc, id desc`, [u.id, r.id]);
        const last = Object.fromEntries(seen.map((x) => [x.instrument_id.slice(4), x.state]));
        for (const t of limitTransitions(results, last, st.info.asOf)) {
          const text = drift ? `Weight drifted (${pf.name}): ${t.text} Nothing was changed.` : `Limit breached (${pf.name}): ${t.text} Review the portfolio; nothing was changed.`;
          const eventId = await record(u.id, r.id, `pms:${t.key}`, t.barKey, { kind: r.kind, portfolioId: pf.id, state: t.state, text, asOf: st.info.asOf }, !t.fire);
          if (eventId && t.fire) fired.push({ eventId, symbol: pf.name, text, asOf: st.info.asOf, priority: r.priority || "high", kind: r.kind });
        }
      }
      // ---- watchlist rules: big move, target, stop, 52-week high / low for every stock on the list ----
      for (const r of rules.filter((x) => x.kind === "watchlist" && x.watchlistId)) {
        const wl = wls[r.watchlistId];
        if (!wl) continue;
        const silent = !(await seeded(u.id, r.id)); // first sight: what already holds is recorded, not announced
        if (silent) await record(u.id, r.id, "__seed__", "seed", { seededAt: new Date().toISOString() }, true);
        const ids = (wl.ids || []).map(String).slice(0, cfg.alertMaxInstruments);
        let quotes = {};
        try { quotes = liveQuotes ? liveQuotes(ids) || {} : {}; } catch { quotes = {}; }
        const filed = new Map(); // filings of the last two days, India (tas_filing)
        if (r.events?.filing) {
          const real = ids.filter((x) => /^[0-9a-f-]{36}$/i.test(x));
          const { rows } = await pool.query(`select id::text, instrument_id::text iid, at::text, topic, cat, coalesce(ai_line, text) "text", url from tas_filing where instrument_id = any($1::uuid[]) and cat = any($2) and at > (now() at time zone 'Asia/Kolkata') - interval '2 days' order by at`, [real, FILING_ALERT_CATS]).catch(() => ({ rows: [] }));
          for (const f of rows) { if (!filed.has(f.iid)) filed.set(f.iid, []); filed.get(f.iid).push(f); }
          // switched on later than the rule itself: what is already filed is recorded, not sent
          if (!silent && (await record(u.id, r.id, "__filing__", "seed", { seededAt: new Date().toISOString() }, true))) for (const [iid, l] of filed) for (const ev of filingEvents(l)) await record(u.id, r.id, iid, ev.key, { kind: "watchlist", event: "filing", text: ev.text }, true);
        }
        // results, bulk / block deals and promoter pledges of the last days (India): each kind has its own silent first look
        const exch = await exchangeRows(ids, r.events || {});
        const quiet = {};
        for (const k of ["result", "deal", "pledge", "insider"]) if (r.events?.[k]) quiet[k] = silent || !!(await record(u.id, r.id, `__${k}__`, "seed", { seededAt: new Date().toISOString() }, true));
        for (const id of ids) {
          const row = st.rowById.get(id);
          if (!row) continue;
          for (const ev of exchangeEventsFor(exch, id)) {
            const text = `${WL_EVENTS[ev.event]} (${wl.name}): ${ev.text}`;
            const eventId = await record(u.id, r.id, id, ev.key, { kind: "watchlist", event: ev.event, watchlistId: r.watchlistId, text, asOf: ev.asOf }, quiet[ev.event]);
            if (eventId && !quiet[ev.event]) fired.push({ eventId, symbol: row.sec.symbol, text, asOf: ev.asOf, priority: r.priority || "normal", kind: "watchlist", photo: ev.photo });
          }
          for (const ev of filingEvents(filed.get(id) || [])) {
            const text = `${WL_EVENTS.filing} (${wl.name}): ${ev.text}`;
            const eventId = await record(u.id, r.id, id, ev.key, { kind: "watchlist", event: "filing", watchlistId: r.watchlistId, text, asOf: ev.asOf }, silent);
            if (eventId && !silent) fired.push({ eventId, symbol: row.sec.symbol, text, asOf: ev.asOf, priority: r.priority || "normal", kind: "watchlist" });
          }
          for (const ev of watchEvents(r, { row, quote: quotes[id] || null, meta: wl.meta?.[id] || {}, asOf: st.info.asOf })) {
            const text = `${WL_EVENTS[ev.event]} (${wl.name}): ${ev.text}`;
            const eventId = await record(u.id, r.id, id, ev.key, { kind: "watchlist", event: ev.event, watchlistId: r.watchlistId, text, asOf: ev.asOf }, silent);
            if (eventId && !silent) fired.push({ eventId, symbol: row.sec.symbol, text, value: ev.value, asOf: ev.asOf, priority: r.priority || (ev.event === "stop" ? "high" : "normal"), kind: "watchlist" });
          }
        }
      }
      // ---- a followed investor or fund in the bulk / block deals of the last three days ----
      for (const r of rules.filter((x) => x.kind === "deals")) {
        const names = Array.isArray(u.follows) ? u.follows : [];
        if (!names.length) continue;
        const first = !(await seeded(u.id, r.id));
        if (first) await record(u.id, r.id, "__seed__", "seed", { seededAt: new Date().toISOString() }, true);
        for (const x of followedDeals(await recentDeals(), names)) {
          const text = `${x.client} ${x.side === "BUY" ? "bought" : "sold"} ${Math.round(x.qty).toLocaleString("en-IN")} shares at ₹${x.price} (₹${x.value_cr.toFixed(1)} Cr, ${x.kind} deal)`;
          const eventId = await record(u.id, r.id, x.iid || x.symbol, `deal:${x.id}`, { kind: "deals", text, asOf: x.d }, first);
          if (eventId && !first) fired.push({ eventId, symbol: x.symbol, text, asOf: x.d, priority: r.priority || "normal", kind: "watchlist" });
        }
      }
      // ---- intraday readings from today's 5-minute bars (India and US) ----
      for (const r of rules.filter((x) => x.kind === "intraday" && x.watchlistId && liveBars)) {
        const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
        for (const id of (wls[r.watchlistId]?.ids || []).map(String).slice(0, 60)) {
          const x = await liveBars(id).catch(() => null), day = x?.sessions?.at(-1);
          if (!x?.state?.open || !day) continue;
          const bars = x.bars.slice(-90);
          for (const ev of intradayEvents(bars, r.events || {})) {
            const sym = st.secById.get(id)?.symbol || id, text = `${INTRADAY_EVENTS[ev.event]} (${ev.value})`;
            const eventId = await record(u.id, r.id, id, `intra:${day}:${ev.event}`, { kind: "intraday", event: ev.event, text, asOf: today });
            if (eventId) fired.push({ eventId, symbol: sym, text, asOf: day, priority: r.priority || "normal", kind: "watchlist" });
          }
        }
      }
      // ---- a raw material moved sharply in a week: which listed companies of the watchlist it touches ----
      for (const r of rules.filter((x) => x.kind === "raw" && x.watchlistId)) {
        const items = (wls[r.watchlistId]?.ids || []).map((id) => st.secById.get(String(id))).filter(Boolean).map((s) => ({ symbol: s.symbol, ...rawMaterialsOf(commonSubIndustry(s.subIndustry)) }));
        const keys = [...new Set(items.flatMap((x) => [...(x.buys || []), ...(x.sells || [])]))];
        if (!keys.length) continue;
        const { rows: series } = await pool.query(`select symbol, dates, close from tas_extra_series where symbol = any($1)`, [keys]);
        for (const q of series) {
          const move = weekMove(q, st.info.asOf > istDate() ? st.info.asOf : istDate());
          if (!move || Math.abs(move.pct) < (+r.pct || 5)) continue;
          const text = materialText(NAMES[q.symbol] || q.symbol, move, touched(items, q.symbol));
          const eventId = await record(u.id, r.id, `raw:${q.symbol}`, `raw:${Math.floor(Date.parse(move.date) / 6048e5)}:${move.pct > 0 ? "up" : "down"}`, { kind: "raw", text, asOf: move.date });
          if (eventId) fired.push({ eventId, symbol: NAMES[q.symbol] || q.symbol, text, asOf: move.date, priority: r.priority || "normal", kind: "watchlist" });
        }
      }
      // ---- an important filing from any company in a theme, whether or not it is on a list ----
      for (const r of rules.filter((x) => x.kind === "theme" && business)) {
        const th = THEMES.find((t) => t[0] === r.theme || t.name === r.theme);
        if (!th) continue;
        const silent = !(await seeded(u.id, r.id));
        if (silent) await record(u.id, r.id, "__seed__", "seed", { seededAt: new Date().toISOString() }, true);
        const found = await business.search(th.words || th[1], { market: "India", limit: 400 });
        const ids = found.rows.map((x) => x.id).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
        const { rows } = await pool.query(`select id::text, instrument_id::text iid, symbol, at::text, cat, text from tas_filing where instrument_id = any($1::uuid[]) and cat = any($2) and at > now() - interval '2 days' order by at desc limit 100`, [ids, ["Order won", "Acquisition", "New shares / fund raising", "Merger / demerger", "Buyback", "Open offer"]]);
        for (const f of rows) {
          const text = `${r.theme}: ${f.cat}. ${String(f.text || "").replace(/\s+/g, " ").slice(0, 250)}`;
          const eventId = await record(u.id, r.id, f.iid, `theme:${f.id}`, { kind: "theme", text, asOf: f.at.slice(0, 10) }, silent);
          if (eventId && !silent) fired.push({ eventId, symbol: f.symbol, text, asOf: f.at.slice(0, 10), priority: r.priority || "normal", kind: "watchlist" });
        }
      }
      const tmpl = rules.filter((r) => !["intraday", "raw", "theme"].includes(r.kind) && r.kind !== "indicator" && r.kind !== "eti" && r.kind !== "weinstein" && r.kind !== "tsl" && r.kind !== "pmslimit" && r.kind !== "drift" && r.kind !== "watchlist" && r.kind !== "deals");
      if (tmpl.length) {
        let sectorCtx = null;
        if (tmpl.some((r) => r.template === "sector_rsc_ewcw")) {
          const { rows } = await pool.query(`select scope_key, sectors from tas_rotation`);
          sectorCtx = { rotation: Object.fromEntries(rows.map((x) => [x.scope_key, x.sectors])), ewcw: await data.api.ewcw() };
        }
        for (const r of tmpl) {
          const matches = evaluateAlerts([r], st.rows, wls, sectorCtx, st.info.asOf);
          // what is new since the last look (tas_screen_state); before 23 Dec 2026 a stock that kept matching was sent again every session
          const { rows: sr } = await pool.query(`select as_of, ids from tas_screen_state where user_id = $1 and rule_id = $2`, [u.id, r.id]);
          const [pAsOf, ...pSig] = String(sr[0]?.as_of || "").split("\n");
          const res = newMatches(r, sr[0] ? { asOf: pAsOf, sig: pSig.join("\n"), ids: sr[0].ids || [] } : null, matches, st.info.asOf);
          const names = [];
          for (const m of res.fresh.slice(0, 500)) {
            const eventId = await record(u.id, r.id, m.id || m.symbol, m.once ? "once" : m.asOf || st.info.asOf, { template: r.template, text: m.detail, name: m.name }, false);
            if (eventId) names.push({ eventId, m });
          }
          // the state is saved after the events: a crash in between finds the same matches again and the unique key swallows them
          await pool.query(`insert into tas_screen_state (user_id, rule_id, as_of, ids, updated_at) values ($1, $2, $3, $4, now()) on conflict (user_id, rule_id) do update set as_of = excluded.as_of, ids = excluded.ids, updated_at = now()`,
            [u.id, r.id, `${res.state.asOf}\n${ruleSignature(r)}`, res.state.ids]);
          if (res.seeded) await record(u.id, r.id, "__seed__", "seed", { seededAt: new Date().toISOString(), matches: matches.length }, true);
          if (names.length > 8) fired.push({ eventId: names[0].eventId, eventIds: names.map((x) => x.eventId), symbol: r.name || "Screen", text: `${names.length} new matches: ${names.slice(0, 25).map((x) => x.m.symbol).join(", ")}${names.length > 25 ? ` and ${names.length - 25} more` : ""}`, asOf: st.info.asOf, priority: r.priority || "normal" });
          else for (const { eventId, m } of names) fired.push({ eventId, symbol: m.symbol, text: r.name || m.detail, asOf: m.asOf, priority: r.priority || "normal" });
        }
      }
      } catch (e) { stats.errors.user = (stats.errors.user || 0) + 1; log(`[alerts] rules of ${u.id} stopped early: ${e.message}`); }
      if (fired.length) { try { await deliver(u, fired); total += fired.length; } catch (e) { log(`[alerts] sending to ${u.id}: ${e.message}`); } }
    }
    if (total) log(`[alerts] ${total} new alert(s) delivered`);
    let deriv = null;
    try { deriv = await derivTick(); } catch (e) { log(`[alerts] derivatives: ${e.message}`); deriv = { error: e.message }; }
    stats.lastRun = { at: new Date().toISOString(), fired: total, deriv };
    return { users: list.length, fired: total, deriv };
  }

  async function sendTest(user) {
    if (!user.telegram_chat_id) return { error: "Telegram is not linked for this account" };
    await telegram.send(user.telegram_chat_id, "✅ <b>GQ XRayDar</b>\nTelegram alerts are working for your account.");
    return { ok: true };
  }

  return { tick, derivTick, sendTest, stats: () => stats, hooks };
}

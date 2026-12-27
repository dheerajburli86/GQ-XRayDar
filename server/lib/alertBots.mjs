// Two Telegram bots of their own for alerts (owner, 15 Dec 2026): one for WATCHLIST alerts, one for PORTFOLIO alerts
// (trailing stops). Each has its own token, so each may poll getUpdates for itself (Telegram allows one poller per
// token; keep ONE ta-server replica). A person links each bot once with a code from the app (/start <code>), or
// sends that bot's alerts to a Telegram channel of their own (they add the bot to the channel as an admin and type
// its @name in the app). Links live in tas_alert_bot_link. Nothing typed to these bots is executed: /start, /unlink
// and a help line only. When a person has not linked the bot for a kind, the alert goes to the GQ agent's chat as before.
import { esc } from "./telegram.mjs";

export const ALERT_BOTS = {
  watch: { title: "XRD Watchlist Alerts", kinds: ["watchlist"], env: "TELEGRAM_WATCH_BOT_TOKEN", userEnv: "TELEGRAM_WATCH_BOT_USERNAME", defaultUser: "XRDwatchlistalerts_bot" },
  portfolio: { title: "XRD Portfolio Alerts", kinds: ["tsl", "portfolio", "pmslimit", "drift"], env: "TELEGRAM_PORTFOLIO_BOT_TOKEN", userEnv: "TELEGRAM_PORTFOLIO_BOT_USERNAME", defaultUser: "XRDportfolioalerts_bot" },
};
export const botForKind = (kind) => Object.keys(ALERT_BOTS).find((b) => ALERT_BOTS[b].kinds.includes(kind)) || null;

export function createAlertBot({ bot, token, username, apiBase = "https://api.telegram.org", pool, fetchImpl = fetch, log = console.log }) {
  const def = ALERT_BOTS[bot];
  const enabled = !!token;
  let offset = 0, stopped = false, running = false;
  async function call(method, body, { timeoutMs = 20_000 } = {}) {
    let r;
    try { r = await fetchImpl(`${apiBase}/bot${token}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) }); }
    catch (e) { const x = new Error(`telegram unreachable: ${e.message}`); x.code = 0; throw x; }
    const j = await r.json().catch(() => ({}));
    if (!j.ok) { const e = new Error(j.description || `telegram ${r.status}`); e.code = j.error_code || r.status; throw e; }
    return j.result;
  }
  const send = (chatId, html) => call("sendMessage", { chat_id: chatId, text: String(html).slice(0, 4000), parse_mode: "HTML", disable_web_page_preview: true });

  /** A picture after a message (a result card). */
  async function photo(chatId, buf) { const fd = new FormData(); fd.set("chat_id", String(chatId)); fd.set("photo", new Blob([buf], { type: "image/png" }), "result.png"); const r = await fetchImpl(`${apiBase}/bot${token}/sendPhoto`, { method: "POST", body: fd, signal: AbortSignal.timeout(30_000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); }

  async function handle(upd) {
    const m = upd.message;
    if (!m?.chat || m.chat.type !== "private" || typeof m.text !== "string") return;
    const chatId = String(m.chat.id);
    const text = m.text.trim(), cmd = text.split(/\s+/)[0].toLowerCase().replace(/@\w+$/, ""), arg = text.slice(text.split(/\s+/)[0].length).trim();
    const name = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ") || m.from?.username || null;
    if (cmd === "/start") {
      const code = arg.replace(/\D/g, "");
      if (!code) { await send(chatId, `👋 <b>${esc(def.title)}</b>\nOpen GQ XRayDar → Alerts → Telegram and tap <b>Link</b> next to this bot. Its alerts then arrive here.`); return; }
      const { rows } = await pool.query(`delete from tas_link_code where code = $1 and expires_at > now() returning user_id`, [code]);
      if (!rows.length) { await send(chatId, "That code is wrong or has expired. Get a new one in the app (Alerts → Telegram)."); return; }
      await pool.query(`insert into tas_alert_bot_link (user_id, bot, chat_id, name, updated_at) values ($1, $2, $3, $4, now())
        on conflict (user_id, bot) do update set chat_id = excluded.chat_id, name = excluded.name, updated_at = now()`, [rows[0].user_id, bot, chatId, name]);
      await send(chatId, `✅ <b>Linked.</b> ${esc(def.title)} for your XRayDar account arrive here now. Send /unlink to stop.`);
      return;
    }
    if (cmd === "/unlink" || cmd === "/stop") { await pool.query(`delete from tas_alert_bot_link where bot = $1 and chat_id = $2`, [bot, chatId]); await send(chatId, "Unlinked. Nothing more will be sent here."); return; }
    await send(chatId, `This bot only sends <b>${esc(def.title)}</b> from GQ XRayDar. Commands: /start &lt;code&gt;, /unlink.`);
  }
  async function loop() {
    if (running || !enabled) return;
    running = true;
    let wait = 1000;
    await call("deleteWebhook", { drop_pending_updates: false }).catch(() => {});
    while (!stopped) {
      try {
        const ups = await call("getUpdates", { offset, timeout: 25, allowed_updates: ["message"] }, { timeoutMs: 40_000 });
        wait = 1000;
        for (const u of ups) { offset = u.update_id + 1; try { await handle(u); } catch (e) { log(`[${bot}bot] update: ${e.message}`); } }
      } catch (e) { log(`[${bot}bot] poll: ${e.message}`); await new Promise((r) => setTimeout(r, wait)); wait = Math.min(wait * 2, 30_000); }
    }
    running = false;
  }
  /** Point this bot at a channel of the person's own: the bot must be an admin there; a test message proves it. */
  async function linkChannel(userId, channel) {
    const ch = String(channel || "").trim();
    if (!/^(@[A-Za-z0-9_]{4,64}|-100\d{5,20})$/.test(ch)) throw Object.assign(new Error("give the channel as @channelname (or its -100… id)"), { status: 400 });
    try { await send(ch, `✅ <b>${esc(def.title)}</b> from GQ XRayDar will be posted in this channel.`); }
    catch (e) { throw Object.assign(new Error(`could not post in ${ch}: add @${username} to the channel as an admin first (${e.message})`), { status: 400 }); }
    await pool.query(`insert into tas_alert_bot_link (user_id, bot, chat_id, name, updated_at) values ($1, $2, $3, $4, now())
      on conflict (user_id, bot) do update set chat_id = excluded.chat_id, name = excluded.name, updated_at = now()`, [userId, bot, ch, ch]);
    return { linked: true, chat: ch };
  }
  return { bot, enabled, username, title: def.title, send, photo, handle, linkChannel, start: () => { if (enabled) loop().catch((e) => log(`[${bot}bot] stopped: ${e.message}`)); }, stop: () => { stopped = true; } };
}

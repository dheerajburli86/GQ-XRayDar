// "Send to Telegram": the XRayDar share bot (@GQXRAYDAR_bot). It has its OWN token, so it may poll getUpdates
// (the GQ agent polls its own bot; Telegram allows one poller PER TOKEN). Run ONE replica of the TA server.
// People link once with a code from the app (deep link /start <code>); after that the app sends pictures and
// links to that chat. Nothing a person types to this bot is ever executed: it answers /start, /unlink, /help only.
import { esc } from "./telegram.mjs";

export function createShareBot({ cfg, pool, fetchImpl = fetch, log = console.log }) {
  const enabled = !!cfg.shareBotToken;
  const base = () => `${cfg.telegramApiBase}/bot${cfg.shareBotToken}`;
  let offset = 0, stopped = false, running = false;

  async function call(method, body, { form = false, timeoutMs = 20_000 } = {}) {
    let r;
    try {
      r = await fetchImpl(`${base()}/${method}`, { method: "POST", ...(form ? { body } : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) { const x = new Error(`telegram unreachable: ${e.name === "TimeoutError" ? "timed out" : e.message}`); x.code = 0; throw x; }
    const j = await r.json().catch(() => ({}));
    if (!j.ok) { const e = new Error(j.description || `telegram ${r.status}`); e.code = j.error_code || r.status; throw e; }
    return j.result;
  }
  const button = (url) => (url && /^https?:\/\//.test(url) ? { reply_markup: { inline_keyboard: [[{ text: "Open in XRayDar", url }]] } } : {});

  async function message(chatId, html, link) {
    if (!enabled) throw new Error("the Telegram share bot is not configured");
    return call("sendMessage", { chat_id: chatId, text: String(html).slice(0, 4000), parse_mode: "HTML", disable_web_page_preview: true, ...button(link) });
  }
  /** A picture (PNG / JPEG buffer) with a caption (HTML, up to 1024 chars) and an optional "Open" button. */
  async function photo(chatId, buf, mime, captionHtml, link) {
    if (!enabled) throw new Error("the Telegram share bot is not configured");
    const fd = new FormData();
    fd.set("chat_id", String(chatId));
    fd.set("parse_mode", "HTML");
    if (captionHtml) fd.set("caption", String(captionHtml).slice(0, 1000));
    const b = button(link);
    if (b.reply_markup) fd.set("reply_markup", JSON.stringify(b.reply_markup));
    fd.set("photo", new Blob([buf], { type: mime || "image/png" }), mime === "image/jpeg" ? "chart.jpg" : "chart.png");
    try { return await call("sendPhoto", fd, { form: true, timeoutMs: 40_000 }); }
    catch (e) {
      // very wide or very tall pictures are refused as photos: send them as a file instead
      if (e.code === 400 && /PHOTO_INVALID_DIMENSIONS|IMAGE_PROCESS_FAILED|too big/i.test(e.message)) {
        const fd2 = new FormData();
        fd2.set("chat_id", String(chatId)); fd2.set("parse_mode", "HTML");
        if (captionHtml) fd2.set("caption", String(captionHtml).slice(0, 1000));
        if (b.reply_markup) fd2.set("reply_markup", JSON.stringify(b.reply_markup));
        fd2.set("document", new Blob([buf], { type: mime || "image/png" }), "chart.png");
        return call("sendDocument", fd2, { form: true, timeoutMs: 40_000 });
      }
      throw e;
    }
  }

  /** Any file (an Excel workbook, a PDF) with a caption. */
  async function document(chatId, buf, name, captionHtml) {
    if (!enabled) throw new Error("the Telegram share bot is not configured");
    const fd = new FormData();
    fd.set("chat_id", String(chatId)); fd.set("parse_mode", "HTML");
    if (captionHtml) fd.set("caption", String(captionHtml).slice(0, 1000));
    fd.set("document", new Blob([buf]), name);
    return call("sendDocument", fd, { form: true, timeoutMs: 60_000 });
  }

  async function handle(upd) {
    const m = upd.message;
    if (!m || !m.chat || m.chat.type !== "private" || typeof m.text !== "string") return;
    const chatId = String(m.chat.id), userId = String(m.from?.id ?? m.chat.id);
    const name = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ") || m.from?.username || null;
    const text = m.text.trim();
    const cmd = text.split(/\s+/)[0].toLowerCase().replace(/@\w+$/, "");
    const arg = text.slice(text.split(/\s+/)[0].length).trim();
    if (cmd === "/start" || cmd === "/link") {
      // anyone who presses Start can be reached by @username (their choice; /stop removes them)
      if (m.from?.username) await pool.query(`insert into tas_tg_contact (tg_user_id, chat_id, username, name, updated_at) values ($1, $2, $3, $4, now())
          on conflict (tg_user_id) do update set chat_id = excluded.chat_id, username = excluded.username, name = excluded.name, updated_at = now()`, [userId, chatId, String(m.from.username).toLowerCase(), name]);
      const code = arg.replace(/\D/g, "");
      if (!code) { await message(chatId, "👋 <b>GQ XRayDar share bot</b>\n" + (m.from?.username ? "People can now send you charts and messages by your Telegram username @" + esc(m.from.username) + ". Send /stop to switch that off.\n" : "You have no Telegram username set, so people cannot find you by it (Telegram → Settings → Username).\n") + "Open the app → any chart → <b>Send → Telegram</b> → <b>Link Telegram</b>, then tap the link it shows. It sends your chart pictures here."); return; }
      const { rows } = await pool.query(`delete from tas_link_code where code = $1 and expires_at > now() returning user_id`, [code]);
      if (!rows.length) { await message(chatId, "That code is wrong or has expired. Get a new one in the app (Send → Telegram → Link Telegram)."); return; }
      await pool.query(`update tas_user set share_chat_id = null, share_user_id = null, share_name = null where share_user_id = $1 and id <> $2`, [userId, rows[0].user_id]);
      const { rows: u } = await pool.query(`update tas_user set share_chat_id = $2, share_user_id = $3, share_name = $4 where id = $1 returning email`, [rows[0].user_id, chatId, userId, name]);
      await message(chatId, `✅ <b>Linked</b> to ${esc(u[0]?.email || "your XRayDar account")}.\nGo back to the XRayDar dashboard: it will tell you it is linked.\nCharts and messages people send you from the app arrive here. Send /unlink to stop.`);
      return;
    }
    if (cmd === "/unlink" || cmd === "/stop") {
      await pool.query(`delete from tas_tg_contact where tg_user_id = $1`, [userId]);
      await pool.query(`update tas_user set share_chat_id = null, share_user_id = null, share_name = null where share_user_id = $1`, [userId]);
      await message(chatId, "Unlinked. Nothing more will be sent here.");
      return;
    }
    await message(chatId, "This bot only receives what you send from <b>GQ XRayDar</b> (Send → Telegram). Commands: /start &lt;code&gt;, /unlink.");
  }

  async function loop() {
    if (running || !enabled) return;
    running = true;
    let wait = 1000;
    // a webhook left on the bot would make getUpdates fail with 409: clear it once
    await call("deleteWebhook", { drop_pending_updates: false }).catch(() => {});
    while (!stopped) {
      try {
        const ups = await call("getUpdates", { offset, timeout: 25, allowed_updates: ["message"] }, { timeoutMs: 40_000 });
        wait = 1000;
        for (const u of ups) { offset = u.update_id + 1; try { await handle(u); } catch (e) { log(`[sharebot] update ${u.update_id}: ${e.message}`); } }
      } catch (e) {
        // 409 = a second poller on this token (an overlapping deploy): back off, the old one is going away
        log(`[sharebot] poll: ${e.message}`);
        await new Promise((r) => setTimeout(r, wait)); wait = Math.min(wait * 2, 30_000);
      }
    }
    running = false;
  }
  return { enabled, message, photo, document, handle, start: () => { if (enabled) loop().catch((e) => log(`[sharebot] stopped: ${e.message}`)); }, stop: () => { stopped = true; }, username: cfg.shareBotUsername };
}

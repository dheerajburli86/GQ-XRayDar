// GQ XRayDar Team Group bot (@GQXrayDarGroup_bot). Lives ONLY in Telegram: it is not part of the dashboard.
// It keeps the group's conversation, standing instructions, PDFs (text extracted) and reminders, and gives each
// person's Grok a private read / post link. Its OWN token, its OWN getUpdates poller: run ONE replica.
import crypto from "node:crypto";
import { esc } from "./telegram.mjs";
import { parseWhen, nextDue, fmtIst } from "./groupParse.mjs";

const MAX_PDF = 15 * 1024 * 1024;
const HELP = `<b>GQ XRayDar Team Group bot</b>
Everything said here is kept, so it can be found later.
<b>/instruct</b> &lt;text&gt;: save a standing instruction or idea
<b>/instructions</b>: list them · <b>/forget</b> &lt;n&gt;: retire one
<b>/remind</b> &lt;when&gt; | &lt;text&gt;: e.g. <code>/remind tomorrow 9am | review the RSIMMA fix</code>, <code>/remind in 2h | call</code>, <code>/remind weekdays 9am | standup</code>
<b>/reminders</b>: pending · <b>/done</b> &lt;n&gt;: cancel one
<b>/search</b> &lt;words&gt;: find what was said before
<b>/files</b>: PDFs and files shared here
<b>/grokkey</b> &lt;name&gt;: (send this to me in private) a private link so your Grok can read and post here
<b>/revoke</b> &lt;name&gt;: switch a link off`;

export function createGroupBot({ cfg, pool, fetchImpl = fetch, log = console.log, now = () => Date.now() }) {
  const enabled = !!cfg.groupBotToken;
  const base = () => `${cfg.telegramApiBase}/bot${cfg.groupBotToken}`;
  let offset = 0, stopped = false, running = false, tick = null;

  async function call(method, body, { timeoutMs = 20_000 } = {}) {
    let r;
    try { r = await fetchImpl(`${base()}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) }); }
    catch (e) { const x = new Error(`telegram unreachable: ${e.name === "TimeoutError" ? "timed out" : e.message}`); x.code = 0; throw x; }
    const j = await r.json().catch(() => ({}));
    if (!j.ok) { const e = new Error(j.description || `telegram ${r.status}`); e.code = j.error_code || r.status; throw e; }
    return j.result;
  }
  const say = (chatId, html, extra = {}) => call("sendMessage", { chat_id: chatId, text: String(html).slice(0, 4000), parse_mode: "HTML", disable_web_page_preview: true, ...extra });
  const boundChat = async () => (await pool.query(`select chat_id, title from tas_group_chat where active order by bound_at desc limit 1`)).rows[0] || null;
  const nameOf = (u) => [u?.first_name, u?.last_name].filter(Boolean).join(" ") || u?.username || "Someone";

  async function store(chatId, m, source = "telegram") {
    const kind = m.document ? "file" : m.photo ? "photo" : m.voice || m.audio ? "audio" : m.video ? "video" : m.sticker ? "sticker" : "text";
    const doc = m.document || m.voice || m.audio || m.video || null;
    const photo = m.photo ? m.photo[m.photo.length - 1] : null;
    const text = m.text ?? m.caption ?? null;
    const { rows } = await pool.query(
      `insert into tas_group_msg (chat_id, tg_msg_id, from_id, from_name, from_username, kind, text, file_id, file_name, mime, size, source, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, to_timestamp($13))
       on conflict (chat_id, tg_msg_id) where tg_msg_id is not null do update set text = excluded.text returning id`,
      [chatId, m.message_id, String(m.from?.id ?? ""), nameOf(m.from), m.from?.username || null, kind, text, doc?.file_id || photo?.file_id || null,
        doc?.file_name || (photo ? "photo.jpg" : null), doc?.mime_type || (photo ? "image/jpeg" : null), doc?.file_size || photo?.file_size || null, source, m.date || now() / 1000]);
    return { id: rows[0].id, kind, doc, photo };
  }

  /** Download a shared PDF and keep its text, so it can be searched and read by a Grok. */
  async function keepFile(chatId, msgId, doc, m) {
    const name = doc.file_name || "file", mime = doc.mime_type || "";
    const isPdf = /pdf/i.test(mime) || /\.pdf$/i.test(name);
    const { rows } = await pool.query(`insert into tas_group_file (msg_id, chat_id, name, mime, size, status) values ($1,$2,$3,$4,$5,$6) returning id`, [msgId, chatId, name, mime, doc.file_size || null, isPdf ? "reading" : "stored"]);
    if (!isPdf) return;
    const fid = rows[0].id;
    try {
      if ((doc.file_size || 0) > MAX_PDF) throw new Error("larger than 15 MB");
      const f = await call("getFile", { file_id: doc.file_id });
      const r = await fetchImpl(`${cfg.telegramApiBase}/file/bot${cfg.groupBotToken}/${f.file_path}`, { signal: AbortSignal.timeout(60_000) });
      if (!r.ok) throw new Error(`download ${r.status}`);
      const buf = new Uint8Array(await r.arrayBuffer());
      const { extractText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(buf);
      const { text } = await extractText(pdf, { mergePages: true });
      const t = String(text || "").trim();
      await pool.query(`update tas_group_file set text_extract = $2, status = $3 where id = $1`, [fid, t.slice(0, 400_000), t ? "read" : "no_text"]);
      await say(chatId, t ? `📄 Kept <b>${esc(name)}</b> (${t.length.toLocaleString("en-IN")} characters of text). /search finds words inside it.` : `📄 Kept <b>${esc(name)}</b>, but it has no readable text (a scan or pictures).`, { reply_to_message_id: m.message_id });
    } catch (e) {
      await pool.query(`update tas_group_file set status = $2 where id = $1`, [fid, `failed: ${e.message}`.slice(0, 120)]);
      await say(chatId, `📄 Kept the file name <b>${esc(name)}</b>, but could not read it (${esc(e.message)}).`, { reply_to_message_id: m.message_id }).catch(() => {});
    }
  }

  const fmtMsg = (r) => `${fmtIst(new Date(r.created_at).getTime())} ${r.from_name || "?"}${r.source === "web" ? " (Grok)" : ""}: ${r.text || `[${r.kind}${r.file_name ? " " + r.file_name : ""}]`}`;

  /** Commands. Returns HTML to answer with, or null when `text` is not a command. */
  async function command(chatId, who, text) {
    const sp = text.trim().split(/\s+/);
    const cmd = sp[0].toLowerCase().replace(/@\w+$/, "");
    const arg = text.trim().slice(sp[0].length).trim();
    if (cmd === "/help" || cmd === "/start") return HELP;
    if (cmd === "/instruct" || cmd === "/i" || cmd === "/instruction") {
      if (!arg) return "Write the instruction after the command: <code>/instruct always quote the source for any figure</code>";
      const { rows } = await pool.query(`insert into tas_group_instruction (chat_id, text, by_name) values ($1,$2,$3) returning id`, [chatId, arg.slice(0, 3000), who]);
      return `✅ Saved as instruction <b>#${rows[0].id}</b>. /instructions lists them.`;
    }
    if (cmd === "/instructions") {
      const { rows } = await pool.query(`select id, text, by_name, created_at from tas_group_instruction where chat_id = $1 and active order by id`, [chatId]);
      return rows.length ? "<b>Standing instructions</b>\n" + rows.map((r) => `#${r.id} ${esc(r.text)} <i>(${esc(r.by_name || "?")}, ${fmtIst(new Date(r.created_at).getTime()).slice(0, 10)})</i>`).join("\n") : "No instructions saved yet. Use /instruct.";
    }
    if (cmd === "/forget") {
      const id = Number(arg.replace(/\D/g, ""));
      if (!id) return "Say which one: <code>/forget 3</code>";
      const { rowCount } = await pool.query(`update tas_group_instruction set active = false, retired_at = now() where id = $1 and chat_id = $2 and active`, [id, chatId]);
      return rowCount ? `Retired instruction #${id}.` : `No active instruction #${id}.`;
    }
    if (cmd === "/remind") {
      let when = null, body = "";
      if (arg.includes("|")) { const i = arg.indexOf("|"); when = parseWhen(arg.slice(0, i), now()); body = arg.slice(i + 1).trim(); }
      else { const m = arg.match(/^(in \d+(?:\.\d+)? ?[a-z]+)\s+(.+)$/i); if (m) { when = parseWhen(m[1], now()); body = m[2].trim(); } }
      if (!body) return "Use: <code>/remind tomorrow 9am | what to remember</code> (also <code>in 2h</code>, <code>friday 4pm</code>, <code>2026-12-20 09:30</code>, <code>weekdays 9am</code>). Times are India time.";
      if (!when) return "I could not read that time (India time). Try <code>in 2h</code>, <code>tomorrow 9am</code>, <code>friday 4pm</code>, <code>2026-12-20 09:30</code> or <code>weekdays 9am</code>, then <code>|</code> and the note.";
      const { rows } = await pool.query(`insert into tas_group_reminder (chat_id, text, due_at, recur, by_name) values ($1,$2,to_timestamp($3),$4,$5) returning id`, [chatId, body.slice(0, 2000), when.due / 1000, when.recur, who]);
      return `⏰ Reminder <b>#${rows[0].id}</b> set for <b>${fmtIst(when.due)}</b>${when.recur ? ` (${when.recur})` : ""}: ${esc(body)}`;
    }
    if (cmd === "/reminders") {
      const { rows } = await pool.query(`select id, text, due_at, recur from tas_group_reminder where chat_id = $1 and sent_at is null and not cancelled order by due_at limit 30`, [chatId]);
      const { rows: rec } = await pool.query(`select id, text, due_at, recur from tas_group_reminder where chat_id = $1 and recur is not null and not cancelled and sent_at is not null and id not in (select id from tas_group_reminder where sent_at is null) limit 0`, [chatId]);
      void rec;
      return rows.length ? "<b>Pending reminders</b>\n" + rows.map((r) => `#${r.id} ${fmtIst(new Date(r.due_at).getTime())}${r.recur ? ` (${r.recur})` : ""}: ${esc(r.text)}`).join("\n") : "No pending reminders.";
    }
    if (cmd === "/done" || cmd === "/cancel") {
      const id = Number(arg.replace(/\D/g, ""));
      if (!id) return "Say which one: <code>/done 4</code>";
      const { rowCount } = await pool.query(`update tas_group_reminder set cancelled = true where id = $1 and chat_id = $2 and not cancelled`, [id, chatId]);
      return rowCount ? `Reminder #${id} cancelled.` : `No active reminder #${id}.`;
    }
    if (cmd === "/search" || cmd === "/find") {
      const q = arg.replace(/[%_\\]/g, " ").trim();
      if (q.length < 2) return "Write what to look for: <code>/search RSIMMA</code>";
      const like = `%${q}%`;
      const { rows } = await pool.query(`select created_at, from_name, source, kind, text, file_name from tas_group_msg where chat_id = $1 and (text ilike $2 or file_name ilike $2) order by id desc limit 8`, [chatId, like]);
      const { rows: files } = await pool.query(`select id, name, position(lower($2) in lower(text_extract)) as pos, text_extract from tas_group_file where chat_id = $1 and text_extract ilike $3 order by id desc limit 3`, [chatId, q, like]);
      if (!rows.length && !files.length) return `Nothing found for “${esc(q)}”.`;
      let out = `<b>Found for “${esc(q)}”</b>\n` + rows.map((r) => esc(fmtMsg(r)).slice(0, 380)).join("\n");
      for (const f of files) out += `\n📄 <b>${esc(f.name)}</b>: …${esc(String(f.text_extract).slice(Math.max(0, f.pos - 60), f.pos + 140).replace(/\s+/g, " "))}…`;
      return out;
    }
    if (cmd === "/files") {
      const { rows } = await pool.query(`select id, name, status, created_at from tas_group_file where chat_id = $1 order by id desc limit 15`, [chatId]);
      return rows.length ? "<b>Files shared here</b>\n" + rows.map((r) => `#${r.id} ${esc(r.name)} (${esc(r.status)}) ${fmtIst(new Date(r.created_at).getTime()).slice(0, 10)}`).join("\n") : "No files yet.";
    }
    return null;
  }

  async function makeKey(name, tgUserId) {
    const key = "gqg_" + crypto.randomBytes(24).toString("hex");
    await pool.query(`insert into tas_group_key (key_hash, name, tg_user_id) values ($1,$2,$3)`, [crypto.createHash("sha256").update(key).digest("hex"), name.slice(0, 60), tgUserId]);
    return key;
  }
  const keyFrom = async (key) => {
    if (!/^gqg_[0-9a-f]{48}$/.test(String(key || ""))) return null;
    const h = crypto.createHash("sha256").update(key).digest("hex");
    const { rows } = await pool.query(`update tas_group_key set last_used_at = now() where key_hash = $1 and not revoked returning id, name`, [h]);
    return rows[0] || null;
  };

  async function handle(upd) {
    const m = upd.message || upd.edited_message;
    if (!m || !m.chat) return;
    const chatId = String(m.chat.id), isGroup = m.chat.type === "group" || m.chat.type === "supergroup";
    const text = (m.text || "").trim();
    const first = text.split(/\s+/)[0]?.toLowerCase().replace(/@\w+$/, "") || "";
    // ---- private chat: help and personal Grok links only
    if (m.chat.type === "private") {
      const who = nameOf(m.from);
      if (first === "/grokkey") {
        const g = await boundChat();
        if (!g) return void say(chatId, "The team group is not set up yet.");
        let member = false;
        try { const cm = await call("getChatMember", { chat_id: g.chat_id, user_id: m.from.id }); member = ["creator", "administrator", "member"].includes(cm.status); } catch { /* not a member */ }
        if (!member) return void say(chatId, "Only members of the team group can get a link.");
        const name = text.slice(first.length).trim() || who;
        const key = await makeKey(name, String(m.from.id));
        const url = `${cfg.publicUrl || ""}/api/group/read?key=${key}`;
        return void say(chatId, `🔑 Private link for <b>${esc(name)}</b>'s Grok. Keep it secret: anyone holding it can read and post in the team group.\n\n<b>Read:</b>\n<code>${esc(url)}</code>\n<b>Post:</b>\n<code>${esc(url.replace("/read?", "/post?") + "&text=YOUR+MESSAGE")}</code>\n\nSend <code>/revoke ${esc(name)}</code> here to switch it off.`);
      }
      if (first === "/revoke") {
        const name = text.slice(first.length).trim();
        const { rowCount } = await pool.query(`update tas_group_key set revoked = true where tg_user_id = $1 and lower(name) = lower($2) and not revoked`, [String(m.from.id), name || who]);
        return void say(chatId, rowCount ? "Switched off." : "No active link with that name is yours.");
      }
      return void say(chatId, "👋 I am the <b>GQ XRayDar Team Group</b> bot. I work inside the team group. Here in private I only give you a Grok link: send <code>/grokkey YourName</code>.");
    }
    if (!isGroup) return;
    // ---- binding the group (secret code, set on the server)
    if (first === "/bind") {
      const code = text.slice(first.length).trim();
      if (!cfg.groupBindCode || code.length < 8 || !crypto.timingSafeEqual(crypto.createHash("sha256").update(code).digest(), crypto.createHash("sha256").update(cfg.groupBindCode).digest()))
        return void say(chatId, "That code is not right.");
      await pool.query(`update tas_group_chat set active = false where chat_id <> $1`, [chatId]);
      await pool.query(`insert into tas_group_chat (chat_id, title, active) values ($1,$2,true) on conflict (chat_id) do update set title = excluded.title, active = true, bound_at = now()`, [chatId, m.chat.title || null]);
      return void say(chatId, "✅ This group is now the <b>GQ XRayDar team group</b>. Everything said here is kept.\n\n" + HELP);
    }
    const g = await boundChat();
    if (!g || g.chat_id !== chatId) return; // any other group is ignored
    if (upd.edited_message) { await pool.query(`update tas_group_msg set text = $3 where chat_id = $1 and tg_msg_id = $2`, [chatId, m.message_id, m.text ?? m.caption ?? null]); return; }
    if (m.from?.is_bot) return;
    const saved = await store(chatId, m);
    if (saved.doc && saved.kind === "file") keepFile(chatId, saved.id, saved.doc, m).catch((e) => log(`[groupbot] file: ${e.message}`));
    if (text.startsWith("/")) {
      const out = await command(chatId, nameOf(m.from), text);
      if (out) await say(chatId, out, { reply_to_message_id: m.message_id });
    }
  }

  async function remindTick() {
    if (!enabled) return;
    const g = await boundChat(); if (!g) return;
    const { rows } = await pool.query(`select id, text, due_at, recur, by_name from tas_group_reminder where chat_id = $1 and sent_at is null and not cancelled and due_at <= to_timestamp($2) order by due_at limit 10`, [g.chat_id, now() / 1000]);
    for (const r of rows) {
      const n = r.recur ? nextDue(new Date(r.due_at).getTime(), r.recur) : null;
      // claim it first, so an overlapping run can never send it twice
      const claim = n
        ? await pool.query(`update tas_group_reminder set due_at = to_timestamp($2) where id = $1 and due_at = $3 and not cancelled`, [r.id, n / 1000, r.due_at])
        : await pool.query(`update tas_group_reminder set sent_at = now() where id = $1 and sent_at is null and not cancelled`, [r.id]);
      if (!claim.rowCount) continue;
      await say(g.chat_id, `⏰ <b>Reminder</b>${r.by_name ? ` (set by ${esc(r.by_name)})` : ""}\n${esc(r.text)}${n ? `\n<i>Next: ${fmtIst(n)}</i>` : ""}`).catch((e) => log(`[groupbot] reminder ${r.id}: ${e.message}`));
    }
  }

  // ---- what a Grok may do, through its private link
  const api = {
    keyFrom,
    /** Plain-text view of the group: standing instructions, pending reminders, then messages. */
    async read({ after = 0, limit = 200, q = "" } = {}) {
      const g = await boundChat(); if (!g) return "The team group is not set up yet.";
      const lim = Math.min(Math.max(Number(limit) || 200, 1), 500);
      const like = q ? `%${String(q).replace(/[%_\\]/g, " ").trim()}%` : null;
      const { rows: msgs } = await pool.query(`select id, created_at, from_name, source, kind, text, file_name from tas_group_msg where chat_id = $1 and id > $2 ${like ? "and (text ilike $4 or file_name ilike $4)" : ""} order by id ${after ? "asc" : "desc"} limit $3`, like ? [g.chat_id, Number(after) || 0, lim, like] : [g.chat_id, Number(after) || 0, lim]);
      if (!after) msgs.reverse();
      const { rows: ins } = await pool.query(`select id, text, by_name from tas_group_instruction where chat_id = $1 and active order by id`, [g.chat_id]);
      const { rows: rem } = await pool.query(`select id, text, due_at, recur from tas_group_reminder where chat_id = $1 and sent_at is null and not cancelled order by due_at limit 30`, [g.chat_id]);
      const { rows: files } = await pool.query(`select id, name, status from tas_group_file where chat_id = $1 order by id desc limit 20`, [g.chat_id]);
      const last = msgs.length ? msgs[msgs.length - 1].id : Number(after) || 0;
      return [
        `GQ XRAYDAR TEAM GROUP (times are India time). Commands a Grok can post: /instruct /remind /search, same as in Telegram.`,
        `\nSTANDING INSTRUCTIONS\n${ins.length ? ins.map((r) => `#${r.id} ${r.text} (${r.by_name || "?"})`).join("\n") : "(none)"}`,
        `\nPENDING REMINDERS\n${rem.length ? rem.map((r) => `#${r.id} ${fmtIst(new Date(r.due_at).getTime())}${r.recur ? ` (${r.recur})` : ""}: ${r.text}`).join("\n") : "(none)"}`,
        `\nFILES (open one with /api/group/file?key=...&id=N)\n${files.length ? files.map((f) => `#${f.id} ${f.name} [${f.status}]`).join("\n") : "(none)"}`,
        `\nMESSAGES${q ? ` matching “${q}”` : ""} (newest last; next call: &after=${last})\n${msgs.map(fmtMsg).join("\n") || "(none)"}`,
      ].join("\n");
    },
    async file(id) {
      const { rows } = await pool.query(`select name, status, text_extract from tas_group_file where id = $1`, [Number(id) || 0]);
      return rows[0] ? `FILE: ${rows[0].name} [${rows[0].status}]\n\n${rows[0].text_extract || "(no text kept)"}` : null;
    },
    /** A Grok posts: a /command is run, anything else is said in the group on that person's behalf. */
    async post(who, text) {
      const g = await boundChat(); if (!g) throw new Error("The team group is not set up yet.");
      const t = String(text || "").trim().slice(0, 3500);
      if (!t) throw new Error("nothing to post");
      const sent = await say(g.chat_id, `🤖 <b>${esc(who)}'s Grok</b>\n${esc(t)}`);
      await pool.query(`insert into tas_group_msg (chat_id, tg_msg_id, from_name, kind, text, source) values ($1,$2,$3,'text',$4,'web')`, [g.chat_id, sent.message_id, who, t]);
      if (t.startsWith("/")) { const out = await command(g.chat_id, `${who}'s Grok`, t); if (out) await say(g.chat_id, out); }
      return "posted";
    },
  };

  async function loop() {
    if (running || !enabled) return;
    running = true; let wait = 1000;
    await call("deleteWebhook", { drop_pending_updates: false }).catch(() => {});
    while (!stopped) {
      try {
        const ups = await call("getUpdates", { offset, timeout: 25, allowed_updates: ["message", "edited_message"] }, { timeoutMs: 40_000 });
        wait = 1000;
        for (const u of ups) { offset = u.update_id + 1; try { await handle(u); } catch (e) { log(`[groupbot] update ${u.update_id}: ${e.message}`); } }
      } catch (e) { log(`[groupbot] poll: ${e.message}`); await new Promise((r) => setTimeout(r, wait)); wait = Math.min(wait * 2, 30_000); }
    }
    running = false;
  }
  return {
    enabled, api, handle, command, remindTick, username: cfg.groupBotUsername,
    start() { if (!enabled) return; loop().catch((e) => log(`[groupbot] stopped: ${e.message}`)); tick = setInterval(() => remindTick().catch((e) => log(`[groupbot] remind: ${e.message}`)), 20_000); },
    stop() { stopped = true; if (tick) clearInterval(tick); },
  };
}

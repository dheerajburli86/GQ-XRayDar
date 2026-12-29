// Per-user documents (watchlists, alert rules, notes, layouts, paper portfolio,
// settings). The web app syncs them; the agent edits them for a linked user.
import crypto from "node:crypto";

export const DOC_KEYS = /^(watchlists|metrics\.mine|metrics\.now|ask\.sources|learn\.courses|chat\.look|chat\.nicks|alerts\.rules|alerts\.inbox|notes|screens|workspaces|workspace\.current|layout\.[A-Za-z]+|paper|settings|assistant\.history|agent\.history|agent\.convos|agent\.ansLang|call\.marks|fin\.ccy|fin\.lines|portfolio\.compare|portfolio\.charts|mini\.order|research\.reports|tickers|ui\.sizes|navCollapsed|drawings|chartlab|chartlab\.templates|scanners|customIndices|deriv\.positions|deriv\.journal|deriv\.screens|deriv\.events|deriv\.alerts|deriv\.risk|deriv\.coach|customIndicators|projections|indSettings|tiles\.shortcuts|analyst\.studies|events|gp\.configs|brp\.baskets|portfolios|watchlists\.prefs|home\.layout|backtest\.patterns|indicatorSets|tiles\.studies|stock\.studies|portfolio\.cols|tiles\.current|stock\.tab|menu\.prefs|ui\.sounds|ui\.features|ui\.font|guide\.done|guide\.prefs|home\.launch|home\.cols|heatmaps\.order(\.v2)?|heatmaps\.hidden|navWidth(\.v2)?|analysis\.tiles|analysis\.tilesCols|intraday\.studies|whatif\.prices|chart\.paneOrder|chart\.overlayAll|chart\.panelMode|chart\.notes|exchange\.pref|intraday\.ma|paper\.deriv|pms\.limits|pms\.compare|orb\.list|stocks\.recent|newstv\.wall|mf\.[A-Za-z]+|deals\.follow|screens\.tracked|dcf\.inputs|results\.view|tables\.[A-Za-z0-9_]+)$/;

export function createUserData(pool) {
  async function getDoc(userId, key, fallback = null) {
    const { rows } = await pool.query(`select value from tas_user_doc where user_id = $1 and key = $2`, [userId, key]);
    return rows.length ? rows[0].value : fallback;
  }
  // `base` (optional) is the version the writer last saw: null = "it did not exist". When the stored version differs,
  // nothing is written and {conflict, value, version} comes back, so the writer can merge (server/lib/merge3.mjs) and
  // try again. Without `base` the write is unconditional (server-side edits that read and write in one step).
  async function putDoc(userId, key, value, { base } = {}) {
    const json = JSON.stringify(value);
    if (base === undefined) {
      const { rows } = await pool.query(`insert into tas_user_doc (user_id, key, value, updated_at) values ($1, $2, $3, now())
                        on conflict (user_id, key) do update set value = excluded.value, updated_at = now() returning updated_at::text v`, [userId, key, json]);
      return { value, version: rows[0]?.v ?? null };
    }
    const { rows } = base === null
      ? await pool.query(`insert into tas_user_doc (user_id, key, value, updated_at) values ($1, $2, $3, now()) on conflict (user_id, key) do nothing returning updated_at::text v`, [userId, key, json])
      : await pool.query(`update tas_user_doc set value = $3, updated_at = now() where user_id = $1 and key = $2 and updated_at::text = $4 returning updated_at::text v`, [userId, key, json, String(base)]);
    if (rows.length) return { value, version: rows[0].v };
    const cur = await getDocV(userId, key);
    if (cur.version === null && base !== null) return putDoc(userId, key, value, { base: null }); // it was deleted meanwhile
    return { conflict: true, value: cur.value, version: cur.version };
  }
  async function getDocV(userId, key) {
    const { rows } = await pool.query(`select value, updated_at::text v from tas_user_doc where user_id = $1 and key = $2`, [userId, key]);
    return rows.length ? { value: rows[0].value, version: rows[0].v } : { value: null, version: null };
  }
  /** Read, change and write a document without losing a write that lands in between (retries on a conflict). */
  async function updateDoc(userId, key, fn, fallback = null) {
    for (let i = 0; i < 5; i++) {
      const cur = await getDocV(userId, key);
      const next = await fn(cur.value ?? fallback);
      const r = await putDoc(userId, key, next, { base: cur.version });
      if (!r.conflict) return r;
    }
    throw Object.assign(new Error(`${key} kept changing; try again`), { status: 409 });
  }
  async function allDocs(userId, { versions = false } = {}) {
    const { rows } = await pool.query(`select key, value, updated_at::text v from tas_user_doc where user_id = $1`, [userId]);
    const docs = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return versions ? { docs, versions: Object.fromEntries(rows.map((r) => [r.key, r.v])) } : docs;
  }
  async function updateSettings(userId, patch) {
    const { rows } = await pool.query(`update tas_user set settings = settings || $2::jsonb where id = $1 returning settings`, [userId, JSON.stringify(patch)]);
    return rows[0]?.settings || {};
  }
  /** A 6-digit code links the GQ agent chat (one per person). `{ multi: true }` gives an 8-digit code for an alert bot:
   *  it does not replace, and is not replaced by, the person's other codes (a second click or tab used to cancel the first). */
  async function linkCode(userId, { multi = false } = {}) {
    const code = multi ? crypto.randomInt(10000000, 99999999).toString() : crypto.randomInt(100000, 999999).toString();
    if (multi) await pool.query(`delete from tas_link_code where expires_at < now() or (user_id = $1 and length(code) = 8 and expires_at < now() + interval '10 minutes')`, [userId]);
    else await pool.query(`delete from tas_link_code where (user_id = $1 and length(code) = 6) or expires_at < now()`, [userId]);
    await pool.query(`insert into tas_link_code (code, user_id, expires_at) values ($1, $2, now() + interval '15 minutes')`, [code, userId]);
    return code;
  }
  async function claimCode(code, telegramUserId, chatId, name) {
    const { rows } = await pool.query(`delete from tas_link_code where code = $1 and expires_at > now() returning user_id`, [String(code).trim()]);
    if (!rows.length) return null;
    await pool.query(`update tas_user set telegram_user_id = null, telegram_chat_id = null where telegram_user_id = $1`, [String(telegramUserId)]);
    const { rows: u } = await pool.query(`update tas_user set telegram_user_id = $2, telegram_chat_id = $3, telegram_name = $4 where id = $1 returning *`, [rows[0].user_id, String(telegramUserId), String(chatId), name || null]);
    return u[0];
  }
  async function unlink(userId) { await pool.query(`update tas_user set telegram_user_id = null, telegram_chat_id = null, telegram_name = null where id = $1`, [userId]); }
  return { getDoc, getDocV, putDoc, updateDoc, allDocs, updateSettings, linkCode, claimCode, unlink };
}

/** Resolve a watchlist reference (id or name, case-insensitive) in a user's lists. */
export function findWatchlist(lists, ref) {
  if (!lists || !ref) return null;
  if (lists[ref]) return { id: ref, ...lists[ref] };
  const low = String(ref).toLowerCase().trim();
  for (const [id, l] of Object.entries(lists)) if (String(l.name).toLowerCase() === low) return { id, ...l };
  for (const [id, l] of Object.entries(lists)) if (String(l.name).toLowerCase().includes(low)) return { id, ...l };
  return null;
}

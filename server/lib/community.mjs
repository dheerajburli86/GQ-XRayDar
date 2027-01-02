// Accounts, per-person agent access, sharing levels, rooms / boards and chat (owner + Shankar Sir, 2026-11-24).
//
//   Everything here goes through the server: the tables are RLS-on / no-policy, so membership and visibility
//   are checked HERE on every call. A person only ever sees:
//     - their own shares, shares marked "everyone", and shares naming them;
//     - rooms / boards / groups / DMs they belong to, plus public rooms and boards;
//     - other people's display names (never their email address).
import { findTags } from "./mentions.mjs";
import { stickerOk } from "./stickers.mjs";
import { HttpError } from "./http.mjs";
import { phoneEmail, isPhoneEmail } from "./phoneLogin.mjs";
import { cleanUsername, cleanPhone, cleanAvatar, searchKind } from "./profile.mjs";

// What an admin can switch on for a person's agent. "xraydar" = XRayDar's market data; the rest are the GQ
// agent's project ids (code + database of that project). Order = order in the admin page.
export const AGENT_SOURCES = [
  ["xraydar", "XRayDar market data"],
  ["web", "Web search"],
  ["heatmap-dashboard", "Heatmap dashboard (code + database)"],
  ["gq-xraydar", "XRayDar code"],
  ["eti", "ETI research (code + database)"],
  ["gq-finxray-us", "GQ FinXray US"],
  ["gdp-macro-dashboard", "GDP macro dashboard"],
  ["busybee", "BusyBee (staff tasks, timesheets, payroll)"],
];
const SOURCE_IDS = new Set(AGENT_SOURCES.map(([k]) => k));
export const ALL_SOURCES = AGENT_SOURCES.map(([k]) => k);

// Workspace documents whose items can be shared, and what one item is called.
export const SHARE_KINDS = {
  watchlists: "Watchlist",
  screens: "Saved screen",
  customIndicators: "Formula",
  "alerts.rules": "Alert rule",
  notes: "Research note",
  workspaces: "Chart workspace",
  customIndices: "Custom index",
  "deriv.screens": "Derivatives screen",
  drawings: "Chart drawings",
  projections: "Chart projections",
  indSettings: "Indicator settings",
  "brp.baskets": "BRP basket",
  portfolios: "Portfolio",
};

const MAX_BODY = 8000;
// WhatsApp-style reactions; GQ Bot in a chat may only read market data and the web, whoever connected it
export const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏", "🔥", "✅", "📈", "📉"];
export const BOT_SOURCES = ["xraydar", "web"];
const reactionList = (r, me) => Object.entries(r && typeof r === "object" ? r : {}).filter(([, ids]) => Array.isArray(ids) && ids.length).map(([emoji, ids]) => ({ emoji, count: ids.length, mine: !!me && ids.includes(me) }));
const MAX_ATTACH = 10;
const MAX_FILE = 10 * 1024 * 1024;
const FILE_TYPES = /^(image\/(png|jpeg|gif|webp)|audio\/(webm|mp4|mpeg|ogg|aac|wav|x-m4a|3gpp|amr)|video\/(mp4|webm|quicktime|3gpp)|application\/pdf|text\/(plain|csv)|application\/(vnd\.openxmlformats-officedocument\.(spreadsheetml\.sheet|wordprocessingml\.document|presentationml\.presentation)|vnd\.ms-excel|msword|json|zip))$/;
/** What an attachment is called where only a line of text fits: the quote of a reply, a notification. */
export const attachmentLabel = (l) => { const a = l?.[0]; return !a ? "" : a.type === "call" ? `📞 ${a.status === "missed" ? "Missed " : ""}${a.video ? "video" : "voice"} call`.replace(/(📞 )(v)/, (_, x, v) => x + v.toUpperCase()) : a.type === "sticker" ? "Sticker" : /^audio\//.test(a.mime) ? "🎤 Voice message" : /^image\//.test(a.mime) ? "📷 Photo" : /^video\//.test(a.mime) ? "🎥 Video" : a.type === "file" ? `📄 ${a.name || "Document"}` : "📎 attachment"; };
// drop control characters (keep tab and newline) so names and messages cannot carry terminal / layout tricks
const clean = (s, n) => [...String(s ?? "")].filter((ch) => { const c = ch.charCodeAt(0); return c === 9 || c === 10 || c === 13 || c >= 32; }).join("").trim().slice(0, n);
const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || ""));
const needUuid = (s, what = "id") => { if (!isUuid(s)) throw new HttpError(400, `bad ${what}`); return s; };

/** The one item of a workspace document that a share points at (array: by id or name; object: by key). */
export function pickItem(value, item) {
  if (value == null) return undefined;
  if (Array.isArray(value)) return value.find((x) => x && (String(x.id) === item || x.name === item));
  if (typeof value === "object") return item === "*" ? value : value[item];
  return undefined;
}
function titleOf(kind, item, payload) {
  return clean(payload?.name || payload?.title || payload?.label || (typeof payload?.text === "string" ? payload.text.split("\n")[0] : "") || `${SHARE_KINDS[kind] || kind} ${item}`, 120);
}

export function normaliseAccess(a, { isAdmin = false } = {}) {
  if (isAdmin) return { enabled: true, sources: [...ALL_SOURCES], admin: true };
  const enabled = !!a?.enabled;
  const sources = [...new Set((Array.isArray(a?.sources) ? a.sources : []).filter((s) => SOURCE_IDS.has(s)))];
  return { enabled, sources: enabled ? sources : [] };
}

export function createCommunity({ pool, audit = { event() {} }, authAdmin = null, shortUsernames = false, minPassword = 8, adminsPromote = false, openDirectory = false, anyFile = false, perMinute = 30, onAdded = null }) {
  const q = (sql, args) => pool.query(sql, args);
  const one = async (sql, args) => (await q(sql, args)).rows[0] || null;
  // what other people see of someone: name, @username and whether there is a photo (never the email or phone)
  const person = (r) => ({ id: r.id, name: r.display_name || r.name || "Member", ...(r.username ? { username: r.username } : {}), ...(r.avatar_at ? { avatarV: new Date(r.avatar_at).getTime() } : {}) });
  // every new message is announced here (connected bots receive it by webhook); a listener never fails a send
  const listeners = [];
  const onMessage = (fn) => listeners.push(fn);
  const emit = (roomId, m) => { for (const f of listeners) { try { Promise.resolve(f(roomId, m)).catch(() => {}); } catch { /* never fails the send */ } } return m; };

  // GQ Chat: what was written before a person came does not count as unread for them
  const START = openDirectory ? "(select coalesce(max(id), 0) from tas_message where room_id = $1)" : "0";

  // ------------------------------------------------------------ accounts
  async function signup({ email, password, name, phone }) {
    let ph = null;
    if (phone) { try { ph = cleanPhone(phone); } catch (err) { throw new HttpError(400, err.message); } }
    const e = clean(email, 200).toLowerCase() || (ph ? phoneEmail(ph) : ""), n = clean(name, 40);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new HttpError(400, "Enter a valid email address or phone number.");
    if (String(password || "").length < minPassword) throw new HttpError(400, `Use a password of at least ${minPassword} characters.`);
    if (String(password).length > 72) throw new HttpError(400, "Use a password of at most 72 characters.");
    if (n.length < 2) throw new HttpError(400, "Enter your name (at least 2 characters).");
    if (ph && (await one(`select 1 as x from tas_user where phone = $1`, [ph]))) throw new HttpError(409, "An account with this phone number already exists. Sign in instead.");
    let id;
    try { id = authAdmin ? await authAdmin.createUser(e, password, n) : (await one(`select public.tas_create_account($1, $2, $3) as id`, [e, password, n])).id; }
    catch (err) {
      if (err instanceof HttpError) throw err;
      if (err.code === "23505" || /account exists/.test(err.message)) throw new HttpError(409, "An account with this email already exists. Sign in instead.");
      if (err.code === "22023") throw new HttpError(400, err.message);
      throw err;
    }
    try {
      await q(`insert into tas_user (id, email, name, display_name, phone, created_via, last_seen_at) values ($1, $2, $3, $3, $4, 'signup', now())
               on conflict (id) do update set display_name = coalesce(tas_user.display_name, excluded.display_name), phone = coalesce(tas_user.phone, excluded.phone)`, [id, e, n, ph]);
    } catch (err) { if (err.code === "23505") throw new HttpError(409, "An account with this phone number already exists. Sign in instead."); throw err; }
    audit.event({ userId: id, actor: isPhoneEmail(e) ? ph : e, category: "account", action: "signup", detail: {} });
    return { id, email: e };
  }
  async function setPassword(adminUser, userId, password) {
    needUuid(userId, "user");
    if (String(password || "").length < 8) throw new HttpError(400, "Use at least 8 characters.");
    const ok = authAdmin ? await authAdmin.setPassword(userId, password) : !!(await one(`select public.tas_set_password($1, $2) as ok`, [userId, password]))?.ok;
    if (!ok) throw new HttpError(404, "no such account in the sign-in system (an account made before the sign-in move has to sign up again)");
    audit.event({ userId: adminUser.id, actor: adminUser.email, category: "admin", action: "set_password", detail: { target: userId } });
    return { ok: true };
  }
  async function setDisplayName(user, name) {
    const n = clean(name, 40);
    if (n.length < 2) throw new HttpError(400, "Use at least 2 characters.");
    await q(`update tas_user set display_name = $2 where id = $1`, [user.id, n]);
    return { displayName: n };
  }
  async function setAgentAccess(adminUser, userId, access) {
    needUuid(userId, "user");
    const a = normaliseAccess(access);
    const r = await one(`update tas_user set agent_access = $2 where id = $1 returning id, email`, [userId, JSON.stringify(a)]);
    if (!r) throw new HttpError(404, "no such user");
    audit.event({ userId: adminUser.id, actor: adminUser.email, category: "admin", action: "agent_access", detail: { target: r.email, ...a } });
    return a;
  }
  /**
   * Find people by name, @username (prefix), exact email or exact phone number. Phone and email only ever match
   * exactly and are never returned, so they can be used to find someone without being exposed to a search.
   */
  async function people(user, text) {
    const t = clean(text, 80);
    if (openDirectory && (t.length < 2 || searchKind(t).kind === "name")) { // GQ Chat (owner, 30 Dec 2026): everybody can be found. Nothing typed = all, one letter = names that start with it; never an email or a number
      const { rows } = await q(`select id, name, display_name, username, avatar_at from (select *, lower(coalesce(display_name, name, '')) as n from tas_user) u
        where id <> $1 and coalesce(role, 'analyst') <> 'disabled' and ($2 = '' or starts_with(n, $2) or starts_with(lower(username), $2) or (length($2) > 1 and strpos(n, $2) > 0))
        order by starts_with(n, $2) desc, n limit 500`, [user.id, t.toLowerCase()]);
      return rows.map((r) => ({ ...person(r), matched: "name" }));
    }
    if (t.length < 2) return [];
    const k = searchKind(t);
    const where = k.kind === "username" ? `lower(username) like $2 || '%'`
      : k.kind === "phone" ? `phone = $2`
      : k.kind === "phonePrefix" ? `(phone like '+91' || $2 || '%' or phone like '+' || $2 || '%' or phone like '+999' || $2 || '%')`
      : k.kind === "email" ? `lower(email) = $2`
      : `(lower(coalesce(display_name, name, '')) like '%' || lower($2) || '%' or lower(username) like lower($2) || '%')`;
    const { rows } = await q(
      `select id, name, display_name, username, avatar_at from tas_user
        where id <> $1 and coalesce(role, 'analyst') <> 'disabled' and ${where}
        order by lower(coalesce(display_name, name)) limit 20`, [user.id, k.value]);
    return rows.map((r) => ({ ...person(r), matched: k.kind }));
  }
  /** Change your own profile: display name, @username, phone, photo. Only the fields sent are changed. */
  async function setProfile(user, b = {}) {
    const sets = [], args = [user.id];
    const put = (col, v) => { args.push(v); sets.push(`${col} = $${args.length}`); };
    try {
      if (b.displayName !== undefined) { const n = clean(b.displayName, 40); if (n.length < 2) throw new Error("Use at least 2 characters for your name."); put("display_name", n); }
      if (b.username !== undefined) put("username", cleanUsername(b.username, { short: shortUsernames }));
      if (b.phone !== undefined) put("phone", cleanPhone(b.phone, { madeUp: shortUsernames }));
      if (b.avatar !== undefined) { put("avatar", cleanAvatar(b.avatar)); sets.push(b.avatar ? "avatar_at = now()" : "avatar_at = null"); }
    } catch (e) { throw new HttpError(400, e.message); }
    if (!sets.length) return { ok: true };
    try { await q(`update tas_user set ${sets.join(", ")} where id = $1`, args); }
    catch (e) { if (e.code === "23505") throw new HttpError(409, /phone/.test(String(e.constraint || e.detail)) ? "That phone number is already used by another account." : "That username is taken. Try another."); throw e; }
    return { ok: true };
  }
  /** A profile photo as image bytes (served without sign-in: the id is an unguessable uuid, like a chat avatar link). */
  async function avatar(id) {
    needUuid(id, "user");
    const r = await one(`select avatar, avatar_at from tas_user where id = $1`, [id]);
    const m = r?.avatar && /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(r.avatar);
    if (!m) throw new HttpError(404, "no photo");
    return { mime: m[1], data: Buffer.from(m[2], "base64"), at: r.avatar_at };
  }
  async function profile(user) {
    const r = await one(`select username, phone, avatar_at from tas_user where id = $1`, [user.id]);
    return { username: r?.username || null, phone: r?.phone || null, avatarV: r?.avatar_at ? new Date(r.avatar_at).getTime() : null };
  }

  // ------------------------------------------------------------ sharing levels
  const shareRow = (r, me) => ({
    id: r.id, kind: r.kind, kindLabel: SHARE_KINDS[r.kind] || r.kind, sourceKey: r.source_key, sourceItem: r.source_item, title: r.title,
    visibility: r.visibility, createdAt: r.created_at, updatedAt: r.updated_at, mine: r.owner_id === me,
    owner: { id: r.owner_id, name: r.owner_name || "Member" }, payload: r.payload, people: r.people || undefined,
  });
  async function docValue(userId, key) {
    return (await one(`select value from tas_user_doc where user_id = $1 and key = $2`, [userId, key]))?.value;
  }
  async function setMembers(shareId, ownerId, ids) {
    const list = [...new Set((ids || []).filter(isUuid))].filter((x) => x !== ownerId).slice(0, 500);
    await q(`delete from tas_share_member where share_id = $1`, [shareId]);
    if (list.length) await q(`insert into tas_share_member (share_id, user_id) select $1, unnest($2::uuid[]) on conflict do nothing`, [shareId, list]);
    return list;
  }
  async function shareItem(user, { sourceKey, sourceItem, title, visibility = "private", people: who = [] }) {
    if (!SHARE_KINDS[sourceKey]) throw new HttpError(400, "this kind of item cannot be shared");
    if (!["private", "people", "everyone"].includes(visibility)) throw new HttpError(400, "visibility must be private, people or everyone");
    const item = clean(sourceItem, 200);
    if (!item) throw new HttpError(400, "which item?");
    // the payload comes from the owner's SAVED document, never from the request
    const payload = pickItem(await docValue(user.id, sourceKey), item);
    if (payload === undefined) throw new HttpError(404, "that item is not saved in your account yet; wait a second and try again");
    if (JSON.stringify(payload).length > 500_000) throw new HttpError(413, "that item is too large to share");
    const t = clean(title, 120) || titleOf(sourceKey, item, payload);
    const r = await one(
      `insert into tas_share (owner_id, kind, source_key, source_item, title, payload, visibility)
       values ($1, $2, $2, $3, $4, $5, $6)
       on conflict (owner_id, source_key, source_item) do update set title = excluded.title, payload = excluded.payload, visibility = excluded.visibility, updated_at = now()
       returning *`, [user.id, sourceKey, item, t, JSON.stringify(payload), visibility]);
    const members = await setMembers(r.id, user.id, visibility === "people" ? who : []);
    audit.event({ userId: user.id, actor: user.email, category: "share", action: "share", detail: { id: r.id, kind: sourceKey, visibility, people: members.length } });
    return { ...shareRow(r, user.id), people: await peopleOf(r.id) };
  }
  async function peopleOf(shareId) {
    const { rows } = await q(`select u.id, u.name, u.display_name from tas_share_member m join tas_user u on u.id = m.user_id where m.share_id = $1 order by 2`, [shareId]);
    return rows.map(person);
  }
  async function updateShare(user, id, { visibility, people: who, title }) {
    needUuid(id, "share");
    const s = await one(`select * from tas_share where id = $1 and owner_id = $2`, [id, user.id]);
    if (!s) throw new HttpError(404, "no such share of yours");
    const vis = visibility || s.visibility;
    if (!["private", "people", "everyone"].includes(vis)) throw new HttpError(400, "visibility must be private, people or everyone");
    const r = await one(`update tas_share set visibility = $2, title = coalesce(nullif($3, ''), title), updated_at = now() where id = $1 returning *`, [id, vis, clean(title, 120)]);
    if (who !== undefined || vis !== "people") await setMembers(id, user.id, vis === "people" ? who || [] : []);
    return { ...shareRow(r, user.id), people: await peopleOf(id) };
  }
  async function removeShare(user, id) {
    needUuid(id, "share");
    const { rowCount } = await q(`delete from tas_share where id = $1 and owner_id = $2`, [id, user.id]);
    if (!rowCount) throw new HttpError(404, "no such share of yours");
    return { ok: true };
  }
  async function myShares(user) {
    const { rows } = await q(`select s.*, null as owner_name from tas_share s where owner_id = $1 order by updated_at desc`, [user.id]);
    const out = rows.map((r) => shareRow(r, user.id));
    for (const s of out) if (s.visibility === "people") s.people = await peopleOf(s.id);
    return out.map((s) => ({ ...s, payload: undefined }));
  }
  const VISIBLE = `(s.owner_id = $1 or s.visibility = 'everyone' or (s.visibility = 'people' and exists (select 1 from tas_share_member m where m.share_id = s.id and m.user_id = $1)))`;
  async function library(user, { scope = "all", kind = "" } = {}) {
    const k = SHARE_KINDS[kind] ? kind : null;
    const filter = scope === "with-me" ? `s.visibility = 'people' and exists (select 1 from tas_share_member m where m.share_id = s.id and m.user_id = $1)`
      : scope === "everyone" ? `s.visibility = 'everyone'` : `${VISIBLE}`;
    const { rows } = await q(
      `select s.id, s.kind, s.source_key, s.source_item, s.title, s.visibility, s.created_at, s.updated_at, s.owner_id,
              coalesce(u.display_name, u.name) as owner_name
         from tas_share s join tas_user u on u.id = s.owner_id
        where s.owner_id <> $1 and ${filter} and ($2::text is null or s.kind = $2) and coalesce(u.role, 'analyst') <> 'disabled'
        order by s.updated_at desc limit 300`, [user.id, k]);
    return rows.map((r) => shareRow(r, user.id));
  }
  async function getShare(user, id) {
    needUuid(id, "share");
    const r = await one(`select s.*, coalesce(u.display_name, u.name) as owner_name from tas_share s join tas_user u on u.id = s.owner_id where s.id = $2 and ${VISIBLE}`, [user.id, id]);
    if (!r) throw new HttpError(404, "this item is not shared with you (or no longer exists)");
    return shareRow(r, user.id);
  }
  /** After the owner saves a document: refresh what is shared from it; an item that is gone stops being shared. */
  async function refreshFromDoc(userId, key, value) {
    if (!SHARE_KINDS[key]) return;
    const { rows } = await q(`select id, source_item from tas_share where owner_id = $1 and source_key = $2`, [userId, key]);
    for (const s of rows) {
      const p = pickItem(value, s.source_item);
      if (p === undefined) await q(`delete from tas_share where id = $1`, [s.id]);
      else await q(`update tas_share set payload = $2, updated_at = now() where id = $1 and payload is distinct from $2::jsonb`, [s.id, JSON.stringify(p)]);
    }
  }

  // ------------------------------------------------------------ rooms, boards, groups, DMs
  async function membership(user, roomId) {
    return one(`select r.*, m.role as my_role, m.last_read_id from tas_room r left join tas_room_member m on m.room_id = r.id and m.user_id = $2 where r.id = $1`, [roomId, user.id]);
  }
  /** Read access: members, plus anyone for a public room / board. */
  async function canRead(user, roomId) {
    needUuid(roomId, "room");
    const r = await membership(user, roomId);
    if (!r) throw new HttpError(404, "no such room");
    if (!r.my_role && !(r.visibility === "public" && (r.kind === "room" || r.kind === "board"))) throw new HttpError(403, "you are not a member of this conversation");
    return r;
  }
  const manage = (user, r) => user.isAdmin || r.my_role === "owner" || r.my_role === "admin";
  const roomOut = (r) => ({ id: r.id, kind: r.kind, name: r.name, description: r.description, visibility: r.visibility, createdAt: r.created_at, lastMsgAt: r.last_msg_at, myRole: r.my_role || null, ...(r.features_on ? { features: true } : {}),
    bot: r.bot_on ? { mode: r.bot_mode || "mention", by: r.bot_by || null, since: r.bot_since || null } : null });

  async function createRoom(user, { kind, name, description, visibility, members = [] }) {
    if (!["room", "board", "group"].includes(kind)) throw new HttpError(400, "kind must be room, board or group");
    const n = clean(name, 80);
    if (n.length < 2) throw new HttpError(400, "Give it a name (at least 2 characters).");
    const vis = kind === "group" ? "private" : visibility === "public" ? "public" : "private";
    const r = await one(`insert into tas_room (kind, name, description, visibility, created_by) values ($1, $2, $3, $4, $5) returning *`, [kind, n, clean(description, 500) || null, vis, user.id]);
    await q(`insert into tas_room_member (room_id, user_id, role) values ($1, $2, 'owner')`, [r.id, user.id]);
    const { ids } = await addMembers(user, r.id, members, { skipCheck: true });
    onAdded?.(user, r, ids);
    return roomOut({ ...r, my_role: "owner" });
  }
  async function dm(user, otherId) {
    needUuid(otherId, "person");
    if (otherId === user.id) throw new HttpError(400, "that is you");
    const other = await one(`select id, name, display_name, role from tas_user where id = $1`, [otherId]);
    if (!other || other.role === "disabled") throw new HttpError(404, "no such person");
    const key = [user.id, otherId].sort().join(":");
    let r = await one(`select * from tas_room where dm_key = $1`, [key]);
    if (!r) {
      r = await one(`insert into tas_room (kind, visibility, dm_key, created_by) values ('dm', 'private', $1, $2) on conflict (dm_key) do update set dm_key = excluded.dm_key returning *`, [key, user.id]);
      await q(`insert into tas_room_member (room_id, user_id, role) values ($1, $2, 'member'), ($1, $3, 'member') on conflict do nothing`, [r.id, user.id, otherId]);
    }
    return { ...roomOut({ ...r, my_role: "member" }), name: person(other).name, with: person(other) };
  }
  async function addMembers(user, roomId, ids, { skipCheck = false } = {}) {
    const r = await canRead(user, roomId);
    if (r.kind === "dm") throw new HttpError(400, "a direct conversation is between two people; start a group instead");
    if (!skipCheck && !manage(user, r) && !(r.kind === "group" && r.my_role)) throw new HttpError(403, "only the owner or an admin of this room can add people");
    const list = [...new Set((ids || []).filter(isUuid))].slice(0, 200);
    if (!list.length) return { added: 0, ids: [] };
    const { rows } = await q(`insert into tas_room_member (room_id, user_id, last_read_id) select $1, u.id, ${START} from tas_user u where u.id = any($2::uuid[]) and coalesce(u.role, 'analyst') <> 'disabled' on conflict do nothing returning user_id`, [roomId, list]);
    const added = rows.map((x) => x.user_id); if (!skipCheck) onAdded?.(user, r, added);
    return { added: added.length, ids: added };
  }
  async function removeMember(user, roomId, uid) {
    needUuid(uid, "person");
    const r = await canRead(user, roomId);
    if (uid !== user.id && !manage(user, r)) throw new HttpError(403, "only the owner or an admin can remove people");
    if (r.kind === "dm") throw new HttpError(400, "you cannot leave a direct conversation; just stop replying");
    const target = await one(`select role from tas_room_member where room_id = $1 and user_id = $2`, [roomId, uid]);
    if (target?.role === "owner" && uid !== user.id && !user.isAdmin) throw new HttpError(403, "the owner cannot be removed");
    await q(`delete from tas_room_member where room_id = $1 and user_id = $2`, [roomId, uid]);
    // an owner who leaves hands the room to the longest-standing member
    if (target?.role === "owner") await q(`update tas_room_member set role = 'owner' where room_id = $1 and user_id = (select user_id from tas_room_member where room_id = $1 order by joined_at limit 1)`, [roomId]);
    return { ok: true };
  }
  async function setMemberRole(user, roomId, uid, role) {
    needUuid(uid, "person");
    if (!["admin", "member"].includes(role)) throw new HttpError(400, "role must be admin or member");
    const r = await canRead(user, roomId);
    if (!(user.isAdmin || r.my_role === "owner" || (adminsPromote && r.my_role === "admin"))) throw new HttpError(403, "only the owner can change roles"); // GQ Chat: any admin of a group makes admins
    await q(`update tas_room_member set role = $3 where room_id = $1 and user_id = $2 and role <> 'owner'`, [roomId, uid, role]);
    return { ok: true };
  }
  async function join(user, roomId) {
    const r = await canRead(user, roomId);
    if (r.my_role) return roomOut(r);
    await q(`insert into tas_room_member (room_id, user_id, last_read_id) values ($1, $2, ${START}) on conflict do nothing`, [roomId, user.id]);
    return roomOut({ ...r, my_role: "member" });
  }
  async function updateRoom(user, roomId, { name, description, visibility }) {
    const r = await canRead(user, roomId);
    if (!manage(user, r) || r.kind === "dm") throw new HttpError(403, "only the owner or an admin can change this");
    const vis = r.kind === "group" ? "private" : ["public", "private"].includes(visibility) ? visibility : r.visibility;
    const out = await one(`update tas_room set name = coalesce(nullif($2, ''), name), description = $3, visibility = $4 where id = $1 returning *`, [roomId, clean(name, 80), description === undefined ? r.description : clean(description, 500) || null, vis]);
    return roomOut({ ...out, my_role: r.my_role });
  }
  async function deleteRoom(user, roomId) {
    const r = await canRead(user, roomId);
    if (!(user.isAdmin || r.my_role === "owner") || r.kind === "dm") throw new HttpError(403, "only the owner can delete this");
    await q(`delete from tas_room where id = $1`, [roomId]);
    audit.event({ userId: user.id, actor: user.email, category: "community", action: "delete_room", detail: { id: roomId, name: r.name } });
    return { ok: true };
  }
  async function roomInfo(user, roomId) {
    const r = await canRead(user, roomId);
    const { rows } = await q(`select u.id, u.name, u.display_name, u.username, u.avatar_at, m.role from tas_room_member m join tas_user u on u.id = m.user_id where m.room_id = $1 order by (m.role = 'owner') desc, (m.role = 'admin') desc, 2 limit 500`, [roomId]);
    const members = rows.map((x) => ({ ...person(x), role: x.role }));
    const out = { ...roomOut(r), canManage: manage({ ...user }, r), members, memberCount: members.length };
    if (r.kind === "dm") { const o = members.find((m) => m.id !== user.id); out.name = o?.name || "Direct message"; out.with = o || null; }
    return out;
  }
  const TAGGED = `x.deleted_at is null and x.user_id is distinct from m.user_id and (x.mentions @> jsonb_build_array(jsonb_build_object('id', m.user_id::text)) or x.mentions @> '[{"id":"all"}]')`; // x tags the member m
  async function myRooms(user) {
    const { rows } = await q(
      `select r.*, m.role as my_role, m.last_read_id,
              (select count(*)::int from tas_message x where x.room_id = r.id and x.id > m.last_read_id and x.deleted_at is null and x.user_id is distinct from $1 and not exists (select 1 from tas_message_hidden h where h.message_id = x.id and h.user_id = $1)) as unread,
              (select min(x.id)::float8 from tas_message x where x.room_id = r.id and x.id > m.last_read_id and ${TAGGED} and not exists (select 1 from tas_message_hidden h where h.message_id = x.id and h.user_id = m.user_id)) as tagged,
              (select json_build_object('id', x.id, 'body', left(coalesce(nullif(coalesce(x.title, x.body), ''), case when x.attachments->0->>'type' = 'call' then '📞 ' || case when x.attachments->0->>'status' = 'missed' then 'Missed ' || case when x.attachments->0->>'video' = 'true' then 'video' else 'voice' end else case when x.attachments->0->>'video' = 'true' then 'Video' else 'Voice' end end || ' call' when x.attachments->0->>'type' = 'sticker' then 'Sticker' when x.attachments->0->>'mime' like 'audio/%' then '🎤 Voice message' when x.attachments->0->>'mime' like 'image/%' then '📷 Photo' when x.attachments->0->>'mime' like 'video/%' then '🎥 Video' when x.attachments->0->>'type' = 'file' then '📄 ' || coalesce(x.attachments->0->>'name', 'Document') when jsonb_array_length(x.attachments) > 0 then '📎 attachment' else '' end), 140), 'at', x.created_at, 'by', case when x.bot then 'GQ Bot' else coalesce(u.display_name, u.name) end, 'byId', x.user_id, 'mine', x.user_id = $1, 'bot', x.bot)
                 from tas_message x left join tas_user u on u.id = x.user_id where x.room_id = r.id and x.deleted_at is null and not exists (select 1 from tas_message_hidden h where h.message_id = x.id and h.user_id = $1) order by x.id desc limit 1) as last,
              (select coalesce(u.display_name, u.name) from tas_room_member o join tas_user u on u.id = o.user_id where r.kind = 'dm' and o.room_id = r.id and o.user_id <> $1 limit 1) as dm_name,
              (select o.user_id from tas_room_member o where r.kind = 'dm' and o.room_id = r.id and o.user_id <> $1 limit 1) as dm_with,
              (select json_build_object('username', u.username, 'avatar_at', u.avatar_at) from tas_room_member o join tas_user u on u.id = o.user_id where r.kind = 'dm' and o.room_id = r.id and o.user_id <> $1 limit 1) as dm_profile
         from tas_room r join tas_room_member m on m.room_id = r.id and m.user_id = $1
        order by r.last_msg_at desc limit 500`, [user.id]);
    return rows.map((r) => ({ ...roomOut(r), name: r.kind === "dm" ? r.dm_name || "Direct message" : r.name, with: r.dm_with ? { id: r.dm_with, name: r.dm_name, ...(r.dm_profile?.username ? { username: r.dm_profile.username } : {}), ...(r.dm_profile?.avatar_at ? { avatarV: new Date(r.dm_profile.avatar_at).getTime() } : {}) } : undefined, unread: r.unread, ...(r.tagged ? { tagged: r.tagged } : {}), last: r.last }));
  }
  async function publicRooms(user, kind) {
    const k = kind === "board" ? "board" : kind === "room" ? "room" : null;
    const { rows } = await q(
      `select r.*, (select role from tas_room_member m where m.room_id = r.id and m.user_id = $1) as my_role,
              (select count(*)::int from tas_room_member m where m.room_id = r.id) as members
         from tas_room r where r.visibility = 'public' and r.kind in ('room', 'board') and ($2::text is null or r.kind = $2)
        order by r.last_msg_at desc limit 300`, [user.id, k]);
    return rows.map((r) => ({ ...roomOut(r), members: r.members }));
  }
  async function unread(user) {
    const r = await one(
      `select coalesce(sum((select count(*) from tas_message x where x.room_id = m.room_id and x.id > m.last_read_id and x.deleted_at is null and x.user_id is distinct from $1 and not exists (select 1 from tas_message_hidden h where h.message_id = x.id and h.user_id = $1))), 0)::int as n
         from tas_room_member m where m.user_id = $1 and not exists (select 1 from tas_user_doc d where d.user_id = $1 and d.key = 'chat.prefs' and d.value->'archived' ? m.room_id::text)`, [user.id]); // an archived chat is out of sight, so it does not count
    return { unread: r?.n || 0 };
  }

  // ------------------------------------------------------------ messages
  function checkAttachments(list) {
    if (!Array.isArray(list)) return [];
    if (list.length > MAX_ATTACH) throw new HttpError(400, `at most ${MAX_ATTACH} attachments per message`);
    return list.map((a) => {
      const t = a?.type;
      if (t === "chart") return { type: "chart", ref: clean(a.ref, 120), tf: clean(a.tf, 8), screen: clean(a.screen, 40), cmp: clean(a.cmp, 120) || null, title: clean(a.title, 160), fileId: isUuid(a.fileId) ? a.fileId : null };
      if (t === "item") {
        if (!SHARE_KINDS[a.kind]) throw new HttpError(400, "unknown item type");
        const p = JSON.stringify(a.payload ?? null);
        if (p.length > 200_000) throw new HttpError(413, "that item is too large to send in a message; share it instead");
        return { type: "item", kind: a.kind, kindLabel: SHARE_KINDS[a.kind], title: clean(a.title, 160), payload: a.payload ?? null };
      }
      if (t === "sticker") { if (!stickerOk(a)) throw new HttpError(400, "unknown sticker"); return { type: "sticker", pack: a.pack, id: a.id, name: clean(a.name, 60) }; }
      if (t === "share") return { type: "share", shareId: needUuid(a.shareId, "share"), title: clean(a.title, 160), kind: clean(a.kind, 40) };
      if (t === "file") return { type: "file", fileId: needUuid(a.fileId, "file"), name: clean(a.name, 200), mime: clean(a.mime, 100), size: Number(a.size) || 0 };
      if (t === "link") { const u = clean(a.url, 500); if (!/^https?:\/\//i.test(u) && !/^#\//.test(u)) throw new HttpError(400, "links must start with https://"); return { type: "link", url: u, title: clean(a.title, 160) }; }
      throw new HttpError(400, "unknown attachment");
    });
  }
  const msgOut = (m, me = null) => ({
    id: Number(m.id), roomId: m.room_id, parentId: m.parent_id ? Number(m.parent_id) : null, title: m.deleted_at ? null : m.title,
    body: m.deleted_at ? "" : m.body, attachments: m.deleted_at ? [] : m.attachments, createdAt: m.created_at, editedAt: m.edited_at, deleted: !!m.deleted_at, deletedBy: m.deleted_at && m.deleted_by ? m.deleted_by : null,
    author: m.bot ? { id: null, name: "GQ Bot", bot: true } : m.ext_bot_id ? { id: null, name: m.ext_bot_name || "Bot", bot: true, ext: true, botId: m.ext_bot_id } : m.user_id ? { id: m.user_id, name: m.author_name || "Member", ...(m.author_avatar_at ? { avatarV: new Date(m.author_avatar_at).getTime() } : {}) } : { id: null, name: "Former member" },
    bot: !!m.bot, replyTo: m.reply_to ? m.reply_preview || { id: Number(m.reply_to), author: "", body: "" } : null,
    reactions: m.deleted_at ? [] : reactionList(m.reactions, me), mentions: m.deleted_at ? [] : m.mentions || [],
    replies: m.replies != null ? Number(m.replies) : undefined, lastReplyAt: m.last_reply_at || undefined,
  });
  /** Adds a short preview of the quoted message to each row that replies to one. */
  async function withReplies(rows, viewerId = null) {
    const ids = [...new Set(rows.map((x) => x.reply_to).filter(Boolean).map(Number))];
    if (!ids.length) return rows;
    const { rows: ps } = await q(`select x.id, x.body, x.bot, (x.deleted_at is not null or exists (select 1 from tas_message_hidden h where h.message_id = x.id and h.user_id = $2::uuid)) as deleted_at, x.attachments, x.user_id, coalesce(eb.name, u.display_name, u.name) as author_name from tas_message x left join tas_user u on u.id = x.user_id left join tas_ext_bot eb on eb.id = x.ext_bot_id where x.id = any($1::bigint[])`, [ids, viewerId]);
    const by = new Map(ps.map((p) => [Number(p.id), { id: Number(p.id), author: p.bot ? "GQ Bot" : p.author_name || "Member", authorId: p.user_id || null, bot: !!p.bot, body: p.deleted_at ? "Message deleted" : String(p.body || attachmentLabel(p.attachments)).slice(0, 160) }]));
    return rows.map((x) => (x.reply_to ? { ...x, reply_preview: by.get(Number(x.reply_to)) || { id: Number(x.reply_to), author: "", body: "Message not found" } } : x));
  }
  async function messages(user, roomId, { after = 0, before = 0, parent = null, threads = false, limit = 60 } = {}) {
    const r = await canRead(user, roomId);
    const lim = Math.max(1, Math.min(200, Number(limit) || 60));
    const a = Math.max(0, Number(after) || 0), b = Math.max(0, Number(before) || 0);
    const pid = parent != null && parent !== "" ? Number(parent) : null;
    const base = `select x.*, coalesce(u.display_name, u.name) as author_name, u.avatar_at as author_avatar_at, eb.name as ext_bot_name`;
    let rows;
    if (threads) { // a board's thread list, newest activity first
      ({ rows } = await q(
        `${base}, (select count(*) from tas_message y where y.parent_id = x.id and y.deleted_at is null) as replies,
                (select max(y.created_at) from tas_message y where y.parent_id = x.id) as last_reply_at
           from tas_message x left join tas_user u on u.id = x.user_id left join tas_ext_bot eb on eb.id = x.ext_bot_id
          where x.room_id = $1 and x.parent_id is null and x.deleted_at is null and not exists (select 1 from tas_message_hidden h where h.message_id = x.id and h.user_id = $3)
          order by greatest(x.created_at, coalesce((select max(y.created_at) from tas_message y where y.parent_id = x.id), x.created_at)) desc limit $2`, [roomId, lim, user.id]));
      return { room: roomOut(r), messages: rows.map((m) => msgOut(m, user.id)) };
    }
    ({ rows } = await q(
      `${base} from tas_message x left join tas_user u on u.id = x.user_id left join tas_ext_bot eb on eb.id = x.ext_bot_id
        where x.room_id = $1 and ($2::bigint = 0 or x.id > $2) and ($3::bigint = 0 or x.id < $3)
          and (case when $4::bigint is null then ($5 = 'board' or x.parent_id is null) else (x.id = $4 or x.parent_id = $4) end)
          and not exists (select 1 from tas_message_hidden h where h.message_id = x.id and h.user_id = $7)
        order by x.id ${a ? "asc" : "desc"} limit $6`, [roomId, a, b, pid, r.kind, lim, user.id]));
    if (!a) rows.reverse();
    rows = await withReplies(rows, user.id);
    // opening the chat: the messages not read yet that tag this person, oldest first
    const tags = a || b || !r.my_role || r.kind === "dm" ? [] : (await q(`select x.id::float8 id from tas_room_member m join tas_message x on x.room_id = m.room_id and x.id > m.last_read_id where m.room_id = $1 and m.user_id = $2 and ${TAGGED} and ($3::bigint is null or x.parent_id = $3) order by x.id limit 50`, [roomId, user.id, pid])).rows.map((x) => x.id);
    // read receipts: everyone else read up to `all`, at least one other person up to `some`
    const rd = await one(`select coalesce(min(last_read_id), 0) as lo, coalesce(max(last_read_id), 0) as hi, count(*)::int as n from tas_room_member where room_id = $1 and user_id <> $2`, [roomId, user.id]);
    return { room: roomOut(r), messages: rows.map((m) => msgOut(m, user.id)), reads: { all: Number(rd?.lo || 0), some: Number(rd?.hi || 0), others: rd?.n || 0 }, ...(tags.length ? { tagged: tags } : {}) };
  }
  /** Who is tagged with @name in a text: members of that chat only. Two people do not need it. */
  async function tagged(r, text, picked) {
    if (r.kind === "dm" || !text.includes("@")) return [];
    const { rows } = await q(`select u.id, u.name, u.display_name from tas_room_member m join tas_user u on u.id = m.user_id where m.room_id = $1`, [r.id]);
    return findTags(text, rows.map(person), Array.isArray(picked) ? picked : []);
  }
  async function post(user, roomId, { body, attachments, parentId, title, replyTo, tags }) {
    let r = await canRead(user, roomId);
    if (!r.my_role) { await join(user, roomId); r = { ...r, my_role: "member" }; } // posting in a public room joins it
    const text = clean(body, MAX_BODY);
    const att = checkAttachments(attachments);
    const pid = parentId ? Number(parentId) : null;
    let t = null;
    if (r.kind === "board" && !pid) { t = clean(title, 160); if (t.length < 3) throw new HttpError(400, "A new topic needs a title (at least 3 characters)."); }
    if (!text && !att.length && !t) throw new HttpError(400, "Write something first.");
    if (pid) {
      const p = await one(`select id, room_id, parent_id from tas_message where id = $1`, [pid]);
      if (!p || p.room_id !== roomId) throw new HttpError(400, "that message is not in this conversation");
      if (p.parent_id) throw new HttpError(400, "reply to the topic, not to a reply");
    }
    for (const a of att) {
      if (a.type === "file" || (a.type === "chart" && a.fileId)) {
        const f = await one(`select owner_id, room_id from tas_file where id = $1`, [a.fileId]);
        if (f && f.room_id !== roomId) { // forwarded: a file belongs to the chat it was sent in, so this chat gets a copy of its own, if the person may see the first one
          await canRead(user, f.room_id);
          a.fileId = (await one(`insert into tas_file (owner_id, room_id, name, mime, size, data) select $2, $3, name, mime, size, data from tas_file where id = $1 returning id`, [a.fileId, user.id, roomId])).id; continue;
        }
        if (!f || f.owner_id !== user.id) throw new HttpError(400, "attach files to this conversation before sending them");
      }
      if (a.type === "share") await getShare(user, a.shareId); // you can only point at something you can see
    }
    let rt = null;
    if (replyTo) {
      const p = await one(`select id, room_id from tas_message where id = $1`, [Number(replyTo) || 0]);
      if (!p || p.room_id !== roomId) throw new HttpError(400, "the message you are replying to is not in this conversation");
      rt = Number(p.id);
    }
    const recent = await one(`select count(*)::int as n from tas_message where user_id = $1 and created_at > now() - interval '1 minute'`, [user.id]);
    if (recent.n >= perMinute) throw new HttpError(429, "You are sending messages too fast. Wait a minute.");
    const m = await one(`insert into tas_message (room_id, user_id, parent_id, title, body, attachments, reply_to, mentions) values ($1, $2, $3, $4, $5, $6, $7, $8) returning *`,
      [roomId, user.id, pid, t, text, JSON.stringify(att), rt, JSON.stringify(await tagged(r, text, tags))]);
    await q(`update tas_room set last_msg_at = now() where id = $1`, [roomId]);
    await q(`update tas_room_member set last_read_id = greatest(last_read_id, $3) where room_id = $1 and user_id = $2`, [roomId, user.id, m.id]);
    const [withQ] = await withReplies([{ ...m, author_name: user.displayName || user.name }]);
    return emit(roomId, msgOut(withQ, user.id));
  }

  /** The line a call leaves in the chat (calls.mjs only: a person cannot send one). A missed call is unread and announced; any other is not news to either of them. */
  async function callLine(from, to, roomId, { video, status, secs }) {
    const m = await one(`insert into tas_message (room_id, user_id, body, attachments) values ($1, $2, '', $3) returning *`, [roomId, from.id, JSON.stringify([{ type: "call", video: !!video, status, secs: secs || 0 }])]);
    await q(`update tas_room set last_msg_at = now() where id = $1`, [roomId]);
    await q(`update tas_room_member r set last_read_id = $3 where room_id = $1 and user_id = any($2::uuid[]) and not exists (select 1 from tas_message x where x.room_id = $1 and x.id > r.last_read_id and x.id < $3 and x.user_id is distinct from r.user_id and x.deleted_at is null)`, [roomId, status === "missed" ? [from.id] : [from.id, to.id], m.id]);
    const out = msgOut({ ...m, author_name: from.name }); return status === "missed" ? emit(roomId, out) : out;
  }
  /** The calls of a person, newest first. */
  async function callLog(user) {
    const { rows } = await q(`select x.id::float8 id, x.room_id room, x.created_at at, x.user_id = $1 as mine, x.attachments->0 as call, o.id as with_id, coalesce(o.display_name, o.name) as with_name, o.avatar_at
      from tas_room_member m join tas_room r on r.id = m.room_id and r.kind = 'dm' join tas_message x on x.room_id = r.id and x.attachments->0->>'type' = 'call' and x.deleted_at is null left join tas_room_member om on om.room_id = r.id and om.user_id <> $1 left join tas_user o on o.id = om.user_id
      where m.user_id = $1 and not exists (select 1 from tas_message_hidden h where h.message_id = x.id and h.user_id = $1) order by x.id desc limit 200`, [user.id]);
    return rows.map((x) => ({ id: x.id, room: x.room, at: x.at, mine: x.mine, ...x.call, with: { id: x.with_id, name: x.with_name || "Former member", ...(x.avatar_at ? { avatarV: new Date(x.avatar_at).getTime() } : {}) } }));
  }

  // ------------------------------------------------------------ reactions and GQ Bot
  async function react(user, id, emoji) {
    if (!REACTIONS.includes(emoji)) throw new HttpError(400, "that reaction is not available");
    const m = await one(`select id, room_id, deleted_at from tas_message where id = $1`, [Number(id) || 0]);
    if (!m || m.deleted_at) throw new HttpError(404, "no such message");
    const r = await canRead(user, m.room_id);
    if (!r.my_role) throw new HttpError(403, "join this conversation first");
    // toggle this person's reaction in one statement, so two people reacting at once never lose one
    const out = await one(
      `update tas_message set reactions = case
          when coalesce(reactions -> $2::text, '[]'::jsonb) ? $3::text
            then jsonb_set(reactions, array[$2::text], (select coalesce(jsonb_agg(v), '[]'::jsonb) from jsonb_array_elements_text(reactions -> $2::text) as v where v <> $3::text))
          else jsonb_set(reactions, array[$2::text], coalesce(reactions -> $2::text, '[]'::jsonb) || to_jsonb($3::text)) end
        where id = $1 returning reactions`, [m.id, emoji, user.id]);
    return { id: Number(m.id), reactions: reactionList(out.reactions, user.id) };
  }
  /** A message from GQ Bot (no user). */
  async function botPost(roomId, body, { replyTo = null } = {}) {
    const m = await one(`insert into tas_message (room_id, user_id, bot, body, reply_to) values ($1, null, true, $2, $3) returning *`, [roomId, clean(body, MAX_BODY), replyTo ? Number(replyTo) : null]);
    await q(`update tas_room set last_msg_at = now() where id = $1`, [roomId]);
    const [withQ] = await withReplies([m]);
    return emit(roomId, msgOut(withQ));
  }
  /** A message from a connected bot (see extBots.mjs). */
  async function extBotPost(bot, roomId, body, { replyTo = null } = {}) {
    let rt = null;
    if (replyTo) { const p = await one(`select id, room_id from tas_message where id = $1`, [Number(replyTo) || 0]); if (p && p.room_id === roomId) rt = Number(p.id); }
    const m = await one(`insert into tas_message (room_id, user_id, ext_bot_id, body, reply_to) values ($1, null, $2, $3, $4) returning *`, [roomId, bot.id, clean(body, MAX_BODY), rt]);
    await q(`update tas_room set last_msg_at = now() where id = $1`, [roomId]);
    const [withQ] = await withReplies([{ ...m, ext_bot_name: bot.name }]);
    return emit(roomId, msgOut(withQ));
  }
  /** Adds GQ Bot to a conversation (or takes it out). It runs on the access of the person who adds it, limited to BOT_SOURCES. */
  async function setBot(user, roomId, { on, mode }) {
    const r = await canRead(user, roomId);
    if (!r.my_role) throw new HttpError(403, "join this conversation first");
    if (r.kind === "board") throw new HttpError(400, "GQ Bot works in direct messages, groups and rooms, not on boards.");
    if (r.kind === "room" && !manage(user, r)) throw new HttpError(403, "In a room, only its owner or an admin can add or remove GQ Bot.");
    const m = mode === "all" ? "all" : "mention";
    const who = user.displayName || user.name || "a member";
    if (on) {
      const src = (user.agentAccess?.sources || []).filter((x) => BOT_SOURCES.includes(x));
      if (!user.agentAccess?.enabled || !src.length) throw new HttpError(403, "GQ Bot runs on your GQ Agent access, which needs market data (XRayDar) or the web switched on for your account. Ask an admin.");
      await q(`update tas_room set bot_on = true, bot_mode = $2, bot_by = $3, bot_since = case when bot_on then bot_since else now() end where id = $1`, [roomId, m, user.id]);
      if (!r.bot_on) await botPost(roomId, `🤖 GQ Bot joined, added by ${who}. ${m === "all" ? "It reads every message here and joins in when it can help." : "Write @GQBot to ask it something."} It uses market data and the web only, never anyone's private files.`);
      else if (r.bot_mode !== m) await botPost(roomId, m === "all" ? "🤖 GQ Bot now reads every message and joins in when it can help." : "🤖 GQ Bot now answers only when someone writes @GQBot.");
    } else if (r.bot_on) {
      await q(`update tas_room set bot_on = false where id = $1`, [roomId]);
      await botPost(roomId, `🤖 GQ Bot left the chat (removed by ${who}).`);
    }
    audit.event({ userId: user.id, actor: user.email, category: "community", action: on ? "bot_on" : "bot_off", detail: { room: roomId, mode: m } });
    return { on: !!on, mode: m };
  }
  /** What GQ Bot reads: the conversation's settings and its latest messages, oldest first. */
  async function botContext(roomId, { limit = 40 } = {}) {
    const room = await one(`select id, kind, name, description, bot_on, bot_mode, bot_by, bot_since, (select count(*)::int from tas_room_member m where m.room_id = r.id) as members from tas_room r where id = $1`, [roomId]);
    if (!room) return null;
    const { rows } = await q(
      `select x.id, x.user_id, x.bot, x.body, x.attachments, x.created_at, x.reply_to, coalesce(eb.name || ' (bot)', u.display_name, u.name) as author_name
         from tas_message x left join tas_user u on u.id = x.user_id left join tas_ext_bot eb on eb.id = x.ext_bot_id
        where x.room_id = $1 and x.deleted_at is null and x.parent_id is null order by x.id desc limit $2`, [roomId, Math.max(1, Math.min(200, limit))]);
    rows.reverse();
    return { room, messages: rows.map((x) => ({ id: Number(x.id), bot: !!x.bot, author: x.bot ? "GQ Bot" : x.author_name || "Member", userId: x.user_id, body: x.body || "", attachments: (x.attachments || []).map((a) => a.title || a.name || a.url || a.type), at: x.created_at, replyTo: x.reply_to ? Number(x.reply_to) : null })) };
  }
  async function editMessage(user, id, { body }) {
    const m = await one(`select * from tas_message where id = $1`, [Number(id) || 0]);
    if (!m || m.deleted_at) throw new HttpError(404, "no such message");
    if (m.user_id !== user.id) throw new HttpError(403, "you can only edit your own messages");
    const text = clean(body, MAX_BODY);
    if (!text && !(m.attachments || []).length) throw new HttpError(400, "a message cannot be empty; delete it instead");
    const out = await one(`update tas_message set body = $2, edited_at = now(), mentions = $3 where id = $1 returning *`, [m.id, text, JSON.stringify(await tagged(await membership(user, m.room_id), text, (m.mentions || []).map((x) => x.id)))]);
    const [withQ] = await withReplies([{ ...out, author_name: user.displayName || user.name }]);
    return msgOut(withQ, user.id);
  }
  /** WhatsApp-style delete. scope "me": only this person stops seeing it (any member who can read the chat).
   *  scope "everyone" (the default, as before): the author, or a chat manager / admin moderating, removes it for all. */
  async function deleteMessage(user, id, { scope = "everyone" } = {}) {
    const m = await one(`select * from tas_message where id = $1`, [Number(id) || 0]);
    if (!m || m.deleted_at) throw new HttpError(404, "no such message");
    if (scope === "me") {
      await canRead(user, m.room_id);
      await q(`insert into tas_message_hidden (message_id, user_id) values ($1, $2) on conflict do nothing`, [m.id, user.id]);
      return { ok: true, scope: "me" };
    }
    if (scope !== "everyone") throw new HttpError(400, "scope must be me or everyone");
    if (m.user_id !== user.id) {
      const r = await membership(user, m.room_id);
      if (!manage(user, r)) throw new HttpError(403, "you can only delete your own messages for everyone");
      audit.event({ userId: user.id, actor: user.email, category: "community", action: "moderate_delete", detail: { message: Number(m.id), room: m.room_id } });
    }
    await q(`update tas_message set deleted_at = now(), deleted_by = $2 where id = $1`, [m.id, user.id]);
    return { ok: true, scope: "everyone" };
  }
  async function markRead(user, roomId, lastId) {
    await q(`update tas_room_member set last_read_id = greatest(last_read_id, $3) where room_id = $1 and user_id = $2`, [needUuid(roomId, "room"), user.id, Math.max(0, Number(lastId) || 0)]);
    return { ok: true };
  }

  // ------------------------------------------------------------ files
  async function upload(user, roomId, { name, mime, data }) {
    const r = await canRead(user, roomId);
    if (!r.my_role) throw new HttpError(403, "join this room first");
    const n = clean(name, 200).replace(/[\\/]/g, "_") || "file";
    let t = String(mime || "").toLowerCase().split(";")[0].trim();
    if (!FILE_TYPES.test(t) && anyFile) t = "application/octet-stream"; // GQ Chat takes every file; one the app does not know can only be saved, never opened as a page
    else if (!FILE_TYPES.test(t)) throw new HttpError(415, "This file type cannot be shared. Use a picture, video, sound, PDF, text/CSV, Excel, Word, PowerPoint, JSON or ZIP file.");
    if (!data?.length) throw new HttpError(400, "the file is empty");
    if (data.length > MAX_FILE) throw new HttpError(413, "Files can be at most 10 MB.");
    const f = await one(`insert into tas_file (owner_id, room_id, name, mime, size, data) values ($1, $2, $3, $4, $5, $6) returning id, name, mime, size`, [user.id, roomId, n, t, data.length, data]);
    return { id: f.id, name: f.name, mime: f.mime, size: f.size };
  }
  async function download(user, fileId) {
    needUuid(fileId, "file");
    const f = await one(`select id, room_id, name, mime, size, data from tas_file where id = $1`, [fileId]);
    if (!f) throw new HttpError(404, "no such file");
    await canRead(user, f.room_id);
    return f;
  }

  return {
    signup, setPassword, setDisplayName, setAgentAccess, people, canRead,
    shareItem, updateShare, removeShare, myShares, library, getShare, refreshFromDoc,
    createRoom, dm, addMembers, removeMember, setMemberRole, join, updateRoom, deleteRoom, roomInfo, myRooms, publicRooms, unread, setProfile, avatar, profile,
    messages, post, editMessage, deleteMessage, markRead, upload, download,
    callLine, callLog, react, setBot, botPost, extBotPost, onMessage, msgOut, withReplies, membership, manage, botContext, botOff: (roomId) => q(`update tas_room set bot_on = false where id = $1`, [roomId]),
  };
}

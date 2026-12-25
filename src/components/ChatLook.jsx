// "Chat look" and nicknames of GQ Chat (owner, 25 Dec 2026). What is chosen here changes the chat for this person only.
import { useEffect, useMemo, useState } from "react";
import { usePersistent } from "../lib/storage.js";
import { FONTS } from "../lib/fonts.js";
import { WALLPAPERS, CHAT_FONTS, CHAT_SIZES, wallOf, setWall, lookStyle, nickOf, setNick } from "../lib/chatLook.js";
import { Modal } from "./Share.jsx";
import "./chatLook.css";

// a person's own wallpaper stays on this device: a picture is too big for the synced settings
const PHOTO = "gq.chat.wallpaper";
const readPhoto = () => { try { return localStorage.getItem(PHOTO); } catch { return null; } };
function shrink(file) {
  return new Promise((ok, no) => {
    const img = new Image();
    img.onload = () => { const k = Math.min(1, 1400 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src); ok(c.toDataURL("image/jpeg", 0.72)); };
    img.onerror = () => no(new Error("That file is not a picture."));
    img.src = URL.createObjectURL(file);
  });
}
const useTheme = () => {
  const [t, setT] = useState(() => document.documentElement.dataset.theme);
  useEffect(() => { const o = new MutationObserver(() => setT(document.documentElement.dataset.theme)); o.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] }); return () => o.disconnect(); }, []);
  return t;
};
/** -> {look, setLook, style, photo, setPhoto}: style goes on the chat area. */
export function useChatLook(roomId) {
  const [look, setLook] = usePersistent("chat.look", {});
  const [photo, setPhoto] = useState(readPhoto);
  useEffect(() => { const h = () => setPhoto(readPhoto()); window.addEventListener("gq-chat-photo", h); return () => window.removeEventListener("gq-chat-photo", h); }, []);
  const theme = useTheme();
  const face = CHAT_FONTS.find((f) => f.key === look?.font), app = FONTS.find((f) => f.key === look?.font);
  useEffect(() => { app?.load?.().catch(() => {}); }, [app]);
  const style = useMemo(() => {
    const s = lookStyle(look, roomId, theme, photo);
    const css = face?.css || (app && look.font !== "app" ? `${app.body}, system-ui, sans-serif` : null);
    if (css) s["--wa-font"] = css;
    return s;
  }, [look, roomId, theme, photo, face, app]);
  return { look: look || {}, setLook, style, photo, theme };
}
export function useNicknames() {
  const [nicks, setNicks] = usePersistent("chat.nicks", {});
  return { nicks: nicks || {}, name: (id, n) => nickOf(nicks, id, n), rename: (id, t) => setNicks((x) => setNick(x, id, t)) };
}

export function ChatLookDialog({ roomId, roomName, onClose }) {
  const { look, setLook, style, photo, theme } = useChatLook(roomId);
  const own = !!(roomId && look.rooms?.[roomId]);
  const [here, setHere] = useState(own);
  const [msg, setMsg] = useState(null);
  const cur = here ? wallOf(look, roomId) : wallOf(look, null);
  const choose = (k) => setLook((l) => setWall(l, k, here ? roomId : null));
  const onFile = async (e) => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    try { localStorage.setItem(PHOTO, await shrink(f)); window.dispatchEvent(new Event("gq-chat-photo")); choose("photo"); setMsg(null); }
    catch (er) { setMsg(/quota/i.test(er.name + er.message) ? "This browser has no room for that picture. Try a smaller one." : er.message); }
  };
  return (
    <Modal title="Chat look" onClose={onClose} width={560}>
      <div className="look-preview" style={style} data-nohelp>
        <div className="wa-bubble"><div className="wa-text">How did the results look?</div></div>
        <div className="wa-bubble mine"><div className="wa-text">Sales up 12%. Sending the chart now.</div></div>
      </div>
      <div className="row between wrap" style={{ gap: 8 }}><b>Wallpaper</b>
        {roomId && <div className="seg"><button className={here ? "" : "on"} onClick={() => setHere(false)}>All chats</button><button className={here ? "on" : ""} onClick={() => setHere(true)}>Only {roomName || "this chat"}</button></div>}</div>
      <div className="look-walls" data-nohelp>
        {WALLPAPERS.map((w) => <button key={w.key} type="button" className={cur === w.key ? "on" : ""} aria-pressed={cur === w.key} onClick={() => choose(w.key)}><span style={lookStyle({ wall: w.key }, null, theme)}><i /></span>{w.label}</button>)}
        <label className={cur === "photo" ? "on" : ""}><span style={photo ? lookStyle({ wall: "photo" }, null, theme, photo) : undefined}>{!photo && "+"}</span>{photo ? "Change my picture" : "My own picture"}<input type="file" accept="image/*" hidden onChange={onFile} /></label>
        {photo && cur !== "photo" && <button type="button" onClick={() => choose("photo")}><span style={lookStyle({ wall: "photo" }, null, theme, photo)} />My picture</button>}
      </div>
      {here && own && <div><button className="btn sm" onClick={() => { setLook((l) => setWall(l, null, roomId)); setHere(false); }}>Use the same wallpaper as my other chats</button></div>}
      <div className="row wrap" style={{ gap: 14 }}>
        <label className="lbl-ctl">Letter size<select value={look.size || ""} onChange={(e) => setLook((l) => ({ ...l, size: e.target.value ? +e.target.value : null }))}><option value="">Same as the app</option>{CHAT_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
        <label className="lbl-ctl">Typeface<select value={look.font || "app"} onChange={(e) => setLook((l) => ({ ...l, font: e.target.value === "app" ? null : e.target.value }))}>{CHAT_FONTS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</select></label>
        {(look.wall || look.size || look.font || Object.keys(look.rooms || {}).length > 0) && <button className="btn sm ghost" style={{ alignSelf: "flex-end" }} onClick={() => { setLook({}); setHere(false); }}>Back to the original look</button>}
      </div>
      <div className="small muted">Only you see these choices. Your own picture stays on this device.</div>
      {msg && <div className="note warn">{msg}</div>}
    </Modal>
  );
}

export function NicknameDialog({ person, onClose }) {
  const { nicks, rename } = useNicknames();
  const [t, setT] = useState(nicks[person.id] || "");
  const done = (v) => { rename(person.id, v); onClose(); };
  return (
    <Modal title={`Nickname for ${person.name}`} onClose={onClose} width={400}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); done(t); }}>
        <input autoFocus value={t} maxLength={40} placeholder={person.name} aria-label="Nickname" onChange={(e) => setT(e.target.value)} />
        <div className="small muted">You will see this name in your chats. {person.name} and the others will not.</div>
        <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>{nicks[person.id] && <button type="button" className="btn ghost" onClick={() => done("")}>Remove nickname</button>}<button className="btn primary" type="submit">Save nickname</button></div>
      </form>
    </Modal>
  );
}

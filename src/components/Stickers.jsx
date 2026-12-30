// Stickers and moving pictures (GIFs) of GQ Chat. Everything is served from our own site (public/stickers, licences in LICENCES.txt there).
import { useEffect, useMemo, useRef, useState } from "react";
import { stickerUrl, findStickers } from "../lib/chatLook.js";
import { load, save } from "../lib/storage.js";

const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const rest = (a) => a.goToAndStop(Math.round(a.totalFrames * 0.45), true); // the first frame is often the empty start of the movement
let player = null;
const getPlayer = () => (player ||= import("../vendor/lottie_light.min.js").then((m) => m.default || window.lottie).catch((e) => { player = null; throw e; }));
const kept = new Map(); // address -> the drawing, so a sticker seen twice is read once
async function drawing(url) {
  if (kept.has(url)) return kept.get(url);
  const p = (async () => {
    const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const b = await r.blob(), head = new Uint8Array(await b.slice(0, 2).arrayBuffer());
    const text = head[0] === 0x1f && head[1] === 0x8b ? await new Response(b.stream().pipeThrough(new DecompressionStream("gzip"))).text() : await b.text();
    return JSON.parse(text);
  })();
  kept.set(url, p); p.catch(() => kept.delete(url));
  if (kept.size > 150) kept.delete(kept.keys().next().value);
  return p;
}
/** A moving picture. It loads when it comes into view and plays only while seen (hover: only while pointed at). */
function Moving({ url, label, size, hover }) {
  const ref = useRef(null), anim = useRef(null);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    const el = ref.current; let on = true, seen = false;
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      if (anim.current) { if (!hover && !still()) anim.current[seen ? "play" : "pause"](); return; }
      if (!seen) return;
      Promise.all([getPlayer(), drawing(url)]).then(([l, d]) => {
        if (!on || anim.current) return;
        anim.current = l.loadAnimation({ container: el, renderer: "svg", loop: true, autoplay: !hover && !still() && seen, animationData: structuredClone(d) });
        if (hover || still()) rest(anim.current);
      }).catch(() => on && setBad(true));
    });
    io.observe(el);
    return () => { on = false; io.disconnect(); anim.current?.destroy(); anim.current = null; };
  }, [url, hover]);
  const play = (go) => { if (hover && anim.current && !still()) { if (go) anim.current.play(); else rest(anim.current); } };
  return <span ref={ref} className="stk" role="img" aria-label={label} style={{ width: size, height: size }} onMouseEnter={() => play(true)} onMouseLeave={() => play(false)}>{bad ? <span className="small muted">{label}</span> : null}</span>;
}
export function Sticker({ a, size = 150, hover = false }) {
  const url = stickerUrl(a), label = a?.name || "Sticker";
  if (!url) return null;
  return a.pack === "gif" ? <Moving url={url} label={label} size={size} hover={hover} /> : <img className="stk" src={url} alt={label} width={size} height={size} loading="lazy" draggable="false" />;
}

const TABS = [["recent", "Recent"], ["gif", "GIFs"], ["3d", "Stickers"], ["gq", "Market"]];
/** The picker: one press sends. */
export function StickerPicker({ onPick, only = null }) {
  const [lib, setLib] = useState(null);
  const [recent] = useState(() => load("chat.stickers", []) || []);
  const [tab, setTab] = useState(only || (recent.length ? "recent" : "gif"));
  const [q, setQ] = useState("");
  useEffect(() => { import("../lib/stickerList.js").then((m) => setLib({ gif: m.GIFS, "3d": m.STICKERS, gq: m.GQ_STICKERS })).catch(() => setLib({ gif: [], "3d": [], gq: [] })); }, []);
  const shown = useMemo(() => {
    if (!lib) return [];
    const of = (p, l) => findStickers(l, q).map(([id, name]) => ({ type: "sticker", pack: p, id, name }));
    return q.trim() ? (only ? [only] : ["gq", "gif", "3d"]).flatMap((p) => of(p, lib[p])) : tab === "recent" ? recent : of(tab, lib[tab]);
  }, [lib, tab, q, recent, only]);
  const pick = (s) => { save("chat.stickers", [s, ...recent.filter((x) => !(x.pack === s.pack && x.id === s.id))].slice(0, 24)); onPick(s); };
  return (
    <div className="wa-pop stk-pick" data-nohelp data-nosize>
      <input placeholder="Search stickers and GIFs" value={q} onChange={(e) => setQ(e.target.value)} autoFocus={window.innerWidth > 760} />
      {!only && !q.trim() && <div className="seg">{TABS.filter(([k]) => k !== "recent" || recent.length).map(([k, l]) => <button type="button" key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}</div>}
      <div className={`stk-grid ${tab === "gq" && !q.trim() ? "big" : ""}`}>{!lib ? <span className="small muted">Loading…</span> : !shown.length ? <span className="small muted">Nothing found.</span> : shown.slice(0, 600).map((s) => <button type="button" key={`${s.pack}:${s.id}`} title={s.name} onClick={() => pick(s)}><Sticker a={s} size={s.pack === "gq" ? 88 : 52} hover /></button>)}</div>
      <div className="stk-credit">GIFs: Google Noto, CC BY 4.0. Stickers: Microsoft Fluent Emoji, MIT. Market: GQuants. <a href="/stickers/LICENCES.txt" target="_blank" rel="noopener noreferrer">Licences</a></div>
    </div>
  );
}

// News TV: live TV news and past clips from broadcasters' official YouTube channels, played in YouTube's embedded player.
// The server (server/lib/newsTv.mjs) works out which video is live and lists recent uploads; nothing is re-streamed.
import { useEffect, useMemo, useRef, useState } from "react";
import { canListenTab, listenTab } from "../lib/tabListen.js";
import { api, SERVER_ON } from "../lib/server.js";
import { PageHead, Seg, Select, Empty } from "../components/ui.jsx";
import { SEGMENTS, REGION_GROUPS, embedUrl, playlistEmbedUrl, liveFallbackUrl } from "../../engine/newsTv.js";
import { load, save } from "../lib/storage.js";
import { useRoute } from "../lib/router.js";
import { openAgent } from "../components/AgentPanel.jsx";

const ago = (iso) => {
  if (!iso) return "";
  const h = (Date.now() - Date.parse(iso)) / 3600e3;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`;
};
const thumb = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

function Player({ src, title, small }) {
  return (
    <div style={{ position: "relative", width: "100%", paddingTop: "56.25%", background: "#000", borderRadius: 8, overflow: "hidden" }}>
      <iframe title={title} src={src} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" loading={small ? "lazy" : "eager"} />
    </div>
  );
}


// Discuss what is on screen with the GQ Agent. It reads the channel, the title and the description. When the person presses "Listen to it", the words
// spoken in the last minutes go along too (lib/tabListen.js); otherwise the agent says that it is going by the title and the web.
const STARTERS = ["Summarise what this broadcast is about", "Explain the story behind it in simple words", "Which stocks or sectors could this affect?", "What do other news outlets say about it?", "Fact-check the main claim"];
function Discuss({ cur, video }) {
  const [text, setText] = useState(""), [heard, setHeard] = useState(""), [now, setNow] = useState(""), [on, setOn] = useState(false), [msg, setMsg] = useState(null), [lang, setLang] = useState(/hindi/i.test(cur.lang || cur.segment || "") ? "hi-IN" : "en-IN"), run = useRef(null);
  const key = `${cur.key}|${video?.videoId || ""}`;
  useEffect(() => { setHeard(""); setNow(""); setMsg(null); return () => { run.current?.stop(); run.current = null; }; }, [key]);
  const news = { channel: cur.name, channelKey: cur.key, live: !video && !!cur.live, title: video ? video.title : cur.live?.title || "", videoId: video ? video.videoId : cur.live?.videoId || null, published: video?.published || null, heard: heard.slice(-9000) || null };
  const go = (q) => { const t = (q ?? text).trim(); if (!t) return; openAgent(t, { page: "newstv", news }); setText(""); };
  const listen = async () => { if (on) { run.current?.stop(); return; } setMsg(null); try { run.current = await listenTab({ lang, onText: (all, cur2) => { setHeard(all); setNow(cur2); }, onEnd: (why) => { setOn(false); setNow(""); if (why !== "stopped") setMsg(why); } }); setOn(true); } catch (e) { setMsg(e.name === "NotAllowedError" ? "Listening was not allowed." : e.message); } };
  return (
    <div className="card stack" style={{ gap: 6, padding: 10 }} data-nohelp="">
      <div className="row between wrap"><b>Discuss this with the GQ Agent</b><span className="small muted">Watching: {cur.name}{news.title ? ` · ${news.title.slice(0, 70)}` : ""}</span></div>
      {canListenTab() && <div className="row wrap" style={{ gap: 6 }}><button className={`btn sm${on ? " primary" : ""}`} aria-pressed={on} onClick={listen}>{on ? "Stop listening" : "Listen to it"}</button><Select value={lang} onChange={setLang} options={[["en-IN", "English (India)"], ["en-US", "English (US)"], ["hi-IN", "Hindi"]].map(([value, label]) => ({ value, label }))} /><span className="small muted">{on ? `${heard ? `${heard.split(/\s+/).length} words heard` : "Listening…"}` : "The agent then knows what was said. Choose this tab and tick “Also share tab audio”."}</span></div>}
      {(heard || now) && <details className="small"><summary>What was heard</summary><div style={{ maxHeight: 160, overflowY: "auto", lineHeight: 1.5 }}>{heard} <span className="muted">{now}</span></div></details>}{msg && <div className="note warn small">{msg}</div>}
      <div className="row wrap" style={{ gap: 6 }}>{STARTERS.map((s) => <button key={s} className="btn sm ghost" onClick={() => go(s)}>{s}</button>)}</div>
      <div className="row" style={{ gap: 6 }}>
        <input style={{ flex: 1 }} placeholder="Ask anything about what you are watching…" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") go(); }} />
        <button className="btn" onClick={() => go()}>Ask</button>
      </div>
      <div className="small muted">{heard ? "The agent gets the last minutes of speech with your question. A machine wrote them down, so names and numbers can be wrong; it checks them on the web and in XRayDar." : "Without listening, the agent goes by the channel, the title and the description, and checks the facts on the web and in XRayDar."}</div>
    </div>
  );
}

export default function NewsTv() {
  const route = useRoute();
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [region, setRegion] = useState(() => load("newstv.region", ""));
  const [segment, setSegment] = useState(() => load("newstv.segment", ""));
  const [liveOnly, setLiveOnly] = useState(false);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(() => route.query.ch || load("newstv.sel", "cnbctv18"));
  const [detail, setDetail] = useState(null);
  const [tab, setTab] = useState("live");
  const [video, setVideo] = useState(null); // a clip picked from the list
  const [wall, setWall] = useState(() => load("newstv.wall", []));
  const [view, setView] = useState("one");

  useEffect(() => { save("newstv.region", region); save("newstv.segment", segment); save("newstv.sel", sel); save("newstv.wall", wall); }, [region, segment, sel, wall]);

  // the list: poll fast while the server is still working out channels, then every 2 minutes
  useEffect(() => {
    if (!SERVER_ON) return;
    let stop = false, t;
    const tick = async () => {
      try { const d = await api("GET", "/api/newstv"); if (stop) return; setData(d); setErr(null); t = setTimeout(tick, d.pending ? 6000 : 120_000); }
      catch (e) { if (!stop) { setErr(e.message); t = setTimeout(tick, 30_000); } }
    };
    tick();
    return () => { stop = true; clearTimeout(t); };
  }, []);

  useEffect(() => {
    if (!SERVER_ON || !sel) return;
    let stop = false; setDetail(null); setVideo(null);
    const want = route.query.ch === sel ? route.query.v : null; // a link to one clip: #/newstv?ch=<key>&v=<video id>
    api("GET", `/api/newstv/channel?key=${encodeURIComponent(sel)}`).then((d) => {
      if (stop) return;
      setDetail(d);
      if (want && want !== d.live?.videoId) { setVideo(d.videos?.find((v) => v.videoId === want) || { videoId: want, title: "", published: null }); setTab("clips"); }
      else setTab(d.live ? "live" : "clips");
    }).catch((e) => !stop && setDetail({ error: e.message }));
    return () => { stop = true; };
  }, [sel, route.query.ch, route.query.v]);
  useEffect(() => { if (route.query.ch && route.query.ch !== sel) setSel(route.query.ch); }, [route.query.ch]); // eslint-disable-line react-hooks/exhaustive-deps

  const channels = useMemo(() => data?.channels || [], [data]);
  const byKey = useMemo(() => new Map(channels.map((c) => [c.key, c])), [channels]);
  const shown = useMemo(() => channels.filter((c) => !c.unresolved && (!region || REGION_GROUPS[region]?.includes(c.region)) && (!segment || c.segment === segment) && (!liveOnly || c.live)
    && (!q || `${c.name} ${c.region} ${c.lang}`.toLowerCase().includes(q.toLowerCase()))), [channels, region, segment, liveOnly, q]);
  const unresolved = channels.filter((c) => c.unresolved);
  const cur = detail && !detail.error ? detail : byKey.get(sel);
  const toggleWall = (k) => setWall((w) => (w.includes(k) ? w.filter((x) => x !== k) : [...w, k].slice(-6)));

  if (!SERVER_ON) return <div className="page"><PageHead title="News TV" /><Empty>News TV needs the XRayDar server (it works out which broadcast is live). It is not connected in this build.</Empty></div>;

  let main = null;
  if (cur?.channelId) {
    if (video) main = <Player src={embedUrl(video.videoId)} title={video.title} />;
    else if (tab === "live") main = <Player src={cur.live ? embedUrl(cur.live.videoId) : liveFallbackUrl(cur.channelId)} title={`${cur.name} live`} />;
    else if (tab === "archive") main = <Player src={playlistEmbedUrl(cur.channelId)} title={`${cur.name} all videos`} />;
  }

  return (
    <div className="page">
      <PageHead title="News TV" sub={`Live TV news and past clips from ${channels.length || "the"} broadcasters' official YouTube channels${data ? ` · ${data.live} live now` : ""}. Played in YouTube's own player; nothing is copied or re-streamed.`} />
      <div className="row wrap" style={{ gap: 10 }}>
        <Seg value={view} onChange={setView} options={[{ value: "one", label: "Watch one" }, { value: "wall", label: `Video wall (${wall.length})` }]} />
        <Select label="Region" value={region} onChange={setRegion} options={[{ value: "", label: "All regions" }, ...Object.keys(REGION_GROUPS).map((r) => ({ value: r, label: r }))]} />
        <Select label="Segment" value={segment} onChange={setSegment} options={[{ value: "", label: "All segments" }, ...SEGMENTS.map(([value, label]) => ({ value, label }))]} />
        <label className="small row" style={{ gap: 4 }}><input type="checkbox" checked={liveOnly} onChange={(e) => setLiveOnly(e.target.checked)} />Live now only</label>
        <input placeholder="Search channel, country, language" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />
        {data?.pending ? <span className="small muted">Checking {data.pending} channel(s)…</span> : null}
        {err && <span className="small warn">{err}</span>}
      </div>

      {view === "wall" ? (
        !wall.length ? <Empty>Add channels to the wall with ＋ on a channel card (up to 6, all muted; unmute in the player).</Empty> : (
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${wall.length <= 1 ? 1 : wall.length <= 4 ? 2 : 3}, 1fr)`, gap: 8 }}>
            {wall.map((k) => { const c = byKey.get(k); if (!c?.channelId) return <div key={k} className="card small muted">{c?.name || k}: not available</div>;
              return <div key={k} className="stack" style={{ gap: 4 }}>
                <div className="row between small"><b>{c.name}</b>{c.live ? <span className="badge" style={{ background: "#d32f2f", color: "#fff" }}>LIVE</span> : <span className="muted">not live now</span>}<a href="#" onClick={(e) => { e.preventDefault(); toggleWall(k); }}>✕</a></div>
                <Player small src={c.live ? embedUrl(c.live.videoId, { mute: true }) : liveFallbackUrl(c.channelId) + "&mute=1"} title={c.name} />
              </div>; })}
          </div>
        )
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(260px, 1fr)", gap: 12, alignItems: "start" }} className="newstv-main">
          <div className="stack" style={{ gap: 8 }}>
            {!cur ? <Empty>Pick a channel.</Empty> : (
              <>
                <div className="row between wrap">
                  <div><b style={{ fontSize: 16 }}>{cur.name}</b> <span className="small muted">{cur.region} · {cur.lang}</span> {cur.live && <span className="badge" style={{ background: "#d32f2f", color: "#fff" }}>● LIVE</span>}</div>
                  <Seg value={video ? "" : tab} onChange={(v) => { setVideo(null); setTab(v); }} options={[{ value: "live", label: "Live" }, { value: "clips", label: "Recent clips" }, { value: "archive", label: "All videos" }]} />
                </div>
                {detail?.error && <div className="note warn">{detail.error}</div>}
                {cur.unresolved && <div className="note warn">This channel could not be found on YouTube ({cur.unresolved}).</div>}
                {!detail && <div className="small muted">Loading…</div>}
                {main}
                {cur.channelId && <Discuss cur={cur} video={video} />}
                {video && <div className="small"><b>{video.title}</b> · {ago(video.published)} <a href="#" onClick={(e) => { e.preventDefault(); setVideo(null); }}>back</a></div>}
                {!video && tab === "live" && cur.channelId && <div className="small muted">{cur.live ? cur.live.title : cur.liveStatus === "unknown" ? "Live status could not be checked just now; the player shows the channel's live stream if there is one." : "Not broadcasting live on YouTube right now; the player shows the channel's live slot. Try Recent clips."}</div>}
                {!video && tab === "archive" && <div className="small muted">Every upload of the channel, newest first: use the playlist button in the player to browse.</div>}
                {(tab === "clips" || video) && detail?.videos && (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 8 }}>
                    {detail.videos.map((v) => (
                      <a key={v.videoId} href="#" className="card" style={{ padding: 6, textDecoration: "none", outline: video?.videoId === v.videoId ? "2px solid var(--accent)" : "none" }} onClick={(e) => { e.preventDefault(); setVideo(v); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                        <img src={thumb(v.videoId)} alt="" loading="lazy" style={{ width: "100%", borderRadius: 4, aspectRatio: "16/9", objectFit: "cover" }} />
                        <div className="small" style={{ marginTop: 4, lineHeight: 1.3 }}>{v.title}</div>
                        <div className="small muted">{ago(v.published)}{v.views != null ? ` · ${v.views.toLocaleString("en-IN")} views` : ""}</div>
                      </a>
                    ))}
                    {!detail.videos.length && <span className="small muted">{detail.feedError ? `Clips could not be loaded (${detail.feedError}).` : "No recent clips."}</span>}
                  </div>
                )}
              </>
            )}
          </div>
          <div className="stack" style={{ gap: 6, maxHeight: "80vh", overflowY: "auto" }}>
            <div className="small muted">{shown.length} channel(s)</div>
            {shown.map((c) => (
              <div key={c.key} className="card row between" style={{ padding: "6px 8px", cursor: "pointer", outline: c.key === sel ? "2px solid var(--accent)" : "none" }} onClick={() => setSel(c.key)}>
                <div style={{ minWidth: 0 }}>
                  <div><b>{c.name}</b> {c.live && <span className="badge" style={{ background: "#d32f2f", color: "#fff", fontSize: 10 }}>LIVE</span>}</div>
                  <div className="small muted" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.region} · {c.lang} · {SEGMENTS.find(([k]) => k === c.segment)?.[1]}{c.live?.title ? ` · ${c.live.title}` : ""}</div>
                </div>
                <button className="btn sm ghost" title={wall.includes(c.key) ? "Remove from the video wall" : "Add to the video wall"} onClick={(e) => { e.stopPropagation(); toggleWall(c.key); }}>{wall.includes(c.key) ? "−" : "＋"}</button>
              </div>
            ))}
            {!data && !err && <span className="small muted">Loading channels…</span>}
            {unresolved.length > 0 && <div className="small muted">Not found on YouTube: {unresolved.map((c) => c.name).join(", ")}.</div>}
          </div>
        </div>
      )}
    </div>
  );
}

// GQ Agent, docked on every page (features 4.1-4.9). With the server connected
// the question goes to the GQ agent (the same one as on Telegram: news, web,
// alerts and tasks); otherwise the built-in assistant answers from stored data.
// The page the person is on is sent along, so "this chart" means that chart.
import { useEffect, useRef, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAccount } from "./Account.jsx";
import { api } from "../lib/server.js";
import { answer } from "../../engine/assistant.js";
import { parseCommand } from "../../engine/nl.js";
import { href, navigate } from "../lib/router.js";
import { AiReport } from "./AiReport.jsx";
import { parseChartEdit, editLab } from "../lib/chartEdit.js";
import { isInhouse } from "../lib/audience.js";
import { parseChartIntent, parseChartRequest, applyChartIntent, linkToFollow } from "../lib/chartIntent.js";
import { load, save, uid } from "../lib/storage.js";
import { parseProjectionText, computeProjection } from "../../engine/projection.js";
import { formulaFromText } from "../../engine/formula.js";
import { aggregate } from "../../engine/indicators.js";
import { secRankCmp } from "../../engine/turnover.js";
import { loadInstrument } from "../lib/series.js";
import { listen, speak, stopSpeaking, sttSupported, ttsSupported, VOICE_LANGS } from "../lib/voice.js";
import { VoicePicker, fetchCloudAudio, parseVoice } from "./VoicePicker.jsx";
import { Ic } from "./Ic.jsx";

/**
 * Chart actions the agent does here in the app (owner's feature list): create a projection on
 * the chart being viewed, explain the projections on it, and create a custom indicator.
 * Returns blocks, or null when the request is not one of these.
 */
async function chartAction(text, ctx, d) {
  const t = text.trim();
  const id = ctx?.instrumentId, sym = ctx?.symbol;
  // "make it candlesticks", "open RSIMMA", "weekly and monthly": change the chart that is open, right here
  const intent = parseChartIntent(t);
  if (intent) {
    const go = applyChartIntent(intent, ctx);
    if (!go) return [{ kind: "text", text: ctx?.page ? "That change needs a stock chart open (Chart lab or an RSI / RSC screen)." : "Open a chart first, then tell me how to change it." }];
    if (go.style) save("chartlab", { ...load("chartlab", {}), style: go.style, ...(intent.tf ? { tf: intent.tf } : {}) });
    navigate(go.path, go.query);
    return [{ kind: "text", text: `Done: the open chart${sym ? ` (${sym})` : ""} now shows ${go.label}.` }];
  }
  // "add RSI and Bollinger", "log scale", "hide price", "compare with Nifty 50": the same switches a person has, on the chart that is open
  const e = ["chart", "screens"].includes(ctx?.page) ? parseChartEdit(t) : null;
  if (e) {
    if ("avgOnly" in e) { if (ctx.page !== "screens") return [{ kind: "text", text: "The price line can be hidden on the RSI and RSC screens. In the Chart Lab, choose the Line style or remove what you do not need." }]; save("analyst.view", { ...load("analyst.view", {}), avgOnly: e.avgOnly }); return [{ kind: "text", text: `Done: ${e.say[0]}.` }]; }
    if (!id) return null;
    if ("compare" in e) {
      const v = load("chartlab", {}); if (e.uncompare) { const by = { ...(v.cmpBy || {}) }; delete by[id]; save("chartlab", { ...v, cmp: null, cmpBy: by }); return [{ kind: "text", text: "Done: removed the comparison." }]; }
      const o = resolveSecurity(e.compare, d) || d.secs.find((s) => s.assetClass === "Index" && (s.name || "").toLowerCase() === e.compare); if (!o) return null;
      if (ctx.page === "screens") return null;
      navigate(`chart/${id}`, { tf: ctx.tf || "D", cmp: `s:${o.id}` }); return [{ kind: "text", text: `Done: ${sym} is now compared with ${o.symbol} (${o.name}).` }];
    }
    if (ctx.page === "screens") return null;
    save("chartlab", editLab(load("chartlab", {}), e, { inhouse: isInhouse() }));
    return [{ kind: "text", text: `Done on ${sym}: ${e.say.join(", ")}.` }];
  }
  // "show candlestick chart for TSLA" while a chart or screen is open: the same screen, the same period, a new instrument and style (item 20)
  const req = parseChartRequest(t);
  if (req) {
    const sec = resolveSecurity(req.query, d);
    if (sec) {
      const next = { ...ctx, instrumentId: sec.id, instKey: `s:${sec.id}`, symbol: sec.symbol, keepTf: true };
      const go = applyChartIntent(req.intent, next);
      if (go) {
        if (go.style) save("chartlab", { ...load("chartlab", {}), style: go.style });
        navigate(go.path, go.query);
        return [{ kind: "text", text: `Done: ${sec.symbol} · ${sec.name} now shows ${go.label}${ctx?.page ? ", on the same screen and period" : ""}.` }];
      }
    }
  }
  if (/^(create|make|add|build)\b.*\b(indicator|formula)\b/i.test(t) || /^(indicator|formula)\s*[:=]/i.test(t)) {
    const f = formulaFromText(t);
    if (!f) return [{ kind: "text", text: "I could not turn that into a formula. Write it directly, e.g. \"create an indicator: ema(close, 10) - ema(close, 30)\", or describe a momentum, volatility, distance-from-EMA, new-high or volume-spike indicator." }];
    const list = load("customIndicators", []);
    save("customIndicators", [...list, { id: uid(), on: true, name: f.name, formula: f.formula, pane: "own", color: "#22d3ee" }]);
    return [{ kind: "text", text: `Added the indicator "${f.name}" = ${f.formula} (${f.understood}). It shows in the Chart lab under My formulas and can be switched off there.` }, { kind: "link", label: "Open the chart lab", to: id ? `chart/${id}` : "chart" }];
  }
  if (/^(project|projection)\b/i.test(t) || /\bproject (the )?price\b/i.test(t)) {
    if (!id) return [{ kind: "text", text: "Open a chart first (Chart lab), then ask again: the projection is made on the chart you are looking at." }];
    const r = parseProjectionText(t);
    const all = load("projections", {});
    const inst = await loadInstrument(d.api, { kind: "sec", id }, d);
    const tf = r.tf || ctx.tf || "D";
    const bars = inst ? aggregate({ ...inst, volume: inst.volume || inst.close.map(() => 0) }, tf) : null;
    const spec = { id: uid(), name: t.slice(0, 40), since: bars?.time.at(-1), ...r.spec };
    save("projections", { ...all, [id]: [...(all[id] || []), spec] });
    const res = bars ? computeProjection(bars, spec, tf) : null;
    return [{ kind: "text", text: `Projection added to ${sym}: ${r.understood.join(" · ")}.${res ? ` ${res.statusText}; method: ${res.methodNote}.` : ""}${r.tf && ctx.tf && r.tf !== ctx.tf ? ` It is set on ${r.tf} candles; switch the chart to ${r.tf} to see it there.` : ""}` }, { kind: "link", label: "See it on the chart", to: `chart/${id}` }];
  }
  if (/\b(explain|status of|show)\b.*\bprojections?\b/i.test(t)) {
    if (!id) return [{ kind: "text", text: "Open the chart whose projections you want explained." }];
    const list = load("projections", {})[id] || [];
    if (!list.length) return [{ kind: "text", text: `There are no projections on ${sym}.` }];
    const inst = await loadInstrument(d.api, { kind: "sec", id }, d);
    const bars = aggregate({ ...inst, volume: inst.volume || inst.close.map(() => 0) }, ctx.tf || "D");
    return [{ kind: "list", items: list.map((p) => { const r = computeProjection(bars, p, ctx.tf || "D"); return `${p.name}: ${r.statusText}. Method: ${r.methodNote}.${r.stats ? ` ${r.stats.cases} past cases, ${Math.round(r.stats.hitRate * 100)}% went the projected way.` : ""}`; }) }];
  }
  return null;
}

/** One security for a typed name: an exact ticker, else a name that starts with the words and is unique. Anything unclear returns null (the agent answers). */
function resolveSecurity(query, d) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return null;
  const bySym = d.secs.filter((s) => s.symbol.toLowerCase() === q.replace(/\s+/g, ""));
  if (bySym.length) return [...bySym].sort(secRankCmp)[0];
  const byName = d.secs.filter((s) => (s.name || "").toLowerCase().startsWith(q));
  return byName.length === 1 ? byName[0] : null;
}

let pageContext = null;
/** Pages call this with what is on screen: {page, instrumentId, symbol, tf, view}. */
export const setAgentContext = (c) => { pageContext = c; };
export const openAgent = (question, context) => window.dispatchEvent(new CustomEvent("gqta-agent", { detail: { question, context } }));

function Blocks({ blocks }) {
  return blocks.map((b, k) => b.kind === "text" ? <p key={k}>{b.text}</p>
    : b.kind === "list" ? <ul key={k}>{b.items.map((x, j) => <li key={j}>{x}</li>)}</ul>
      : <a key={k} className="btn sm" href={href(b.to.split("?")[0], Object.fromEntries(new URLSearchParams(b.to.split("?")[1] || "")))}>{b.label} →</a>);
}

// a link into this app (the agent's chart links) opens here, in place; anything else opens a new tab
const aTag = (url, label) => {
  const own = typeof window !== "undefined" && url.startsWith(`${window.location.origin}/#/`);
  return own ? `<a href="${url.slice(window.location.origin.length + 1)}">${label}</a>` : `<a href="${url}" target="_blank" rel="noreferrer">${label}</a>`;
};
const inline = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
  .replace(/`([^`]+)`/g, "<code>$1</code>")
  .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, (_m, label, url) => aTag(url, label))
  .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, (_m, pre, url) => pre + aTag(url, url));
const cells = (line) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

export function Rich({ text }) {
  // the agent writes markdown: **bold**, `code`, links, bullets, numbered lists, ### headings, tables, code fences
  const lines = String(text || "").split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      const code = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      out.push(<pre key={i} className="small" style={{ whiteSpace: "pre-wrap", margin: "6px 0" }}>{code.join("\n")}</pre>);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || "")) {
      const head = cells(line); const rows = [];
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      i--;
      out.push(<div key={i} style={{ overflowX: "auto", margin: "6px 0" }}><table className="tbl small"><thead><tr>{head.map((h, j) => <th key={j} dangerouslySetInnerHTML={{ __html: inline(h) }} />)}</tr></thead>
        <tbody>{rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j} dangerouslySetInnerHTML={{ __html: inline(c) }} />)}</tr>)}</tbody></table></div>);
      continue;
    }
    const h = /^\s*#{1,6}\s+(.*)$/.exec(line);
    if (h) { out.push(<p key={i} style={{ margin: "8px 0 3px" }}><b dangerouslySetInnerHTML={{ __html: inline(h[1]) }} /></p>); continue; }
    const html = inline(line).replace(/^\s*[-•*]\s+/, "• ");
    out.push(<p key={i} style={{ margin: line.trim() ? "3px 0" : "8px 0" }} dangerouslySetInnerHTML={{ __html: html }} />);
  }
  return out;
}

// What the agent is doing while a question is open: steps that match how it works, and a seconds counter,
// so a 10-40 s answer reads as "busy" rather than "broken".
const STEPS = ["Reading your question", "Looking up the data", "Checking the numbers", "Writing the answer"];
function Working({ since, agent }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const secs = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  const step = agent ? STEPS[Math.min(STEPS.length - 1, Math.floor(secs / 5))] : "Looking up the stored data";
  return (
    <div className="msg bot agent-working" role="status" aria-live="polite">
      <span className="agent-dots"><i /><i /><i /></span>
      <span>{step}…</span>
      <span className="small muted" style={{ marginLeft: "auto" }}>{secs}s</span>
      {secs >= 20 && <div className="small muted" style={{ flexBasis: "100%" }}>Bigger questions can take up to a minute: the agent is reading the data and checking it.</div>}
    </div>
  );
}

function loadConvos() {
  const l = load("agent.convos", null);
  if (Array.isArray(l)) return l;
  const old = load("agent.hist", []); // one conversation kept by the 2026-12-10 version
  return Array.isArray(old) && old.length ? [{ id: "c-old", title: (old[0].q || "Conversation").slice(0, 60), at: old.at(-1).at, hist: old }] : [];
}

/** Ready-made questions for an empty chat; one ending in "…" goes to the box to be finished. */
const AGENT_PROMPTS = [
  ["The market", ["How did Indian sectors do this week?", "Which US sectors are strongest over 3 months?", "What are today's main business headlines for India?"]],
  ["A company", ["Explain the last four quarters of ", "Compare the growth, margins and debt of ", "What did management say in the latest call of "].map((t) => `${t}…`)],
  ["Find shares", ["Indian stocks near a 52-week high with sales growth above 20%", "US stocks with ROE above 20% and little debt", "Indian companies where promoters added shares this year"]],
  ["Learn", ["Explain P/E with a simple example", "What does open interest tell me?", "What is relative strength and how do I read it?"]],
];

export function AgentPanel() {
  const d = useData();
  const acct = useAccount();
  const [open, setOpen] = useState(false);
  const [big, setBig] = useState(() => load("agent.big", false) === true);
  const [mini, setMini] = useState(false);
  useEffect(() => { save("agent.big", big); }, [big]);
  // Saved conversations (owner, 2026-12-11: "choose from previous conversations, like Claude"). Synced per account
  // (doc key agent.convos); the one that was open comes back when the panel opens. Pending messages are never saved.
  const [convos, setConvos] = useState(() => loadConvos());
  const [cur, setCur] = useState(() => load("agent.cur", null));
  const [showList, setShowList] = useState(false);
  const curConvo = convos.find((c) => c.id === cur) || null;
  const [hist, setHistRaw] = useState(() => curConvo?.hist || []);
  const setHist = (fn) => setHistRaw((h) => (typeof fn === "function" ? fn(h) : fn));
  useEffect(() => {
    const settled = hist.filter((m) => !m.pending);
    if (!settled.length) return;
    const id = cur || `c${Date.now().toString(36)}`;
    if (id !== cur) setCur(id);
    setConvos((list) => {
      const title = (settled[0].q || "Conversation").slice(0, 60);
      const one = { id, title, at: settled.at(-1).at || new Date().toISOString(), hist: settled.slice(-40) };
      const next = [one, ...list.filter((c) => c.id !== id)].slice(0, 60);
      try { save("agent.convos", next); } catch { /* storage full */ }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hist]);
  useEffect(() => { save("agent.cur", cur); }, [cur]);
  const newChat = () => { setCur(null); setHistRaw([]); setShowList(false); };
  const openConvo = (c) => { setCur(c.id); setHistRaw(c.hist || []); setShowList(false); };
  const deleteConvo = (id) => { const next = convos.filter((c) => c.id !== id); setConvos(next); save("agent.convos", next); if (id === cur) newChat(); };
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef(null);
  // voice (owner, 2026-12-06): speak the question, hear the answer, or both in a row ("conversation")
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [micErr, setMicErr] = useState(null);
  const [speakOn, setSpeakOn] = useState(() => load("agent.speak", false) === true);
  const [talk, setTalk] = useState(() => load("agent.talk", false) === true);
  const [vlang, setVlang] = useState(() => load("agent.voiceLang", "en-IN"));
  // the strict helper: answers only from what XRayDar holds, with no web search and no other project (tracker 20.2-01)
  const [ansLang, setAnsLang] = useState(() => load("agent.ansLang", ""));
  useEffect(() => { save("agent.ansLang", ansLang); }, [ansLang]);
  const [onlyData, setOnlyData] = useState(() => load("agent.onlyData", false) === true);
  useEffect(() => { save("agent.onlyData", onlyData); }, [onlyData]);
  const [voice, setVoice] = useState(() => load("agent.voice", ""));
  useEffect(() => { save("agent.voice", voice); }, [voice]);
  const voiceRef = useRef({});
  const listenerRef = useRef(null);
  const [usage, setUsage] = useState(null), settled = hist.filter((m) => !m.pending).length;
  useEffect(() => { if (open && acct.me) api("GET", "/api/agent/usage").then(setUsage).catch(() => {}); }, [open, acct.me, settled]);
  useEffect(() => { save("agent.speak", speakOn); save("agent.talk", talk); save("agent.voiceLang", vlang); }, [speakOn, talk, vlang]);
  const textOf = (m) => m.text || (m.blocks || []).map((b) => b.text || (b.items || []).join(". ") || "").filter(Boolean).join(". ");
  const stopVoice = () => { listenerRef.current?.stop(); listenerRef.current = null; setListening(false); stopSpeaking(); setSpeaking(false); };
  const startListening = () => {
    if (!sttSupported()) { setMicErr("Speaking to the agent needs Chrome, Edge or Safari."); return; }
    stopSpeaking(); setSpeaking(false); setMicErr(null); setListening(true);
    listenerRef.current = listen({
      lang: voiceRef.current.vlang,
      onInterim: (t) => setQ(t),
      onFinal: (t) => { setQ(""); askRef.current?.(t); },
      onEnd: () => { setListening(false); listenerRef.current = null; },
      onError: (code) => setMicErr(code === "not-allowed" || code === "service-not-allowed" ? "The microphone is blocked. Click the lock / camera icon in the address bar and allow the microphone, then try again."
        : code === "no-speech" ? "I did not hear anything. Press 🎙 and speak." : code === "audio-capture" ? "No microphone found." : code === "network" ? "Speech recognition needs an internet connection." : `Voice input stopped (${code}).`),
    });
  };
  const sayAnswer = (m, { thenListen } = {}) => {
    const t = textOf(m);
    if (!t || !ttsSupported()) { if (thenListen) startListening(); return; }
    setSpeaking(true);
    speak(t, { lang: voiceRef.current.vlang, voice: parseVoice(voiceRef.current.voice), fetchAudio: fetchCloudAudio, onError: (m) => setMicErr(`Cloud voice unavailable (${m}); using the browser's voice.`), onEnd: () => { setSpeaking(false); if (thenListen && voiceRef.current.talk && voiceRef.current.open) startListening(); } });
  };
  const afterAnswer = (entry) => {
    const v = voiceRef.current;
    if (v.speakOn || v.talk) sayAnswer(entry, { thenListen: v.talk });
  };
  const askRef = useRef(null);
  // Per person (Shankar Sir, 2026-11-24): the agent works only for accounts an admin switched it on for, and reads
  // only the sources chosen for them. With the server on, every question goes to it; the server decides.
  const access = acct.me?.agentAccess;
  const allowed = !acct.serverOn || !!(access?.enabled && access.sources?.length);
  const viaAgent = acct.serverOn && !!acct.me && allowed;

  const ask = async (text, ctx = null, fresh = false) => {
    if (!text.trim() || busy || !allowed) return;
    setBusy(true); setQ("");
    const entry = { q: text, at: new Date().toISOString(), ctx: ctx?.symbol || (ctx?.news ? ctx.news.channel : null) || null };
    // the question shows at once, with a "working on it" line, so nobody thinks the panel swallowed it
    const pendingId = `${Date.now()}-${Math.random()}`;
    entry.id = pendingId;
    setHist((h) => [...(fresh ? [] : h).slice(-40), { ...entry, pending: true }]);
    try {
      const local = ctx?.news ? null : await chartAction(text, ctx || pageContext, d).catch((e) => [{ kind: "text", text: `Could not do that: ${e.message}` }]);
      // screens ("US stocks with market cap above $10B and technical score above 60") and "explain <ticker>" are
      // answered exactly from the stored data, here, instead of being paraphrased by the chat agent
      // Without the GQ agent, screens and "explain <ticker>" are answered from the stored data here. With the
      // agent connected, every question goes to it: it reads the same calculations through the app's server
      // (the xraydar tool) and understands the whole sentence, which the keyword parser cannot.
      const agentOn = viaAgent;
      const cmd = local || agentOn ? null : parseCommand(text, { securities: d.secs, countries: d.countries });
      const exact = cmd && ((cmd.intent === "screen" && cmd.conditions.length) || (cmd.intent === "explain" && cmd.securityId));
      if (local) { entry.blocks = local; entry.source = "built-in"; }
      else if (exact || !viaAgent) {
        const r = await answer(text, d);
        entry.blocks = r.blocks; entry.source = "built-in";
      } else if (viaAgent) {
        const history = (fresh ? [] : hist).filter((h) => !h.pending).slice(-5).flatMap((h) => [{ role: "user", content: h.q }, { role: "assistant", content: h.text || (h.blocks || []).map((b) => b.text || (b.items || []).join("; ")).join("\n") }]);
        const r = await api("POST", "/api/agent/chat", { message: text, history, context: ctx || pageContext, onlyData, lang: ansLang });
        entry.source = r.source; entry.notice = r.notice;
        if (r.answer) entry.text = r.answer; else entry.blocks = r.blocks;
        // "open RELIANCE RSCMMA weekly": when the answer carries exactly one chart of this app, open it in place
        const follow = r.answer ? linkToFollow(text, r.answer, window.location.origin) : null;
        // a chart request is never answered by moving to the Stocks page (item 20): only a link to another chart view is followed
        if (follow && !/^stock\//.test(follow)) { window.location.hash = `#/${follow}`; entry.notice = "Opened on screen."; }
      }
    } catch (e) { entry.blocks = [{ kind: "text", text: `Could not answer: ${e.message}` }]; }
    setHist((h) => h.map((m) => (m.id === pendingId ? entry : m)));
    setBusy(false);
    afterAnswer(entry);
  };
  useEffect(() => { voiceRef.current = { speakOn, talk, vlang, open, voice }; askRef.current = (t) => ask(t); });
  useEffect(() => { if (!open) stopVoice(); }, [open]);
  useEffect(() => () => stopVoice(), []);

  useEffect(() => {
    const h = (e) => { const fresh = false; setOpen(true); if (e.detail?.question) ask(e.detail.question, e.detail.context || null, fresh); };
    window.addEventListener("gqta-agent", h);
    return () => window.removeEventListener("gqta-agent", h);
  });
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [hist, open, busy]);
  useEffect(() => { document.body.classList.toggle("agent-open", open); if (open && !busy) { const l = loadConvos(); setConvos(l); const c = l.find((x) => x.id === load("agent.cur", null)); if (c) setHistRaw(c.hist || []); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null; // opened from the top-bar and left-menu "GQ Agent" buttons (the edge tab was too easy to miss)
  return (
    <aside className={`agent-panel card ${big ? "big" : ""} ${mini ? "mini" : ""}`}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <b><Ic n="spark" /> GQ Agent</b>
        <div className="row">
          <span className="small muted" title={viaAgent ? `Your agent may use: ${(access?.sources || []).join(", ")}` : "Built-in assistant: stored calculations only"}>{!allowed ? "not enabled" : viaAgent ? "connected" : "stored data only"}</span>
          <button className="btn sm ghost" onClick={() => setShowList((v) => !v)} title="Previous conversations"><Ic n="list" /> Chats</button>
          <button className="btn sm ghost" onClick={newChat} title="New conversation">＋ New</button>
          <button className="btn sm ghost" onClick={() => { setMini((m) => !m); }} title={mini ? "Restore" : "Minimise"}>{mini ? "▢" : "–"}</button>
          <button className="btn sm ghost" onClick={() => { setBig((b) => !b); setMini(false); }} title={big ? "Normal size" : "Full size"}>{big ? "❐" : "⤢"}</button>
          <button className="btn sm ghost" onClick={() => setOpen(false)}>✕</button>
        </div>
      </div>
      {showList && (
        <div className="agent-convos">
          <div className="row" style={{ justifyContent: "space-between" }}><b className="small">Previous conversations</b><button className="btn sm primary" onClick={newChat}>＋ New chat</button></div>
          {!convos.length && <div className="small muted">No saved conversations yet.</div>}
          {convos.map((c) => (
            <div key={c.id} className={`agent-convo ${c.id === cur ? "on" : ""}`}>
              <button className="agent-convo-t" onClick={() => openConvo(c)} title={c.title}>{c.title}<span className="small muted"> · {String(c.at || "").slice(0, 10)} · {c.hist?.length || 0} msg</span></button>
              <button className="btn sm ghost" title="Delete this conversation" onClick={() => deleteConvo(c.id)}>✕</button>
            </div>))}
        </div>)}
      <div className="agent-log">
        {hist.length === 0 && (
          <div className="small muted stack" style={{ gap: 4 }}>
            <div>Ask in plain English. It explains what the data shows and never says buy, sell or hold.</div>
            {allowed && AGENT_PROMPTS.map(([g, list]) => <div key={g}><b>{g}</b><div className="row wrap" style={{ gap: 6, marginTop: 4 }}>{list.map((t) => <button key={t} className="btn sm" style={{ textAlign: "left", whiteSpace: "normal" }} onClick={() => (t.endsWith("…") ? setQ(t.slice(0, -1)) : ask(t))}>{t}</button>)}</div></div>)}
          </div>
        )}
        {hist.map((m, i) => (
          <div key={i} className="stack" style={{ gap: 4 }}>
            <div className="msg user">{m.q}{m.ctx ? <span className="small muted"> · {m.ctx}</span> : null}</div>
            {m.pending ? <Working since={m.at} agent={viaAgent} /> : <div className="msg bot">{m.notice && <div className="small muted">{m.notice}</div>}{m.text && m.source !== "built-in" && <div className="small muted">Written by AI. Check the figures before relying on them.</div>}{m.text ? <Rich text={m.text} /> : <Blocks blocks={m.blocks || []} />}{ttsSupported() && <button className="btn sm ghost agent-listen" title="Read this answer aloud" onClick={() => sayAnswer(m)}><Ic n="sound" /> Listen</button>}{m.text && m.source !== "built-in" && <AiReport where="GQ Agent" answer={m.text} />}</div>}
          </div>
        ))}
        <div ref={endRef} />
      </div>
      {acct.serverOn && !acct.me ? <div className="note">Checking your access…</div> : !allowed ? (
        <div className="note">The GQ Agent is not switched on for your account yet. An XRayDar admin can enable it and choose what it may read for you.</div>
      ) : <div className="stack" style={{ gap: 6 }}>
        <div className="row wrap small agent-voice" style={{ gap: 10 }}>
          {viaAgent && <select value={ansLang} onChange={(e) => setAnsLang(e.target.value)} aria-label="Language of the answers" title="The language the answers are written in" style={{ fontSize: 12, padding: "1px 4px" }}>{[["", "Answer in English"], ["hi", "हिन्दी"], ["hinglish", "Hinglish"], ["bn", "বাংলা"], ["ta", "தமிழ்"], ["te", "తెలుగు"], ["mr", "मराठी"], ["gu", "ગુજરાતી"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
          {usage?.limit && <span className="muted" title="Questions you can ask the GQ Agent each day; starts again at midnight India time">{usage.used} of {usage.limit} today</span>}
          {viaAgent && <label className="row" style={{ gap: 4 }} title="Answers come only from the data inside XRayDar: no web search and no other project"><input type="checkbox" checked={onlyData} onChange={(e) => setOnlyData(e.target.checked)} /> Only XRayDar data</label>}
          {ttsSupported() && <label className="row" style={{ gap: 4 }} title="Read every answer aloud"><input type="checkbox" checked={speakOn || talk} disabled={talk} onChange={(e) => setSpeakOn(e.target.checked)} /><Ic n="sound" /> Speak answers</label>}
          {sttSupported() && ttsSupported() && <label className="row" style={{ gap: 4 }} title="Hands-free: after each spoken answer the microphone opens again for your next question"><input type="checkbox" checked={talk} onChange={(e) => { setTalk(e.target.checked); if (e.target.checked) { setSpeakOn(true); if (!busy && !listening) startListening(); } else stopVoice(); }} />🗣 Conversation</label>}
          {sttSupported() && <select value={vlang} onChange={(e) => setVlang(e.target.value)} title="The language you speak in (for the microphone)" style={{ fontSize: 12, padding: "1px 4px" }}>{VOICE_LANGS.map(([v, l]) => <option key={v} value={v}>I speak {l}</option>)}</select>}
          {ttsSupported() && <VoicePicker value={voice} onChange={setVoice} lang={vlang} />}
          {(speaking || listening) && <button className="btn sm" onClick={stopVoice} title="Stop listening / speaking">■ Stop</button>}
        </div>
        {micErr && <div className="small warn">{micErr}</div>}
        <div className="row">
          {sttSupported() && <button className={`btn ${listening ? "primary pulse" : ""}`} onClick={() => (listening ? stopVoice() : startListening())} disabled={busy} title={listening ? "Listening… click to stop" : "Speak your question"} aria-label="Speak your question">{listening ? "● " : "🎙"}</button>}
          <input autoFocus style={{ flex: 1 }} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ask(q)} disabled={busy} placeholder={busy ? "Working on your question…" : listening ? "Listening… speak now" : "Ask, or press 🎙 and speak…"} />
          <button className="btn primary" onClick={() => ask(q)} disabled={busy}>{busy ? "…" : "Ask"}</button>
        </div>
      </div>}
    </aside>
  );
}

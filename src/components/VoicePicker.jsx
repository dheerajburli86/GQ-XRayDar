// Choose the voice that reads the GQ Agent's answers: cloud voices (Azure neural, many English accents, male and
// female; when the TA server has a key) and every voice this browser offers, grouped by accent, with a ▶ sample.
import { useEffect, useMemo, useState } from "react";
import { browserVoices, onVoices, speak, stopSpeaking } from "../lib/voice.js";
import { CLOUD_VOICES } from "../../engine/ttsVoices.js";
import { api, authHeaders, SERVER_ON, SERVER_URL } from "../lib/server.js";

export const parseVoice = (v) => { const m = /^(cloud|browser):(.+)$/.exec(v || ""); return m ? { kind: m[1], id: m[2] } : null; };

export async function fetchCloudAudio(text, id) {
  const r = await fetch(`${SERVER_URL}/api/tts`, { method: "POST", headers: { "content-type": "application/json", ...(await authHeaders()) }, body: JSON.stringify({ text, voice: id }) });
  if (!r.ok) { let m = `HTTP ${r.status}`; try { m = (await r.json()).error || m; } catch { /* audio */ } throw new Error(m); }
  return URL.createObjectURL(await r.blob());
}

let cloudStatus = null;
const SAMPLE = "Hello, I will read the answers for you. The Nifty closed at 25,698.9, up 1.1% today, and Reliance has a market cap of ₹18,60,588 crore.";

export function VoicePicker({ value, onChange, lang }) {
  const [list, setList] = useState(() => browserVoices());
  const [cloud, setCloud] = useState(cloudStatus);
  useEffect(() => onVoices(() => setList(browserVoices())), []);
  useEffect(() => { const t = setTimeout(() => setList(browserVoices()), 600); return () => clearTimeout(t); }, []);
  useEffect(() => { if (cloudStatus || !SERVER_ON) return; api("GET", "/api/tts/status").then((s) => { cloudStatus = s; setCloud(s); }).catch(() => {}); }, []);
  const groups = useMemo(() => {
    const g = new Map();
    const add = (accent, item) => { if (!g.has(accent)) g.set(accent, []); g.get(accent).push(item); };
    if (cloud?.cloud) for (const v of CLOUD_VOICES) add(v.accent, { value: `cloud:${v.id}`, label: `${v.name} · ${v.gender} · natural (cloud)` });
    for (const v of list) add(v.accent, { value: `browser:${v.id}`, label: `${v.name}${v.gender ? ` · ${v.gender}` : ""}${v.online ? " · online" : ""}` });
    const order = ["Indian English", "British English", "American English", "Australian English", "Irish English", "South African English", "Canadian English", "New Zealand English", "Singapore English"];
    return [...g.entries()].sort((a, b) => (order.indexOf(a[0]) + 1 || 99) - (order.indexOf(b[0]) + 1 || 99) || a[0].localeCompare(b[0]));
  }, [list, cloud]);
  const sample = () => speak(SAMPLE, { lang, voice: parseVoice(value), fetchAudio: fetchCloudAudio });
  const nAccents = groups.filter(([a]) => a !== "Hindi").length;
  return (
    <span className="row" style={{ gap: 4 }}>
      <select value={value} onChange={(e) => onChange(e.target.value)} title="The voice that reads the answers" style={{ fontSize: 12, padding: "1px 4px", maxWidth: 230 }}>
        <option value="">Voice: automatic</option>
        {groups.map(([accent, items]) => <optgroup key={accent} label={accent}>{items.map((i) => <option key={i.value} value={i.value}>{i.label}</option>)}</optgroup>)}
      </select>
      <button className="btn sm ghost" onClick={sample} title="Hear a sample">▶</button>
      <button className="btn sm ghost" onClick={stopSpeaking} title="Stop">■</button>
      {!cloud?.cloud && nAccents < 4 && <span className="small muted" title="Microsoft Edge offers Indian, Australian, Irish, South African and many more English voices for free; an admin can also switch on the natural cloud voices on the server.">more accents: open in Edge</span>}
    </span>
  );
}

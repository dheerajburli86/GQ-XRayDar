// Talk to the GQ Agent: speech to text (the browser's SpeechRecognition: Chrome, Edge, Safari) and text to speech
// (speechSynthesis: every modern browser). Nothing is recorded or sent anywhere by this file; the browser does the
// recognition (Chrome sends the audio to its own speech service, as for any website's mic button).

const W = typeof window !== "undefined" ? window : {};
export const sttSupported = () => !!(W.SpeechRecognition || W.webkitSpeechRecognition);
export const ttsSupported = () => !!(W.speechSynthesis && W.SpeechSynthesisUtterance);
export const VOICE_LANGS = [["en-IN", "English (India)"], ["en-US", "English (US)"], ["en-GB", "English (UK)"], ["hi-IN", "हिन्दी (Hindi)"]];

/** One listening turn. Returns {stop}. onInterim(text) while speaking, onFinal(text) once, onEnd() always, onError(code). */
export function listen({ lang = "en-IN", onInterim, onFinal, onEnd, onError } = {}) {
  const SR = W.SpeechRecognition || W.webkitSpeechRecognition;
  if (!SR) { onError?.("not-supported"); onEnd?.(); return { stop() {} }; }
  const r = new SR();
  r.lang = lang; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
  let final = "", done = false;
  r.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) final += t; else interim += t; }
    onInterim?.((final + interim).trim());
  };
  r.onerror = (e) => onError?.(e.error || "error");
  r.onend = () => { if (done) return; done = true; if (final.trim()) onFinal?.(final.trim()); onEnd?.(); };
  try { r.start(); } catch (e) { onError?.(e.message); onEnd?.(); }
  return { stop() { try { r.stop(); } catch { /* already stopped */ } } };
}

/** What an answer sounds like read aloud: no markdown, no links' addresses, no table grid. */
export function speakable(md) {
  let s = String(md || "");
  s = s.replace(/```[\s\S]*?```/g, " (code shown on screen) ");
  // tables: say that one is on screen instead of reading every cell
  s = s.replace(/(^\|.*\|\s*$\n?)+/gm, " A table is shown on screen. ");
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, "");
  s = s.replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, "$1");
  s = s.replace(/https?:\/\/\S+/g, "");
  s = s.replace(/^#{1,6}\s*/gm, "").replace(/^\s*[-*•]\s+/gm, "").replace(/^\s*\d+\.\s+/gm, "");
  s = s.replace(/[*_`~]+/g, "").replace(/\s*\|\s*/g, ", ");
  s = s.replace(/₹/g, " rupees ").replace(/(\d)%/g, "$1 percent").replace(/\s&\s/g, " and ");
  s = s.replace(/[ \t]+/g, " ").replace(/\n{2,}/g, ". ").replace(/\n/g, " ").replace(/\s+([.,])/g, "$1").replace(/\.{2,}/g, ".").trim();
  return s;
}

/** Split into pieces the browser can say without cutting off (Chrome stops long single utterances). */
export function chunks(text, max = 220) {
  const out = [];
  for (const sentence of String(text).match(/[^.!?]+[.!?]*\s*/g) || []) {
    let t = sentence.trim();
    while (t.length > max) { const cut = t.lastIndexOf(" ", max) > 40 ? t.lastIndexOf(" ", max) : max; out.push(t.slice(0, cut)); t = t.slice(cut).trim(); }
    if (!t) continue;
    if (out.length && (out[out.length - 1] + " " + t).length <= max) out[out.length - 1] += " " + t; else out.push(t);
  }
  return out;
}

function pickVoice(lang) {
  const vs = W.speechSynthesis?.getVoices?.() || [];
  const base = lang.split("-")[0];
  return vs.find((v) => v.lang === lang && /google|natural|neural/i.test(v.name)) || vs.find((v) => v.lang === lang)
    || vs.find((v) => v.lang?.startsWith(base) && /google|natural|neural/i.test(v.name)) || vs.find((v) => v.lang?.startsWith(base)) || null;
}

let speakingId = 0;
/** Read text aloud; a new call stops the previous one. onEnd fires once when all of it was said (or it was stopped). */
export function speak(text, { lang = "en-IN", rate = 1, onEnd } = {}) {
  if (!ttsSupported()) { onEnd?.(); return; }
  const id = ++speakingId;
  W.speechSynthesis.cancel();
  const parts = chunks(speakable(text));
  if (!parts.length) { onEnd?.(); return; }
  const voice = pickVoice(lang);
  let i = 0;
  const next = () => {
    if (id !== speakingId) return;
    if (i >= parts.length) { onEnd?.(); return; }
    const u = new W.SpeechSynthesisUtterance(parts[i++]);
    u.lang = voice?.lang || lang; if (voice) u.voice = voice; u.rate = rate;
    u.onend = next; u.onerror = () => { if (id === speakingId) onEnd?.(); };
    W.speechSynthesis.speak(u);
  };
  next();
}
export function stopSpeaking() { speakingId++; try { W.speechSynthesis?.cancel(); } catch { /* none */ } }
export const isSpeaking = () => !!W.speechSynthesis?.speaking;

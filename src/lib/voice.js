// Talk to the GQ Agent: speech to text (the browser's SpeechRecognition: Chrome, Edge, Safari) and text to speech
// (speechSynthesis: every modern browser). Nothing is recorded or sent anywhere by this file; the browser does the
// recognition (Chrome sends the audio to its own speech service, as for any website's mic button).

import { speakNumbers, cloudVoice, accentOf, genderOf, CLOUD_VOICES } from "../../engine/ttsVoices.js";
export { CLOUD_VOICES };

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
export function speakable(md, { lang = "en-IN" } = {}) {
  let s = String(md || "");
  s = s.replace(/```[\s\S]*?```/g, " (code shown on screen) ");
  // tables: say that one is on screen instead of reading every cell
  s = s.replace(/(^\|.*\|\s*$\n?)+/gm, " A table is shown on screen. ");
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, "");
  s = s.replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, "$1");
  s = s.replace(/https?:\/\/\S+/g, "");
  s = s.replace(/^#{1,6}\s*/gm, "").replace(/^\s*[-*•]\s+/gm, "").replace(/^\s*\d+\.\s+/gm, "");
  s = s.replace(/[*_`~]+/g, "").replace(/\s*\|\s*/g, ", ");
  s = s.replace(/\s&\s/g, " and ");
  s = speakNumbers(s, { indian: /-IN$/.test(lang) });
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

/** Every voice this browser offers, labelled by accent and (when the name gives it away) gender. */
export function browserVoices() {
  return (W.speechSynthesis?.getVoices?.() || []).filter((v) => /^(en|hi)[-_]/i.test(v.lang))
    .map((v) => ({ kind: "browser", id: v.name, name: v.name.replace(/^(Microsoft|Google)\s+/, "").replace(/\s+-\s+.*$/, "").replace(/\s*\(Natural\)/, " (natural)"), lang: v.lang.replace("_", "-"), accent: accentOf(v.lang.replace("_", "-")), gender: genderOf(v.name), online: !v.localService }));
}
/** Call back when the browser has (re)loaded its voice list (Chrome fills it a moment after load). */
export function onVoices(fn) { if (!W.speechSynthesis) return () => {}; W.speechSynthesis.addEventListener?.("voiceschanged", fn); return () => W.speechSynthesis.removeEventListener?.("voiceschanged", fn); }

function pickVoice(lang, name) {
  const vs = W.speechSynthesis?.getVoices?.() || [];
  if (name) { const v = vs.find((x) => x.name === name); if (v) return v; }
  const base = lang.split("-")[0];
  return vs.find((v) => v.lang === lang && /google|natural|neural/i.test(v.name)) || vs.find((v) => v.lang === lang)
    || vs.find((v) => v.lang?.startsWith(base) && /google|natural|neural/i.test(v.name)) || vs.find((v) => v.lang?.startsWith(base)) || null;
}

let speakingId = 0, audio = null;
/** Read text aloud with the chosen voice: {kind:"browser", id:name} or {kind:"cloud", id:azure name} (needs fetchAudio).
 *  A new call stops the previous one. onEnd fires once when all of it was said (not when stopped). */
export function speak(text, { lang = "en-IN", rate = 1, voice = null, fetchAudio = null, onEnd, onError } = {}) {
  const id = ++speakingId;
  try { W.speechSynthesis?.cancel(); } catch { /* none */ }
  if (audio) { audio.pause(); audio = null; }
  const cv = voice?.kind === "cloud" ? cloudVoice(voice.id) : null;
  const vLang = cv?.lang || lang;
  const parts = chunks(speakable(text, { lang: vLang }), cv ? 1800 : 220);
  if (!parts.length) { onEnd?.(); return; }
  if (cv && fetchAudio) {
    let i = 0;
    const next = async () => {
      if (id !== speakingId) return;
      if (i >= parts.length) { onEnd?.(); return; }
      try {
        const url = await fetchAudio(parts[i++], cv.id);
        if (id !== speakingId) return;
        audio = new Audio(url); audio.playbackRate = rate;
        audio.onended = () => { URL.revokeObjectURL(url); next(); };
        audio.onerror = () => { onError?.("The voice could not play."); };
        await audio.play();
      } catch (e) { onError?.(e.message); if (id === speakingId) speak(text, { lang, rate, onEnd }); } // fall back to the browser's own voice
    };
    next();
    return;
  }
  if (!ttsSupported()) { onEnd?.(); return; }
  const bv = pickVoice(vLang, voice?.kind === "browser" ? voice.id : null);
  let i = 0;
  const next = () => {
    if (id !== speakingId) return;
    if (i >= parts.length) { onEnd?.(); return; }
    const u = new W.SpeechSynthesisUtterance(parts[i++]);
    u.lang = bv?.lang || vLang; if (bv) u.voice = bv; u.rate = rate;
    u.onend = next; u.onerror = () => { if (id === speakingId) onEnd?.(); };
    W.speechSynthesis.speak(u);
  };
  next();
}
export function stopSpeaking() { speakingId++; try { W.speechSynthesis?.cancel(); } catch { /* none */ } if (audio) { audio.pause(); audio = null; } }
export const isSpeaking = () => !!W.speechSynthesis?.speaking || !!(audio && !audio.paused);

// Cloud voices for the GQ Agent's read-aloud: Microsoft Azure Speech neural voices (many English accents, male and
// female). Turned on by AZURE_SPEECH_KEY + AZURE_SPEECH_REGION on the TA server; without them the app uses the
// browser's own voices. The key never leaves the server. Only voices in engine/ttsVoices.js are accepted.
import crypto from "node:crypto";
import { cloudVoice, CLOUD_VOICES } from "../../engine/ttsVoices.js";
import { HttpError } from "./http.mjs";

const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
export const ssml = (text, v) => `<speak version='1.0' xml:lang='${v.lang}'><voice name='${v.id}'>${esc(text)}</voice></speak>`;

export function createTts({ key = process.env.AZURE_SPEECH_KEY, region = process.env.AZURE_SPEECH_REGION, fetchFn = fetch } = {}) {
  const on = !!(key && region);
  const cache = new Map(); // last answers read aloud, so "Listen" again costs nothing
  return {
    status: () => ({ cloud: on, provider: on ? "Microsoft Azure Speech" : null, voices: on ? CLOUD_VOICES : [] }),
    async speak(text, voiceId) {
      if (!on) throw new HttpError(503, "Cloud voices are not switched on (AZURE_SPEECH_KEY / AZURE_SPEECH_REGION on the TA server).");
      const v = cloudVoice(voiceId);
      if (!v) throw new HttpError(400, "unknown voice");
      const t = String(text || "").trim().slice(0, 2500);
      if (!t) throw new HttpError(400, "nothing to say");
      const k = crypto.createHash("sha1").update(`${v.id}|${t}`).digest("hex");
      if (cache.has(k)) return cache.get(k);
      const r = await fetchFn(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
        method: "POST", signal: AbortSignal.timeout(20_000),
        headers: { "Ocp-Apim-Subscription-Key": key, "Content-Type": "application/ssml+xml", "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3", "User-Agent": "gq-xraydar" },
        body: ssml(t, v),
      });
      if (!r.ok) throw new HttpError(502, `the voice service answered HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      cache.set(k, buf); if (cache.size > 60) cache.delete(cache.keys().next().value);
      return buf;
    },
  };
}

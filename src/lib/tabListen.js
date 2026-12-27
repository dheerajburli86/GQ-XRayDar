// "Listen to it": turns the speech of a video playing in this browser tab into text, on the person's own press and only while they keep it on. The browser
// asks them to share the tab's sound; the words stay in memory on this page and go to the GQ Agent only with a question they send. Nothing is recorded.
const W = typeof window !== "undefined" ? window : {};
export const canListenTab = () => !!(W.navigator?.mediaDevices?.getDisplayMedia && (W.SpeechRecognition || W.webkitSpeechRecognition) && /Chrome\/(\d+)/.test(W.navigator.userAgent) && +RegExp.$1 >= 135 && !/Mobile|Android/i.test(W.navigator.userAgent));
/** onText(all words so far, the piece being heard now); onEnd(reason). Returns {stop}. */
export async function listenTab({ lang = "en-IN", onText, onEnd }) {
  const media = await W.navigator.mediaDevices.getDisplayMedia({ video: true, audio: { suppressLocalAudioPlayback: false }, preferCurrentTab: true, selfBrowserSurface: "include", systemAudio: "exclude" });
  const track = media.getAudioTracks()[0]; if (!track) { media.getTracks().forEach((t) => t.stop()); throw new Error("No sound was shared. Press again and tick “Also share tab audio”."); }
  media.getVideoTracks().forEach((t) => { t.enabled = false; }); // the picture is not needed; the browser only shares sound together with it
  const SR = W.SpeechRecognition || W.webkitSpeechRecognition, lines = []; let on = true, rec = null, fails = 0;
  const all = () => lines.map((l) => l.t).join(" "), stop = (why = "stopped") => { if (!on) return; on = false; try { rec?.stop(); } catch { /* already off */ } media.getTracks().forEach((t) => t.stop()); onEnd?.(why); };
  const begin = () => {
    if (!on) return; rec = new SR(); rec.lang = lang; rec.continuous = true; rec.interimResults = true;
    rec.onresult = (e) => { fails = 0; let now = ""; for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript.trim(); if (e.results[i].isFinal) lines.push({ at: Date.now(), t }); else now += ` ${t}`; } const old = Date.now() - 20 * 60e3; while (lines.length && lines[0].at < old) lines.shift(); onText?.(all(), now.trim()); };
    rec.onerror = (e) => { if (["not-allowed", "service-not-allowed", "language-not-supported"].includes(e.error)) stop(e.error === "language-not-supported" ? "This language cannot be heard by the browser." : "The browser did not allow it."); };
    rec.onend = () => { if (on) { if (++fails > 20) stop("Nothing was heard for a while."); else setTimeout(begin, 300); } }; // the browser stops by itself every minute or so
    try { rec.start(track); } catch { stop("This browser cannot listen to a tab yet. Chrome 135 or newer can."); }
  };
  track.onended = () => stop("Sharing was switched off."); begin(); return { stop };
}

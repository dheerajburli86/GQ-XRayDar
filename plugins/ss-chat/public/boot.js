// Runs before the app: which app this is, and the browser's install offer, which can come before the page is ready.
window.__GQ_CHAT_ONLY = true; window.__SS_CHAT = true; // GQ Chat, the separate app; inside the code it keeps its first name, SS
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); window.__installAsk = e; window.dispatchEvent(new Event("ss-install")); });
// A page left open takes a new version by itself: asked for when the app comes to the front, loaded once nothing is being typed.
if ("serviceWorker" in navigator) {
  const had = !!navigator.serviceWorker.controller; let fresh = false, asked = Date.now();
  const typing = () => [...document.querySelectorAll("textarea, input:not([type=checkbox])")].some((x) => x.value), take = () => { if (fresh && !typing()) window.location.reload(); };
  navigator.serviceWorker.register("/sw.js").then((r) => {
    const ask = () => { if (document.visibilityState === "visible" && Date.now() - asked > 60000) { asked = Date.now(); r.update().catch(() => {}); } };
    document.addEventListener("visibilitychange", ask); setInterval(ask, 600000);
  }).catch(() => {});
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!had) return; fresh = true; take(); setInterval(take, 5000); });
}

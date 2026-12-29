// Runs before the app: which app this is, and the browser's install offer, which can come before the page is ready.
window.__GQ_CHAT_ONLY = true; window.__SS_CHAT = true;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); window.__installAsk = e; window.dispatchEvent(new Event("ss-install")); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

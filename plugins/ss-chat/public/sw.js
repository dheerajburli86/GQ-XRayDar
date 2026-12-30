// GQ Chat: installable, opens without a network, and shows notifications. Messages are never stored here. VERSION is written by the build (vite.config.js).
const VERSION = "ss-dev";
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open(VERSION).then((c) => c.addAll(["/", "/boot.js", "/manifest.webmanifest", "/icons/icon-192.png"]))); });
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url); if (e.request.method !== "GET" || u.origin !== self.location.origin || /^\/(api|auth|mcp)(\/|$)/.test(u.pathname)) return;
  if (u.pathname.startsWith("/assets/")) { e.respondWith(caches.open(VERSION).then(async (c) => (await c.match(e.request)) || fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; }))); return; }
  if (e.request.mode === "navigate") e.respondWith(fetch(e.request).then((r) => { if (r.ok && u.pathname === "/" && !u.search) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put("/", copy)); } return r; }).catch(() => caches.match("/")));
});
self.addEventListener("push", (e) => {
  let p = {}; try { p = e.data.json(); } catch { /* empty */ }
  if (Number.isFinite(p.unread)) try { (p.unread ? self.navigator.setAppBadge?.(p.unread) : self.navigator.clearAppBadge?.())?.catch(() => {}); } catch { /* no badge on this system */ }
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    if (cs.some((c) => c.focused && c.visibilityState === "visible" && c.url.includes(p.tag || "-"))) return null; // that very chat is open in front of them
    return self.registration.showNotification(p.title || "GQ Chat", { body: p.body || "New message", icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", tag: p.tag, renotify: !!p.tag, data: { url: p.url || "/" } });
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close(); const url = e.notification.data?.url || "/";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (cs) => { for (const c of cs) if ("focus" in c) { await c.focus(); return c.navigate(url).catch(() => null); } return self.clients.openWindow(url); }));
});

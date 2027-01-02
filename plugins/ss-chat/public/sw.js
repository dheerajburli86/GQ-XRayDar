// GQ Chat: installable, opens without a network, and shows notifications. Messages are never stored here. VERSION is written by the build (vite.config.js).
const VERSION = "ss-dev";
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open(VERSION).then((c) => c.addAll(["/", "/boot.js", "/manifest.webmanifest", "/icons/icon-192.png"]))); });
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION && k !== "gq-answer").map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url); if (e.request.method !== "GET" || u.origin !== self.location.origin || /^\/(api|auth|mcp)(\/|$)/.test(u.pathname)) return;
  if (u.pathname.startsWith("/assets/")) { e.respondWith(caches.open(VERSION).then(async (c) => (await c.match(e.request)) || fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; }))); return; }
  if (e.request.mode === "navigate") e.respondWith(fetch(e.request).then((r) => { if (r.ok && u.pathname === "/" && !u.search) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put("/", copy)); } return r; }).catch(() => caches.match("/")));
});
self.addEventListener("push", (e) => {
  let p = {}; try { p = e.data.json(); } catch { /* empty */ }
  const badge = (n) => { if (Number.isFinite(n)) try { (n ? self.navigator.setAppBadge?.(n) : self.navigator.clearAppBadge?.())?.catch(() => {}); } catch { /* no badge on this system */ } };
  const late = !p.type && p.at && Date.now() - p.at > 8000; if (!late) badge(p.unread); // a phone that held the push back: its number may be old
  const got = p.id ? fetch("/api/push/got", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: p.id }) }).then((r) => r.json()).catch(() => ({})) : Promise.resolve({}); e.waitUntil(got); // how long the push took, for the server's log
  const ringing = `call:${p.room}`, icons = { icon: "/icons/icon-192.png", badge: "/icons/gq-badge-96.png" }, closeCall = async (t) => { for (const n of await self.registration.getNotifications({ tag: t })) n.close(); };
  if (p.type === "call") { // the phone rings: this comes every few seconds until somebody answers
    e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
      for (const c of cs) c.postMessage({ type: "call", call: p.call }); if (cs.some((c) => c.visibilityState === "visible")) return null; // the open app rings by itself
      return self.registration.showNotification(p.title, { body: p.body, ...icons, tag: ringing, renotify: true, requireInteraction: true, vibrate: [900, 400, 900, 400, 900], actions: [{ action: "answer", title: "Answer" }, { action: "decline", title: "Decline" }], data: { url: p.url, call: p.call, key: p.key } });
    })); return;
  }
  if (p.type === "call-end") {
    e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (cs) => { for (const c of cs) c.postMessage({ type: "call-end", call: p.call }); await closeCall(ringing);
      if (/iphone|ipad|ipod/i.test(self.navigator.userAgent) && !cs.some((c) => c.visibilityState === "visible")) await self.registration.showNotification(p.title, { body: p.body, ...icons, tag: ringing, silent: true, data: { url: p.url } }); })); return; // an iPhone wants something shown for every push
  }
  if (p.tag) e.waitUntil(closeCall(`call:${p.tag}`)); // a message of that chat, also "Missed voice call": the ringing is over
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (cs) => {
    for (const c of cs) c.postMessage({ type: "new", room: p.tag }); // the open app reads the message now, not at its next look
    if (cs.some((c) => c.focused && c.visibilityState === "visible" && c.url.includes(`/community/${p.tag}`))) return null; // that very chat is open in front of them
    const show = (silent, more = {}) => self.registration.showNotification(p.title || "GQ Chat", { body: p.body || "New message", icon: "/icons/icon-192.png", badge: "/icons/gq-badge-96.png", tag: p.tag, renotify: !!p.tag && !silent, silent, ...(silent ? {} : { vibrate: [250, 120, 250] }), data: { url: p.url || "/", at: p.at }, ...more });
    if (late) { // is it still news? One that was read makes no sound and goes away; of several that come together only the last one sounds; the open app shows it by itself
      const now = await Promise.race([got, new Promise((ok) => setTimeout(() => ok({}), 4000))]), open = cs.some((c) => c.visibilityState === "visible"); badge(now.unread);
      if (now.read || open) { await show(true); for (const n of await self.registration.getNotifications({ tag: p.tag })) n.close(); return null; } // shown and closed: the browser wants something for every push
      if (now.newer) return show(true);
    }
    // the open app plays the sound the person chose; when it cannot, the notification sounds by itself (the phone's own sound)
    // a phone app in the background is asleep: it is not asked, so the notification comes at once
    const phone = /android|iphone|ipad|ipod/i.test(self.navigator.userAgent), ask = cs.filter((c) => !phone || c.visibilityState === "visible");
    const played = (await Promise.all(ask.map((c) => new Promise((ok) => { const m = new MessageChannel(); m.port1.onmessage = (x) => ok(x.data); setTimeout(() => ok("no"), 700); c.postMessage({ type: "ring", at: Date.now() }, [m.port2]); })))).some((x) => x !== "no");
    return show(played);
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close(); const d = e.notification.data || {}, url = d.url || "/";
  if (d.call) {
    if (e.action === "decline") { e.waitUntil(fetch(`/api/calls/${d.call}/decline`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: d.key }) }).catch(() => {})); return; }
    e.waitUntil((async () => {
      const yes = e.action === "answer"; if (yes) await (await caches.open("gq-answer")).put("/answer", new Response(JSON.stringify({ id: d.call, at: Date.now() }))); // read by the app when it has opened (calls.jsx)
      for (const c of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) if ("focus" in c) { await c.focus(); if (yes) c.postMessage({ type: "answer", call: d.call }); return; }
      await self.clients.openWindow("/");
    })()); return;
  }
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (cs) => { for (const c of cs) if ("focus" in c) { await c.focus(); return c.navigate(url).catch(() => null); } return self.clients.openWindow(url); }));
});

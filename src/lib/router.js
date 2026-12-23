// Minimal hash router: #/page/arg1/arg2?key=value. No dependency, works on any
// static host (Vercel, Netlify, S3) without rewrite rules.
import { startTransition, useEffect, useState } from "react";

// Reopen where the person last worked: the last address is kept in this browser and restored when the app opens on
// the bare / home address. Home itself is never saved, so it can still be chosen on purpose.
const LAST = "gq.lastRoute";
if (typeof window !== "undefined") {
  try {
    const h = window.location.hash;
    // opened by a link to a page (not simply opened): the guide then greets with a small card, not the full screen
    window.__gqDeepLink = !!h && !/^#\/?(home)?$/.test(h);
    if ((!h || h === "#" || h === "#/" || h === "#/home") && !window.__GQ_CHAT_ONLY) {
      const last = window.localStorage.getItem(LAST);
      if (last && /^#\/[a-z]/i.test(last) && !/^#\/(home|signin|login)/i.test(last)) window.location.hash = last;
    }
    window.addEventListener("hashchange", () => {
      try {
        const n = window.location.hash;
        if (/^#\/[a-z]/i.test(n) && !/^#\/(home|signin|login|connect\?req=.*)(\/|\?|$)/i.test(n)) window.localStorage.setItem(LAST, n);
      } catch { /* storage blocked */ }
    });
  } catch { /* storage blocked */ }
}

/** A broken % code in a pasted link must not stop the app (the last address is reopened at every start). */
const dec = (x) => { try { return decodeURIComponent(x); } catch { return x; } };
export function parseHash(h = window.location.hash) {
  const s = h.replace(/^#\/?/, "");
  const [path, qs] = s.split("?");
  const parts = path.split("/").filter(Boolean).map(dec);
  const query = Object.fromEntries(new URLSearchParams(qs || ""));
  return { page: parts[0] || "home", args: parts.slice(1), query, path };
}
export function navigate(path, query) {
  const q = query ? `?${new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== "")).toString()}` : "";
  window.location.hash = `#/${path.replace(/^\//, "")}${q}`;
}
export function href(path, query) {
  const q = query ? `?${new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== "")).toString()}` : "";
  return `#/${path.replace(/^\//, "")}${q}`;
}
export function useRoute() {
  const [r, setR] = useState(() => parseHash());
  useEffect(() => {
    // a route change re-renders the whole page: as a transition the click that caused it (a toggle, a tab) paints at
    // once and a heavy page (thousands of heatmap tiles) follows when ready, instead of freezing the screen
    const h = () => startTransition(() => setR(parseHash()));
    window.addEventListener("hashchange", h);
    return () => window.removeEventListener("hashchange", h);
  }, []);
  return r;
}

// The heatmap dashboard, drawn as a page of XRayDar (owner, 24 Dec 2026: "literally open it there, as if it exists as a
// part of XRayDar"). It is the live dashboard itself in an embed mode (?embed=1: no second title bar, our colours and
// typeface), so whatever is changed there is here at once and there is no second copy to keep in step.
// Once opened it stays mounted while you visit other pages, so coming back is instant and keeps your place.
import { useEffect, useMemo, useRef, useState } from "react";
import { useData } from "../data/store.jsx";
import { resolveTheme, watchSystemTheme } from "../lib/theme.js";
import { heatmapTarget } from "../lib/heatmapTarget.js";
import { audiencePending, isInhouse } from "../lib/audience.js";
import { ScanMark } from "./Ray.jsx";
import { getFontSize, DEFAULT_FONT_SIZE } from "../lib/fontSize.js";

export const HEATMAP_URL = (import.meta.env?.VITE_HEATMAP_URL || "https://heatmap-dashboard-rho.vercel.app").replace(/\/$/, "");
const ORIGIN = (() => { try { return new URL(HEATMAP_URL).origin; } catch { return "*"; } })();

export function HeatmapHost({ on, query }) {
  const [opened, setOpened] = useState(false);
  useEffect(() => { if (on) setOpened(true); }, [on]);
  // pointing at the menu entry starts the connection, so the first open is quicker
  useEffect(() => { const l = document.createElement("link"); l.rel = "preconnect"; l.href = ORIGIN; document.head.appendChild(l); return () => l.remove(); }, []);
  const inhouse = isInhouse();
  if (audiencePending() && !inhouse) return null; // who is signed in is not known yet: the frame is told whether to show GLOCOM
  return opened || on ? <Host key={inhouse ? "in" : "out"} on={on} query={query} inhouse={inhouse} /> : null;
}

function Host({ on, query, inhouse }) {
  const d = useData();
  const ref = useRef(null);
  const [ready, setReady] = useState(false);
  const [slow, setSlow] = useState(false);
  const [n, setN] = useState(0); // Try again
  // the frame is drawn larger when the person reads with a larger text size (its own text is in fixed sizes)
  const [px, setPx] = useState(getFontSize);
  useEffect(() => { const f = () => setPx(getFontSize()); window.addEventListener("gqta-font-size", f); return () => window.removeEventListener("gqta-font-size", f); }, []);
  const k = Math.max(0.9, Math.min(1.3, px / DEFAULT_FONT_SIZE));
  const [sys, setSys] = useState(0);
  useEffect(() => (d.settings.theme === "system" ? watchSystemTheme(() => setSys((x) => x + 1)) : undefined), [d.settings.theme]);
  const theme = useMemo(() => resolveTheme(d.settings.theme), [d.settings.theme, sys]); // eslint-disable-line react-hooks/exhaustive-deps
  // the address is fixed at the first open: changing it would reload the dashboard
  const [first] = useState(() => { const target = heatmapTarget(query); return { key: JSON.stringify(target), src: `${HEATMAP_URL}/?${new URLSearchParams({ embed: "1", theme, ...(inhouse ? {} : { bands: "0" }), ...(target ? { open: JSON.stringify(target) } : {}) })}` }; });
  const say = (msg) => { try { ref.current?.contentWindow?.postMessage(msg, ORIGIN); } catch { /* not loaded yet */ } };

  useEffect(() => {
    const h = (e) => { if (e.origin === ORIGIN && e.source === ref.current?.contentWindow && e.data?.type === "hm-ready") { setReady(true); setSlow(false); } };
    window.addEventListener("message", h);
    return () => window.removeEventListener("message", h);
  }, []);
  useEffect(() => { if (ready) return undefined; const t = setTimeout(() => setSlow(true), 20000); return () => clearTimeout(t); }, [ready, n]);
  useEffect(() => { if (ready) say({ type: "gq-theme", theme }); }, [theme, ready]);
  // a link such as "open the IT sector of India" from another page
  const target = on ? heatmapTarget(query) : null, key = target ? JSON.stringify(target) : "";
  const seen = useRef(first.key);
  useEffect(() => { if (ready && key && key !== seen.current) { seen.current = key; say({ type: "gq-open", ...JSON.parse(key) }); } }, [ready, key]);

  return (
    <div className={`hm-host ${ready ? "ready" : ""}`} hidden={!on} data-nohelp>
      {!ready && (
        <div className="hm-wait"><div>
          <ScanMark />
          {slow ? <><div>The heatmap is taking longer than usual.</div><button className="btn" style={{ marginTop: 12 }} onClick={() => { setSlow(false); setN(n + 1); }}>Try again</button></> : <div>Opening the heatmap</div>}
        </div></div>)}
      <iframe key={n} ref={ref} style={k === 1 ? undefined : { width: `${100 / k}%`, height: `${100 / k}%`, transform: `scale(${k})`, transformOrigin: "0 0" }} src={first.src} title="Heatmap dashboard" allow="clipboard-write; fullscreen" onLoad={() => setTimeout(() => setReady(true), 1500)} />
    </div>
  );
}

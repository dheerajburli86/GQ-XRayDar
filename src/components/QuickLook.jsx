// Quick look: chart, financials, valuation, peers and news of one security in a window over the current page, so a
// user on the option chain (or any table) never loses the screen they were working on (Shankar Sir, Dec 2026).
import { useEffect, useState } from "react";
import { useData } from "../data/store.jsx";
import { HoldingPanel } from "./HoldingPanel.jsx";

const EVT = "gqta-quicklook";
/** Open the quick-look window for a security id (tab: tech | fin | val | peers | news). */
export function openQuickLook(id, tab = "tech") { window.dispatchEvent(new CustomEvent(EVT, { detail: { id: String(id), tab } })); }

export function QuickLookHost() {
  const d = useData();
  const [open, setOpen] = useState(null);
  useEffect(() => { const h = (e) => setOpen(e.detail); window.addEventListener(EVT, h); return () => window.removeEventListener(EVT, h); }, []);
  const sec = open ? d.secById?.get(open.id) : null;
  if (!sec) return null;
  return <HoldingPanel key={`${sec.id}|${open.tab}`} sec={sec} tab={open.tab} onClose={() => setOpen(null)} />;
}

/** Small button that opens the quick look for a security. */
export function QuickLookButton({ sec, tab = "tech", label = "🔍 Quick look", className = "btn sm" }) {
  if (!sec) return null;
  return <button type="button" className={className} onClick={() => openQuickLook(sec.id, tab)} title={`Chart, financials and news of ${sec.symbol} without leaving this page`}>{label}</button>;
}

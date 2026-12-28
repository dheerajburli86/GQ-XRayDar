// Common questions about the page you are on, built from its own explanation and demonstration steps, so it cannot drift from what the page does.
import { useEffect, useState } from "react";
import { api, SERVER_ON } from "../lib/server.js";
import { TOURS, tourKeyFor } from "../lib/guide/tours.js";
import { PAGE_HELP } from "../lib/help/pages.js";
import { startTour } from "../lib/guide/bus.js";
import { NextSteps } from "./PlainIntro.jsx";
import { isGlocomRestricted } from "../lib/audience.js";
/** "Report a problem" on every page: what is wrong, with the page's address. Admins read them in People & Access. */
function ReportProblem() {
  const [open, setOpen] = useState(false), [t, setT] = useState(""), [s, setS] = useState(null);
  const send = async () => { setS("busy"); try { await api("POST", "/api/problems", { text: t, page: window.location.hash.slice(0, 300) }); setS("ok"); setT(""); setOpen(false); } catch (e) { setS(e.message); } };
  if (!SERVER_ON) return null;
  return <div className="row wrap" style={{ gap: 8, marginTop: 8, alignItems: "end" }} data-nohelp>
    {!open ? <button className="btn sm ghost" onClick={() => { setOpen(true); setS(null); }}>Report a problem on this page</button> : <>
      <textarea rows={3} maxLength={2000} aria-label="What is wrong" placeholder="What is wrong, and what did you expect to see?" value={t} onChange={(e) => setT(e.target.value)} style={{ width: "min(100%, 520px)" }} />
      <button className="btn sm primary" disabled={t.trim().length < 5 || s === "busy"} onClick={send}>Send report</button><button className="btn sm ghost" onClick={() => setOpen(false)}>Cancel</button></>}
    {s === "ok" && <span className="small pos">Report sent. Thank you.</span>}{s && !["ok", "busy"].includes(s) && <span className="small neg">{s}</span>}
  </div>;
}
function PageFaq({ route }) {
  const tour = TOURS[tourKeyFor(route)], h = PAGE_HELP[tour?.help] || PAGE_HELP[route.page], steps = (tour?.steps || []).filter((s) => s.title && s.body && !(isGlocomRestricted() && /glocom|locom/i.test(`${s.title} ${s.body}`)));
  const qa = [...(h ? [["What is this page?", h.what], ["Why would I use it?", h.why], ["How do I start?", h.how]] : []), ...steps.slice(0, 8).map((s) => [`What is "${s.title}" for?`, s.body])].filter(([, a]) => a && !(isGlocomRestricted() && /glocom|locom/i.test(a)));
  if (!qa.length) return null;
  return (
    <details className="card page-faq" data-nohelp>
      <summary><b>Questions about this page</b></summary>
      {qa.map(([q, a]) => <details key={q} style={{ marginTop: 6 }}><summary>{q}</summary><div className="small" style={{ margin: "4px 0 0 16px", lineHeight: 1.55 }}>{a}</div></details>)}
      <div className="row" style={{ marginTop: 10 }}><button className="btn sm" onClick={() => startTour(null)}>Show me how this page works</button></div>
    </details>);
}
/** Both of the above, under the page and only once the page itself is there: drawn first, they looked like the page had failed (owner, 28 Dec 2026).
 *  After 12 seconds they come anyway, so a page that hangs can still be reported. */
export function PageFoot({ route }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const t0 = Date.now(); let clear = 0;
    const id = setInterval(() => {
      clear = document.querySelector(".content .is-loading, .content .arriving") ? 0 : clear + 1;
      if (clear >= 3 || Date.now() - t0 > 12_000) { clearInterval(id); setOn(true); }
    }, 150);
    return () => clearInterval(id);
  }, []);
  return on ? <><NextSteps route={route} /><PageFaq route={route} /><ReportProblem /></> : null;
}

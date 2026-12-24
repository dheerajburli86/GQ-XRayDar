// Common questions about the page you are on, built from its own explanation and demonstration steps, so it cannot drift from what the page does.
import { TOURS, tourKeyFor } from "../lib/guide/tours.js";
import { PAGE_HELP } from "../lib/help/pages.js";
import { startTour } from "../lib/guide/bus.js";
import { isGlocomRestricted } from "../lib/audience.js";
export function PageFaq({ route }) {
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

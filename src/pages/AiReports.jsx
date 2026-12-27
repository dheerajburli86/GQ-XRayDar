// AI Company Reports: promises against delivery, quarter in depth, governance, risks, traits, IPO documents and questions with sources, in one place.
import { useState } from "react";
import { useData } from "../data/store.jsx";
import { navigate } from "../lib/router.js";
import { PageHead, Tabs, Badge, StockLink, Empty } from "../components/ui.jsx";
import { InstrumentPicker } from "../components/pickers.jsx";
import { AskSources } from "../components/AskSources.jsx";
import { isInhouse } from "../lib/audience.js";
import { SERVER_ON } from "../lib/server.js";
import { Reading, ReadingList, WalkView, DeepView, GovView, RiskView, TraitsView, IpoView } from "../components/Sourced.jsx";
const K = {
  walk: { label: "Walk the talk", title: "Promises Against Delivery", view: WalkView, about: "What management said on older calls, checked against later calls and filed results." },
  deep: { label: "Quarter in depth", title: "The Quarter In Depth", view: DeepView, about: "The filed result, the business lines, the call and the presentation of the newest quarter, read together." },
  risk: { label: "Risks", title: "Main Risks", view: RiskView, about: "What could go wrong, from the annual report, the last call and the company's filings." },
  gov: { label: "Governance scan", title: "Governance Scan", view: GovView, about: "How the company is led, how it runs and what it plans, from what it filed." },
  traits: { label: "Business traits", title: "61 Business Traits", view: TraitsView, about: "Marks from 0 to 10, given only where a filed document backs them.", inhouse: true },
};
export const kindsFor = () => Object.entries(K).filter(([, x]) => !x.inhouse || isInhouse());
const co = { key: "name", label: "Company", value: (r) => r.name || r.symbol, render: (r) => <Co r={r} /> };
function Co({ r }) { const s = useData().secById.get(r.id); return s ? <><StockLink sec={s} /> <span className="small muted">{s.name}</span></> : <b>{r.name}</b>; }
const COLS = {
  walk: [co, { key: "met", label: "Met", num: true, value: (r) => r.met }, { key: "missed", label: "Missed", num: true, value: (r) => r.missed }, { key: "share", label: "Met, of those judged", num: true, value: (r) => r.share, render: (r) => (r.share == null ? "too few" : `${r.share}%`) }, { key: "s", label: "In short", w: 420, value: (r) => r.summary, render: (r) => <span style={{ whiteSpace: "normal" }}>{r.summary}</span> }],
  deep: [co, { key: "q", label: "Quarter", value: (r) => r.quarter }, { key: "h", label: "In one line", w: 460, value: (r) => r.headline, render: (r) => <span style={{ whiteSpace: "normal" }}>{r.headline}</span> }],
  risk: [co, { key: "h", label: "High risks", num: true, value: (r) => r.high }, { key: "s", label: "In short", w: 460, value: (r) => r.summary, render: (r) => <span style={{ whiteSpace: "normal" }}>{r.summary}</span> }],
  gov: [co, ...["Leadership", "Operations", "Outlook"].map((a, i) => ({ key: a, label: a, value: (r) => r.areas?.[i]?.read, render: (r) => <Badge kind={{ Clear: "g", Mixed: "a", Concern: "r" }[r.areas?.[i]?.read] || ""}>{r.areas?.[i]?.read || "—"}</Badge> }))],
  traits: [co, { key: "m", label: "Traits marked", num: true, value: (r) => r.marked }, ...["Strength against rivals", "Growth", "Steady sales", "Profit", "Money"].map((g) => ({ key: g, label: g, num: true, value: (r) => r.groups?.find((x) => x.group === g)?.avg ?? null, render: (r) => r.groups?.find((x) => x.group === g)?.avg ?? "—" }))],
  ipo: [{ key: "name", label: "Company", value: (r) => r.name, render: (r) => <b>{r.name}</b> }, { key: "s", label: "In short", w: 560, value: (r) => r.summary, render: (r) => <span style={{ whiteSpace: "normal" }}>{r.summary}</span> }],
};
/** The reports of one company, as sub-tabs (stock page, and here). */
export function CompanyReports({ sec, first = "walk", onKind = null }) {
  const [k, setK] = useState(first), cur = K[k] ? k : "walk", x = K[cur];
  if (sec.country !== "India") return <><AskSources sec={sec} /><Empty>The other reports need documents filed in India, so they are made for Indian companies only.</Empty></>;
  return <div className="stack"><Tabs value={cur} onChange={(v) => { setK(v); onKind?.(v); }} tabs={kindsFor().map(([value, y]) => ({ value, label: y.label }))} />
    <Reading key={`${cur}${sec.id}`} kind={cur} id={sec.id} title={`${sec.name}: ${x.title}`} about={x.about} view={x.view} where={`${x.title}: ${sec.symbol}`} /><AskSources sec={sec} /></div>;
}
export default function AiReports({ route }) {
  const d = useData(), tabs = [...kindsFor().map(([value, x]) => ({ value, label: x.label })), { value: "ipo", label: "IPO documents" }, { value: "ask", label: "Ask with sources" }], tab = tabs.some((t) => t.value === route.query.tab) ? route.query.tab : "walk", id = route.query.id, sec = id && tab !== "ipo" ? d.secById.get(id) : null;
  const go = (t, i) => navigate("aireads", { tab: t, ...(i ? { id: i } : {}) });
  return <div className="page stack"><PageHead title="AI Company Reports" sub="Long documents read for you. Every sentence carries a number: press it to see the exact words and open the page." />
    <Tabs value={tab} onChange={(t) => go(t, tab !== "ipo" && t !== "ipo" ? id : null)} tabs={tabs} />
    {!SERVER_ON ? <Empty>This page needs the TA server.</Empty> : tab === "ask" ? <AskSources /> : tab === "ipo" ? (id ? <><div><button className="btn sm" onClick={() => go("ipo")}>All IPOs</button></div><Reading key={id} kind="ipo" id={id} title={`${id}: The Offer Document`} about="From the red herring prospectus filed with NSE." view={IpoView} where={`IPO: ${id}`} /></> : <ReadingList kind="ipo" title="IPO Documents Read" columns={COLS.ipo} open={(r) => go("ipo", r.key)} />)
      : <><div className="row wrap" style={{ gap: 8 }}><InstrumentPicker value={sec ? { kind: "sec", id: sec.id } : null} secOnly category={false} placeholder="Pick an Indian company" onChange={(v) => v?.kind === "sec" && go(tab, v.id)} width={280} />{sec && <button className="btn sm" onClick={() => go(tab)}>All companies</button>}</div>
        {sec ? (sec.country === "India" ? <Reading key={`${tab}${sec.id}`} kind={tab} id={sec.id} title={`${sec.name}: ${K[tab].title}`} about={K[tab].about} view={K[tab].view} where={`${K[tab].title}: ${sec.symbol}`} /> : <Empty>This report needs documents filed in India. Pick an Indian company, or use Ask With Sources.</Empty>) : <><p className="muted" style={{ margin: 0 }}>{K[tab].about}</p><ReadingList key={tab} kind={tab} title={`${K[tab].title}: Companies Read`} columns={COLS[tab]} open={(r) => go(tab, r.id)} /></>}</>}
  </div>;
}

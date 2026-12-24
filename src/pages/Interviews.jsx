// Management Interviews (tracker 21.2-04): what company managements said, newest first, with tone, good points and problems.
import { useState } from "react";
import { PageHead, Seg, Tabs } from "../components/ui.jsx";
import { CallSearch, MyTimeline } from "../components/CallHub.jsx";
import { navigate } from "../lib/router.js";
import { InterviewList } from "../components/Interviews.jsx";
import { useData } from "../data/store.jsx";

export default function Interviews({ route }) {
  const d = useData();
  const one = route.query.q ? d.secs.find((s) => s.symbol === route.query.q) : null;
  const tab = ["search", "mine"].includes(route.query.tab) ? route.query.tab : "list";
  const [m, setM] = useState(one ? "all" : d.settings.market === "US" ? "United States" : "India");
  return (
    <div className="page">
      <PageHead title="Management Interviews" sub="TV interviews and investor calls of listed companies: what management said, how it sounded, and what to check next.">
        {!one && <Seg value={m} onChange={setM} options={[{ value: "India", label: "India" }, { value: "United States", label: "US" }, { value: "all", label: "Both" }]} />}
      </PageHead>
      {!one && <Tabs value={tab} onChange={(v) => navigate("interviews", v === "list" ? {} : { tab: v })} tabs={[{ value: "list", label: "Interviews and calls" }, { value: "search", label: "Search every call" }, { value: "mine", label: "My companies' timeline" }]} />}
      {!one && tab === "search" && <CallSearch />}
      {!one && tab === "mine" && <MyTimeline />}
      {one && <div className="row" style={{ marginBottom: 8 }}><a className="btn sm" href="#/interviews">Show every company</a></div>}
      {(one || tab === "list") && <InterviewList key={one?.id || m} ids={one ? [one.id] : null} days={one ? 365 : 14} market={one || m === "all" ? null : m} title={one ? `${one.name}: Interviews and Calls` : "Interviews and Calls"} />}
      <p className="legend-note">Sources: the business channels' own YouTube uploads, and transcripts and recordings companies file with NSE. US companies have TV clips only. Analyst ratings are not shown: they need a paid licence.</p>
    </div>
  );
}

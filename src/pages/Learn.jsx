// Learn XRayDar: every demonstration in one place, in the order of the menu, with a tick for the finished ones.
import { CirclePlay, Check } from "lucide-react";
import { useMemo, useState } from "react";
import { PageHead } from "../components/ui.jsx";
import { NavIcon } from "../components/NavIcon.jsx";
import { NAV_TREE, NOT_IN_MENU, MENU_MINIMISED, WHAT } from "../lib/nav.js";
import { isHidden } from "../lib/features.js";
import { usePersistent } from "../lib/storage.js";
import { COURSES } from "../lib/courses.js";
import { TOURS } from "../lib/guide/tours.js";
import { guideTo } from "../lib/guide/bus.js";
import "../components/guide.css";

const ok = (k) => TOURS[k] && !isHidden(k) && !isHidden(k.split("?")[0]) && !NOT_IN_MENU.has(k) && !MENU_MINIMISED.has(k);
/** [[section key, name, [[key, label]]]] from the menu; `q` filters by name and by what the page is for. */
export function useLessons(q = "") {
  return useMemo(() => {
    const s = q.trim().toLowerCase(), hit = (k, l) => !s || `${l} ${WHAT[k] || ""} ${(TOURS[k]?.steps || []).map((x) => x.title).join(" ")}`.toLowerCase().includes(s);
    const out = [], singles = [];
    for (const [, items] of NAV_TREE) for (const [k, , l, kids] of items) {
      if (kids?.length) { const list = kids.filter(([c, , cl]) => ok(c) && hit(c, cl)).map(([c, , cl]) => [c, cl]); if (list.length) out.push([k, l, list]); }
      else if (ok(k) && hit(k, l)) singles.push([k, l]);
    }
    if (singles.length) out.unshift(["home", "Start here", singles]);
    return out;
  }, [q]);
}
export function LessonRows({ list, done = {}, onOpen }) {
  return (
    <div className="learn-list">
      {list.map(([k, l]) => (
        <div key={k} className="learn-item">
          <span className="ic"><NavIcon k={k} size={18} /></span>
          <div className="grow">
            <b>{l}</b> {done[k] && <Check size={15} className="learn-tick" aria-label="Finished" />}
            <div className="small muted">{WHAT[k] || WHAT[k.split("?")[0]]}</div>
            <div className="acts"><button className="btn sm" onClick={() => guideTo(k, { then: "tour" })}><CirclePlay size={13} aria-hidden /> Show me how</button><button className="btn sm ghost" onClick={() => (onOpen ? onOpen(k) : guideTo(k))}>Take me there</button></div>
          </div>
        </div>))}
    </div>
  );
}
function Courses() {
  const [ans, setAns] = useState({});
  return (
    <section className="learn-sec"><h2>Short Courses</h2>
      <div className="stack" style={{ gap: 8 }}>{COURSES.map((c) => (
        <details key={c.id} className="card" style={{ margin: 0 }}>
          <summary><b>{c.title}</b> <span className="small muted">{c.lessons.length} lessons · {c.quiz.length} questions</span></summary>
          {c.lessons.map(([t, w]) => <div key={t} style={{ marginTop: 10, lineHeight: 1.55 }}><b>{t}</b><div>{w}</div></div>)}
          <h4 style={{ margin: "14px 0 4px" }}>Check yourself</h4>
          {c.quiz.map(([q, opts, right], i) => { const k = `${c.id}${i}`, pick = ans[k]; return (
            <div key={k} style={{ marginTop: 8 }}><div>{q}</div>
              <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>{opts.map((o, j) => [o, j]).sort((a, b) => ((a[1] + i + 1) % opts.length) - ((b[1] + i + 1) % opts.length)).map(([o, j]) => <button key={o} className={`btn sm${pick === j ? " primary" : ""}`} onClick={() => setAns({ ...ans, [k]: j })}>{o}</button>)}</div>
              {pick != null && <div className={`small ${pick === right ? "pos" : "neg"}`}>{pick === right ? "Correct." : `Not quite. It is: ${opts[right]}.`}</div>}
            </div>); })}
        </details>))}</div>
    </section>);
}
export default function Learn() {
  const [q, setQ] = useState("");
  const [done0] = usePersistent("guide.done", {});
  const done = done0 || {};
  const all = useLessons(), shown = useLessons(q);
  const keys = [...new Set(all.flatMap(([, , l]) => l.map(([k]) => k)))], n = keys.filter((k) => done[k]).length;
  return (
    <div className="stack" data-nohelp>
      <PageHead title="Learn XRayDar" sub="Every page, demonstrated on the page itself. A pointer moves, presses and types while each step is explained. Go at your own pace, or let it play." />
      <div className="learn-head"><b>{n} of {keys.length} finished</b><div className="learn-prog"><i style={{ width: `${(n / Math.max(1, keys.length)) * 100}%` }} /></div><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a lesson" style={{ minWidth: 220 }} /></div>
      <Courses />
      {shown.map(([k, l, list]) => <section key={k + l} className="learn-sec"><h2><NavIcon k={k} size={20} /> {l}</h2><LessonRows list={list} done={done} /></section>)}
      {!shown.length && <div className="empty">No lesson mentions that. Try a shorter word.</div>}
    </div>
  );
}

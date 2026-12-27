// Learn XRayDar: every demonstration in one place, in the order of the menu, with a tick for the finished ones.
import { CirclePlay, Check } from "lucide-react";
import { useMemo, useState } from "react";
import { PageHead } from "../components/ui.jsx";
import { NavIcon } from "../components/NavIcon.jsx";
import { NAV_TREE, NOT_IN_MENU, MENU_MINIMISED, WHAT } from "../lib/nav.js";
import { isHidden } from "../lib/features.js";
import { usePersistent } from "../lib/storage.js";
import { LessonPlayer } from "../components/LessonPlayer.jsx";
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
function Courses({ q }) {
  const [open, setOpen] = useState(null), [done] = usePersistent("learn.courses", {}), w = q.trim().toLowerCase(), list = COURSES.filter((c) => !w || `${c.title} ${c.lessons.map((l) => l.slice(0, 2).join(" ")).join(" ")}`.toLowerCase().includes(w)), cur = COURSES.find((c) => c.id === open), n = COURSES.filter((c) => done?.[c.id]).length;
  if (!list.length && !cur) return null;
  return (
    <section className="learn-sec"><h2>Short Courses <span className="small muted">{n} of {COURSES.length} finished</span></h2>
      <div>{cur && <LessonPlayer key={cur.id} course={cur} onClose={() => setOpen(null)} />}
      <div className="course-grid">{list.map((c) => { const d = done?.[c.id]; return (
        <button key={c.id} type="button" className={`card tight click course ${open === c.id ? "on" : ""}`} onClick={() => { setOpen(c.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
          <b>{c.title}</b><span className="small muted">{c.lessons.length} lessons, {c.quiz.length} questions</span><span className={`small ${d ? "pos" : "muted"}`}>{d ? `Finished, ${d.right} of ${d.of} right` : "Start"}</span></button>); })}</div></div>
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
      <Courses q={q} />
      {shown.map(([k, l, list]) => <section key={k + l} className="learn-sec"><h2><NavIcon k={k} size={20} /> {l}</h2><LessonRows list={list} done={done} /></section>)}
      {!shown.length && <div className="empty">No lesson mentions that. Try a shorter word.</div>}
    </div>
  );
}

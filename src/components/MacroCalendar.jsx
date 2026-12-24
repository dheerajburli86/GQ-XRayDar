// Coming economic releases and rate decisions (engine/macroCalendar.js), from the official calendars.
import { upcoming, MACRO_SOURCES } from "../../engine/macroCalendar.js";
import { localToday } from "../lib/today.js";
import { Empty } from "./ui.jsx";
export function MacroCalendar() {
  const list = upcoming(localToday(), 14);
  return <div className="card"><h4 style={{ margin: "0 0 6px" }}>Economic Calendar</h4>
    {!list.length ? <Empty>No dates on file ahead. New calendars need adding.</Empty> : <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Date</th><th>Country</th><th>What Comes Out</th><th className="num">In</th><th>From</th></tr></thead>
      <tbody>{list.map((e) => <tr key={e.d + e.what}><td>{e.d}</td><td>{e.country}</td><td>{e.what}</td><td className="num">{e.inDays === 0 ? "today" : `${e.inDays} days`}</td><td><a href={MACRO_SOURCES[e.src].url} target="_blank" rel="noreferrer">{MACRO_SOURCES[e.src].name}</a></td></tr>)}</tbody></table></div>}
    <div className="small muted">US dates are US dates; the news reaches India late that night or early the next morning. Offices can move a date.</div></div>;
}

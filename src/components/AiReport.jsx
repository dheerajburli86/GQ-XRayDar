// "Something is wrong here" under every AI answer. The report goes to the AI log, which admins read in the Data Centre.
import { useState } from "react";
import { api, SERVER_ON } from "../lib/server.js";
export function AiReport({ where, question = "", answer = "" }) {
  const [open, setOpen] = useState(false), [why, setWhy] = useState(""), [st, setSt] = useState(null);
  if (!SERVER_ON) return null;
  if (st === "sent") return <span className="small muted">Thank you. The report was sent to the team.</span>;
  if (!open) return <button className="btn sm ghost ai-report" onClick={() => setOpen(true)}>Report a mistake</button>;
  const send = async () => { setSt("busy"); try { await api("POST", "/api/ai-report", { where, question, answer, why }); setSt("sent"); } catch (e) { setSt(e.message); } };
  return <form className="row wrap" style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); send(); }}><input autoFocus value={why} onChange={(e) => setWhy(e.target.value)} placeholder="What is wrong?" aria-label="What is wrong" style={{ flex: "1 1 180px" }} /><button className="btn sm primary" disabled={st === "busy" || why.trim().length < 3}>Send report</button><button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>Cancel</button>{st && st !== "busy" && <span className="small neg">{st}</span>}</form>;
}

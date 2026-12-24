// Reusable reconciliation (blueprint section 11). A run compares an internal set against an external set by a key function.
// It never changes the ledger: differences become exceptions that need a resolution reason and a reviewer.
import { D } from "./dec.js";

export const RECON_KINDS = ["TRADES", "CASH", "POSITIONS", "NAV", "DERIVATIVES"];
export const EXC_STATES = ["OPEN", "INVESTIGATING", "RESOLVED", "WAIVED"];

/**
 * reconcile({ internal, external, key, compare: [{field, tolerance, numeric}] })
 * Returns { matched, exceptions: [{kind: MISSING_EXTERNAL|MISSING_INTERNAL|MISMATCH|DUPLICATE_*, key, fields}], summary }.
 */
export function reconcile({ internal, external, key, compare = [], aggregate = false }) {
  const grp = (rows) => { const m = new Map(); for (const r of rows) { const k = key(r); (m.get(k) || m.set(k, []).get(k)).push(r); } return m; };
  const A = grp(internal), B = grp(external), exceptions = [], matched = [];
  const keys = new Set([...A.keys(), ...B.keys()]);
  for (const k of [...keys].sort()) {
    const a = A.get(k), b = B.get(k);
    if (!b) { exceptions.push({ kind: "MISSING_EXTERNAL", key: k, internal: a }); continue; }
    if (!a) { exceptions.push({ kind: "MISSING_INTERNAL", key: k, external: b }); continue; }
    if (!aggregate && (a.length > 1 || b.length > 1)) { exceptions.push({ kind: a.length > 1 ? "DUPLICATE_INTERNAL" : "DUPLICATE_EXTERNAL", key: k, internal: a, external: b }); continue; }
    const fields = [];
    for (const c of compare) {
      const av = aggregate ? a.reduce((s, r) => s.add(r[c.field] ?? 0), D(0)) : D(a[0][c.field] ?? 0);
      const bv = aggregate ? b.reduce((s, r) => s.add(r[c.field] ?? 0), D(0)) : D(b[0][c.field] ?? 0);
      const diff = av.sub(bv).abs();
      if (c.numeric === false ? String(a[0][c.field]) !== String(b[0][c.field]) : diff.gt(c.tolerance ?? 0)) fields.push({ field: c.field, internal: av.toString(), external: bv.toString(), difference: av.sub(bv).toString() });
    }
    if (fields.length) exceptions.push({ kind: "MISMATCH", key: k, fields }); else matched.push(k);
  }
  return { matched, exceptions, summary: { internal: internal.length, external: external.length, matched: matched.length, exceptions: exceptions.length, status: exceptions.length ? "BREAKS" : "CLEAN" } };
}

export const RECON_SPECS = {
  TRADES: { key: (r) => `${r.account}|${r.broker_txn_id || r.fingerprint}`, compare: [{ field: "quantity", tolerance: "0" }, { field: "price", tolerance: "0.0001" }, { field: "gross_amount", tolerance: "0.01" }, { field: "net_amount", tolerance: "0.01" }] },
  CASH: { key: (r) => `${r.cash_account_id}|${r.value_date}|${r.currency}`, compare: [{ field: "amount", tolerance: "0.01" }], aggregate: true },
  POSITIONS: { key: (r) => `${r.account}|${r.instrument_id}`, compare: [{ field: "quantity", tolerance: "0" }, { field: "market_value", tolerance: "1" }] },
  NAV: { key: (r) => `${r.portfolio_id}|${r.as_of}`, compare: [{ field: "nav", tolerance: "1" }] },
  DERIVATIVES: { key: (r) => `${r.account}|${r.instrument_id}`, compare: [{ field: "quantity", tolerance: "0" }, { field: "mark", tolerance: "0.0001" }, { field: "margin", tolerance: "1" }] },
};
export function runRecon(kind, internal, external) { const s = RECON_SPECS[kind]; if (!s) throw new Error(`unknown reconciliation kind ${kind}`); return { kind, ...reconcile({ internal, external, key: s.key, compare: s.compare, aggregate: !!s.aggregate }) }; }

/** Exception lifecycle: resolving needs a reason and a reviewer different from the one who opened the run. */
export function resolveException(ex, { state, reason, by, openedBy }) {
  if (!EXC_STATES.includes(state)) throw new Error(`unknown state ${state}`);
  if (["RESOLVED", "WAIVED"].includes(state)) { if (!reason) { const e = new Error("a resolution reason is required"); e.code = "REASON_REQUIRED"; throw e; } if (by && by === openedBy) { const e = new Error("the reviewer must differ from the person who opened the run"); e.code = "SELF_REVIEW"; throw e; } }
  return { ...ex, state, resolution_reason: reason || null, resolved_by: by || null };
}
export const materialBreaks = (exceptions) => exceptions.filter((e) => e.state !== "RESOLVED" && e.state !== "WAIVED").length;

/** A custodian's lines (symbol, quantity, value; comma, tab or semicolon) as rows for a POSITIONS check. A symbol we do not hold is kept, so it shows as missing here. */
export function parseCustodian(text, held = []) {
  const rows = [], unread = [], num = (v) => { const s = String(v ?? "").replace(/[\s,₹$]/g, ""); return s !== "" && !Number.isNaN(Number(s)) ? s : null; };
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue; const c = (line.includes("\t") ? line.split("\t") : line.includes(";") ? line.split(";") : line.match(/("([^"]*)"|[^,]*)(,|$)/g).map((x) => x.replace(/,$/, ""))).map((x) => x.trim().replace(/^"|"$/g, ""));
    const q = num(c[1]); if (q == null) { if (rows.length || unread.length || !/symbol|isin|name|scrip/i.test(line)) unread.push(line.slice(0, 80)); continue; }
    const s = c[0].toUpperCase(), h = held.find((x) => [x.symbol, x.isin].some((k) => k && String(k).toUpperCase() === s)), v = num(c[2]);
    rows.push({ account: "ALL", instrument_id: h ? h.instrument_id : s, quantity: q, ...(v != null ? { market_value: v } : h ? { market_value: h.market_value_base } : {}) });
  }
  return { rows, unread };
}

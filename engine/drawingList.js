// Helpers for the drawings list (Chart lab) and for drawing a saved drawing on a tile.
// Pure: no DOM, no storage. A drawing is { id, type, a?, b?, c?, hidden?, locked?, ... }.

/** Price of the line through a and b at `time` (ISO dates), extended past both points. */
export function lineValueAtTime(a, b, time) {
  const ta = Date.parse(a.time), tb = Date.parse(b.time), t = Date.parse(time);
  if (![ta, tb, t].every(Number.isFinite)) return null;
  return a.price + ((b.price - a.price) * (t - ta)) / (tb - ta || 1);
}

export function setLocked(list, id, locked) {
  return list.map((x) => (x.id === id ? { ...x, locked: !!locked } : x));
}
export function setHidden(list, id, hidden) {
  return list.map((x) => (x.id === id ? { ...x, hidden: !!hidden } : x));
}
/** Hide / show / lock / unlock every drawing at once. */
export function setAll(list, key, on) {
  return list.map((x) => ({ ...x, [key]: !!on }));
}
/** Delete one drawing. A locked drawing stays: the list comes back unchanged. */
export function removeOne(list, id) {
  const d = list.find((x) => x.id === id);
  return !d || d.locked ? list : list.filter((x) => x.id !== id);
}
/** Undo = drop the newest drawing that is not locked. */
export function undoLast(list) {
  for (let i = list.length - 1; i >= 0; i--) if (!list[i].locked) return [...list.slice(0, i), ...list.slice(i + 1)];
  return list;
}
/** Clear = drop every drawing that is not locked. */
export function clearUnlocked(list) {
  return list.filter((x) => x.locked);
}
export const counts = (list) => ({ total: list.length, hidden: list.filter((x) => x.hidden).length, locked: list.filter((x) => x.locked).length });

/**
 * The alert rule for a drawing, or null when the drawing has nothing to cross.
 * lv = "line" (a trend line / channel: a and b are the line) or a list of { price, label } levels.
 * The rule remembers the drawing (`drawingId`) so the list can show it and remove it with the drawing.
 * `side` is where the close is NOW: the alert fires when the close gets to the other side of the level, on that edge only.
 */
export function buildDrawingAlert(dw, lv, { id, symbol, lastClose, lastTime, label, once = false, uid }) {
  if (!Number.isFinite(lastClose)) return null;
  let conditions;
  if (lv === "line") {
    if (!dw.a || !dw.b) return null;
    const at = lineValueAtTime(dw.a, dw.b, lastTime);
    if (at == null) return null;
    conditions = [{ kind: "line", a: dw.a, b: dw.b, side: lastClose > at ? "below" : "above", label: "trend line" }];
  } else if (Array.isArray(lv) && lv.length) {
    conditions = lv.filter((x) => Number.isFinite(x.price)).map((x) => ({ kind: "level", price: +x.price.toFixed(4), side: lastClose > x.price ? "below" : "above", label: x.label }));
  }
  if (!conditions?.length) return null;
  const what = dw.type === "projection" ? `projection "${dw.name}" target` : label || dw.type;
  return { id: uid ? uid() : `dw-${dw.id}`, name: `${symbol}: ${what} crossed`, template: "custom", match: "any", once: !!once, conditions, universe: { ids: [id] }, enabled: true, drawingId: dw.id || null };
}

export const alertsFor = (rules, drawingId) => (rules || []).filter((r) => r.drawingId && r.drawingId === drawingId);
export const dropAlertsFor = (rules, drawingId) => (rules || []).filter((r) => r.drawingId !== drawingId);
export function toggleAlertEnabled(rules, ruleId) {
  return (rules || []).map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r));
}

/**
 * What a tile shows of the saved drawings of its instrument: horizontal lines as price levels and trend
 * lines / channel edges as short segments, placed on the bars the tile has. Anything else is left to the Chart lab.
 * `time` = the tile's bar times (ISO, ascending). Returns { levels: [{price,color,title}], segments: [{ time:[..], value:[..], color, title }] }.
 */
export function tileDrawings(drawings, time) {
  const out = { levels: [], segments: [] };
  if (!time?.length) return out;
  const last = time[time.length - 1];
  for (const d of drawings || []) {
    if (d.hidden) continue;
    if (d.type === "hline" && d.a && Number.isFinite(d.a.price)) out.levels.push({ price: d.a.price, color: d.color || "#f59e0b", title: d.text || "" });
    else if ((d.type === "trend" || d.type === "channel") && d.a && d.b) {
      const from = d.a.time < d.b.time ? d.a.time : d.b.time;
      const start = time.find((t) => t >= from);
      if (!start || start >= last) continue;
      const v0 = lineValueAtTime(d.a, d.b, start), v1 = lineValueAtTime(d.a, d.b, last);
      if (v0 == null || v1 == null || v0 <= 0 || v1 <= 0) continue;
      out.segments.push({ time: [start, last], value: [v0, v1], color: d.color || "#f59e0b", title: d.type === "channel" ? "channel" : "" });
    }
  }
  return out;
}

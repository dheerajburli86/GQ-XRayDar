// Sector rotation as a board (tracker 2.5-02): when each sector's momentum last crossed 100, and filters over state and crossover. Pure.
export function momentumCross(tail = []) {
  for (let i = tail.length - 1; i > 0; i--) { const a = tail[i - 1].mom, b = tail[i].mom; if (a == null || b == null) continue; if (a <= 100 && b > 100) return { dir: 1, date: tail[i].date, weeks: tail.length - 1 - i }; if (a >= 100 && b < 100) return { dir: -1, date: tail[i].date, weeks: tail.length - 1 - i }; }
  return null;
}
export function rotationFilter(items, { quads = [], cross = "", weeks = 4 } = {}) {
  return items.filter((s) => (!quads.length || quads.includes(s.quadrant)) && (!cross || (s.cross && s.cross.dir === (cross === "up" ? 1 : -1) && s.cross.weeks <= weeks)));
}

// A small shareable picture of a result or an alert, drawn on a canvas. No outside images; the text is what the page shows.
export function cardPicture({ title, sub = "", badge = "", tone = "", rows = [], lines = [], foot = "" }) {
  const W = 900, P = 44, wrap = (g, t, w) => { const out = []; let cur = ""; for (const x of String(t).split(/\s+/)) { const n = cur ? `${cur} ${x}` : x; if (g.measureText(n).width > w && cur) { out.push(cur); cur = x; } else cur = n; } if (cur) out.push(cur); return out; };
  const c = document.createElement("canvas"), g = c.getContext("2d"), F = (s, b) => `${b ? "700" : "400"} ${s}px Archivo, Arial, sans-serif`;
  g.font = F(24); const text = lines.flatMap((l) => wrap(g, l, W - 2 * P)); g.font = F(38, true); const T = wrap(g, title, W - 2 * P);
  const H = P + T.length * 46 + (sub ? 34 : 0) + (badge ? 56 : 12) + rows.length * 48 + (rows.length ? 16 : 0) + text.length * 34 + 70 + P / 2; c.width = W * 2; c.height = H * 2; g.scale(2, 2);
  g.fillStyle = "#0b0b0b"; g.fillRect(0, 0, W, H); g.fillStyle = "#22c55e"; g.fillRect(0, 0, W, 8); g.textBaseline = "alphabetic"; let y = P + 30;
  g.fillStyle = "#fff"; g.font = F(38, true); for (const l of T) { g.fillText(l, P, y); y += 46; }
  if (sub) { g.fillStyle = "#a3a3a3"; g.font = F(22); g.fillText(sub, P, y - 8); y += 26; }
  if (badge) { g.font = F(22, true); const w = g.measureText(badge).width + 32; g.fillStyle = { g: "#15803d", r: "#b91c1c", a: "#a16207" }[tone] || "#404040"; g.beginPath(); g.roundRect(P, y - 14, w, 38, 8); g.fill(); g.fillStyle = "#fff"; g.fillText(badge, P + 16, y + 12); y += 58; }
  const x2 = W * 0.52, x3 = W - P; for (const [a, b, d, t] of rows) { g.font = F(24); g.fillStyle = "#d4d4d4"; g.fillText(a, P, y + 14); g.font = F(26, true); g.fillStyle = "#fff"; g.textAlign = "right"; g.fillText(b, x2 + 90, y + 14); g.fillStyle = t > 0 ? "#4ade80" : t < 0 ? "#f87171" : "#d4d4d4"; g.fillText(d ?? "", x3, y + 14); g.textAlign = "left"; g.strokeStyle = "#262626"; g.beginPath(); g.moveTo(P, y + 30); g.lineTo(x3, y + 30); g.stroke(); y += 48; }
  if (rows.length) y += 16; g.font = F(24); g.fillStyle = "#e5e5e5"; for (const l of text) { g.fillText(l, P, y + 10); y += 34; }
  g.font = F(18); g.fillStyle = "#8a8a8a"; g.fillText(foot || "GQ XRayDar", P, H - 24); return new Promise((r) => c.toBlob(r, "image/png"));
}

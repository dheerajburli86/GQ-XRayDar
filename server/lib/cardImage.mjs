// The result card as a picture for Telegram: figures as filed, then the three AI lines. Same facts as the card on the Results page.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { resultCard, QTR } from "../../engine/results.js";
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../assets/fonts"); let ready = false;
const n0 = (v) => (v == null ? "—" : Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en-IN") : (+v).toFixed(1));
export function resultImage(row, lines = []) {
  if (!ready) { GlobalFonts.registerFromPath(path.join(DIR, "DejaVuSans.ttf"), "CardSans"); GlobalFonts.registerFromPath(path.join(DIR, "DejaVuSans-Bold.ttf"), "CardBold"); ready = true; }
  const k = resultCard(row), W = 900, P = 44, F = (s, b) => `${s}px ${b ? "CardBold" : "CardSans"}`, probe = createCanvas(10, 10).getContext("2d");
  const wrap = (t, font, w) => { probe.font = font; const out = []; let cur = ""; for (const x of String(t).split(/\s+/)) { const n = cur ? `${cur} ${x}` : x; if (probe.measureText(n).width > w && cur) { out.push(cur); cur = x; } else cur = n; } if (cur) out.push(cur); return out; };
  const T = wrap(row.name || row.symbol, F(34, true), W - 2 * P).slice(0, 2), text = lines.flatMap((l) => wrap(l, F(21), W - 2 * P - 20).map((x, i) => [x, i === 0]));
  const lender = k.kind === "lender", pc = (v) => (v == null ? "" : `${v > 0 ? "+" : ""}${Math.round(v)}% on the year`);
  const rows = [[lender ? "Total income" : "Sales", `₹${n0(k.revenue)} Cr`, pc(k.revYoY), k.revYoY], ...(k.op != null ? [[lender ? "Before provisions" : "Operating profit", `₹${n0(k.op)} Cr`, k.op < 0 ? "" : pc(k.opYoY), k.opYoY]] : []), ["Net profit", `₹${n0(k.pat)} Cr`, k.pat > 0 && k.patY > 0 ? pc(k.patYoY) : k.patY == null ? "" : `from ₹${n0(k.patY)} Cr`, k.pat - (k.patY ?? k.pat)], ...(k.opm != null ? [["Margin", `${k.opm}%`, k.opmY != null ? `was ${k.opmY}%` : "", 0]] : [])];
  const H = 60 + T.length * 44 + 34 + 60 + rows.length * 52 + 20 + text.length * 31 + 64, c = createCanvas(W * 2, H * 2), g = c.getContext("2d"); g.scale(2, 2);
  g.fillStyle = "#0b0b0b"; g.fillRect(0, 0, W, H); g.fillStyle = "#22c55e"; g.fillRect(0, 0, W, 8); let y = 66;
  g.fillStyle = "#fff"; g.font = F(34, true); for (const l of T) { g.fillText(l, P, y); y += 44; }
  g.fillStyle = "#a3a3a3"; g.font = F(19); g.fillText(`${row.symbol} · ${QTR(row.qe)} · ${row.cons ? "consolidated" : "standalone"} · filed ${String(row.at).slice(0, 16).replace("T", " ")}`, P, y - 6); y += 24;
  g.font = F(20, true); const w = g.measureText(k.verdict.label).width + 30; g.fillStyle = { up: "#15803d", down: "#b91c1c", mixed: "#a16207" }[k.verdict.tone] || "#404040"; g.beginPath(); g.roundRect(P, y - 10, w, 36, 8); g.fill(); g.fillStyle = "#fff"; g.fillText(k.verdict.label, P + 15, y + 15); y += 62;
  for (const [a, b, d, t] of rows) { g.textAlign = "left"; g.font = F(22); g.fillStyle = "#d4d4d4"; g.fillText(a, P, y); g.textAlign = "right"; g.font = F(23, true); g.fillStyle = "#fff"; g.fillText(b, W * 0.62, y); g.font = F(20); g.fillStyle = t > 0 ? "#4ade80" : t < 0 ? "#f87171" : "#d4d4d4"; g.fillText(d, W - P, y); g.strokeStyle = "#262626"; g.beginPath(); g.moveTo(P, y + 17); g.lineTo(W - P, y + 17); g.stroke(); y += 52; }
  g.textAlign = "left"; y += 4; g.font = F(21); for (const [l, first] of text) { if (first) { g.fillStyle = "#22c55e"; g.beginPath(); g.arc(P + 5, y - 7, 4, 0, 7); g.fill(); } g.fillStyle = "#e5e5e5"; g.fillText(l, P + 20, y); y += 31; }
  g.font = F(16); g.fillStyle = "#8a8a8a"; g.fillText(`GQ XRayDar · figures as filed with NSE${lines.length ? " · sentences written by AI" : ""} · not advice`, P, H - 24);
  return c.toBuffer("image/png");
}

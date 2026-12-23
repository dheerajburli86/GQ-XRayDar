#!/usr/bin/env node
// MCP server for GQ XRayDar (owner's list, 20 Dec 2026): lets an AI assistant that speaks MCP (Claude Desktop, Cursor ...) read
// XRayDar's numbers with sources. A thin wrapper: every answer is the /v1 API's own JSON, labelled with the call it came from,
// so the assistant can cite it. No maths here. Env: XRAYDAR_URL, XRAYDAR_TOKEN (scopes market, indices). Node 18+, no packages.
// Run: node plugins/mcp/server.mjs   (stdio, JSON-RPC lines)
import readline from "node:readline";

const BASE = (process.env.XRAYDAR_URL || "").replace(/\/$/, ""), TOKEN = process.env.XRAYDAR_TOKEN || "";
const TOOLS = [
  { name: "stock", description: "Analysis of one stock or ETF by symbol or id: price, returns, technical state, scores, fundamentals held.", inputSchema: { type: "object", properties: { ref: { type: "string" } }, required: ["ref"] }, run: ({ ref }) => ["GET", `/v1/stock/${encodeURIComponent(ref)}`] },
  { name: "screen", description: "Screen stocks. conditions = [{field, op, value}]; ops like >, <, between, is true.", inputSchema: { type: "object", properties: { conditions: { type: "array" }, limit: { type: "number" } }, required: ["conditions"] }, run: (a) => ["POST", "/v1/market/screen", { conditions: a.conditions, limit: a.limit || 50 }] },
  { name: "index_series", description: "A GQ house index series (level by date) by key.", inputSchema: { type: "object", properties: { key: { type: "string" }, from: { type: "string" } }, required: ["key"] }, run: ({ key, from }) => ["GET", `/v1/indices/${encodeURIComponent(key)}${from ? `?from=${from}` : ""}`] },
  { name: "news_search", description: "Search live titles and recent clips across News TV channels.", inputSchema: { type: "object", properties: { q: { type: "string" }, hours: { type: "number" } }, required: ["q"] }, run: ({ q, hours }) => ["GET", `/v1/newstv/search?q=${encodeURIComponent(q)}&hours=${hours || 72}`] },
];

async function call(t, args) {
  const [method, path, body] = t.run(args || {});
  const res = await fetch(BASE + path, { method, headers: { Authorization: `Token ${TOKEN}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) return { isError: true, content: [{ type: "text", text: `XRayDar ${res.status}: ${text.slice(0, 300)}` }] };
  return { content: [{ type: "text", text: `Source: GQ XRayDar ${method} ${path} (${new Date().toISOString()})\n${text}` }] };
}
const send = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", async (line) => {
  let m; try { m = JSON.parse(line); } catch { return; }
  const ok = (result) => send({ jsonrpc: "2.0", id: m.id, result });
  try {
    if (m.method === "initialize") return ok({ protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "gq-xraydar", version: "1.0.0" } });
    if (m.method === "tools/list") return ok({ tools: TOOLS.map(({ run: _run, ...t }) => t) });
    if (m.method === "tools/call") { const t = TOOLS.find((x) => x.name === m.params?.name); if (!t) return send({ jsonrpc: "2.0", id: m.id, error: { code: -32602, message: "unknown tool" } }); return ok(await call(t, m.params.arguments)); }
    if (m.id != null) send({ jsonrpc: "2.0", id: m.id, result: {} });
  } catch (e) { if (m.id != null) send({ jsonrpc: "2.0", id: m.id, error: { code: -32000, message: String(e.message).slice(0, 200) } }); }
});

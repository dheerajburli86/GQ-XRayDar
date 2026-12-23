#!/usr/bin/env node
// Local bridge to XRayDar's MCP connector, for AI apps that can only start a program on this computer (stdio).
// Apps that take an address should use https://<ta-server>/mcp directly and sign in: see docs/MCP.md.
// It passes messages through unchanged, so both ways always offer the same tools. Env: XRAYDAR_URL, XRAYDAR_TOKEN. Node 18+.
import readline from "node:readline";

const BASE = (process.env.XRAYDAR_URL || "https://ta-server-production.up.railway.app").replace(/\/+$/, ""), TOKEN = process.env.XRAYDAR_TOKEN || "";
let version = null;
const send = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const fail = (id, message) => { if (id != null) send({ jsonrpc: "2.0", id, error: { code: -32000, message } }); };

readline.createInterface({ input: process.stdin }).on("line", async (line) => {
  if (!line.trim()) return;
  let m; try { m = JSON.parse(line); } catch { return; }
  if (!TOKEN) return fail(m.id, "XRAYDAR_TOKEN is not set: make a key in XRayDar, Community > Connect AI Apps");
  try {
    const r = await fetch(`${BASE}/mcp`, { method: "POST", signal: AbortSignal.timeout(120_000), body: JSON.stringify(m),
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${TOKEN}`, ...(version ? { "mcp-protocol-version": version } : {}) } });
    if (r.status === 202) return;
    const j = await r.json().catch(() => null);
    if (j?.jsonrpc) { if (m.method === "initialize") version = j.result?.protocolVersion || null; return send(j); }
    fail(m.id, r.status === 401 ? "XRayDar did not accept this key: make a new one in XRayDar, Community > Connect AI Apps" : `XRayDar ${r.status}: ${j?.error_description || j?.error || "no answer"}`);
  } catch (e) { fail(m.id, e?.name === "TimeoutError" ? "XRayDar took too long to answer" : `could not reach XRayDar: ${String(e?.message).slice(0, 160)}`); }
});

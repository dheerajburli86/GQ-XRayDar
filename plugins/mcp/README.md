# XRayDar MCP server

Gives an MCP-capable assistant four read-only tools (stock, screen, index_series, news_search) over the `/v1` API.
Each answer starts with a `Source:` line naming the call and time, so the assistant can cite it. No maths here; no write tools.

Claude Desktop config:
```json
{ "mcpServers": { "gq-xraydar": { "command": "node", "args": ["/path/to/plugins/mcp/server.mjs"],
  "env": { "XRAYDAR_URL": "https://<ta-server>", "XRAYDAR_TOKEN": "xr_..." } } } }
```
Token scopes needed: market, indices. For chat answers written by the GQ Agent itself, use the app's agent panel.

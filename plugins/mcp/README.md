# XRayDar MCP: local bridge

Most AI apps do not need this. Give them the connector address and sign in: `https://ta-server-production.up.railway.app/mcp` (see `docs/MCP.md`).

This small program is for apps that can only start a local MCP server. It passes messages to the same connector, so the tools are the same.

```json
{ "mcpServers": { "gq-xraydar": { "command": "node", "args": ["/path/to/plugins/mcp/server.mjs"], "env": { "XRAYDAR_TOKEN": "xr_..." } } } }
```

Make the key in XRayDar: Community > Connect AI Apps.

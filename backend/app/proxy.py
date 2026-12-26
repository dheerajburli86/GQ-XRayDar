"""Passes a checked request to ta-server, which holds the features (chat, alerts, portfolios, reports, AI agent ...)."""
import re

import httpx
from fastapi import HTTPException, Request
from starlette.background import BackgroundTask
from starlette.responses import StreamingResponse

# Reachable without a login, each for a reason. Everything else under /api needs one.
PUBLIC = [(m, re.compile(p)) for m, p in (
    ("POST", r"/api/auth/(signup|phone-login)"),     # how one gets a login; limited per address
    ("GET", r"/api/avatar/[0-9a-f-]{36}"),           # <img> tags cannot send a login; ids cannot be guessed
    ("GET", r"/api/agent/status"),
    ("GET", r"/api/push/key"),                       # a public key by design
)]
LOGIN_ROUTES = re.compile(r"/api/auth/")
# Never taken from a browser: the agent's secret and the test login. The address is set here, not by the caller.
UP = ("authorization", "content-type", "accept", "accept-language", "content-length", "if-none-match", "range", "user-agent")
DOWN_DROP = {"connection", "date", "keep-alive", "transfer-encoding", "upgrade", "te", "trailer", "proxy-authenticate", "server", "x-powered-by", "set-cookie",
             "access-control-allow-origin", "access-control-allow-headers", "access-control-allow-methods", "access-control-max-age", "access-control-allow-credentials"}


def is_public(method: str, path: str) -> bool:
    return any(m == method and p.fullmatch(path) for m, p in PUBLIC)


async def forward(request: Request, client: httpx.AsyncClient, upstream: str, ip: str, max_body: int) -> StreamingResponse:
    path = request.scope["raw_path"].decode("ascii", "strict")
    if ".." in path or "//" in path or "\\" in path or re.search(r"%(2e|2f|5c|00)", path, re.I):
        raise HTTPException(400, "malformed address")
    length = request.headers.get("content-length")
    if length and (not length.isdigit() or int(length) > max_body):
        raise HTTPException(413, "request too large")

    async def body():
        seen = 0
        async for chunk in request.stream():
            seen += len(chunk)
            if seen > max_body:
                raise HTTPException(413, "request too large")
            yield chunk

    headers = {h: request.headers[h] for h in UP if h in request.headers}
    headers["accept-encoding"] = "gzip" if "gzip" in request.headers.get("accept-encoding", "") else "identity"
    headers["x-real-ip"] = ip
    query = request.scope.get("query_string", b"")
    url = httpx.URL(upstream + path, query=query) if query else httpx.URL(upstream + path)
    has_body = bool(length and length != "0") or "transfer-encoding" in request.headers
    req = client.build_request(request.method, url, headers=headers, content=body() if has_body else None, timeout=httpx.Timeout(310, connect=10))
    try:
        r = await client.send(req, stream=True)
    except httpx.TimeoutException:
        raise HTTPException(504, "this took too long; please try again") from None
    except httpx.HTTPError:
        raise HTTPException(502, "the server is restarting; try again in a moment") from None
    out = {k: v for k, v in r.headers.items() if k.lower() not in DOWN_DROP}
    return StreamingResponse(r.aiter_raw(), r.status_code, headers=out, background=BackgroundTask(r.aclose))

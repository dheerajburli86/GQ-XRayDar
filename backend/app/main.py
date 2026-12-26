"""GQ XRayDar API: the one address the dashboard talks to.

Browser -> this service -> ta-server (private network) and the market database (read only, key held here)."""
import asyncio
import json
import logging
import re
import sys
import time
import traceback
import uuid
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from starlette.datastructures import MutableHeaders
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.requests import ClientDisconnect
from starlette.responses import JSONResponse

from . import data, proxy
from .config import Settings, get_settings
from .limits import RateLimiter
from .sessions import Sessions

log = logging.getLogger("api")
SECURITY = {
    "strict-transport-security": "max-age=31536000; includeSubDomains",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    "cross-origin-resource-policy": "cross-origin",  # the dashboard is on another address and shows profile pictures from here
}
IDS = re.compile(r"/(\d+|[0-9a-f-]{36}|[^/]*[@%][^/]*|[A-Za-z0-9_-]{24,})(?=/|$)")


def setup_logs() -> None:
    h = logging.StreamHandler(sys.stdout)
    h.setFormatter(logging.Formatter("%(message)s"))
    log.handlers, log.propagate = [h], False
    log.setLevel(logging.INFO)
    for noisy in ("httpx", "httpcore", "uvicorn.access"):  # these print full addresses, search words included
        logging.getLogger(noisy).setLevel(logging.WARNING)


def where(e: BaseException) -> str:
    """File, line and function of an error, never its text: the text can hold somebody's data."""
    f = [x for x in traceback.extract_tb(e.__traceback__) if "/app/" in x.filename] or traceback.extract_tb(e.__traceback__)
    return f"{f[-1].filename.rsplit('/', 1)[-1]}:{f[-1].lineno} {f[-1].name}" if f else ""


def shape(path: str) -> str:
    return IDS.sub("/:x", path)[:160]


class Guard:
    """Outermost of our own code: address limit, security headers, one log line, and no inside of an error to the caller.
    Plain ASGI, not @app.middleware: that one puts a queue in front of every streamed answer and loses the browser's leaving."""

    def __init__(self, app, by_ip: RateLimiter, ip_of):
        self.app, self.by_ip, self.ip_of = app, by_ip, ip_of

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        rid, t0, path, status = uuid.uuid4().hex[:12], time.monotonic(), scope["path"], 0

        async def out(message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                h = MutableHeaders(scope=message)
                for k, v in SECURITY.items():
                    h[k] = v
                h.setdefault("cache-control", "no-store")
                h.setdefault("content-security-policy", "default-src 'none'; frame-ancestors 'none'")
                h["x-request-id"] = rid
            await send(message)

        try:
            if path != "/livez" and scope["method"] != "OPTIONS" and not self.by_ip.allow(self.ip_of(Request(scope))):
                await JSONResponse({"error": "too many requests; slow down", "message": "too many requests; slow down"}, 429, headers={"retry-after": "30"})(scope, receive, out)
            else:
                await self.app(scope, receive, out)
        except ClientDisconnect:
            status = 499  # the person closed the page
        except Exception as e:  # the caller gets a number to quote, never the inside of the error
            log.info(json.dumps({"id": rid, "error": type(e).__name__, "at": where(e), "path": shape(path)}))
            if status:
                raise  # half of the answer is out: break the connection, so that the browser does not take it for whole
            await JSONResponse({"error": "internal error", "message": "internal error", "id": rid}, 500)(scope, receive, out)
        finally:
            if path not in ("/livez", "/health"):
                # no address, name, email, login or search words: only what is needed to see that it works
                log.info(json.dumps({"id": rid, "m": scope["method"], "path": shape(path), "s": status, "ms": round((time.monotonic() - t0) * 1000)}))


def http_client(total: float, connections: int) -> httpx.AsyncClient:
    # retries: only when the connection itself could not be made, so nothing is ever sent twice
    return httpx.AsyncClient(transport=httpx.AsyncHTTPTransport(retries=2, limits=httpx.Limits(max_connections=connections, max_keepalive_connections=40)),
                             timeout=httpx.Timeout(total, connect=10, pool=10), follow_redirects=False, trust_env=False)


def create_app(settings: Settings | None = None, client: httpx.AsyncClient | None = None) -> FastAPI:
    s = settings or get_settings()
    setup_logs()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # separate pools: a slow database cannot use up the connections of chat and login, nor the other way round
        up, db = client or http_client(310, 300), client or http_client(60, 100)
        app.state.up, app.state.db = up, db
        app.state.sessions = Sessions(up, s.upstream_url, s.session_ttl, s.bad_login_per_min)
        app.state.cleaned = data.Cleaned(s.clean_cache)
        yield
        if client is None:
            await up.aclose()
            await db.aclose()

    app = FastAPI(title="GQ XRayDar API", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan, redirect_slashes=False)
    by_ip, by_user, logins = RateLimiter(s.ip_per_min), RateLimiter(s.user_per_min), RateLimiter(s.login_per_min)

    def ip_of(request: Request) -> str:
        real = request.headers.get("x-real-ip") if s.trust_real_ip else None
        return (real or (request.client.host if request.client else "x")).strip()[:64]

    def limit(limiter: RateLimiter, key: str) -> None:
        if not limiter.allow(key):
            raise HTTPException(429, "too many requests; slow down", headers={"retry-after": "30"})

    async def signed_in(request: Request):
        m = await request.app.state.sessions.member(request.headers.get("authorization"), ip_of(request))
        limit(by_user, m.id)
        return m

    app.add_middleware(Guard, by_ip=by_ip, ip_of=ip_of)
    # added last, so it is outermost: errors made above carry the CORS headers too
    app.add_middleware(CORSMiddleware, allow_origins=s.origins, allow_credentials=False, allow_methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
                       allow_headers=["authorization", "content-type", "accept", "prefer", "range", "range-unit", "accept-profile", "content-profile", "x-client-info", "apikey", "x-retry-count"],
                       expose_headers=["content-range", "x-request-id", "content-disposition", "retry-after"], max_age=600)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_: Request, e: StarletteHTTPException):
        return JSONResponse({"error": e.detail, "message": e.detail}, e.status_code, headers=e.headers)

    @app.exception_handler(RequestValidationError)
    async def bad(_: Request, __: RequestValidationError):
        return JSONResponse({"error": "invalid request"}, 400)

    @app.get("/livez")
    async def livez():
        return {"ok": True}

    @app.get("/health")
    async def health(request: Request):
        async def works(client: httpx.AsyncClient, url: str, **kw) -> bool:
            try:
                return (await client.get(url, timeout=8, **kw)).status_code in (200, 206)
            except httpx.HTTPError:
                return False

        st, k = request.app.state, s.data_key.get_secret_value()
        features_ok, data_ok = await asyncio.gather(works(st.up, f"{s.upstream_url}/livez"),
                                                    works(st.db, f"{s.data_url}/rest/v1/tas_calc_run?select=run_id&limit=1", headers={"apikey": k, "authorization": f"Bearer {k}"}))
        ok = features_ok and data_ok
        return JSONResponse({"ok": ok, "features": features_ok, "data": data_ok}, 200 if ok else 503)

    @app.api_route("/data/rest/v1/{path:path}", methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"])
    async def market_data(request: Request, path: str):
        m = await signed_in(request)
        return await data.read(request, request.app.state.db, s.data_url, s.data_key.get_secret_value(), path, m, request.app.state.cleaned)

    @app.api_route("/api/{path:path}", methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"])
    async def features(request: Request, path: str):
        full = f"/api/{path}"
        if proxy.LOGIN_ROUTES.match(full):
            limit(logins, ip_of(request))
        # by the address as sent, which is what ta-server will read
        if not proxy.is_public(request.method, request.scope["raw_path"].decode("ascii", "replace")):
            await signed_in(request)
        return await proxy.forward(request, request.app.state.up, s.upstream_url, ip_of(request), s.max_body)

    return app

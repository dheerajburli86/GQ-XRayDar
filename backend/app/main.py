"""GQ XRayDar API: the one address the dashboard talks to.

Browser -> this service -> ta-server (private network) and the market database (read only, key held here)."""
import json
import logging
import re
import sys
import time
import uuid
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from starlette.exceptions import HTTPException as StarletteHTTPException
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


def create_app(settings: Settings | None = None, client: httpx.AsyncClient | None = None) -> FastAPI:
    s = settings or get_settings()
    setup_logs()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        c = client or httpx.AsyncClient(limits=httpx.Limits(max_connections=300, max_keepalive_connections=60), follow_redirects=False)
        app.state.client = c
        app.state.sessions = Sessions(c, s.upstream_url, s.session_ttl)
        yield
        if client is None:
            await c.aclose()

    app = FastAPI(title="GQ XRayDar API", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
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

    @app.middleware("http")
    async def guard(request: Request, call_next):
        rid, t0 = uuid.uuid4().hex[:12], time.monotonic()
        path = request.url.path
        try:
            if path != "/livez" and request.method != "OPTIONS" and not by_ip.allow(ip_of(request)):
                res = JSONResponse({"error": "too many requests; slow down"}, 429, headers={"retry-after": "30"})
            else:
                res = await call_next(request)
        except Exception as e:  # noqa: BLE001  the caller gets a number to quote, never the inside of the error
            log.info(json.dumps({"id": rid, "error": type(e).__name__, "path": IDS.sub("/:x", path)}))
            res = JSONResponse({"error": "internal error", "id": rid}, 500)
        for k, v in SECURITY.items():
            res.headers[k] = v
        res.headers.setdefault("cache-control", "no-store")
        res.headers.setdefault("content-security-policy", "default-src 'none'; frame-ancestors 'none'")
        res.headers["x-request-id"] = rid
        if path not in ("/livez", "/health"):
            # no address, name, email, login or search words: only what is needed to see that it works
            log.info(json.dumps({"id": rid, "m": request.method, "path": IDS.sub("/:x", path), "s": res.status_code, "ms": round((time.monotonic() - t0) * 1000)}))
        return res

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
        try:
            r = await request.app.state.client.get(f"{s.upstream_url}/livez", timeout=8)
            ok = r.status_code == 200
        except httpx.HTTPError:
            ok = False
        return JSONResponse({"ok": ok}, 200 if ok else 503)

    @app.api_route("/data/rest/v1/{path:path}", methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"])
    async def market_data(request: Request, path: str):
        m = await signed_in(request)
        return await data.read(request, request.app.state.client, s.data_url, s.data_key.get_secret_value(), path, m)

    @app.api_route("/api/{path:path}", methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"])
    async def features(request: Request, path: str):
        full = f"/api/{path}"
        if proxy.LOGIN_ROUTES.match(full):
            limit(logins, ip_of(request))
        if not proxy.is_public(request.method, full):
            await signed_in(request)
        return await proxy.forward(request, request.app.state.client, s.upstream_url, ip_of(request), s.max_body)

    return app

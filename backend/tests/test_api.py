import asyncio
import base64
import gzip
import json
import time

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import data, sessions
from app.audience import POSITIONS, SCREEN_KEYS, strip
from app.config import Settings
from app.limits import RateLimiter
from app.main import create_app
from app.sessions import Sessions

KEY = "db-secret-key-123"
IN, OUT, OFF = ("Bearer " + x * 30 for x in "ixd")
ORIGIN = "https://gq-xraydar.vercel.app"


class Seen(list):
    def __init__(self):
        super().__init__()
        self.down = {}


@pytest.fixture
def ctx():
    seen = Seen()
    down = seen.down

    def handler(r: httpx.Request) -> httpx.Response:
        seen.append(r)
        if r.url.host == "ta":
            if down.get("ta"):
                raise httpx.ConnectError("no")
            a = r.headers.get("authorization", "")
            if r.url.path == "/livez":
                return httpx.Response(200, json={"ok": True})
            if r.url.path == "/api/me":
                if a == OFF:
                    return httpx.Response(403, json={"error": "disabled"})
                if a not in (IN, OUT):
                    return httpx.Response(401, json={"error": "x"})
                return httpx.Response(200, json={"id": a[-3:], "email": "p@x.com", "audience": "inhouse" if a == IN else "outside"})
            return httpx.Response(200, stream=httpx.ByteStream(json.dumps({"path": r.url.path, "q": str(r.url.query, "ascii"), "body": r.read().decode()}).encode()), headers={"set-cookie": "a=b", "access-control-allow-origin": "*"})
        if r.url.path.endswith("tas_fx"):
            return httpx.Response(400, json={"message": "role anon column secret_col", "code": "42703"})
        if r.url.path.endswith("tas_ww"):
            return httpx.Response(401, json={"message": "invalid key"})
        flat = [1] * SCREEN_KEYS
        rows = json.dumps([{"id": "a", "flat": flat, "glocom": {"code": 1}, "snap": {"score": 5, "locom": 2, "note": "now US 80 80"}}] * 50).encode()
        h = {"content-range": "0-0/1", "content-type": "application/json"}
        if r.headers.get("accept-encoding") == "gzip":
            rows, h = gzip.compress(rows), h | {"content-encoding": "gzip"}
        return httpx.Response(206, stream=httpx.ByteStream(rows), headers=h | {"content-length": str(len(rows))})

    s = Settings(upstream_url="http://ta/", data_url="https://db", data_key=KEY, app_origins=ORIGIN, login_per_min=3)
    app = create_app(s, httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c, seen


def up(seen):
    return [r for r in seen if r.url.path != "/api/me"]


@pytest.mark.parametrize("path", ["/data/rest/v1/tas_security?select=id", "/api/portfolio", "/api/docs/watchlists", "/api/me", "/api/admin/users"])
def test_nothing_without_a_login(ctx, path):
    c, seen = ctx
    assert c.get(path).status_code == 401
    assert c.get(path, headers={"authorization": "Bearer " + "z" * 40}).status_code == 401
    assert c.get(path, headers={"authorization": OFF}).status_code == 403
    assert not up(seen), "a refused request reaches nothing"


def test_data_is_read_with_our_key_and_never_shows_it(ctx):
    c, seen = ctx
    r = c.get("/data/rest/v1/tas_snapshot?select=id,flat", headers={"authorization": IN, "apikey": "browser", "origin": ORIGIN})
    q = up(seen)[0]
    assert q.headers["apikey"] == KEY and q.headers["authorization"] == f"Bearer {KEY}"
    assert r.status_code == 206 and r.headers["content-range"] == "0-0/1" and KEY not in r.text + str(r.headers)
    assert r.json()[0]["glocom"] == {"code": 1}
    assert KEY not in repr(Settings(upstream_url="http://a", data_url="http://b", data_key=KEY))


@pytest.mark.parametrize("path", ["tas_user", "tas_user_doc", "tas_api_token", "tas_message", "pg_catalog", "rpc/tas_feature_report", "tas_security/x", "TAS_SECURITY", "..%2ftas_user"])
def test_only_listed_tables(ctx, path):
    c, seen = ctx
    assert c.get(f"/data/rest/v1/{path}", headers={"authorization": IN}).status_code in (400, 404) and not up(seen)


@pytest.mark.parametrize("m", ["post", "put", "patch", "delete"])
def test_data_cannot_be_written(ctx, m):
    c, seen = ctx
    assert getattr(c, m)("/data/rest/v1/price_history", headers={"authorization": IN}).status_code == 405 and not up(seen)


def test_no_joins(ctx):
    c, seen = ctx
    for q in ("select=id,tas_user(*)", "select=id&select=*,x:tas_user(email)", "select=id,...tas_user(email)"):
        assert c.get(f"/data/rest/v1/tas_security?{q}", headers={"authorization": IN}).status_code == 400
    assert not up(seen)


def test_outside_members_get_no_glocom(ctx):
    c, seen = ctx
    h = {"authorization": OUT}
    row = c.get("/data/rest/v1/tas_snapshot?select=id,flat,glocom", headers=h).json()[0]
    assert "glocom" not in row and row["snap"] == {"score": 5, "note": ""}
    assert all(row["flat"][i] is None for i in POSITIONS) and row["flat"][0] == 1 and len(row["flat"]) == SCREEN_KEYS
    assert c.get("/data/rest/v1/tas_glocom_group?select=data", headers=h).status_code == 403
    for q in ("glocom->>code=eq.1", "order=glocom", "or=(glocom.is.null)"):
        assert c.get(f"/data/rest/v1/tas_snapshot?select=id&{q}", headers=h).status_code == 403
    assert strip({"flat": [1, 2]}) == {"flat": []}, "a row of unknown shape is withheld"


def test_database_errors_are_not_repeated(ctx):
    c, _ = ctx
    r = c.get("/data/rest/v1/tas_fx?select=a", headers={"authorization": IN})
    assert r.status_code == 400 and "secret_col" not in r.text and r.json()["code"] == "42703"


def test_forwarding(ctx):
    c, seen = ctx
    r = c.post("/api/rooms/5/messages?a=1&a=2%20b", headers={"authorization": IN, "x-ta-secret": "s", "x-dev-email": "admin@gquants.com", "x-telegram-user": "1", "x-xraydar-audience": "x", "x-real-ip": "1.2.3.4", "cookie": "k=v"}, json={"text": "hi"})
    q = up(seen)[0]
    assert r.json() == {"path": "/api/rooms/5/messages", "q": "a=1&a=2%20b", "body": '{"text":"hi"}'}
    assert not {"x-ta-secret", "x-dev-email", "x-telegram-user", "x-xraydar-audience", "cookie"} & set(q.headers) and q.headers["x-real-ip"] == "1.2.3.4"
    assert "set-cookie" not in r.headers and "access-control-allow-origin" not in r.headers


def test_encoded_paths_cannot_slip_past_the_login(ctx):
    c, seen = ctx
    for p in ("/api/avatar/..%2fme", "/api/avatar/12345678-1234-1234-1234-123456789012%2f..%2fx", "/api/./auth/signup", "/api/avatar/%2e%2e/me", "/api/auth/signup%2f..%2f..%2fdocs"):
        assert c.get(p).status_code in (400, 401, 404)
    assert not up(seen)


def test_public_routes_and_login_limit(ctx):
    c, _ = ctx
    assert c.get("/api/agent/status").status_code == 200
    assert c.get("/api/avatar/12345678-1234-1234-1234-123456789012").status_code == 200
    assert c.get("/api/auth/signup").status_code == 401  # only POST is open
    codes = [c.post("/api/auth/signup", json={}).status_code for _ in range(4)]
    assert codes[-1] == 429 and codes[0] == 200


def test_cors_headers_and_no_docs(ctx):
    c, _ = ctx
    r = c.get("/api/x", headers={"origin": ORIGIN})
    assert r.status_code == 401 and r.headers["access-control-allow-origin"] == ORIGIN
    assert "access-control-allow-origin" not in c.get("/api/x", headers={"origin": "https://evil.example"}).headers
    for h in ("strict-transport-security", "x-frame-options", "x-content-type-options", "content-security-policy", "x-request-id"):
        assert h in r.headers
    for p in ("/docs", "/redoc", "/openapi.json"):
        assert c.get(p).status_code == 404
    pre = c.options("/data/rest/v1/tas_security", headers={"origin": ORIGIN, "access-control-request-method": "GET", "access-control-request-headers": "authorization,apikey,x-client-info,accept-profile"})
    assert pre.status_code == 200


def test_star_origin_is_refused():
    with pytest.raises(ValueError):
        create_app(Settings(upstream_url="http://a", data_url="http://b", data_key="k" * 12, app_origins="*"))


def test_logs_carry_no_personal_data(ctx, capsys):
    c, _ = ctx
    c.get("/api/people/some.one@mail.com?q=private+words", headers={"authorization": IN, "x-real-ip": "9.8.7.6"})
    out = capsys.readouterr().out
    assert '"path"' in out or out == ""
    for x in ("some.one", "private", "9.8.7.6", IN[7:]):
        assert x not in out


def test_one_login_check_for_many_requests(ctx):
    c, seen = ctx
    for _ in range(5):
        c.get("/api/x", headers={"authorization": IN})
    assert sum(r.url.path == "/api/me" for r in seen) == 1


def test_body_limit(ctx):
    c, _ = ctx
    assert c.post("/api/x", headers={"authorization": IN, "content-length": "999999999"}, content=b"x").status_code == 413


def test_functions_work_the_way_supabase_js_calls_them(ctx):
    c, seen = ctx
    r = c.post("/data/rest/v1/rpc/tas_holders", headers={"authorization": IN, "content-profile": "public"}, json={"a": 1})
    assert r.status_code == 206 and up(seen)[0].content == b'{"a":1}'
    assert c.post("/data/rest/v1/rpc/tas_holders", headers={"authorization": IN, "content-profile": "auth"}, json={}).status_code == 400


def test_the_browser_gets_packed_answers(ctx):
    c, _ = ctx
    for who in (IN, OUT):
        r = c.get("/data/rest/v1/tas_snapshot?select=id,flat", headers={"authorization": who, "accept-encoding": "gzip"})
        assert r.headers["content-encoding"] == "gzip" and int(r.headers["content-length"]) < 2000 < len(r.content) and len(r.json()) == 50
        r = c.get("/data/rest/v1/tas_snapshot?select=id,flat", headers={"authorization": who, "accept-encoding": "identity"})
        assert "content-encoding" not in r.headers and len(r.json()) == 50


@pytest.mark.parametrize("q", ["select=x:glocom", "select=glocom->>code", "select=x:flat", "select=flat->17", "select=id&flat->17=gt.1", "select=id&order=flat->17", "select=id&or=(flat->17.gt.1)", "select=snap->locom->>x"])
def test_outside_members_cannot_rename_or_take_apart(ctx, q):
    c, seen = ctx
    assert c.get(f"/data/rest/v1/tas_snapshot?{q}", headers={"authorization": OUT}).status_code == 403 and not up(seen)
    assert c.get(f"/data/rest/v1/tas_snapshot?{q}", headers={"authorization": IN}).status_code == 206


def test_only_json_can_be_asked_for(ctx):
    c, seen = ctx
    c.get("/data/rest/v1/tas_security?select=id", headers={"authorization": OUT, "accept": "text/csv", "prefer": "count=exact, tx=rollback"})
    assert up(seen)[0].headers["accept"] == "application/json" and up(seen)[0].headers["prefer"] == "count=exact"


def test_a_refused_database_key_does_not_sign_the_person_out(ctx):
    c, _ = ctx
    assert c.get("/data/rest/v1/tas_ww?select=a", headers={"authorization": IN}).status_code == 502


def test_an_old_login_is_asked_about_once(ctx):
    c, seen = ctx
    assert {c.get("/api/x", headers={"authorization": "Bearer " + "q" * 40}).status_code for _ in range(20)} == {401}
    assert len(seen) == 1


def test_guessing_logins_is_stopped(ctx):
    c, seen = ctx
    codes = [c.get("/api/x", headers={"authorization": f"Bearer {i:040d}", "x-real-ip": "6.6.6.6"}).status_code for i in range(130)]
    assert codes[0] == 401 and codes[-1] == 429 and len(seen) == 120
    assert c.get("/api/x", headers={"authorization": IN, "x-real-ip": "7.7.7.7"}).status_code == 200


def jwt(left):
    part = base64.urlsafe_b64encode(json.dumps({"exp": time.time() + left}).encode()).decode().rstrip("=")
    return f"h{'x' * 20}.{part}.sig"


def test_market_data_keeps_working_while_ta_server_restarts():
    state = {"up": True}

    def handler(r):
        if not state["up"]:
            raise httpx.ConnectError("no")
        return httpx.Response(200, json={"id": "1", "audience": "inhouse"})

    async def go():
        now = [1000.0]
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as c:
            s = Sessions(c, "http://ta", 60)
            long, short = "Bearer " + jwt(3600), "Bearer " + jwt(30)
            await s.member(long, "a")
            await s.member(short, "a")
            state["up"] = False
            sessions.time = type("T", (), {"monotonic": staticmethod(lambda: now[0]), "time": staticmethod(time.time)})
            base = time.monotonic()
            try:
                now[0] = base + 200
                assert (await s.member(long, "a")).id == "1"
                with pytest.raises(HTTPException) as e:  # its own end has passed: never longer than that
                    await s.member(short, "a")
                assert e.value.status_code == 503
                now[0] = base + 400
                with pytest.raises(HTTPException):
                    await s.member(long, "a")
            finally:
                sessions.time = time
    asyncio.run(go())


def test_nobody_new_gets_in_while_ta_server_is_down(ctx):
    c, seen = ctx
    seen.down["ta"] = True
    assert c.get("/data/rest/v1/tas_security?select=id", headers={"authorization": IN}).status_code == 503
    assert not [r for r in seen if r.url.host == "db"]
    assert c.get("/health").json() == {"ok": False, "features": False, "data": True}


def test_limiter_slides():
    t = [0.0]
    r = RateLimiter(10, 60, lambda: t[0])
    assert [r.allow("a") for _ in range(11)] == [True] * 10 + [False]
    t[0] = 61
    assert sum(r.allow("a") for _ in range(20)) <= 1  # the full minute before still counts
    t[0] = 95
    assert sum(r.allow("a") for _ in range(20)) in range(3, 7)
    t[0] = 400
    assert r.allow("b") and list(r.hits) == ["b"]


def test_cleaned_pages_are_kept_within_bounds():
    k = data.Cleaned(100)
    for i in range(20):
        k.put(bytes([i]), b"x" * 20)
    assert k.size <= 100 and len(k.kept) == 5 and k.get(bytes([19])) and not k.get(bytes([0]))
    k.put(b"big", b"x" * 60)
    assert k.get(b"big") is None


def test_an_empty_key_does_not_start():
    with pytest.raises(ValueError):
        Settings(upstream_url="http://a", data_url="http://b", data_key="", app_origins="")

import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.audience import POSITIONS, SCREEN_KEYS, strip
from app.config import Settings
from app.main import create_app

KEY = "db-secret-key-123"
IN, OUT, OFF = ("Bearer " + x * 30 for x in "ixd")
ORIGIN = "https://gq-xraydar.vercel.app"


@pytest.fixture
def ctx():
    seen = []

    def handler(r: httpx.Request) -> httpx.Response:
        seen.append(r)
        if r.url.host == "ta":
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
        flat = [1] * SCREEN_KEYS
        return httpx.Response(206, json=[{"id": "a", "flat": flat, "glocom": {"code": 1}, "snap": {"score": 5, "locom": 2}}], headers={"content-range": "0-0/1"})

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
    assert "glocom" not in row and row["snap"] == {"score": 5}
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
    for p in ("/api/avatar/..%2fme", "/api/avatar/%2e%2e/me", "/api/auth/signup%2f..%2f..%2fdocs"):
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
        create_app(Settings(upstream_url="http://a", data_url="http://b", data_key="k", app_origins="*"))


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

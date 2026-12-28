"""Read-only market data for signed-in members. The browser asks here instead of the database, so it needs no database key.

Only the tables and functions the dashboard uses can be read; nothing can be written; joins to other tables are refused."""
import gzip
import hashlib
import re
from collections import OrderedDict

import httpx
from fastapi import HTTPException, Request, Response
from starlette.concurrency import run_in_threadpool

from .audience import names_glocom, strip_json
from .proxy import Relay
from .sessions import Member

TABLES = frozenset("""
etf_performance fundamentals india_delivery_daily instruments price_history
tas_backtest tas_breadth tas_calc_run tas_corporate_action tas_data_issue tas_deal tas_etf_aum tas_etf_info tas_eti_change
tas_eti_characteristic tas_event tas_events tas_ewcw tas_extra_series tas_face_value tas_fii_dii tas_filing tas_fo_chain
tas_fo_day tas_fo_market tas_fo_stats tas_fx tas_glocom_group tas_gp_series tas_history_import tas_index tas_index_revision
tas_index_set tas_index_values tas_insider tas_ipo tas_macro_breadth tas_macro_index tas_macro_point tas_membership tas_mf_nav
tas_mf_scheme tas_mf_split tas_pledge tas_price_repair tas_promoter tas_regime tas_revenue_mix tas_rotation tas_sast
tas_security tas_snapshot tas_ww tas_xasset
""".split())
FUNCTIONS = frozenset("tas_bars tas_holder_changes tas_holders tas_results_expected tas_results_since tas_row_extras".split())
INHOUSE_TABLES = frozenset({"tas_glocom_group"})
MAY_CARRY_GLOCOM = frozenset({"tas_snapshot", "tas_events", "tas_extra_series"})
ACCEPT = {"application/json", "application/vnd.pgrst.object+json", "application/vnd.pgrst.object+json;nulls=stripped"}
PREFER = re.compile(r"(count=(exact|planned|estimated)|return=representation)")
PASS_UP = ("range", "range-unit", "content-type")
PASS_DOWN = ("content-type", "content-range", "content-encoding", "content-length", "range-unit", "preference-applied")
MAX_CLEANED = 40_000_000  # bytes unpacked; a page of 1,000 screen rows is about 5 MB


def check_query(params: list[tuple[str, str]], member: Member, name: str) -> None:
    for k, v in params:
        # select=a,other_table(*) would read a second table through this one
        if k in ("select", "columns") and "(" in v:
            raise HTTPException(400, "joins are not available here")
        if not member.outside:
            continue
        # filtering or sorting by a hidden column tells its value
        if k != "select" and (names_glocom(k) or (k in ("order", "or", "and", "not.or", "not.and") and names_glocom(v))):
            raise HTTPException(403, "in-house members only")
        # hidden parts are found by their name and place: a renamed column (x:glocom) or a part taken out of one (glocom->>code, flat->17) has neither
        if name in MAY_CARRY_GLOCOM and ("->" in k or "->" in v or (k == "select" and ":" in v)):
            raise HTTPException(403, "in-house members only")


class Cleaned:
    """Cleaned pages, by the fingerprint of what the database sent. Every outside member reads the same pages, so each is cleaned once; the database
    is still asked every time, so nothing old is ever shown."""

    def __init__(self, max_bytes: int):
        self.max, self.size, self.kept = max_bytes, 0, OrderedDict()

    def get(self, key: bytes) -> bytes | None:
        v = self.kept.get(key)
        if v is not None:
            self.kept.move_to_end(key)
        return v

    def put(self, key: bytes, v: bytes) -> None:
        if key in self.kept or len(v) > self.max // 4:
            return
        self.kept[key] = v
        self.size += len(v)
        while self.size > self.max:
            self.size -= len(self.kept.popitem(last=False)[1])


def clean(raw: bytes) -> bytes:
    return gzip.compress(strip_json(raw), 5, mtime=0)


async def read(request: Request, client: httpx.AsyncClient, url: str, key: str, path: str, member: Member, cleaned: Cleaned) -> Response:
    is_fn = path.startswith("rpc/")
    name = path[4:] if is_fn else path
    if not re.fullmatch(r"[a-z][a-z0-9_]{0,62}", name) or name not in (FUNCTIONS if is_fn else TABLES):
        raise HTTPException(404, "not found")
    if request.method not in (("GET", "HEAD", "POST") if is_fn else ("GET", "HEAD")):
        raise HTTPException(405, "read only")
    if member.outside and name in INHOUSE_TABLES:
        raise HTTPException(403, "in-house members only")
    params = request.query_params.multi_items()
    check_query(params, member, name)
    if any(request.headers.get(h, "public") != "public" for h in ("accept-profile", "content-profile")):
        raise HTTPException(400, "not available")
    body = b""
    if request.method == "POST":
        async for chunk in request.stream():
            body += chunk
            if len(body) > 200_000:
                raise HTTPException(413, "request too large")
    headers = {h: request.headers[h] for h in PASS_UP if h in request.headers}
    accept = request.headers.get("accept", "").replace(" ", "")
    prefer = [p for p in request.headers.get("prefer", "").replace(" ", "").split(",") if PREFER.fullmatch(p)]
    if prefer:
        headers["prefer"] = ",".join(prefer)
    gzip_ok = "gzip" in request.headers.get("accept-encoding", "")
    to_clean = member.outside and name in MAY_CARRY_GLOCOM and request.method != "HEAD"
    headers |= {"apikey": key, "authorization": f"Bearer {key}", "accept": accept if accept in ACCEPT else "application/json",
                "accept-encoding": "gzip" if gzip_ok or to_clean else "identity"}
    req = client.build_request(request.method, f"{url}/rest/v1/{path}", params=params, headers=headers, content=body or None)
    try:
        r = await client.send(req, stream=True)
    except httpx.PoolTimeout:
        raise HTTPException(503, "the server is busy; try again in a moment", headers={"retry-after": "5"}) from None
    except httpx.TimeoutException:
        raise HTTPException(504, "the database took too long; try again") from None
    except httpx.HTTPError:
        raise HTTPException(502, "the database did not answer; try again") from None
    if r.status_code >= 400:
        # the database's own words can name columns and roles: the page only needs the status and code
        code = ""
        try:
            await r.aread()
            code = re.sub("[^A-Za-z0-9]", "", str(r.json().get("code", "")))[:12]
        except (ValueError, AttributeError, httpx.HTTPError):
            pass
        finally:
            await r.aclose()
        # a refused key is our fault, not the person's login: a 401 here would sign them out
        status = 502 if r.status_code in (401, 403) else r.status_code
        words = "the database took too long; try again" if code == "57014" else "the data could not be read" + ("; try again" if status >= 500 else "")
        return Response(f'{{"message":"{words}","code":"{code}"}}', status, media_type="application/json")
    out = {h: r.headers[h] for h in PASS_DOWN if h in r.headers} | {"vary": "accept-encoding"}
    if not to_clean:
        # passed on as it arrives, still packed: the page's start is about 150 MB unpacked
        return Relay(r, out)
    raw = bytearray()
    try:
        async for chunk in r.aiter_bytes():
            raw += chunk
            if len(raw) > MAX_CLEANED:
                raise HTTPException(413, "too much at once; ask for fewer rows")
    except httpx.HTTPError:
        raise HTTPException(502, "the database did not answer; try again") from None
    finally:
        await r.aclose()
    mark = hashlib.sha256(raw).digest()
    packed = cleaned.get(mark)
    if packed is None:
        packed = await run_in_threadpool(clean, bytes(raw)) if raw else b""
        cleaned.put(mark, packed)
    out = {h: v for h, v in out.items() if h not in ("content-encoding", "content-length")}
    if not packed:
        return Response(b"", r.status_code, headers=out)
    if gzip_ok:
        return Response(packed, r.status_code, headers=out | {"content-encoding": "gzip"})
    return Response(await run_in_threadpool(gzip.decompress, packed), r.status_code, headers=out)

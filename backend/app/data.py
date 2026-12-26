"""Read-only market data for signed-in members. The browser asks here instead of the database, so it needs no database key.

Only the tables and functions the dashboard uses can be read; nothing can be written; joins to other tables are refused."""
import re

import httpx
from fastapi import HTTPException, Request, Response
from starlette.concurrency import run_in_threadpool

from .audience import names_glocom, strip_json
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
FUNCTIONS = frozenset("tas_holder_changes tas_holders tas_results_expected tas_results_since tas_row_extras".split())
INHOUSE_TABLES = frozenset({"tas_glocom_group"})
MAY_CARRY_GLOCOM = frozenset({"tas_snapshot", "tas_events", "tas_extra_series"})
PASS_UP = ("accept", "prefer", "range", "range-unit", "content-type", "accept-profile")
PASS_DOWN = ("content-type", "content-range", "range-unit", "preference-applied")


def check_query(params: list[tuple[str, str]], member: Member) -> None:
    for k, v in params:
        # select=a,other_table(*) would read a second table through this one
        if k in ("select", "columns") and "(" in v:
            raise HTTPException(400, "joins are not available here")
        # filtering or sorting by a hidden column tells its value
        if member.outside and k != "select" and (names_glocom(k) or (k in ("order", "or", "and", "not.or", "not.and") and names_glocom(v))):
            raise HTTPException(403, "in-house members only")


async def read(request: Request, client: httpx.AsyncClient, url: str, key: str, path: str, member: Member) -> Response:
    is_fn = path.startswith("rpc/")
    name = path[4:] if is_fn else path
    if not re.fullmatch(r"[a-z][a-z0-9_]{0,62}", name) or name not in (FUNCTIONS if is_fn else TABLES):
        raise HTTPException(404, "not found")
    if request.method not in (("GET", "HEAD", "POST") if is_fn else ("GET", "HEAD")):
        raise HTTPException(405, "read only")
    if member.outside and name in INHOUSE_TABLES:
        raise HTTPException(403, "in-house members only")
    params = request.query_params.multi_items()
    check_query(params, member)
    if any(h in request.headers for h in ("content-profile",)) or request.headers.get("accept-profile", "public") != "public":
        raise HTTPException(400, "not available")
    body = b""
    if request.method == "POST":
        async for chunk in request.stream():
            body += chunk
            if len(body) > 200_000:
                raise HTTPException(413, "request too large")
    headers = {h: request.headers[h] for h in PASS_UP if h in request.headers}
    headers |= {"apikey": key, "authorization": f"Bearer {key}", "accept-encoding": "gzip"}
    try:
        r = await client.request(request.method, f"{url}/rest/v1/{path}", params=params, headers=headers, content=body or None, timeout=60)
    except httpx.HTTPError:
        raise HTTPException(502, "the database did not answer; try again") from None
    out = r.content
    if r.status_code >= 400:
        # the database's own words can name columns and roles: the page only needs the status and code
        code = ""
        try:
            code = str(r.json().get("code", ""))[:12]
        except (ValueError, AttributeError):
            pass
        return Response(f'{{"message":"the data could not be read","code":"{re.sub("[^A-Za-z0-9]", "", code)}"}}', r.status_code, media_type="application/json")
    if member.outside and name in MAY_CARRY_GLOCOM and out:
        out = await run_in_threadpool(strip_json, out)
    return Response(out, r.status_code, headers={h: r.headers[h] for h in PASS_DOWN if h in r.headers})

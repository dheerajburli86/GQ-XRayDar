"""Who is calling. ta-server's /api/me is the one place that knows (login valid, account not disabled, in-house or outside)."""
import asyncio
import hashlib
import time
from dataclasses import dataclass

import httpx
from fastapi import HTTPException


@dataclass(frozen=True)
class Member:
    id: str
    audience: str

    @property
    def outside(self) -> bool:
        return self.audience != "inhouse"


class Sessions:
    def __init__(self, client: httpx.AsyncClient, upstream: str, ttl: int):
        self.client, self.upstream, self.ttl = client, upstream, ttl
        self.cache: dict[str, tuple[float, Member]] = {}
        self.waiting: dict[str, asyncio.Task] = {}

    async def _ask(self, token: str, ip: str) -> Member:
        try:
            r = await self.client.get(f"{self.upstream}/api/me", headers={"authorization": f"Bearer {token}", "x-real-ip": ip}, timeout=20)
        except httpx.HTTPError:
            raise HTTPException(503, "could not verify the login right now; try again in a moment") from None
        if r.status_code in (401, 403):
            raise HTTPException(r.status_code, "sign in again" if r.status_code == 401 else "this account may not use the app")
        if r.status_code != 200:
            raise HTTPException(503, "could not verify the login right now; try again in a moment")
        me = r.json()
        return Member(str(me["id"]), "inhouse" if me.get("audience") == "inhouse" else "outside")

    async def member(self, authorization: str | None, ip: str) -> Member:
        if not authorization or not authorization.startswith("Bearer ") or not 20 < len(authorization) < 8000:
            raise HTTPException(401, "sign in required")
        token = authorization[7:]
        key = hashlib.sha256(token.encode()).hexdigest()  # the token itself is never kept
        hit = self.cache.get(key)
        if hit and hit[0] > time.monotonic():
            return hit[1]
        # the page starts with many requests at once: they share one check
        task = self.waiting.get(key)
        if not task:
            task = asyncio.create_task(self._ask(token, ip))
            self.waiting[key] = task
            task.add_done_callback(lambda t: (self.waiting.pop(key, None), t.cancelled() or t.exception()))
        m = await asyncio.shield(task)
        if len(self.cache) > 5000:
            now = time.monotonic()
            self.cache = {k: v for k, v in self.cache.items() if v[0] > now}
        self.cache[key] = (time.monotonic() + self.ttl, m)
        return m

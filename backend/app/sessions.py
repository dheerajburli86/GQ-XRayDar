"""Who is calling. ta-server's /api/me is the one place that knows (login valid, account not disabled, in-house or outside)."""
import asyncio
import base64
import hashlib
import json
import time
from dataclasses import dataclass

import httpx
from fastapi import HTTPException

from .limits import RateLimiter

REFUSED_TTL = 15   # seconds a refused login is remembered, so a page opening with an old login asks once and not 150 times
GRACE = 300        # while ta-server restarts (every push), a login checked in the last minutes keeps working


@dataclass(frozen=True)
class Member:
    id: str
    audience: str

    @property
    def outside(self) -> bool:
        return self.audience != "inhouse"


@dataclass(frozen=True)
class Seen:
    fresh: float                 # trusted without asking until then
    grace: float                 # trusted when ta-server cannot be asked until then
    member: Member | None = None
    refused: int = 0


class Unavailable(Exception):
    pass


def seconds_left(token: str) -> float:
    """What the login itself says about its end. Read only to trust it for LESS time: ta-server checks the signature."""
    try:
        part = token.split(".")[1]
        exp = json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))["exp"]
        return max(0.0, float(exp) - time.time())
    except (IndexError, KeyError, ValueError, TypeError):
        return 0.0


def refusal(status: int) -> HTTPException:
    return HTTPException(status, "sign in again" if status == 401 else "this account may not use the app")


class Sessions:
    def __init__(self, client: httpx.AsyncClient, upstream: str, ttl: int, bad_per_min: int = 120):
        self.client, self.upstream, self.ttl = client, upstream, ttl
        self.cache: dict[str, Seen] = {}
        self.waiting: dict[str, asyncio.Task] = {}
        self.bad = RateLimiter(bad_per_min)

    async def _ask(self, token: str, key: str, ip: str) -> Seen:
        try:
            r = await self.client.get(f"{self.upstream}/api/me", headers={"authorization": f"Bearer {token}", "x-real-ip": ip}, timeout=20)
        except httpx.HTTPError as e:
            raise Unavailable from e
        now = time.monotonic()
        if r.status_code in (401, 403):
            self.bad.allow(ip)
            seen = Seen(now + REFUSED_TTL, 0, None, r.status_code)
        elif r.status_code == 429:
            raise HTTPException(429, "too many requests; slow down", headers={"retry-after": "30"})
        elif r.status_code != 200:
            raise Unavailable
        else:
            try:
                me = r.json()
                member = Member(str(me["id"]), "inhouse" if me.get("audience") == "inhouse" else "outside")
            except (ValueError, KeyError, TypeError, AttributeError) as e:
                raise Unavailable from e
            left = seconds_left(token)
            seen = Seen(now + (min(self.ttl, left) if left else self.ttl), now + min(self.ttl + GRACE, left), member)
        if len(self.cache) > 5000:
            self.cache = {k: v for k, v in self.cache.items() if max(v.fresh, v.grace) > now}
        self.cache[key] = seen
        return seen

    async def member(self, authorization: str | None, ip: str) -> Member:
        if not authorization or not authorization.startswith("Bearer ") or not 20 < len(authorization) < 8000:
            raise HTTPException(401, "sign in required")
        token = authorization[7:]
        key = hashlib.sha256(token.encode()).hexdigest()  # the token itself is never kept
        seen = self.cache.get(key)
        if not seen or seen.fresh <= time.monotonic():
            if not (seen and seen.member) and self.bad.full(ip):
                raise HTTPException(429, "too many refused logins from this address; wait a minute", headers={"retry-after": "60"})
            # the page starts with many requests at once: they share one check
            task = self.waiting.get(key)
            if not task:
                task = asyncio.create_task(self._ask(token, key, ip))
                self.waiting[key] = task
                task.add_done_callback(lambda t: (self.waiting.pop(key, None), t.cancelled() or t.exception()))
            try:
                seen = await asyncio.shield(task)
            except Unavailable:
                if not (seen and seen.member and seen.grace > time.monotonic()):
                    raise HTTPException(503, "could not verify the login right now; try again in a moment", headers={"retry-after": "5"}) from None
        if not seen.member:
            raise refusal(seen.refused)
        return seen.member

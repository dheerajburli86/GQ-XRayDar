"""Requests per minute, per key. Kept in memory: run ONE replica, or move this to Redis first."""
import time
from collections import deque


class RateLimiter:
    def __init__(self, per_min: int, window: float = 60.0, clock=time.monotonic):
        self.per_min, self.window, self.clock = per_min, window, clock
        self.hits: dict[str, deque] = {}
        self.swept = clock()

    def allow(self, key: str) -> bool:
        now = self.clock()
        if now - self.swept > self.window * 2 or len(self.hits) > 20_000:
            self.swept = now
            self.hits = {k: q for k, q in self.hits.items() if q and now - q[-1] < self.window}
        q = self.hits.setdefault(key, deque())
        while q and now - q[0] >= self.window:
            q.popleft()
        if len(q) >= self.per_min:
            return False
        q.append(now)
        return True

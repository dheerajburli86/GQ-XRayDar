"""Requests per minute, per key. Kept in memory: run ONE replica, or move this to Redis first."""
import time


class RateLimiter:
    """Sliding window from two counters per key: constant memory, whatever the limit is."""

    def __init__(self, per_min: int, window: float = 60.0, clock=time.monotonic):
        self.per_min, self.window, self.clock = per_min, window, clock
        self.hits: dict[str, list] = {}  # key -> [window number, hits now, hits in the window before]
        self.swept = clock()

    def _row(self, key: str) -> tuple[list, float]:
        now = self.clock()
        n = int(now // self.window)
        if now - self.swept > self.window:
            self.swept = now
            self.hits = {k: r for k, r in self.hits.items() if r[0] >= n - 1}
        row = self.hits.setdefault(key, [n, 0, 0])
        if row[0] != n:
            row[2] = row[1] if row[0] == n - 1 else 0
            row[0], row[1] = n, 0
        return row, 1 - (now % self.window) / self.window

    def full(self, key: str) -> bool:
        row, left = self._row(key)
        return row[1] + row[2] * left >= self.per_min

    def allow(self, key: str) -> bool:
        if self.full(key):
            return False
        self._row(key)[0][1] += 1
        return True

from collections import defaultdict, deque
import logging
from threading import Lock
import time

from app.core.config import get_settings

logger = logging.getLogger("navicane.ratelimit")


class SlidingWindowRateLimiter:
    """In-memory sliding-window rate limiter (fallback when Redis is unavailable)."""

    def __init__(self, max_requests: int = 30, window_seconds: int = 60) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            q = self._hits[key]
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= self.max_requests:
                return False
            q.append(now)
            return True

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


class RedisBackedRateLimiter:
    """
    Uses Redis INCR + EXPIRE when Redis is reachable; safely falls back to
    in-memory SlidingWindowRateLimiter when Redis is unavailable (documented
    single-process fallback).
    """

    def __init__(self, redis_url: str | None = None, max_requests: int = 30, window_seconds: int = 60) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._fallback = SlidingWindowRateLimiter(max_requests=max_requests, window_seconds=window_seconds)
        self._redis = None
        self._warned = False
        if redis_url:
            try:
                import redis
                self._redis = redis.Redis.from_url(redis_url, socket_connect_timeout=0.5, socket_timeout=0.5)
            except Exception:
                self._redis = None

    def allow(self, key: str) -> bool:
        if self._redis is not None:
            try:
                rkey = f"navicane:rl:{key}"
                count = self._redis.incr(rkey)
                if count == 1:
                    self._redis.expire(rkey, self.window_seconds)
                self._degraded = False
                return int(count) <= self.max_requests
            except Exception:
                self._degraded = True
                if not self._warned:
                    logger.warning("Redis unavailable for rate limiting; using in-process fallback")
                    self._warned = True
        else:
            self._degraded = True
        return self._fallback.allow(key)

    def status(self) -> dict[str, str]:
        if self._redis is not None and not getattr(self, "_degraded", False):
            return {"mode": "redis"}
        return {"mode": "degraded_in_memory"}

    def reset(self) -> None:
        self._fallback.reset()


auth_rate_limiter = RedisBackedRateLimiter(redis_url=get_settings().redis_url, max_requests=30, window_seconds=60)

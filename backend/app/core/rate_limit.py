from collections import deque
from collections.abc import Callable
import math
from threading import Lock
import time

from fastapi import HTTPException, Request, status


def get_client_ip(request: Request) -> str:
    """Извлекает IP-адрес клиента с учётом X-Forwarded-For за обратным прокси Render."""
    forwarded_for = request.headers.get("x-forwarded-for")
    if forwarded_for:
        first_ip = forwarded_for.split(",", 1)[0].strip()
        if first_ip:
            return first_ip

    real_ip = request.headers.get("x-real-ip")
    if real_ip and real_ip.strip():
        return real_ip.strip()

    if request.client and request.client.host:
        return request.client.host

    return "unknown"


class SlidingWindowRateLimiter:
    """Компактный потокобезопасный in-memory rate limiter по скользящему окну."""

    def __init__(
        self,
        max_requests: int,
        window_seconds: int = 60,
        max_keys: int = 4096,
    ) -> None:
        if max_requests <= 0 or window_seconds <= 0:
            raise ValueError("Лимит запросов и длительность окна должны быть положительными.")
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self._buckets: dict[str, deque[float]] = {}
        self._lock = Lock()

    def _prune_stale_keys(self, cutoff: float) -> None:
        stale_keys: list[str] = []
        for ip, timestamps in self._buckets.items():
            while timestamps and timestamps[0] <= cutoff:
                timestamps.popleft()
            if not timestamps:
                stale_keys.append(ip)
        for ip in stale_keys:
            del self._buckets[ip]

    def check(self, key: str) -> None:
        now = time.monotonic()
        cutoff = now - self.window_seconds

        with self._lock:
            if len(self._buckets) > self.max_keys:
                self._prune_stale_keys(cutoff)

            timestamps = self._buckets.get(key)
            if timestamps is None:
                timestamps = deque()
                self._buckets[key] = timestamps
            else:
                while timestamps and timestamps[0] <= cutoff:
                    timestamps.popleft()

            if len(timestamps) >= self.max_requests:
                retry_after = max(1, math.ceil(self.window_seconds - (now - timestamps[0])))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Слишком много запросов. Повторите попытку через {retry_after} сек.",
                    headers={"Retry-After": str(retry_after)},
                )

            timestamps.append(now)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()

    def __call__(self, request: Request) -> None:
        self.check(get_client_ip(request))


def create_rate_limit(
    *,
    max_requests: int,
    window_seconds: int = 60,
) -> Callable[[Request], None]:
    """Создаёт FastAPI-зависимость с ограничением числа запросов с одного IP."""
    limiter = SlidingWindowRateLimiter(
        max_requests=max_requests,
        window_seconds=window_seconds,
    )
    return limiter


auth_rate_limit = create_rate_limit(max_requests=20, window_seconds=60)
public_confirm_rate_limit = create_rate_limit(max_requests=10, window_seconds=60)

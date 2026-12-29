from __future__ import annotations

import threading
import time
from typing import Any, Callable, TypeVar

T = TypeVar("T")


class TTLCache:
    """Caché ligero en memoria con expiración TTL, límite de entradas e invalidación por prefijo."""

    def __init__(self, *, max_entries: int = 256) -> None:
        self._lock = threading.RLock()
        self._store: dict[str, tuple[float, Any]] = {}
        self._max_entries = max(16, max_entries)

    def get(self, key: str) -> Any | None:
        now = time.monotonic()
        with self._lock:
            item = self._store.get(key)
            if item is None:
                return None
            expires_at, val = item
            if now >= expires_at:
                self._store.pop(key, None)
                return None
            return val

    def set(self, key: str, value: Any, ttl_seconds: float) -> Any:
        expires_at = time.monotonic() + max(1.0, ttl_seconds)
        with self._lock:
            if len(self._store) >= self._max_entries and key not in self._store:
                self._evict_expired_or_oldest()
            self._store[key] = (expires_at, value)
        return value

    def get_or_set(self, key: str, ttl_seconds: float, factory: Callable[[], T]) -> T:
        cached = self.get(key)
        if cached is not None:
            return cached
        val = factory()
        self.set(key, val, ttl_seconds)
        return val

    def invalidate_prefix(self, prefix: str) -> int:
        with self._lock:
            keys = [k for k in self._store if k.startswith(prefix)]
            for k in keys:
                self._store.pop(k, None)
            return len(keys)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()

    @property
    def size(self) -> int:
        with self._lock:
            return len(self._store)

    def _evict_expired_or_oldest(self) -> None:
        now = time.monotonic()
        expired = [k for k, (exp, _) in self._store.items() if now >= exp]
        for k in expired:
            self._store.pop(k, None)
        if len(self._store) >= self._max_entries:
            oldest_key = min(self._store.items(), key=lambda kv: kv[1][0])[0]
            self._store.pop(oldest_key, None)


# Instancias compartidas por dominio
bcv_cache = TTLCache(max_entries=16)
catalog_cache = TTLCache(max_entries=64)
dashboard_cache = TTLCache(max_entries=128)


def invalidate_dashboard_cache() -> None:
    dashboard_cache.clear()


def invalidate_catalog_cache() -> None:
    catalog_cache.clear()
    dashboard_cache.clear()

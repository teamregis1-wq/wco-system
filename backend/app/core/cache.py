"""Tiny in-process TTL cache for expensive read endpoints.

The GIS analytics (Gi* hotspots, KDE grid, summary) recompute from the full
database on every request. Results only change when establishment or WCO data
changes, so we cache them and invalidate on any write.

Keys starting with "gis:" are dropped by ``invalidate_gis_cache`` (called on
every establishment / WCO write); the Collector Finder uses "gis:collector:..."
so data edits invalidate its rankings too.
"""
from __future__ import annotations

import time
from typing import Any

_TTL_SECONDS = 300  # default safety net; writes invalidate explicitly

# key -> (stored_at monotonic seconds, value, ttl seconds)
_store: dict[str, tuple[float, Any, float]] = {}


def cache_get(key: str) -> Any | None:
    entry = _store.get(key)
    if entry is None:
        return None
    ts, value, ttl = entry
    if time.monotonic() - ts > ttl:
        _store.pop(key, None)
        return None
    return value


def cache_set(key: str, value: Any, ttl: float | None = None) -> None:
    """Store a value; ``ttl`` (seconds) overrides the default for this entry."""
    _store[key] = (time.monotonic(), value, _TTL_SECONDS if ttl is None else float(ttl))


def invalidate_gis_cache() -> None:
    """Drop all cached GIS results. Call after any establishment/WCO write."""
    for key in list(_store):
        if key.startswith("gis:"):
            _store.pop(key, None)

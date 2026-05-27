"""In-process async pub-sub for real-time SSE fan-out.

Topics are arbitrary strings — in practice the project-scoped
`project:{pid}:budget-lines` / `project:{pid}:entries` channels.

LIMITATION: works inside a single uvicorn worker process. If we ever
scale to multiple workers, swap this implementation for a Redis
pub-sub backend; the public API (subscribe / unsubscribe / publish)
stays the same.
"""
from __future__ import annotations

import asyncio
import logging
from collections import defaultdict
from typing import Any

logger = logging.getLogger(__name__)


class RealtimeBus:
    # topic -> set of subscriber queues
    _topics: dict[str, set[asyncio.Queue]] = defaultdict(set)
    _lock = asyncio.Lock()

    @classmethod
    def subscribe(cls, topic: str) -> asyncio.Queue:
        """Register a new subscriber. The caller must `unsubscribe` on
        disconnect — queues are unbounded so a stuck consumer would leak."""
        q: asyncio.Queue = asyncio.Queue(maxsize=256)
        cls._topics[topic].add(q)
        return q

    @classmethod
    def unsubscribe(cls, topic: str, q: asyncio.Queue) -> None:
        cls._topics.get(topic, set()).discard(q)
        if topic in cls._topics and not cls._topics[topic]:
            cls._topics.pop(topic, None)

    @classmethod
    async def publish(cls, topic: str, event: dict[str, Any]) -> None:
        """Fan-out a single event to every subscriber on this topic.

        Each subscriber gets its own copy; slow consumers don't block
        the publisher (we drop the event for that consumer if its queue
        is full, with a warning).
        """
        subs = list(cls._topics.get(topic, ()))
        for q in subs:
            try:
                q.put_nowait(event)
            except asyncio.QueueFull:
                logger.warning("realtime subscriber queue full; dropping event on %s", topic)

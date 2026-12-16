"""
E2 Queue Manager (Thread-Safe)
Implements:
1. FIFO Queue for arrival order and FCFS.
2. Binary Min-Heap keyed on (need_class, submitted_at, job_id) with lazy deletion.
3. Hash Map for O(1) Job ID indexing.
Protected by RLock for concurrent multi-client submissions and admission loop safety.
"""
import heapq
import threading
from collections import deque
from typing import Optional, List, Dict
from datetime import datetime, timezone

from app.engines.e2_scheduling.schemas import QueueEntry


def _normalize_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


class QueueManager:
    def __init__(self):
        self._lock = threading.RLock()
        # FIFO queue for strict arrival ordering
        self._fifo: deque[QueueEntry] = deque()
        # Binary min-heap: entries ordered by (need_class, submitted_at, job_id)
        # Stored as tuples: (need_class, submitted_at_ts, job_id, entry)
        self._heap: List[tuple] = []
        # Hash map: job_id -> QueueEntry
        self._index: Dict[int, QueueEntry] = {}

    def insert(self, entry: QueueEntry) -> None:
        """Inserts a new or requeued job entry into all three queue data structures"""
        with self._lock:
            entry.submitted_at = _normalize_utc(entry.submitted_at)
            # If already queued, remove stale entry first to avoid duplicates
            if entry.job_id in self._index:
                old = self._index.pop(entry.job_id, None)
                if old:
                    old.is_cancelled = True
            entry.is_cancelled = False
            self._index[entry.job_id] = entry
            self._fifo.append(entry)
            heap_item = (
                entry.need_class,
                entry.submitted_at.timestamp(),
                entry.job_id,
                entry,
            )
            heapq.heappush(self._heap, heap_item)

    def remove(self, job_id: int) -> Optional[QueueEntry]:
        """
        Removes a job from the queue (used upon admission or cancellation).
        Uses hash-map lookup and marks lazy tombstone on the heap element.
        """
        with self._lock:
            entry = self._index.pop(job_id, None)
            if entry:
                entry.is_cancelled = True
                while self._fifo and (
                    self._fifo[0].is_cancelled or self._fifo[0].job_id not in self._index
                ):
                    self._fifo.popleft()
                return entry
            return None

    def get(self, job_id: int) -> Optional[QueueEntry]:
        """O(1) lookup by Job ID"""
        with self._lock:
            return self._index.get(job_id)

    def head_fifo(self) -> Optional[QueueEntry]:
        """Returns the oldest waiting valid job in the queue without removing it"""
        with self._lock:
            while self._fifo and (
                self._fifo[0].is_cancelled or self._fifo[0].job_id not in self._index
            ):
                self._fifo.popleft()
            if self._fifo:
                return self._fifo[0]
            return None

    def get_heap_candidates(self) -> List[QueueEntry]:
        """
        Returns all valid queued candidates sorted in min-heap priority order:
        (need_class ASC, submitted_at ASC, job_id ASC).
        Prunes tombstones lazily.
        """
        with self._lock:
            valid_candidates = []
            retained_heap = []

            sorted_items = sorted(self._heap, key=lambda x: (x[0], x[1], x[2]))
            for item in sorted_items:
                entry = item[3]
                if not entry.is_cancelled and self._index.get(entry.job_id) is entry:
                    valid_candidates.append(entry)
                    retained_heap.append(item)

            self._heap = retained_heap
            heapq.heapify(self._heap)
            return valid_candidates

    def size(self) -> int:
        with self._lock:
            return len(self._index)

    def is_empty(self) -> bool:
        with self._lock:
            return len(self._index) == 0

    def clear(self) -> None:
        with self._lock:
            self._fifo.clear()
            self._heap.clear()
            self._index.clear()

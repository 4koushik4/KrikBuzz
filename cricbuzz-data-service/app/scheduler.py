"""APScheduler wiring for periodic synchronization."""

from __future__ import annotations

from datetime import datetime, timezone

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from .logging_config import get_logger, log_event
from .config import Settings
from .services.sync_service import SyncService

logger = get_logger("cricbuzz.scheduler")

TICK_SECONDS = 5


class SyncScheduler:
    """Runs a light tick that lets the sync service decide when a refresh is due."""

    def __init__(self, sync: SyncService, settings: Settings) -> None:
        self.sync = sync
        self.settings = settings
        self._scheduler = AsyncIOScheduler(timezone="UTC")
        self._started = False

    @property
    def running(self) -> bool:
        return self._started and self._scheduler.running

    def start(self) -> bool:
        if self._started or not self.settings.sync_enabled:
            return False
        self._scheduler.add_job(
            self._tick,
            trigger="interval",
            seconds=TICK_SECONDS,
            id="cricbuzz-sync",
            max_instances=1,
            coalesce=True,
            next_run_time=datetime.now(timezone.utc),
        )
        self._scheduler.start()
        self._started = True
        log_event(
            logger,
            20,
            "Sync scheduler started",
            tickSeconds=TICK_SECONDS,
            liveRefreshSeconds=self.settings.live_refresh_seconds,
            upcomingRefreshSeconds=self.settings.upcoming_refresh_seconds,
            completedRefreshSeconds=self.settings.completed_refresh_seconds,
        )
        return True

    async def _tick(self) -> None:
        try:
            await self.sync.maybe_run_scheduled()
        except Exception as error:  # keep the scheduler alive
            log_event(logger, 40, "Scheduler tick failed", error=str(error))

    def shutdown(self) -> None:
        if self._started:
            self._scheduler.shutdown(wait=False)
            self._started = False

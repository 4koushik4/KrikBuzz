"""Background synchronization of publicly accessible Cricbuzz data."""

from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from ..config import Settings
from ..logging_config import get_logger, log_event
from ..parsers.delivery_parser import DedupeResult
from ..parsers.match_parser import DiscoveredMatch, MatchPageFields, parse_match_listing
from ..scraper.client import CricbuzzClient, ScrapeError
from ..scraper.commentary import (
    fetch_commentary_html,
    parse_commentary_html,
    parse_deliveries_html,
)
from ..scraper.match_details import fetch_match_page, parse_match_page_html
from ..schemas.match import ScraperState, SyncStatus, SyncStatusValue
from .match_service import MatchStore

logger = get_logger("cricbuzz.sync")

BLOCKED_CODES = {"ACCESS_BLOCKED", "ROBOTS_DISALLOWED"}
TRANSIENT_CODES = {"RATE_LIMITED", "UNAVAILABLE", "TIMEOUT", "UPSTREAM"}


@dataclass
class TriggerOutcome:
    triggered: bool
    already_running: bool
    status: SyncStatus


class SyncService:
    def __init__(self, client: CricbuzzClient, store: MatchStore, settings: Settings) -> None:
        self.client = client
        self.store = store
        self.settings = settings
        self._lock = asyncio.Lock()
        self.running = False
        self.status_value: SyncStatusValue = "idle"
        self.scraper_state: ScraperState = "unknown"
        self.limitation: str | None = None
        self.last_attempt_at: datetime | None = None
        self.last_success_at: datetime | None = None
        self.last_error: str | None = None
        self.last_error_at: datetime | None = None
        self.last_duration_ms: int | None = None
        self.next_sync_at: datetime | None = None

    # -------------------------------------------------------------- scheduling
    def next_interval_seconds(self) -> int:
        counts = self.store.counts()
        if counts["live"] > 0 or counts["total"] == 0:
            return self.settings.live_refresh_seconds
        if counts["upcoming"] > 0:
            return self.settings.upcoming_refresh_seconds
        return self.settings.completed_refresh_seconds

    async def maybe_run_scheduled(self) -> None:
        if not self.settings.sync_enabled or self._lock.locked():
            return
        now = datetime.now(timezone.utc)
        if self.next_sync_at is not None and now < self.next_sync_at:
            return
        await self.run_sync("scheduled")

    async def run_sync(self, trigger: str = "scheduled") -> TriggerOutcome:
        if self._lock.locked():
            # A second worker never starts; the in-flight run keeps the lock.
            return TriggerOutcome(triggered=False, already_running=True, status=self.status())

        async with self._lock:
            started = time.monotonic()
            requests_before = self.client.stats.requests_made
            self.running = True
            self.status_value = "syncing"
            self.last_attempt_at = datetime.now(timezone.utc)
            log_event(logger, 20, "Sync started", trigger=trigger)

            try:
                if trigger == "manual":
                    self.client.invalidate_cache("/cricket-match/live-scores")

                html = await self.client.fetch_html("/cricket-match/live-scores")
                discovered = self._prioritize(
                    parse_match_listing(html, base_url=self.settings.base_url, now=self.last_attempt_at)[
                        : self.settings.max_discovered_matches
                    ]
                )
                if not discovered:
                    raise ScrapeError(
                        "INVALID_RESPONSE", "The public listing page contained no recognizable matches."
                    )

                synced_at = datetime.now(timezone.utc)
                for item in discovered:
                    self.store.upsert_discovery(item, synced_at)

                any_detail_failure: str | None = None
                for item in discovered:
                    if item.state != "live":
                        continue
                    if self._budget_left(requests_before) <= 0:
                        break
                    failure = await self._refresh_live(item, synced_at)
                    if failure:
                        any_detail_failure = failure

                for item in discovered:
                    if item.state != "completed":
                        continue
                    if self._budget_left(requests_before) <= 0:
                        break
                    await self._refresh_completed(item, synced_at)

                for item in discovered:
                    if item.state != "upcoming":
                        continue
                    if self._budget_left(requests_before) <= 0:
                        break
                    await self._refresh_upcoming_detail(item, synced_at)

                self.last_success_at = datetime.now(timezone.utc)
                self.last_error = any_detail_failure
                self.last_error_at = datetime.now(timezone.utc) if any_detail_failure else None
                self.limitation = None
                self.scraper_state = "ok"
                self.status_value = "degraded" if any_detail_failure else "ok"
            except ScrapeError as error:
                self._record_failure(error)
            except Exception as error:  # defensive: never crash the scheduler
                self.last_error = f"Unexpected sync error: {error}"
                self.last_error_at = datetime.now(timezone.utc)
                self.scraper_state = "unavailable"
                self.status_value = "error"
                log_event(logger, 40, "Unexpected sync error", error=str(error))
            finally:
                finished = datetime.now(timezone.utc)
                self.last_duration_ms = int((time.monotonic() - started) * 1000)
                self.running = False
                self.next_sync_at = finished + timedelta(seconds=self.next_interval_seconds())
                log_event(
                    logger,
                    20,
                    "Sync finished",
                    trigger=trigger,
                    status=self.status_value,
                    scraperState=self.scraper_state,
                    discovered=self.store.counts(),
                    durationMs=self.last_duration_ms,
                    error=self.last_error,
                )

            return TriggerOutcome(triggered=True, already_running=False, status=self.status())

    # ----------------------------------------------------------------- helpers
    def _prioritize(self, items: list[DiscoveredMatch]) -> list[DiscoveredMatch]:
        order = {"live": 0, "upcoming": 1, "completed": 2}
        return sorted(items, key=lambda item: order.get(item.state, 9))

    def _budget_left(self, requests_before: int) -> int:
        used = self.client.stats.requests_made - requests_before
        return max(0, self.settings.max_requests_per_sync - used)

    def _record_failure(self, error: ScrapeError) -> None:
        self.last_error = error.message
        self.last_error_at = datetime.now(timezone.utc)
        has_cached = self.store.counts()["total"] > 0
        if error.code == "ROBOTS_DISALLOWED":
            self.scraper_state = "robots_disallowed"
            self.status_value = "blocked"
            self.limitation = error.message
        elif error.code == "ACCESS_BLOCKED":
            self.scraper_state = "blocked"
            self.status_value = "blocked"
            self.limitation = error.message
        elif error.code == "RATE_LIMITED":
            self.scraper_state = "rate_limited"
            self.status_value = "degraded" if has_cached else "error"
            self.limitation = error.message
        elif error.code in TRANSIENT_CODES:
            self.scraper_state = "unavailable"
            self.status_value = "degraded" if has_cached else "error"
            self.limitation = error.message
        else:
            self.scraper_state = "unavailable"
            self.status_value = "degraded" if has_cached else "error"
            self.limitation = None

    async def _refresh_live(self, item: DiscoveredMatch, synced_at: datetime) -> str | None:
        failure: str | None = None
        try:
            html = await fetch_match_page(self.client, item.source_url, item.source_match_id)
            fields: MatchPageFields = parse_match_page_html(html, item.source_match_id, now=synced_at)
            if fields.has_match_info:
                self.store.apply_detail(item.source_match_id, fields, synced_at)
        except ScrapeError as error:
            if error.code in BLOCKED_CODES:
                raise
            self.store.mark_error(item.source_match_id, error.message)
            failure = error.message

        try:
            html = await fetch_commentary_html(self.client, item.source_url, item.source_match_id)
            entries = parse_commentary_html(html, item.source_match_id)
            result = parse_deliveries_html(html, item.source_match_id)
            self.store.apply_commentary(item.source_match_id, entries, result, synced_at)
        except ScrapeError as error:
            if error.code in BLOCKED_CODES:
                raise
            # Commentary may not exist for every match; the score snapshot still stands.
            if error.status == 404:
                self.store.apply_commentary(item.source_match_id, [], DedupeResult(), synced_at)
            else:
                failure = failure or error.message
        return failure

    async def _refresh_completed(self, item: DiscoveredMatch, synced_at: datetime) -> None:
        record = self.store.get_by_source_id(item.source_match_id)
        if record is None:
            return
        refresh_after = timedelta(seconds=self.settings.completed_refresh_seconds)
        if (
            record.last_detail_fetch_at
            and synced_at - record.last_detail_fetch_at < refresh_after
            and record.scorecard
        ):
            return
        try:
            html = await fetch_match_page(self.client, item.source_url, item.source_match_id)
            fields = parse_match_page_html(html, item.source_match_id, now=synced_at)
            if fields.has_match_info:
                self.store.apply_detail(item.source_match_id, fields, synced_at)
        except ScrapeError as error:
            if error.code in BLOCKED_CODES:
                raise
            self.store.mark_error(item.source_match_id, error.message)
            return

        if record.last_commentary_fetch_at and synced_at - record.last_commentary_fetch_at < refresh_after:
            return
        try:
            html = await fetch_commentary_html(self.client, item.source_url, item.source_match_id)
            entries = parse_commentary_html(html, item.source_match_id)
            result = parse_deliveries_html(html, item.source_match_id)
            self.store.apply_commentary(item.source_match_id, entries, result, synced_at)
        except ScrapeError as error:
            if error.code in BLOCKED_CODES:
                raise
            if error.status == 404:
                self.store.apply_commentary(item.source_match_id, [], DedupeResult(), synced_at)

    async def _refresh_upcoming_detail(self, item: DiscoveredMatch, synced_at: datetime) -> None:
        record = self.store.get_by_source_id(item.source_match_id)
        if record is None:
            return
        if record.last_detail_fetch_at is not None:
            refresh_after = timedelta(seconds=self.settings.upcoming_refresh_seconds)
            if synced_at - record.last_detail_fetch_at < refresh_after:
                return
        # Upcoming fixtures only need the richer page once (teams, venue, start time).
        if record.venue and len(record.teams) >= 2 and record.last_detail_fetch_at is not None:
            return
        try:
            html = await fetch_match_page(self.client, item.source_url, item.source_match_id)
            fields = parse_match_page_html(html, item.source_match_id, now=synced_at)
            if fields.has_match_info:
                self.store.apply_detail(item.source_match_id, fields, synced_at)
        except ScrapeError as error:
            if error.code in BLOCKED_CODES:
                raise
            self.store.mark_error(item.source_match_id, error.message)

    # ------------------------------------------------------------------ status
    def status(self) -> SyncStatus:
        now = datetime.now(timezone.utc)
        counts = self.store.counts()
        return SyncStatus(
            service=self.settings.service_name,
            enabled=self.settings.sync_enabled,
            running=self.running,
            status="syncing" if self.running else self.status_value,
            scraper_state=self.scraper_state,
            limitation=self.limitation,
            last_attempt_at=self.last_attempt_at,
            last_success_at=self.last_success_at,
            last_error=self.last_error,
            last_error_at=self.last_error_at,
            last_duration_ms=self.last_duration_ms,
            next_sync_at=self.next_sync_at,
            discovered=counts,
            active_matches=counts["live"],
            requests_made=self.client.stats.requests_made,
            cache_hits=self.client.stats.cache_hits,
            retries=self.client.stats.retries,
            rate_limit_per_minute=self.settings.rate_limit_per_minute,
            last_data_freshness=self.store.newest_freshness(now),
        )

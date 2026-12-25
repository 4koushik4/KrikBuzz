"""FastAPI application exposing normalized Cricbuzz data to the Node backend."""

from __future__ import annotations

import hmac
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Literal

from fastapi import FastAPI, Header, HTTPException, Query, Request

from .config import Settings, get_settings
from .logging_config import configure_logging, get_logger
from .scheduler import SyncScheduler
from .schemas.match import (
    CommentaryResponse,
    DeliveriesResponse,
    HealthResponse,
    MatchDetail,
    MatchesResponse,
    MatchSummary,
    ScorecardResponse,
    SyncStatus,
    SyncTriggerResponse,
)
from .scraper.client import CricbuzzClient
from .services.match_service import MatchRecord, MatchStore, internal_match_id
from .services.sync_service import SyncService

logger = get_logger("cricbuzz.api")


def _lookup(store: MatchStore, match_id: str) -> MatchRecord:
    record = store.get(match_id) or store.get_by_source_id(match_id)
    if record is None:
        raise HTTPException(status_code=404, detail="Match not found")
    return record


def _freshness(record: MatchRecord, now: datetime) -> int:
    return max(0, int((now - record.last_synced_at).total_seconds()))


def create_app(settings: Settings | None = None, transport: object | None = None) -> FastAPI:
    configure_logging()
    resolved = settings or get_settings()
    store = MatchStore()
    client = CricbuzzClient(resolved, transport=transport)  # type: ignore[arg-type]
    sync = SyncService(client, store, resolved)
    scheduler = SyncScheduler(sync, resolved)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        scheduler.start()
        try:
            yield
        finally:
            scheduler.shutdown()
            await client.aclose()

    app = FastAPI(
        title="Krikbuzz Cricbuzz Data Service",
        version=resolved.version,
        description="Normalized, cached, rate-limited cricket data collected from publicly accessible Cricbuzz pages.",
        lifespan=lifespan,
    )
    app.state.settings = resolved
    app.state.store = store
    app.state.client = client
    app.state.sync = sync
    app.state.scheduler = scheduler

    def require_internal_key(x_internal_api_key: str | None = Header(default=None)) -> None:
        # Fail closed: no configured key or a mismatched key always means 401.
        expected = resolved.internal_api_key
        supplied = x_internal_api_key or ""
        if not expected or not supplied or not hmac.compare_digest(expected, supplied):
            raise HTTPException(status_code=401, detail="Invalid or missing internal API key")

    def summary_for(record: MatchRecord, now: datetime) -> MatchSummary:
        return MatchSummary(
            internal_match_id=internal_match_id(record.source_match_id),
            source_type="CRICBUZZ",
            source_match_id=record.source_match_id,
            data_type="SCORE_SNAPSHOT",
            title=record.title,
            competition=record.competition,
            format=record.format,
            venue=record.venue,
            state=record.state,
            status_text=record.status_text,
            start_time=record.start_time,
            teams=record.teams,
            innings=record.innings,
            scoreline=record.scoreline or record.status_text or "Fixture",
            source_url=record.source_url,
            last_synced_at=record.last_synced_at,
            data_freshness=_freshness(record, now),
            deliveries_available=bool(record.deliveries),
            commentary_available=bool(record.commentary),
            scorecard_available=bool(record.scorecard and record.scorecard.innings),
        )

    def matches_response(state: str | None = None, limit: int | None = None) -> MatchesResponse:
        now = datetime.now(timezone.utc)
        summaries = store.summaries(state=state, now=now)  # type: ignore[arg-type]
        if limit is not None:
            summaries = summaries[:limit]
        return MatchesResponse(
            service=resolved.service_name,
            source_type="CRICBUZZ",
            server_time=now,
            sync=sync.status(),
            matches=summaries,
        )

    @app.get("/health", response_model=HealthResponse)
    async def health() -> HealthResponse:
        status = sync.status()
        return HealthResponse(
            status="ok",
            service=resolved.service_name,
            version=resolved.version,
            time=datetime.now(timezone.utc),
            matches_stored=len(store.records()),
            last_success_at=sync.last_success_at,
            scraper_state=status.scraper_state,
            limitation=status.limitation,
        )

    @app.get("/matches", response_model=MatchesResponse)
    async def list_matches(
        state: Literal["live", "upcoming", "completed"] | None = Query(default=None),
        limit: int | None = Query(default=None, ge=1, le=200),
    ) -> MatchesResponse:
        return matches_response(state, limit)

    @app.get("/matches/live", response_model=MatchesResponse)
    async def live_matches(limit: int | None = Query(default=None, ge=1, le=200)) -> MatchesResponse:
        return matches_response("live", limit)

    @app.get("/matches/upcoming", response_model=MatchesResponse)
    async def upcoming_matches(limit: int | None = Query(default=None, ge=1, le=200)) -> MatchesResponse:
        return matches_response("upcoming", limit)

    @app.get("/matches/completed", response_model=MatchesResponse)
    async def completed_matches(limit: int | None = Query(default=None, ge=1, le=200)) -> MatchesResponse:
        return matches_response("completed", limit)

    @app.get("/matches/{match_id}", response_model=MatchDetail)
    async def match_detail(match_id: str) -> MatchDetail:
        record = _lookup(store, match_id)
        detail = store.detail(record.source_match_id)
        if detail is None:  # pragma: no cover - guarded by _lookup
            raise HTTPException(status_code=404, detail="Match not found")
        return detail

    @app.get("/matches/{match_id}/scorecard", response_model=ScorecardResponse)
    async def match_scorecard(match_id: str) -> ScorecardResponse:
        record = _lookup(store, match_id)
        now = datetime.now(timezone.utc)
        available = bool(record.scorecard and record.scorecard.innings)
        return ScorecardResponse(
            internal_match_id=internal_match_id(record.source_match_id),
            source_match_id=record.source_match_id,
            available=available,
            last_synced_at=record.last_scorecard_fetch_at or record.last_synced_at,
            data_freshness=_freshness(record, now),
            scorecard=record.scorecard if available else None,
        )

    @app.get("/matches/{match_id}/commentary", response_model=CommentaryResponse)
    async def match_commentary(
        match_id: str,
        limit: int = Query(default=100, ge=1, le=500),
    ) -> CommentaryResponse:
        record = _lookup(store, match_id)
        now = datetime.now(timezone.utc)
        entries = store.commentary_for(record.source_match_id) or []
        return CommentaryResponse(
            internal_match_id=internal_match_id(record.source_match_id),
            source_match_id=record.source_match_id,
            count=len(entries),
            last_synced_at=record.last_commentary_fetch_at or record.last_synced_at,
            data_freshness=_freshness(record, now),
            entries=entries[:limit],
        )

    @app.get("/matches/{match_id}/deliveries", response_model=DeliveriesResponse)
    async def match_deliveries(match_id: str) -> DeliveriesResponse:
        record = _lookup(store, match_id)
        now = datetime.now(timezone.utc)
        deliveries = store.deliveries_for(record.source_match_id) or []
        return DeliveriesResponse(
            internal_match_id=internal_match_id(record.source_match_id),
            source_match_id=record.source_match_id,
            count=len(deliveries),
            last_synced_at=record.last_commentary_fetch_at or record.last_synced_at,
            data_freshness=_freshness(record, now),
            deliveries=deliveries,
        )

    @app.get("/sync/status", response_model=SyncStatus)
    async def sync_status() -> SyncStatus:
        return sync.status()

    @app.post("/sync/trigger", response_model=SyncTriggerResponse)
    async def sync_trigger(request: Request) -> SyncTriggerResponse:
        require_internal_key(request.headers.get("x-internal-api-key"))
        outcome = await sync.run_sync("manual")
        return SyncTriggerResponse(
            triggered=outcome.triggered,
            already_running=outcome.already_running,
            status=outcome.status,
        )

    return app


app = create_app()

"""Public JSON schemas for the normalized cricket API."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from .delivery import CommentaryEntry, DataType, Delivery, SourceType
from .score import Scorecard

MatchState = Literal["live", "upcoming", "completed"]
ScraperState = Literal["ok", "blocked", "robots_disallowed", "rate_limited", "unavailable", "unknown"]
SyncStatusValue = Literal["idle", "syncing", "ok", "degraded", "blocked", "error"]


class TeamRef(BaseModel):
    name: str
    short: str
    image: str | None = None


class InningsSummary(BaseModel):
    team: str
    team_short: str
    runs: int = 0
    wickets: int = 0
    overs: str = ""
    legal_balls: int | None = None
    run_rate: float = 0


class SyncStatus(BaseModel):
    service: str
    enabled: bool
    running: bool
    status: SyncStatusValue
    scraper_state: ScraperState = "unknown"
    limitation: str | None = None
    last_attempt_at: datetime | None = None
    last_success_at: datetime | None = None
    last_error: str | None = None
    last_error_at: datetime | None = None
    last_duration_ms: int | None = None
    next_sync_at: datetime | None = None
    discovered: dict[str, int] = Field(default_factory=dict)
    active_matches: int = 0
    requests_made: int = 0
    cache_hits: int = 0
    retries: int = 0
    rate_limit_per_minute: int = 0
    last_data_freshness: int | None = None


class MatchSummary(BaseModel):
    internal_match_id: str
    source_type: SourceType = "CRICBUZZ"
    source_match_id: str
    data_type: DataType = "SCORE_SNAPSHOT"
    title: str
    competition: str | None = None
    format: str | None = None
    venue: str | None = None
    state: MatchState = "upcoming"
    status_text: str = ""
    start_time: datetime | None = None
    teams: list[TeamRef] = Field(default_factory=list)
    innings: list[InningsSummary] = Field(default_factory=list)
    scoreline: str = ""
    source_url: str | None = None
    last_synced_at: datetime
    data_freshness: int = 0
    deliveries_available: bool = False
    commentary_available: bool = False
    scorecard_available: bool = False


class MatchDetail(MatchSummary):
    scorecard: Scorecard | None = None
    commentary_count: int = 0
    delivery_count: int = 0
    recent_commentary: list[CommentaryEntry] = Field(default_factory=list)


class MatchesResponse(BaseModel):
    service: str
    source_type: SourceType = "CRICBUZZ"
    server_time: datetime
    sync: SyncStatus
    matches: list[MatchSummary]


class ScorecardResponse(BaseModel):
    internal_match_id: str
    source_type: SourceType = "CRICBUZZ"
    source_match_id: str
    data_type: DataType = "SCORECARD"
    available: bool
    last_synced_at: datetime | None = None
    data_freshness: int | None = None
    scorecard: Scorecard | None = None


class CommentaryResponse(BaseModel):
    internal_match_id: str
    source_type: SourceType = "CRICBUZZ"
    source_match_id: str
    data_type: DataType = "COMMENTARY"
    count: int
    last_synced_at: datetime | None = None
    data_freshness: int | None = None
    entries: list[CommentaryEntry]


class DeliveriesResponse(BaseModel):
    internal_match_id: str
    source_type: SourceType = "CRICBUZZ"
    source_match_id: str
    data_type: DataType = "DELIVERY"
    count: int
    last_synced_at: datetime | None = None
    data_freshness: int | None = None
    deliveries: list[Delivery]


class SyncTriggerResponse(BaseModel):
    triggered: bool
    already_running: bool = False
    status: SyncStatus


class HealthResponse(BaseModel):
    status: str = "ok"
    service: str
    version: str
    time: datetime
    matches_stored: int
    last_success_at: datetime | None = None
    scraper_state: ScraperState = "unknown"
    limitation: str | None = None

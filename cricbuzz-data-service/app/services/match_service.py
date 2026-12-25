"""In-memory normalized match store.

The store is the service's working cache: every record keeps its source
identity (``source_match_id``) separate from the stable internal id
(``cb-<source_match_id>``), remembers when each slice of data was last synced,
and never invents deliveries for score snapshots.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Literal

from ..parsers.delivery_parser import DedupeResult, sort_deliveries
from ..parsers.match_parser import DiscoveredMatch, MatchPageFields
from ..schemas.delivery import CommentaryEntry, Delivery
from ..schemas.match import (
    InningsSummary,
    MatchDetail,
    MatchState,
    MatchSummary,
    TeamRef,
)
from ..schemas.score import Scorecard

INTERNAL_PREFIX = "cb-"
MatchStateFilter = Literal["live", "upcoming", "completed"]


def internal_match_id(source_match_id: str) -> str:
    return f"{INTERNAL_PREFIX}{source_match_id}"


def source_id_from_internal(match_id: str) -> str:
    return match_id[len(INTERNAL_PREFIX):] if match_id.startswith(INTERNAL_PREFIX) else match_id


def _freshness(last_synced_at: datetime, now: datetime) -> int:
    return max(0, int((now - last_synced_at).total_seconds()))


@dataclass
class MatchRecord:
    source_match_id: str
    title: str
    last_synced_at: datetime
    source_url: str | None = None
    competition: str | None = None
    format: str | None = None
    venue: str | None = None
    state: MatchState = "upcoming"
    status_text: str = ""
    start_time: datetime | None = None
    teams: list[TeamRef] = field(default_factory=list)
    innings: list[InningsSummary] = field(default_factory=list)
    scoreline: str = ""
    last_detail_fetch_at: datetime | None = None
    last_commentary_fetch_at: datetime | None = None
    last_scorecard_fetch_at: datetime | None = None
    scorecard: Scorecard | None = None
    commentary: list[CommentaryEntry] = field(default_factory=list)
    deliveries: dict[str, Delivery] = field(default_factory=dict)
    delivery_order: list[str] = field(default_factory=list)
    last_error: str | None = None


class MatchStore:
    def __init__(self) -> None:
        self._records: dict[str, MatchRecord] = {}

    # ------------------------------------------------------------------ writes
    def upsert_discovery(self, item: DiscoveredMatch, synced_at: datetime) -> MatchRecord:
        record = self._records.get(item.source_match_id)
        if record is None:
            record = MatchRecord(source_match_id=item.source_match_id, title=item.title, last_synced_at=synced_at)
            self._records[item.source_match_id] = record

        record.title = item.title or record.title
        record.source_url = item.source_url or record.source_url
        if item.competition:
            record.competition = item.competition
        if item.format:
            record.format = item.format
        if item.venue:
            record.venue = item.venue
        if item.status_text:
            record.status_text = item.status_text
        if item.start_time:
            record.start_time = item.start_time
        record.state = item.state
        if item.teams:
            record.teams = _merge_teams(record.teams, item.teams)
        if item.innings:
            record.innings = item.innings
        if item.scoreline:
            record.scoreline = item.scoreline
        record.last_synced_at = synced_at
        return record

    def apply_detail(self, source_match_id: str, fields: MatchPageFields, synced_at: datetime) -> MatchRecord | None:
        record = self._records.get(source_match_id)
        if record is None:
            return None
        if fields.title:
            record.title = fields.title
        if fields.competition:
            record.competition = fields.competition
        if fields.format:
            record.format = fields.format
        if fields.venue:
            record.venue = fields.venue
        if fields.status_text:
            record.status_text = fields.status_text
        if fields.start_time:
            record.start_time = fields.start_time
        if fields.state:
            record.state = fields.state
        if fields.teams:
            record.teams = _merge_teams(record.teams, fields.teams)
        if fields.scorecard.innings:
            record.scorecard = fields.scorecard
            record.innings = fields.innings
            record.last_scorecard_fetch_at = synced_at
            record.scoreline = _scoreline(fields.innings) or record.scoreline
        elif fields.innings:
            record.innings = fields.innings
            record.scoreline = _scoreline(fields.innings) or record.scoreline
        record.last_detail_fetch_at = synced_at
        record.last_synced_at = synced_at
        record.last_error = None
        return record

    def apply_scorecard(self, source_match_id: str, scorecard: Scorecard, synced_at: datetime) -> MatchRecord | None:
        record = self._records.get(source_match_id)
        if record is None:
            return None
        record.scorecard = scorecard
        if scorecard.innings:
            record.innings = [
                InningsSummary(
                    team=entry.team,
                    team_short=entry.team_short,
                    runs=entry.runs,
                    wickets=entry.wickets,
                    overs=entry.overs,
                    legal_balls=None,
                    run_rate=entry.run_rate,
                )
                for entry in scorecard.innings
            ]
            record.scoreline = _scoreline(record.innings) or record.scoreline
        record.last_scorecard_fetch_at = synced_at
        record.last_synced_at = synced_at
        return record

    def apply_commentary(
        self,
        source_match_id: str,
        entries: list[CommentaryEntry],
        deliveries: DedupeResult,
        synced_at: datetime,
    ) -> tuple[int, int, int]:
        """Store commentary + verified deliveries; returns (new, duplicates, corrections)."""

        record = self._records.get(source_match_id)
        if record is None:
            return (0, 0, 0)

        # Commentary feed is newest-first; keep a bounded snapshot of unique entries.
        seen: set[tuple[int, str, str]] = set()
        deduped_entries: list[CommentaryEntry] = []
        for entry in entries:
            key = (entry.innings, entry.ball_label or "", entry.text)
            if key in seen:
                continue
            seen.add(key)
            deduped_entries.append(entry)
        record.commentary = deduped_entries[:200]
        record.last_commentary_fetch_at = synced_at
        record.last_synced_at = synced_at

        added = 0
        duplicate_count = deliveries.duplicates
        correction_count = deliveries.corrections
        for delivery in deliveries.deliveries:
            existing = record.deliveries.get(delivery.delivery_key)
            if existing is None:
                record.deliveries[delivery.delivery_key] = delivery
                record.delivery_order.append(delivery.delivery_key)
                added += 1
                continue
            comparable_existing = existing.model_dump(exclude={"revision"})
            comparable_new = delivery.model_dump(exclude={"revision"})
            if comparable_existing == comparable_new:
                duplicate_count += 1
                continue
            record.deliveries[delivery.delivery_key] = delivery.model_copy(
                update={"revision": existing.revision + 1}
            )
            correction_count += 1
        return (added, duplicate_count, correction_count)

    def mark_error(self, source_match_id: str, message: str) -> None:
        record = self._records.get(source_match_id)
        if record is not None:
            record.last_error = message[:300]

    # ------------------------------------------------------------------- reads
    def get(self, match_id: str) -> MatchRecord | None:
        source_match_id = source_id_from_internal(match_id)
        return self._records.get(source_match_id)

    def get_by_source_id(self, source_match_id: str) -> MatchRecord | None:
        return self._records.get(source_match_id)

    def records(self) -> list[MatchRecord]:
        return list(self._records.values())

    def counts(self) -> dict[str, int]:
        counts = {"live": 0, "upcoming": 0, "completed": 0, "total": len(self._records)}
        for record in self._records.values():
            if record.state in counts:
                counts[record.state] += 1
        return counts

    def summaries(self, state: MatchStateFilter | None = None, now: datetime | None = None) -> list[MatchSummary]:
        current = now or datetime.now(timezone.utc)
        records = [record for record in self._records.values() if state is None or record.state == state]
        records.sort(key=_sort_key)
        return [self._to_summary(record, current) for record in records]

    def detail(self, match_id: str, now: datetime | None = None) -> MatchDetail | None:
        record = self.get(match_id)
        if record is None:
            return None
        current = now or datetime.now(timezone.utc)
        base = self._to_summary(record, current).model_dump()
        return MatchDetail(
            **base,
            scorecard=record.scorecard,
            commentary_count=len(record.commentary),
            delivery_count=len(record.deliveries),
            recent_commentary=record.commentary[:25],
        )

    def deliveries_for(self, match_id: str) -> list[Delivery] | None:
        record = self.get(match_id)
        if record is None:
            return None
        ordered = [record.deliveries[key] for key in record.delivery_order if key in record.deliveries]
        return sort_deliveries(ordered)

    def commentary_for(self, match_id: str) -> list[CommentaryEntry] | None:
        record = self.get(match_id)
        if record is None:
            return None
        return list(record.commentary)

    def newest_freshness(self, now: datetime | None = None) -> int | None:
        if not self._records:
            return None
        current = now or datetime.now(timezone.utc)
        newest = max(record.last_synced_at for record in self._records.values())
        return _freshness(newest, current)

    def _to_summary(self, record: MatchRecord, now: datetime) -> MatchSummary:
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
            data_freshness=_freshness(record.last_synced_at, now),
            deliveries_available=bool(record.deliveries),
            commentary_available=bool(record.commentary),
            scorecard_available=bool(record.scorecard and record.scorecard.innings),
        )


STATE_WEIGHT: dict[str, int] = {"live": 0, "upcoming": 1, "completed": 2}


def _sort_key(record: MatchRecord) -> tuple[int, float]:
    weight = STATE_WEIGHT.get(record.state, 9)
    timestamp = record.start_time.timestamp() if record.start_time else 0.0
    if record.state == "upcoming":
        return (weight, timestamp or float("inf"))
    return (weight, -timestamp)


def _merge_teams(existing: list[TeamRef], incoming: list[TeamRef]) -> list[TeamRef]:
    if not incoming:
        return existing
    existing_by_name = {team.name.lower(): team for team in existing}
    merged: list[TeamRef] = []
    for team in incoming:
        previous = existing_by_name.get(team.name.lower())
        merged.append(
            TeamRef(
                name=team.name,
                short=team.short if team.short and team.short != "UNK" else (previous.short if previous else team.short),
                image=team.image or (previous.image if previous else None),
            )
        )
    return merged


def _scoreline(innings: list[InningsSummary]) -> str:
    return " · ".join(
        f"{entry.team_short} {entry.runs}/{entry.wickets}{f' ({entry.overs})' if entry.overs else ''}" for entry in innings
    )

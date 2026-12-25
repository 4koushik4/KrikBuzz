"""Match discovery and match-page parsing."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

from bs4 import BeautifulSoup, Tag

from ..schemas.match import InningsSummary, MatchState, MatchSummary, TeamRef
from ..schemas.score import InningsScorecard, Scorecard
from .score_parser import clean_text, overs_to_balls, parse_score_line, parse_scorecard, to_int

MATCH_HREF_RE = re.compile(r"^/(live-cricket-scores|cricket-scores)/(\d+)/([^/?#]+)")
FORMAT_RE = re.compile(r"\b(t20i|t20|odi|test|t10)\b", re.IGNORECASE)
VENUE_HINTS = ("cricket",)

COMPLETED_WORDS = re.compile(
    r"\b(won by|won the|win by|tied|match tied|no result|abandoned|drawn|match drawn|beat|defeated)\b", re.IGNORECASE
)
UPCOMING_WORDS = re.compile(
    r"\b(starts at|start at|yet to begin|upcoming|tomorrow|scheduled|toss delayed|match yet to begin)\b", re.IGNORECASE
)


def parse_dt(value: Any) -> datetime | None:
    text = clean_text(value)
    if not text:
        return None
    candidate = text.replace("Z", "+00:00")
    try:
        parsed = datetime.fromisoformat(candidate)
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    except ValueError:
        pass
    for fmt in ("%d %b %Y", "%d %B %Y", "%b %d, %Y", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(text, fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def team_short(name: str, explicit: str | None = None) -> str:
    if explicit and clean_text(explicit):
        return clean_text(explicit).upper()[:5]
    words = re.findall(r"[A-Za-z0-9]+", name)
    if not words:
        return "UNK"
    initials = "".join(word[0] for word in words).upper()
    return (initials or words[0][:3].upper())[:4]


def infer_format(*texts: str | None) -> str | None:
    joined = " ".join(clean_text(text) for text in texts if text)
    match = FORMAT_RE.search(joined)
    if not match:
        return None
    value = match.group(1).upper()
    return {"T20I": "T20I", "T20": "T20", "ODI": "ODI", "TEST": "Test", "T10": "T10"}.get(value, value)


def infer_state(status_text: str, start_time: datetime | None, now: datetime | None = None) -> MatchState:
    text = (status_text or "").strip()
    if COMPLETED_WORDS.search(text):
        return "completed"
    if UPCOMING_WORDS.search(text):
        return "upcoming"
    current = now or datetime.now(timezone.utc)
    if start_time and start_time > current:
        return "upcoming"
    if start_time or text:
        return "live"
    return "upcoming"


def normalize_state(raw: Any, status_text: str, start_time: datetime | None, now: datetime | None = None) -> MatchState:
    value = clean_text(raw).lower()
    if value in {"live", "inprogress", "in_progress", "started"}:
        return "live"
    if value in {"upcoming", "fixture", "scheduled", "preview"}:
        return "upcoming"
    if value in {"completed", "result", "finished", "drawn", "abandoned"}:
        return "completed"
    return infer_state(status_text, start_time, now)


def _href_path(href: str | None) -> str | None:
    if not href:
        return None
    parsed = urlparse(href)
    path = parsed.path or ""
    return path if path.startswith("/") else None


def _match_id_from_href(href: str | None) -> str | None:
    path = _href_path(href)
    if not path:
        return None
    match = MATCH_HREF_RE.match(path)
    return match.group(2) if match else None


def _absolute_url(path: str | None, base_url: str) -> str | None:
    if not path:
        return None
    if path.startswith("http"):
        return path
    return f"{base_url.rstrip('/')}{path}"


@dataclass
class DiscoveredMatch:
    source_match_id: str
    source_url: str | None
    title: str
    competition: str | None = None
    format: str | None = None
    venue: str | None = None
    state: MatchState = "upcoming"
    status_text: str = ""
    start_time: datetime | None = None
    teams: list[TeamRef] = field(default_factory=list)
    innings: list[InningsSummary] = field(default_factory=list)
    scoreline: str = ""


@dataclass
class MatchPageFields:
    title: str | None = None
    competition: str | None = None
    format: str | None = None
    venue: str | None = None
    state: MatchState | None = None
    status_text: str | None = None
    start_time: datetime | None = None
    teams: list[TeamRef] = field(default_factory=list)
    innings: list[InningsSummary] = field(default_factory=list)
    scorecard: Scorecard = field(default_factory=Scorecard)
    has_match_info: bool = False


def _team_refs(card: Tag) -> list[TeamRef]:
    teams: list[TeamRef] = []
    seen: set[str] = set()
    # Scorecard innings sections also carry data-team; only the match-level tags belong here.
    for node in card.select("[data-team]:not([data-cb-innings])"):
        if not isinstance(node, Tag):
            continue
        name = clean_text(node.get("data-team"))
        if not name:
            name = clean_text(node.get_text(" ", strip=True))
        if not name or name.lower() in seen:
            continue
        seen.add(name.lower())
        image = node.get("data-image")
        teams.append(TeamRef(name=name, short=team_short(name, node.get("data-short")), image=clean_text(image) or None))
    if teams:
        return teams
    for cls in ("cb-team-a", "cb-team-b"):
        node = card.select_one(f".{cls}")
        if node is None:
            continue
        name = clean_text(node.get_text(" ", strip=True))
        if name and name.lower() not in seen:
            seen.add(name.lower())
            teams.append(TeamRef(name=name, short=team_short(name, node.get("data-short")), image=None))
    return teams


def _teams_from_title(title: str) -> list[TeamRef]:
    parts = re.split(r"\s+(?:vs\.?|v)\s+", title, maxsplit=1, flags=re.IGNORECASE)
    if len(parts) != 2:
        return []
    teams: list[TeamRef] = []
    for part in parts:
        name = clean_text(part)
        if name:
            teams.append(TeamRef(name=name, short=team_short(name)))
    return teams


def _innings_from_scores(teams: list[TeamRef], card: Tag) -> tuple[list[InningsSummary], str]:
    scores: list[str] = []
    score_a = clean_text(card.get("data-score-a")) or clean_text(
        card.select_one(".cb-team-a-score").get_text(" ", strip=True) if card.select_one(".cb-team-a-score") else ""
    )
    score_b = clean_text(card.get("data-score-b")) or clean_text(
        card.select_one(".cb-team-b-score").get_text(" ", strip=True) if card.select_one(".cb-team-b-score") else ""
    )
    scores = [score_a, score_b]

    innings: list[InningsSummary] = []
    for index, team in enumerate(teams[:2]):
        raw = scores[index] if index < len(scores) else ""
        parsed = parse_score_line(raw)
        if not parsed:
            continue
        overs = parsed.get("overs", "")
        legal_balls = overs_to_balls(overs)
        runs = parsed["runs"]
        innings.append(
            InningsSummary(
                team=team.name,
                team_short=team.short,
                runs=runs,
                wickets=parsed.get("wickets", 0),
                overs=overs,
                legal_balls=legal_balls,
                run_rate=round(runs / legal_balls * 6, 2) if legal_balls else 0.0,
            )
        )
    scoreline = " · ".join(
        f"{entry.team_short} {entry.runs}/{entry.wickets}{f' ({entry.overs})' if entry.overs else ''}" for entry in innings
    )
    return innings, scoreline


def _discover_from_node(node: Tag, base_url: str, now: datetime | None) -> DiscoveredMatch | None:
    link = node if node.name == "a" and node.get("href") else node.find("a", href=True)
    href = link.get("href") if isinstance(link, Tag) else None
    source_match_id = clean_text(node.get("data-match-id") or node.get("data-cb-match-id")) or _match_id_from_href(href)
    if not source_match_id or not re.fullmatch(r"\d{2,12}", source_match_id):
        return None

    title = clean_text(node.get("data-match-title"))
    if not title:
        title_node = node.select_one("[data-match-title], .cb-mt-s-item__title, h3")
        if title_node is not None:
            title = clean_text(title_node.get_text(" ", strip=True))

    teams = _team_refs(node)
    if not title:
        title = " vs ".join(team.name for team in teams) if len(teams) >= 2 else clean_text(
            link.get_text(" ", strip=True) if isinstance(link, Tag) else ""
        )
    if len(teams) < 2:
        teams = _teams_from_title(title)
    if not title:
        return None

    status_node = node.select_one(".cb-status, [data-status-text]")
    status_text = clean_text(node.get("data-status-text")) or (
        clean_text(status_node.get_text(" ", strip=True)) if status_node is not None else ""
    )
    competition = clean_text(node.get("data-series")) or clean_text(
        node.select_one(".cb-series, .cb-mt-s-item__series").get_text(" ", strip=True)
        if node.select_one(".cb-series, .cb-mt-s-item__series")
        else ""
    ) or None
    venue = clean_text(node.get("data-venue")) or clean_text(
        node.select_one(".cb-venue").get_text(" ", strip=True) if node.select_one(".cb-venue") else ""
    ) or None
    time_node = node.select_one("time[datetime]")
    start_time = parse_dt(node.get("data-start-time")) or (
        parse_dt(time_node.get("datetime")) if time_node is not None else None
    )
    format_value = clean_text(node.get("data-format")) or infer_format(title, competition, status_text)
    state = normalize_state(node.get("data-state"), status_text, start_time, now)
    innings, scoreline = _innings_from_scores(teams, node)

    source_url = _absolute_url(_href_path(href), base_url)
    return DiscoveredMatch(
        source_match_id=source_match_id,
        source_url=source_url,
        title=title,
        competition=competition,
        format=format_value,
        venue=venue,
        state=state,
        status_text=status_text,
        start_time=start_time,
        teams=teams,
        innings=innings,
        scoreline=scoreline or status_text or "Fixture",
    )


def parse_match_listing(html: str, base_url: str = "https://www.cricbuzz.com", now: datetime | None = None) -> list[DiscoveredMatch]:
    """Discover matches from the public live-scores listing page.

    Cards carrying structured data attributes are preferred; plain match links
    are used as a fallback. Duplicate links for the same source match collapse
    into one record.
    """

    soup = BeautifulSoup(html or "", "html.parser")
    discovered: dict[str, DiscoveredMatch] = {}

    for node in soup.select("[data-match-id], [data-cb-match-id]"):
        if not isinstance(node, Tag):
            continue
        # Skip wrappers that only contain another card.
        if node.find(attrs={"data-match-id": True}) or node.find(attrs={"data-cb-match-id": True}):
            continue
        item = _discover_from_node(node, base_url, now)
        if item and item.source_match_id not in discovered:
            discovered[item.source_match_id] = item

    for anchor in soup.find_all("a", href=True):
        if not isinstance(anchor, Tag):
            continue
        source_match_id = _match_id_from_href(anchor.get("href"))
        if not source_match_id or source_match_id in discovered:
            continue
        item = _discover_from_node(anchor, base_url, now)
        if item and item.source_match_id not in discovered:
            discovered[item.source_match_id] = item

    return list(discovered.values())


def _innings_from_scorecard(scorecard: Scorecard) -> list[InningsSummary]:
    summaries: list[InningsSummary] = []
    for entry in scorecard.innings:
        legal_balls = overs_to_balls(entry.overs)
        summaries.append(
            InningsSummary(
                team=entry.team,
                team_short=entry.team_short,
                runs=entry.runs,
                wickets=entry.wickets,
                overs=entry.overs,
                legal_balls=legal_balls,
                run_rate=entry.run_rate,
            )
        )
    return summaries


def parse_match_page(html: str, source_match_id: str, now: datetime | None = None) -> MatchPageFields:
    """Extract the fields available on a public match page."""

    soup = BeautifulSoup(html or "", "html.parser")
    root = soup.select_one(f'[data-match-id="{source_match_id}"]') or soup.select_one("[data-match-id]")
    scope: Tag = root if isinstance(root, Tag) else soup

    title = clean_text(scope.get("data-match-title")) or (
        clean_text(scope.select_one("[data-match-title], h1").get_text(" ", strip=True))
        if scope.select_one("[data-match-title], h1")
        else None
    )
    competition = clean_text(scope.get("data-series")) or (
        clean_text(scope.select_one("[data-series], .cb-series").get_text(" ", strip=True))
        if scope.select_one("[data-series], .cb-series")
        else None
    ) or None
    venue = clean_text(scope.get("data-venue")) or (
        clean_text(scope.select_one("[data-venue], .cb-venue").get_text(" ", strip=True))
        if scope.select_one("[data-venue], .cb-venue")
        else None
    ) or None
    status_node = scope.select_one("[data-status-text], .cb-mtch-status")
    status_text = clean_text(scope.get("data-status-text")) or (
        clean_text(status_node.get_text(" ", strip=True)) if status_node is not None else None
    )
    time_node = scope.select_one("time[datetime]")
    start_time = parse_dt(scope.get("data-start-time")) or (
        parse_dt(time_node.get("datetime")) if time_node is not None else None
    )
    teams = _team_refs(scope)
    if len(teams) < 2 and title:
        teams = _teams_from_title(title)
    format_value = clean_text(scope.get("data-format")) or infer_format(title, competition, status_text)
    scorecard = parse_scorecard(html)
    innings = _innings_from_scorecard(scorecard)
    state = normalize_state(scope.get("data-state"), status_text or "", start_time, now) if (
        scope.get("data-state") or status_text
    ) else None

    has_info = any([title, competition, venue, status_text, start_time, teams, scorecard.innings])
    return MatchPageFields(
        title=title or None,
        competition=competition,
        format=format_value,
        venue=venue,
        state=state,
        status_text=status_text or None,
        start_time=start_time,
        teams=teams,
        innings=innings,
        scorecard=scorecard,
        has_match_info=bool(has_info),
    )


def discovered_to_summary(item: DiscoveredMatch, synced_at: datetime, internal_match_id: str) -> MatchSummary:
    return MatchSummary(
        internal_match_id=internal_match_id,
        source_type="CRICBUZZ",
        source_match_id=item.source_match_id,
        data_type="SCORE_SNAPSHOT",
        title=item.title,
        competition=item.competition,
        format=item.format,
        venue=item.venue,
        state=item.state,
        status_text=item.status_text,
        start_time=item.start_time,
        teams=item.teams,
        innings=item.innings,
        scoreline=item.scoreline or item.status_text or "Fixture",
        source_url=item.source_url,
        last_synced_at=synced_at,
        data_freshness=0,
    )


def scorecard_to_innings(scorecard: Scorecard) -> list[InningsSummary]:
    """Public helper used by the sync service for scorecard-only updates."""
    return _innings_from_scorecard(scorecard)


def innings_from_scorecard_entry(entry: InningsScorecard) -> InningsSummary:
    legal_balls = overs_to_balls(entry.overs)
    return InningsSummary(
        team=entry.team,
        team_short=entry.team_short,
        runs=entry.runs,
        wickets=entry.wickets,
        overs=entry.overs,
        legal_balls=legal_balls,
        run_rate=entry.run_rate or (round(entry.runs / legal_balls * 6, 2) if legal_balls else 0.0),
    )


def to_int_safe(value: Any, default: int = 0) -> int:
    return to_int(value, default)

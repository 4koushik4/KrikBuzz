"""Player information derived from parsed scorecards and commentary."""

from __future__ import annotations

from dataclasses import dataclass

from ..schemas.delivery import CommentaryEntry
from ..schemas.score import Scorecard


@dataclass
class PlayerRef:
    name: str
    team: str
    role: str


def players_from_scorecard(scorecard: Scorecard) -> list[PlayerRef]:
    """List every named batter and bowler with their side and role."""

    players: list[PlayerRef] = []
    seen: set[tuple[str, str, str]] = set()
    for innings in scorecard.innings:
        for batter in innings.batting:
            key = (batter.name.lower(), innings.team, "batter")
            if key not in seen:
                seen.add(key)
                players.append(PlayerRef(name=batter.name, team=innings.team, role="batter"))
        for bowler in innings.bowling:
            key = (bowler.name.lower(), innings.team, "bowler")
            if key not in seen:
                seen.add(key)
                players.append(PlayerRef(name=bowler.name, team=innings.team, role="bowler"))
    return players


def players_from_commentary(entries: list[CommentaryEntry]) -> list[PlayerRef]:
    players: list[PlayerRef] = []
    seen: set[str] = set()
    for entry in entries:
        for name, role in ((entry.batter, "batter"), (entry.bowler, "bowler")):
            if not name or name.lower() in seen:
                continue
            seen.add(name.lower())
            players.append(PlayerRef(name=name, team="", role=role))
    return players

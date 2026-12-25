"""Team information helpers built on parsed match pages."""

from __future__ import annotations

import re

from ..parsers.match_parser import infer_format, team_short
from ..schemas.match import TeamRef


def team_ref(name: str, short: str | None = None, image: str | None = None) -> TeamRef | None:
    cleaned = (name or "").strip()
    if not cleaned:
        return None
    return TeamRef(name=cleaned, short=team_short(cleaned, short), image=image or None)


def teams_from_title(title: str) -> list[TeamRef]:
    parts = re.split(r"\s+(?:vs\.?|v)\s+", title or "", maxsplit=1, flags=re.IGNORECASE)
    if len(parts) != 2:
        return []
    return [ref for part in parts if (ref := team_ref(part)) is not None]


def dedupe_teams(teams: list[TeamRef]) -> list[TeamRef]:
    seen: set[str] = set()
    unique: list[TeamRef] = []
    for team in teams:
        key = team.name.lower()
        if key in seen:
            continue
        seen.add(key)
        unique.append(team)
    return unique


def match_format_from_title(title: str) -> str | None:
    return infer_format(title)

"""Scorecard extraction (scorecards are served on the public match page)."""

from __future__ import annotations

from ..parsers.score_parser import parse_scorecard
from ..schemas.score import Scorecard


def parse_scorecard_html(html: str) -> Scorecard:
    return parse_scorecard(html)

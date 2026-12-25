"""Discovery of publicly listed matches."""

from __future__ import annotations

from datetime import datetime

from ..parsers.match_parser import DiscoveredMatch, parse_match_listing
from .client import CricbuzzClient

LIVE_SCORES_PATH = "/cricket-match/live-scores"


async def fetch_live_scores_html(client: CricbuzzClient, *, ttl_seconds: float | None = None) -> str:
    return await client.fetch_html(LIVE_SCORES_PATH, ttl_seconds=ttl_seconds)


def parse_live_scores(html: str, base_url: str, now: datetime | None = None) -> list[DiscoveredMatch]:
    return parse_match_listing(html, base_url=base_url, now=now)


async def scrape_live_scores(client: CricbuzzClient, now: datetime | None = None) -> list[DiscoveredMatch]:
    html = await fetch_live_scores_html(client)
    return parse_live_scores(html, client.settings.base_url, now=now)

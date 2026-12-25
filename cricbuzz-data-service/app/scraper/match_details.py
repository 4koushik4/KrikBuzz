"""Match page fetching and parsing."""

from __future__ import annotations

from datetime import datetime
from urllib.parse import urlparse

from ..parsers.match_parser import MatchPageFields, parse_match_page
from .client import CricbuzzClient


def match_path(item_url: str | None, source_match_id: str) -> str:
    if item_url:
        parsed = urlparse(item_url)
        if parsed.path:
            return parsed.path
    return f"/live-cricket-scores/{source_match_id}"


async def fetch_match_page(client: CricbuzzClient, item_url: str | None, source_match_id: str, *, ttl_seconds: float | None = None) -> str:
    return await client.fetch_html(match_path(item_url, source_match_id), ttl_seconds=ttl_seconds)


def parse_match_page_html(html: str, source_match_id: str, now: datetime | None = None) -> MatchPageFields:
    return parse_match_page(html, source_match_id, now=now)

"""Public commentary page fetching and parsing."""

from __future__ import annotations

from ..parsers.delivery_parser import DedupeResult, parse_commentary, parse_deliveries
from ..schemas.delivery import CommentaryEntry
from .client import CricbuzzClient
from .match_details import match_path


def commentary_path(item_url: str | None, source_match_id: str) -> str:
    """Derive the public commentary page path from the match page path."""

    path = match_path(item_url, source_match_id)
    if "/live-cricket-scores/" in path:
        return path.replace("/live-cricket-scores/", "/live-cricket-commentary/", 1)
    return f"/live-cricket-commentary/{source_match_id}"


async def fetch_commentary_html(client: CricbuzzClient, item_url: str | None, source_match_id: str, *, ttl_seconds: float | None = None) -> str:
    return await client.fetch_html(commentary_path(item_url, source_match_id), ttl_seconds=ttl_seconds)


def parse_commentary_html(html: str, source_match_id: str) -> list[CommentaryEntry]:
    return parse_commentary(html, source_match_id)


def parse_deliveries_html(html: str, source_match_id: str) -> DedupeResult:
    return parse_deliveries(html, source_match_id)

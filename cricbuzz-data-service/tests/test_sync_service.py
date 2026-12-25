from __future__ import annotations

import asyncio

import httpx

from app.config import Settings
from app.scraper.client import CricbuzzClient
from app.services.match_service import MatchStore
from app.services.sync_service import SyncService

from conftest import load_fixture

ROBOTS_ALLOW = "User-agent: *\nAllow: /\n"
LISTING = load_fixture("live_scores.html")
MATCH_PAGE = load_fixture("match_page.html")
COMMENTARY = load_fixture("commentary.html")

MINIMAL_118725 = """
<article data-match-id="118725" data-match-title="Pakistan vs New Zealand" data-state="live"
  data-series="Pakistan Super League 2026" data-format="T20" data-venue="Gaddafi Stadium, Lahore"
  data-status-text="Pakistan batting - 98/2 after 12 overs">
  <h1>Pakistan vs New Zealand</h1>
  <span data-team="Pakistan" data-short="PAK">Pakistan</span>
  <span data-team="New Zealand" data-short="NZ">New Zealand</span>
</article>
"""

MINIMAL_118726 = """
<article data-match-id="118726" data-match-title="Sri Lanka vs Bangladesh" data-state="upcoming"
  data-series="Asia Cup 2026" data-format="T20" data-venue="Dubai International Cricket Stadium"
  data-status-text="Match starts at 09:00 GMT" data-start-time="2026-12-26T09:00:00+00:00">
  <h1>Sri Lanka vs Bangladesh</h1>
  <span data-team="Sri Lanka" data-short="SL">Sri Lanka</span>
  <span data-team="Bangladesh" data-short="BAN">Bangladesh</span>
</article>
"""

MINIMAL_118727 = """
<article data-match-id="118727" data-match-title="West Indies vs Ireland" data-state="completed"
  data-series="ICC World Cup Qualifier 2026" data-format="ODI" data-venue="Kensington Oval, Bridgetown"
  data-status-text="West Indies won by 64 runs">
  <h1>West Indies vs Ireland</h1>
  <span data-team="West Indies" data-short="WI">West Indies</span>
  <span data-team="Ireland" data-short="IRE">Ireland</span>
</article>
"""

EMPTY_COMMENTARY = '<ul class="cb-ltst-wgt-hdr"></ul>'


def make_settings(**overrides) -> Settings:
    base = dict(
        base_url="https://www.cricbuzz.com",
        min_request_interval_seconds=0.0,
        cache_ttl_seconds=0.0,
        max_retries=0,
        backoff_base_seconds=0.001,
        sync_enabled=False,
        respect_robots_txt=True,
        robots_fail_closed=True,
        internal_api_key="test-key",
        max_requests_per_sync=100,
    )
    base.update(overrides)
    return Settings(**base)


def site_handler(paths: list[str] | None = None, *, delay: float = 0.0):
    async def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if paths is not None:
            paths.append(path)
        if delay:
            await asyncio.sleep(delay)
        if path == "/robots.txt":
            return httpx.Response(200, text=ROBOTS_ALLOW)
        if path == "/cricket-match/live-scores":
            return httpx.Response(200, text=LISTING)
        if path.startswith("/live-cricket-scores/118724"):
            return httpx.Response(200, text=MATCH_PAGE)
        if path.startswith("/live-cricket-commentary/118724"):
            return httpx.Response(200, text=COMMENTARY)
        if path.startswith("/live-cricket-scores/118725"):
            return httpx.Response(200, text=MINIMAL_118725)
        if path.startswith("/live-cricket-commentary/118725"):
            return httpx.Response(200, text=EMPTY_COMMENTARY)
        if path.startswith("/live-cricket-scores/118727"):
            return httpx.Response(200, text=MINIMAL_118727)
        if path.startswith("/live-cricket-commentary/118727"):
            return httpx.Response(200, text=EMPTY_COMMENTARY)
        if path.startswith("/live-cricket-scores/118726"):
            return httpx.Response(200, text=MINIMAL_118726)
        return httpx.Response(404, text="not found")

    return handler


async def run_once(handler, store: MatchStore | None = None, **settings_overrides):
    settings = make_settings(**settings_overrides)
    client = CricbuzzClient(settings, transport=httpx.MockTransport(handler))
    target_store = store or MatchStore()
    sync = SyncService(client, target_store, settings)
    outcome = await sync.run_sync("manual")
    await client.aclose()
    return outcome, target_store, sync


def test_multiple_matches_are_discovered_and_normalized() -> None:
    paths: list[str] = []
    outcome, store, sync = asyncio.run(run_once(site_handler(paths)))

    assert outcome.triggered is True
    assert outcome.already_running is False
    assert outcome.status.status == "ok"
    assert outcome.status.scraper_state == "ok"
    assert outcome.status.limitation is None
    assert store.counts() == {"live": 2, "upcoming": 1, "completed": 1, "total": 4}
    assert outcome.status.active_matches == 2

    live = store.get("cb-118724")
    assert live is not None
    assert live.source_match_id == "118724"
    detail = store.detail("cb-118724")
    assert detail is not None
    assert detail.internal_match_id == "cb-118724"
    assert detail.source_type == "CRICBUZZ"
    assert detail.source_match_id == "118724"
    assert detail.data_type == "SCORE_SNAPSHOT"
    assert detail.data_freshness >= 0
    assert detail.deliveries_available is True
    assert detail.scorecard_available is True
    assert detail.commentary_available is True
    assert detail.scorecard is not None and len(detail.scorecard.innings) == 2
    assert detail.delivery_count == 5
    assert detail.commentary_count == 7

    deliveries = store.deliveries_for("cb-118724")
    assert deliveries is not None
    assert [item.ball_label for item in deliveries] == ["15.6", "16.1", "16.2", "16.3", "16.4"]
    assert all(item.data_type == "DELIVERY" and item.source_type == "CRICBUZZ" for item in deliveries)

    # Live matches are refreshed before completed and upcoming ones.
    assert paths[0] == "/robots.txt"
    assert paths[1] == "/cricket-match/live-scores"
    live_724 = paths.index("/live-cricket-scores/118724/india-vs-australia-3rd-t20i")
    live_725 = paths.index("/live-cricket-scores/118725/pakistan-vs-new-zealand-2nd-t20i")
    completed = paths.index("/live-cricket-scores/118727/west-indies-vs-ireland-3rd-odi")
    upcoming = paths.index("/live-cricket-scores/118726/sri-lanka-vs-bangladesh-1st-t20i")
    assert live_724 < completed and live_725 < completed < upcoming


def test_repeated_sync_does_not_duplicate_deliveries_or_matches() -> None:
    store = MatchStore()
    asyncio.run(run_once(site_handler(), store))
    first = store.get("cb-118724")
    assert first is not None
    assert len(first.deliveries) == 5

    outcome, store, _ = asyncio.run(run_once(site_handler(), store))
    assert outcome.status.status == "ok"
    record = store.get("cb-118724")
    assert record is not None
    assert len(record.deliveries) == 5
    assert len(record.delivery_order) == 5
    assert record.delivery_order == list(dict.fromkeys(record.delivery_order))
    # Feed scores are corrections-free on the second identical pass.
    assert store.counts()["total"] == 4
    assert record.commentary_count if hasattr(record, "commentary_count") else len(record.commentary) == 7


def test_sync_respects_the_request_budget() -> None:
    paths: list[str] = []
    outcome, store, _ = asyncio.run(run_once(site_handler(paths), max_requests_per_sync=1))
    assert outcome.status.status == "ok"
    assert store.counts()["total"] == 4
    assert paths == ["/robots.txt", "/cricket-match/live-scores"]
    record = store.get("cb-118724")
    assert record is not None
    assert record.deliveries == {}
    assert record.scorecard is None


def test_blocked_source_is_reported_and_cached_data_is_kept() -> None:
    store = MatchStore()
    asyncio.run(run_once(site_handler(), store))
    updated_before = store.get("cb-118724").last_synced_at  # type: ignore[union-attr]

    async def blocked_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(403, text="<html><body>Access Denied</body></html>")

    outcome, store, sync = asyncio.run(run_once(blocked_handler, store))
    assert outcome.triggered is True
    assert outcome.status.status == "blocked"
    assert outcome.status.scraper_state == "blocked"
    assert outcome.status.limitation is not None
    assert "refused automated access" in outcome.status.limitation
    assert store.counts()["total"] == 4  # cached matches survive the outage
    assert store.get("cb-118724").last_synced_at == updated_before  # type: ignore[union-attr]

    # Recovery after restart: a fresh client on the same store resumes normally.
    outcome2, store, _ = asyncio.run(run_once(site_handler(), store))
    assert outcome2.status.status == "ok"
    assert outcome2.status.scraper_state == "ok"
    assert outcome2.status.limitation is None
    assert store.get("cb-118724").last_synced_at > updated_before  # type: ignore[union-attr]


def test_robots_disallow_reports_a_limitation() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text="User-agent: *\nDisallow: /cricket-match/\n")
        raise AssertionError("no page may be fetched when robots disallows it")

    outcome, store, _ = asyncio.run(run_once(handler))
    assert outcome.status.status == "blocked"
    assert outcome.status.scraper_state == "robots_disallowed"
    assert outcome.status.limitation is not None
    assert "disallows" in outcome.status.limitation
    assert store.counts()["total"] == 0


def test_rate_limited_source_is_degraded_not_fabricated() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text=ROBOTS_ALLOW)
        return httpx.Response(429, text="slow down")

    outcome, store, _ = asyncio.run(run_once(handler, max_retries=1))
    assert outcome.status.status == "error"
    assert outcome.status.scraper_state == "rate_limited"
    assert outcome.status.limitation is not None
    assert store.counts()["total"] == 0


def test_only_one_worker_runs_at_a_time() -> None:
    async def run() -> tuple[bool, bool]:
        settings = make_settings()
        client = CricbuzzClient(settings, transport=httpx.MockTransport(site_handler(delay=0.05)))
        store = MatchStore()
        sync = SyncService(client, store, settings)
        try:
            first, second = await asyncio.gather(sync.run_sync("manual"), sync.run_sync("manual"))
            return first.triggered, second.triggered
        finally:
            await client.aclose()

    triggered = asyncio.run(run())
    assert sorted(triggered) == [False, True]


def test_next_interval_follows_match_state() -> None:
    store = MatchStore()
    settings = make_settings(live_refresh_seconds=30, upcoming_refresh_seconds=600, completed_refresh_seconds=3600)
    client = CricbuzzClient(settings, transport=httpx.MockTransport(site_handler()))
    sync = SyncService(client, store, settings)
    try:
        assert sync.next_interval_seconds() == 30  # empty store probes soon
        asyncio.run(sync.run_sync("manual"))
        assert sync.next_interval_seconds() == 30  # live matches present
    finally:
        asyncio.run(client.aclose())

from __future__ import annotations

import asyncio
import time

import httpx
import pytest

from app.config import Settings
from app.scraper.client import CricbuzzClient, RateLimiter, ScrapeError
from app.services.cache_service import TTLCache

from conftest import load_fixture

ROBOTS_ALLOW = "User-agent: *\nAllow: /\n"


def make_settings(**overrides) -> Settings:
    base = dict(
        base_url="https://www.cricbuzz.com",
        min_request_interval_seconds=0.0,
        cache_ttl_seconds=0.0,
        max_retries=2,
        backoff_base_seconds=0.001,
        sync_enabled=False,
        respect_robots_txt=True,
        robots_fail_closed=True,
        internal_api_key="test-key",
    )
    base.update(overrides)
    return Settings(**base)


def test_ttl_cache_expires_entries_and_tracks_stats() -> None:
    cache: TTLCache[str] = TTLCache(ttl_seconds=10)
    cache.set("a", "value", now=0)
    assert cache.get("a", now=5) == "value"
    assert cache.get("a", now=11) is None
    assert cache.get("missing", now=1) is None
    stats = cache.stats()
    assert stats["hits"] == 1 and stats["misses"] == 2


def test_rate_limiter_serializes_requests() -> None:
    async def run() -> float:
        limiter = RateLimiter(0.05)
        await limiter.acquire()
        started = time.monotonic()
        await limiter.acquire()
        return time.monotonic() - started

    elapsed = asyncio.run(run())
    assert elapsed >= 0.04


def test_robots_disallow_stops_collection() -> None:
    requests: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request.url.path)
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text="User-agent: *\nDisallow: /cricket-match/\n")
        return httpx.Response(200, text="should not be fetched")

    async def run() -> None:
        client = CricbuzzClient(make_settings(), transport=httpx.MockTransport(handler))
        try:
            with pytest.raises(ScrapeError) as excinfo:
                await client.fetch_html("/cricket-match/live-scores")
            assert excinfo.value.code == "ROBOTS_DISALLOWED"
            assert client.stats.requests_made == 0
        finally:
            await client.aclose()

    asyncio.run(run())
    assert requests == ["/robots.txt"]


def test_robots_access_denied_reports_blocked() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(403, text="<html><body>Access Denied</body></html>")

    async def run() -> None:
        client = CricbuzzClient(make_settings(), transport=httpx.MockTransport(handler))
        try:
            with pytest.raises(ScrapeError) as excinfo:
                await client.fetch_html("/cricket-match/live-scores")
            assert excinfo.value.code == "ACCESS_BLOCKED"
        finally:
            await client.aclose()

    asyncio.run(run())


def test_blocked_page_body_is_detected_even_with_http_200() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text=ROBOTS_ALLOW)
        return httpx.Response(200, text="<HTML><HEAD><TITLE>Access Denied</TITLE></HEAD><BODY></BODY></HTML>")

    async def run() -> None:
        client = CricbuzzClient(make_settings(), transport=httpx.MockTransport(handler))
        try:
            with pytest.raises(ScrapeError) as excinfo:
                await client.fetch_html("/cricket-match/live-scores")
            assert excinfo.value.code == "ACCESS_BLOCKED"
        finally:
            await client.aclose()

    asyncio.run(run())


def test_transient_errors_retry_with_backoff_then_succeed() -> None:
    calls = {"page": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text=ROBOTS_ALLOW)
        calls["page"] += 1
        if calls["page"] == 1:
            return httpx.Response(503, text="busy")
        if calls["page"] == 2:
            return httpx.Response(429, text="slow down", headers={"retry-after": "0"})
        return httpx.Response(200, text="<html>ok</html>")

    async def run() -> None:
        client = CricbuzzClient(make_settings(max_retries=2), transport=httpx.MockTransport(handler))
        try:
            html = await client.fetch_html("/cricket-match/live-scores")
            assert html == "<html>ok</html>"
            assert client.stats.requests_made == 3
            assert client.stats.retries == 2
        finally:
            await client.aclose()

    asyncio.run(run())


def test_rate_limited_after_retries_is_reported() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text=ROBOTS_ALLOW)
        return httpx.Response(429, text="slow down")

    async def run() -> None:
        client = CricbuzzClient(make_settings(max_retries=1), transport=httpx.MockTransport(handler))
        try:
            with pytest.raises(ScrapeError) as excinfo:
                await client.fetch_html("/cricket-match/live-scores")
            assert excinfo.value.code == "RATE_LIMITED"
            assert client.stats.requests_made == 2
        finally:
            await client.aclose()

    asyncio.run(run())


def test_network_failure_is_reported_as_unavailable() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text=ROBOTS_ALLOW)
        raise httpx.ConnectError("network down", request=request)

    async def run() -> None:
        client = CricbuzzClient(make_settings(max_retries=1), transport=httpx.MockTransport(handler))
        try:
            with pytest.raises(ScrapeError) as excinfo:
                await client.fetch_html("/cricket-match/live-scores")
            assert excinfo.value.code == "UNAVAILABLE"
        finally:
            await client.aclose()

    asyncio.run(run())


def test_responses_are_cached() -> None:
    calls = {"page": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text=ROBOTS_ALLOW)
        calls["page"] += 1
        return httpx.Response(200, text="<html>cached</html>")

    async def run() -> None:
        client = CricbuzzClient(
            make_settings(cache_ttl_seconds=60, max_retries=0), transport=httpx.MockTransport(handler)
        )
        try:
            first = await client.fetch_html("/cricket-match/live-scores")
            second = await client.fetch_html("/cricket-match/live-scores")
            assert first == second == "<html>cached</html>"
            assert calls["page"] == 1
            assert client.stats.cache_hits == 1
        finally:
            await client.aclose()

    asyncio.run(run())


def test_robots_fetch_failure_fails_closed() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, text="error")

    async def run() -> None:
        client = CricbuzzClient(make_settings(), transport=httpx.MockTransport(handler))
        try:
            with pytest.raises(ScrapeError) as excinfo:
                await client.fetch_html("/cricket-match/live-scores")
            assert excinfo.value.code == "ACCESS_BLOCKED"
        finally:
            await client.aclose()

    asyncio.run(run())


def test_robots_can_be_disabled_for_isolated_parsing_sessions() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(403, text="Access Denied")
        return httpx.Response(200, text="<html>ok</html>")

    async def run() -> None:
        client = CricbuzzClient(make_settings(respect_robots_txt=False), transport=httpx.MockTransport(handler))
        try:
            assert await client.fetch_html("/cricket-match/live-scores") == "<html>ok</html>"
        finally:
            await client.aclose()

    asyncio.run(run())


def test_fixture_loads() -> None:
    assert "Live Cricket Scores" in load_fixture("live_scores.html")

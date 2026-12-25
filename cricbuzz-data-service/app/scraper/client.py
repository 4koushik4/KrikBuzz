"""Reusable, polite HTTP client for public Cricbuzz pages.

Safety properties:
  * checks robots.txt before fetching a page (and fails closed when robots.txt
    cannot be read),
  * enforces a conservative minimum gap between requests,
  * retries only transient failures with exponential backoff,
  * stops immediately and reports the limitation when access is refused,
  * caches responses for a short TTL so repeated work does not re-fetch.
"""

from __future__ import annotations

import asyncio
import random
import time
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser

import httpx

from ..config import Settings
from ..logging_config import get_logger, log_event
from ..services.cache_service import TTLCache

logger = get_logger("cricbuzz.client")


class ScrapeError(Exception):
    """A source access failure with a machine-readable code."""

    def __init__(self, code: str, message: str, *, status: int | None = None, retryable: bool = False) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.retryable = retryable


@dataclass
class ClientStats:
    requests_made: int = 0
    cache_hits: int = 0
    retries: int = 0
    last_error: str | None = None


@dataclass
class RobotsDecision:
    allowed: bool
    code: str = "ok"
    message: str | None = None


class RateLimiter:
    """Serializes requests so no two go out closer than ``min_interval``."""

    def __init__(self, min_interval_seconds: float) -> None:
        self.min_interval_seconds = min_interval_seconds
        self._lock = asyncio.Lock()
        self._next_allowed = 0.0

    async def acquire(self) -> None:
        if self.min_interval_seconds <= 0:
            return
        async with self._lock:
            wait = self._next_allowed - time.monotonic()
            if wait > 0:
                await asyncio.sleep(wait)
            self._next_allowed = time.monotonic() + self.min_interval_seconds


def _looks_blocked(body: str) -> bool:
    snippet = body[:2000].lower()
    return "access denied" in snippet or "you don't have permission to access" in snippet


class CricbuzzClient:
    def __init__(self, settings: Settings, *, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.settings = settings
        self.stats = ClientStats()
        self._cache: TTLCache[str] = TTLCache(settings.cache_ttl_seconds)
        self._limiter = RateLimiter(settings.min_request_interval_seconds)
        self._robots_cache: dict[str, tuple[float, RobotsDecision]] = {}
        self._http = httpx.AsyncClient(
            headers={
                "User-Agent": settings.user_agent,
                "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
                "Accept-Language": "en-US,en;q=0.8",
                "Cache-Control": "no-cache",
            },
            timeout=httpx.Timeout(settings.request_timeout_seconds),
            follow_redirects=True,
            transport=transport,
        )

    async def aclose(self) -> None:
        await self._http.aclose()

    def _absolute(self, path_or_url: str) -> str:
        if path_or_url.startswith("http://") or path_or_url.startswith("https://"):
            return path_or_url
        return urljoin(self.settings.base_url.rstrip("/") + "/", path_or_url.lstrip("/"))

    async def _robots_decision(self, url: str) -> RobotsDecision:
        parsed = urlparse(url)
        origin = f"{parsed.scheme}://{parsed.netloc}"
        now = time.monotonic()
        cached = self._robots_cache.get(origin)
        if cached and cached[0] > now:
            return cached[1]

        robots_url = f"{origin}/robots.txt"
        try:
            response = await self._http.get(robots_url)
        except httpx.HTTPError as error:
            decision = (
                RobotsDecision(False, "unavailable", f"robots.txt could not be read ({error.__class__.__name__}); stopped collecting.")
                if self.settings.robots_fail_closed
                else RobotsDecision(True)
            )
            self._robots_cache[origin] = (now + 600, decision)
            return decision

        body = response.text if response.status_code < 400 else ""
        if response.status_code in (401, 403) or _looks_blocked(body) or response.status_code >= 400:
            decision = RobotsDecision(
                False,
                "blocked",
                f"The data source refused automated access to robots.txt (HTTP {response.status_code}); stopped collecting.",
            )
            self._robots_cache[origin] = (now + 600, decision)
            return decision

        parser = RobotFileParser()
        parser.set_url(robots_url)
        parser.parse(body.splitlines())
        if not parser.can_fetch(self.settings.user_agent, url):
            decision = RobotsDecision(False, "robots_disallowed", "robots.txt disallows this path for our user agent; stopped collecting.")
        else:
            decision = RobotsDecision(True)
        self._robots_cache[origin] = (now + 600, decision)
        return decision

    def _backoff_seconds(self, attempt: int, retry_after: str | None = None) -> float:
        if retry_after:
            try:
                seconds = float(retry_after)
                return max(0.0, min(60.0, seconds))
            except ValueError:
                pass
        base = self.settings.backoff_base_seconds * (2**attempt)
        jitter = random.uniform(0, max(0.0, base * 0.25))
        return min(30.0, base + jitter)

    def invalidate_cache(self, path_or_url: str) -> None:
        self._cache.invalidate(self._absolute(path_or_url))

    async def fetch_html(self, path_or_url: str, *, ttl_seconds: float | None = None) -> str:
        url = self._absolute(path_or_url)

        cached = self._cache.get(url)
        if cached is not None:
            self.stats.cache_hits += 1
            return cached

        if self.settings.respect_robots_txt:
            decision = await self._robots_decision(url)
            if not decision.allowed:
                code = (
                    "ACCESS_BLOCKED"
                    if decision.code == "blocked"
                    else "ROBOTS_DISALLOWED"
                    if decision.code == "robots_disallowed"
                    else "UNAVAILABLE"
                )
                self.stats.last_error = decision.message
                raise ScrapeError(code, decision.message or "Access refused by robots policy")

        last_error: ScrapeError | None = None
        for attempt in range(self.settings.max_retries + 1):
            await self._limiter.acquire()
            retry_after: str | None = None
            try:
                self.stats.requests_made += 1
                response = await self._http.get(url)
            except httpx.TimeoutException:
                last_error = ScrapeError("TIMEOUT", f"Request timed out for {url}", retryable=True)
            except httpx.HTTPError as error:
                last_error = ScrapeError(
                    "UNAVAILABLE", f"Request failed for {url}: {error.__class__.__name__}", retryable=True
                )
            else:
                status = response.status_code
                body = response.text
                retry_after = response.headers.get("retry-after")

                if status in (401, 403) or _looks_blocked(body):
                    self.stats.last_error = f"HTTP {status}: access refused"
                    raise ScrapeError(
                        "ACCESS_BLOCKED",
                        f"The data source refused automated access (HTTP {status}); stopped collecting.",
                        status=status,
                    )
                if status == 429:
                    last_error = ScrapeError(
                        "RATE_LIMITED", "The data source rate-limited the request (HTTP 429)", status=status, retryable=True
                    )
                elif status >= 500:
                    last_error = ScrapeError(
                        "UPSTREAM", f"The data source returned an upstream error (HTTP {status})", status=status, retryable=True
                    )
                elif status >= 400:
                    self.stats.last_error = f"HTTP {status}"
                    raise ScrapeError("HTTP_ERROR", f"The data source responded with HTTP {status}", status=status)
                elif not body.strip():
                    last_error = ScrapeError(
                        "INVALID_RESPONSE", f"The data source returned an empty response for {url}", status=status, retryable=True
                    )
                else:
                    self._cache.set(url, body, ttl_seconds=ttl_seconds)
                    return body

            if attempt < self.settings.max_retries and last_error and last_error.retryable:
                delay = self._backoff_seconds(attempt, retry_after)
                self.stats.retries += 1
                log_event(
                    logger,
                    30,
                    "Retrying source request",
                    url=url,
                    attempt=attempt + 1,
                    delaySeconds=round(delay, 2),
                    reason=last_error.code,
                )
                await asyncio.sleep(delay)
                continue
            break

        final = last_error or ScrapeError("UPSTREAM", f"Request failed for {url}")
        self.stats.last_error = final.message
        if final.code == "RATE_LIMITED":
            raise ScrapeError("RATE_LIMITED", final.message, status=final.status)
        if final.retryable and final.code in {"TIMEOUT", "UNAVAILABLE"}:
            raise ScrapeError("UNAVAILABLE", final.message)
        raise final

    def cache_stats(self) -> dict[str, Any]:
        return {
            "requests_made": self.stats.requests_made,
            "cache_hits": self.stats.cache_hits,
            "retries": self.stats.retries,
            "cache": self._cache.stats(),
        }

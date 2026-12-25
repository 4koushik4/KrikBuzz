"""Environment-driven configuration for cricbuzz-data-service."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv
from pydantic import BaseModel

SERVICE_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(SERVICE_ROOT / ".env", override=False)


def _bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() not in {"0", "false", "no", "off"}


def _int(name: str, default: int, minimum: int = 0) -> int:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        return max(minimum, int(float(raw)))
    except ValueError:
        return default


def _float(name: str, default: float, minimum: float = 0.0) -> float:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        return max(minimum, float(raw))
    except ValueError:
        return default


class Settings(BaseModel):
    service_name: str = "cricbuzz-data-service"
    version: str = "1.0.0"
    host: str = "0.0.0.0"
    port: int = 8000

    # Source site + polite client behaviour.
    base_url: str = "https://www.cricbuzz.com"
    user_agent: str = "KrikbuzzDataBot/1.0 (+https://krikbuzz.example/bot)"
    request_timeout_seconds: float = 12.0
    min_request_interval_seconds: float = 2.0
    max_retries: int = 3
    backoff_base_seconds: float = 1.0
    cache_ttl_seconds: float = 20.0
    max_requests_per_sync: int = 40
    max_discovered_matches: int = 40

    # Synchronization cadence, paired with the source's own update speed.
    live_refresh_seconds: int = 30
    upcoming_refresh_seconds: int = 600
    completed_refresh_seconds: int = 3600
    sync_enabled: bool = True

    # Access policy. We stop rather than evade blocking when access is refused.
    respect_robots_txt: bool = True
    robots_fail_closed: bool = True

    # Internal authentication for POST /sync/trigger. Empty means "deny all".
    internal_api_key: str = ""

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            host=os.getenv("HOST", "0.0.0.0"),
            port=_int("PORT", 8000, minimum=1),
            base_url=os.getenv("CRICBUZZ_BASE_URL", "https://www.cricbuzz.com").rstrip("/"),
            user_agent=os.getenv("CRICBUZZ_USER_AGENT", cls.model_fields["user_agent"].default),
            request_timeout_seconds=_float("CRICBUZZ_REQUEST_TIMEOUT_SECONDS", 12.0, 0.5),
            min_request_interval_seconds=_float("CRICBUZZ_MIN_REQUEST_INTERVAL_SECONDS", 2.0),
            max_retries=_int("CRICBUZZ_MAX_RETRIES", 3),
            backoff_base_seconds=_float("CRICBUZZ_BACKOFF_BASE_SECONDS", 1.0, 0.05),
            cache_ttl_seconds=_float("CRICBUZZ_CACHE_TTL_SECONDS", 20.0),
            max_requests_per_sync=_int("CRICBUZZ_MAX_REQUESTS_PER_SYNC", 40, 1),
            max_discovered_matches=_int("CRICBUZZ_MAX_DISCOVERED_MATCHES", 40, 1),
            live_refresh_seconds=_int("CRICBUZZ_LIVE_REFRESH_SECONDS", 30, 5),
            upcoming_refresh_seconds=_int("CRICBUZZ_UPCOMING_REFRESH_SECONDS", 600, 5),
            completed_refresh_seconds=_int("CRICBUZZ_COMPLETED_REFRESH_SECONDS", 3600, 5),
            sync_enabled=_bool("CRICBUZZ_SYNC_ENABLED", True),
            respect_robots_txt=_bool("CRICBUZZ_RESPECT_ROBOTS_TXT", True),
            robots_fail_closed=_bool("CRICBUZZ_ROBOTS_FAIL_CLOSED", True),
            internal_api_key=os.getenv("CRICBUZZ_SERVICE_API_KEY", "").strip(),
        )

    @property
    def rate_limit_per_minute(self) -> int:
        if self.min_request_interval_seconds <= 0:
            return 0
        return int(60 / self.min_request_interval_seconds)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings.from_env()

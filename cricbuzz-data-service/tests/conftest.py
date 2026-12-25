from __future__ import annotations

from pathlib import Path

import pytest

from app.config import Settings

FIXTURES = Path(__file__).parent / "fixtures"


def load_fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


@pytest.fixture
def settings() -> Settings:
    return Settings(
        base_url="https://www.cricbuzz.com",
        min_request_interval_seconds=0.0,
        cache_ttl_seconds=0.0,
        max_retries=0,
        backoff_base_seconds=0.01,
        sync_enabled=False,
        respect_robots_txt=True,
        internal_api_key="test-internal-key",
        max_requests_per_sync=50,
    )

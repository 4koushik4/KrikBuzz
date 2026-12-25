from __future__ import annotations

from datetime import datetime, timezone

import httpx
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.parsers.delivery_parser import parse_commentary, parse_deliveries
from app.parsers.match_parser import parse_match_listing, parse_match_page

from conftest import load_fixture

ROBOTS_ALLOW = "User-agent: *\nAllow: /\n"
LISTING = load_fixture("live_scores.html")
MATCH_PAGE = load_fixture("match_page.html")
COMMENTARY = load_fixture("commentary.html")

MINIMAL_PAGES = {
    "118725": '<article data-match-id="118725" data-match-title="Pakistan vs New Zealand" data-state="live"><h1>Pakistan vs New Zealand</h1><span data-team="Pakistan" data-short="PAK">Pakistan</span><span data-team="New Zealand" data-short="NZ">New Zealand</span></article>',
    "118726": '<article data-match-id="118726" data-match-title="Sri Lanka vs Bangladesh" data-state="upcoming"><h1>Sri Lanka vs Bangladesh</h1><span data-team="Sri Lanka" data-short="SL">Sri Lanka</span><span data-team="Bangladesh" data-short="BAN">Bangladesh</span></article>',
    "118727": '<article data-match-id="118727" data-match-title="West Indies vs Ireland" data-state="completed"><h1>West Indies vs Ireland</h1><span data-team="West Indies" data-short="WI">West Indies</span><span data-team="Ireland" data-short="IRE">Ireland</span></article>',
}


def make_settings(**overrides) -> Settings:
    base = dict(
        base_url="https://www.cricbuzz.com",
        min_request_interval_seconds=0.0,
        cache_ttl_seconds=0.0,
        max_retries=0,
        backoff_base_seconds=0.001,
        sync_enabled=False,
        respect_robots_txt=True,
        internal_api_key="test-key",
    )
    base.update(overrides)
    return Settings(**base)


def site_handler(request: httpx.Request) -> httpx.Response:
    path = request.url.path
    if path == "/robots.txt":
        return httpx.Response(200, text=ROBOTS_ALLOW)
    if path == "/cricket-match/live-scores":
        return httpx.Response(200, text=LISTING)
    if path.startswith("/live-cricket-scores/118724"):
        return httpx.Response(200, text=MATCH_PAGE)
    if path.startswith("/live-cricket-commentary/118724"):
        return httpx.Response(200, text=COMMENTARY)
    for match_id, body in MINIMAL_PAGES.items():
        if path.startswith(f"/live-cricket-scores/{match_id}"):
            return httpx.Response(200, text=body)
        if path.startswith(f"/live-cricket-commentary/{match_id}"):
            return httpx.Response(200, text='<ul class="cb-ltst-wgt-hdr"></ul>')
    return httpx.Response(404, text="not found")


def populate(app) -> None:
    store = app.state.store
    now = datetime.now(timezone.utc)
    for item in parse_match_listing(LISTING):
        store.upsert_discovery(item, now)
    store.apply_detail("118724", parse_match_page(MATCH_PAGE, "118724"), now)
    store.apply_commentary(
        "118724",
        parse_commentary(COMMENTARY, "118724"),
        parse_deliveries(COMMENTARY, "118724"),
        now,
    )


def test_health_and_empty_directory() -> None:
    app = create_app(make_settings())
    with TestClient(app) as client:
        health = client.get("/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ok"
        assert health.json()["service"] == "cricbuzz-data-service"
        assert health.json()["matches_stored"] == 0

        listed = client.get("/matches")
        assert listed.status_code == 200
        body = listed.json()
        assert body["source_type"] == "CRICBUZZ"
        assert body["matches"] == []
        assert body["sync"]["enabled"] is False
        assert body["sync"]["status"] == "idle"


def test_normalized_directory_endpoints() -> None:
    app = create_app(make_settings())
    populate(app)
    with TestClient(app) as client:
        matches = client.get("/matches").json()["matches"]
        assert len(matches) == 4
        live = client.get("/matches/live").json()["matches"]
        upcoming = client.get("/matches/upcoming").json()["matches"]
        completed = client.get("/matches/completed").json()["matches"]
        assert len(live) == 2 and len(upcoming) == 1 and len(completed) == 1

        first = next(match for match in matches if match["source_match_id"] == "118724")
        assert first["internal_match_id"] == "cb-118724"
        assert first["source_type"] == "CRICBUZZ"
        assert first["data_type"] == "SCORE_SNAPSHOT"
        assert isinstance(first["data_freshness"], int)
        assert first["teams"][0] == {"name": "India", "short": "IND", "image": None}
        assert first["innings"][0]["runs"] == 162


def test_match_detail_scorecard_commentary_and_deliveries() -> None:
    app = create_app(make_settings())
    populate(app)
    with TestClient(app) as client:
        detail = client.get("/matches/cb-118724")
        assert detail.status_code == 200
        body = detail.json()
        assert body["source_match_id"] == "118724"
        assert body["scorecard"]["innings"][0]["batting"][0]["name"] == "Rohit Sharma"
        assert body["delivery_count"] == 5
        assert body["commentary_count"] == 7

        # The source id resolves to the same internal record.
        assert client.get("/matches/118724").status_code == 200
        assert client.get("/matches/cb-000000").status_code == 404

        scorecard = client.get("/matches/cb-118724/scorecard").json()
        assert scorecard["data_type"] == "SCORECARD"
        assert scorecard["available"] is True
        assert len(scorecard["scorecard"]["innings"]) == 2

        commentary = client.get("/matches/cb-118724/commentary").json()
        assert commentary["data_type"] == "COMMENTARY"
        assert commentary["count"] == 7  # one exact repeat was deduplicated
        assert len(commentary["entries"]) == 7
        assert any(entry["over"] is None for entry in commentary["entries"])

        deliveries = client.get("/matches/cb-118724/deliveries").json()
        assert deliveries["data_type"] == "DELIVERY"
        assert deliveries["count"] == 5
        labels = [delivery["ball_label"] for delivery in deliveries["deliveries"]]
        assert labels == ["15.6", "16.1", "16.2", "16.3", "16.4"]
        assert all(delivery["data_type"] == "DELIVERY" for delivery in deliveries["deliveries"])

        # A match without a scorecard still answers with available=false.
        empty = client.get("/matches/cb-118725/scorecard").json()
        assert empty["available"] is False
        assert empty["scorecard"] is None


def test_manual_sync_trigger_requires_the_internal_key() -> None:
    app = create_app(make_settings())
    with TestClient(app) as client:
        assert client.post("/sync/trigger").status_code == 401
        wrong = client.post("/sync/trigger", headers={"x-internal-api-key": "wrong"})
        assert wrong.status_code == 401


def test_manual_sync_trigger_fails_closed_without_configured_key() -> None:
    app = create_app(make_settings(internal_api_key=""))
    with TestClient(app) as client:
        assert client.post("/sync/trigger", headers={"x-internal-api-key": ""}).status_code == 401
        assert client.post("/sync/trigger", headers={"x-internal-api-key": "anything"}).status_code == 401


def test_manual_sync_trigger_collects_and_populates_endpoints() -> None:
    app = create_app(make_settings(), transport=httpx.MockTransport(site_handler))
    with TestClient(app) as client:
        triggered = client.post("/sync/trigger", headers={"x-internal-api-key": "test-key"})
        assert triggered.status_code == 200
        body = triggered.json()
        assert body["triggered"] is True
        assert body["already_running"] is False
        assert body["status"]["scraper_state"] == "ok"
        assert body["status"]["discovered"]["total"] == 4

        status = client.get("/sync/status").json()
        assert status["last_success_at"] is not None
        assert status["active_matches"] == 2

        matches = client.get("/matches").json()["matches"]
        assert len(matches) == 4
        deliveries = client.get("/matches/cb-118724/deliveries").json()
        assert deliveries["count"] == 5

# cricbuzz-data-service

Python FastAPI service that collects publicly accessible cricket match information from Cricbuzz and exposes it to the Node backend in a normalized JSON format.

It runs independently of the frontend. The browser never scrapes Cricbuzz; only this service talks to the public site, through a polite, cached, rate-limited HTTP client.

## How it respects the source

* **robots.txt first.** Every fetch checks the host's robots rules for our user agent. If robots.txt cannot be read, the client fails closed and reports the limitation.
* **No evasion.** The service never bypasses CAPTCHAs, never rotates proxies or identities, never calls private/undocumented endpoints and never uses credentials.
* **Conservative pacing.** Requests are serialized with a minimum interval (`CRICBUZZ_MIN_REQUEST_INTERVAL_SECONDS`, default 2s), retried only on transient failures with exponential backoff, and cached briefly.
* **Stops when refused.** If Cricbuzz returns HTTP 403/401 or an "Access Denied" page, collection stops immediately. The status endpoint reports `scraper_state: "blocked"` and a human-readable `limitation`. No data is fabricated or inferred to cover the gap.
* **Honest data types.** Matches expose `data_type: "SCORE_SNAPSHOT"`. Only commentary items that explicitly carry an over, a ball and the runs become `DELIVERY` records. Scorecards are `SCORECARD`. Nothing is invented.

> If automated access to Cricbuzz is unavailable from your deployment environment, the service reports that limitation. The Krikbuzz Node backend keeps serving cached matches and the permanent demo simulator.

## Structure

```
cricbuzz-data-service/
├── app/
│   ├── main.py                 FastAPI app + endpoints
│   ├── config.py               environment settings (pydantic)
│   ├── scheduler.py            APScheduler tick for due syncs
│   ├── logging_config.py       structured JSON logs
│   ├── scraper/
│   │   ├── client.py           robots-aware httpx client, rate limit, retries, cache
│   │   ├── match_list.py       live/upcoming/completed discovery
│   │   ├── match_details.py    match page fetch + parse
│   │   ├── scorecard.py        scorecard parsing
│   │   ├── commentary.py       commentary + deliveries parsing
│   │   ├── teams.py            team helpers
│   │   └── players.py          player helpers from scorecard/commentary
│   ├── parsers/
│   │   ├── match_parser.py     listing + match page HTML parsers
│   │   ├── score_parser.py     scorecard HTML parser
│   │   └── delivery_parser.py  commentary/delivery parser + dedupe
│   ├── services/
│   │   ├── sync_service.py     discovery + prioritized refresh + status
│   │   ├── match_service.py    normalized in-memory store
│   │   └── cache_service.py    TTL response cache
│   └── schemas/                Pydantic response models
├── tests/                      fixture-based parser/client/sync/API tests
├── fixtures (tests/fixtures/)  saved HTML fixtures (no network in tests)
├── requirements.txt / requirements-dev.txt
├── Dockerfile
├── .env.example
└── pytest.ini
```

## API

All responses are JSON. `source_type` is always `CRICBUZZ`. The internal match id is `cb-<source_match_id>`; the source id is kept separately in `source_match_id`.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/health` | Liveness + scraper state |
| GET | `/matches` | All normalized matches (`?state=live\|upcoming\|completed&limit=`) |
| GET | `/matches/live` | Live matches |
| GET | `/matches/upcoming` | Upcoming matches |
| GET | `/matches/completed` | Completed matches |
| GET | `/matches/{match_id}` | Match detail (accepts `cb-<id>` or `<id>`) |
| GET | `/matches/{match_id}/scorecard` | Scorecard (`available: false` when none) |
| GET | `/matches/{match_id}/commentary` | Commentary entries (`data_type: COMMENTARY`) |
| GET | `/matches/{match_id}/deliveries` | Verified deliveries only (`data_type: DELIVERY`) |
| GET | `/sync/status` | Scraper health, last sync, discovered counts, requests |
| POST | `/sync/trigger` | Manual refresh. Requires `X-Internal-API-Key`; 401 when missing/wrong/unconfigured |

Example match summary:

```json
{
  "internal_match_id": "cb-118724",
  "source_type": "CRICBUZZ",
  "source_match_id": "118724",
  "data_type": "SCORE_SNAPSHOT",
  "title": "India vs Australia",
  "competition": "Indian Premier League 2026",
  "format": "T20",
  "venue": "Wankhede Stadium, Mumbai",
  "state": "live",
  "status_text": "Australia need 34 runs in 24 balls",
  "teams": [{ "name": "India", "short": "IND", "image": null }],
  "innings": [{ "team": "India", "team_short": "IND", "runs": 162, "wickets": 6, "overs": "20" }],
  "last_synced_at": "2026-12-25T16:00:00Z",
  "data_freshness": 3
}
```

Example verified delivery:

```json
{
  "delivery_key": "2:16.2",
  "innings": 2,
  "over": 16,
  "ball": 2,
  "ball_label": "16.2",
  "batter": "Travis Head",
  "bowler": "Jasprit Bumrah",
  "runs": 1,
  "batter_runs": 0,
  "extras": 1,
  "extra_type": "wide",
  "is_legal": false,
  "is_wicket": false,
  "description": "Wide down the leg side.",
  "data_type": "DELIVERY",
  "revision": 1
}
```

## Configuration

Copy `.env.example` to `.env` (gitignored) and set at least `CRICBUZZ_SERVICE_API_KEY` (shared with the Node backend).

| Variable | Default | Purpose |
| --- | --- | --- |
| `CRICBUZZ_BASE_URL` | `https://www.cricbuzz.com` | Public site origin |
| `CRICBUZZ_USER_AGENT` | `KrikbuzzDataBot/1.0 (+…)` | Identifies our client to robots rules |
| `CRICBUZZ_MIN_REQUEST_INTERVAL_SECONDS` | `2.0` | Minimum gap between requests |
| `CRICBUZZ_REQUEST_TIMEOUT_SECONDS` | `12` | Per-request timeout |
| `CRICBUZZ_MAX_RETRIES` | `3` | Retries for transient 429/5xx/network errors |
| `CRICBUZZ_BACKOFF_BASE_SECONDS` | `1.0` | Exponential backoff base |
| `CRICBUZZ_CACHE_TTL_SECONDS` | `20` | Page cache TTL |
| `CRICBUZZ_MAX_REQUESTS_PER_SYNC` | `40` | Request budget per sync |
| `CRICBUZZ_LIVE_REFRESH_SECONDS` | `30` | Refresh cadence with live matches |
| `CRICBUZZ_UPCOMING_REFRESH_SECONDS` | `600` | Upcoming fixtures cadence |
| `CRICBUZZ_COMPLETED_REFRESH_SECONDS` | `3600` | Completed scorecard cadence |
| `CRICBUZZ_SYNC_ENABLED` | `true` | Scheduler on/off |
| `CRICBUZZ_RESPECT_ROBOTS_TXT` | `true` | Check robots rules |
| `CRICBUZZ_ROBOTS_FAIL_CLOSED` | `true` | Stop when robots.txt is unavailable |
| `CRICBUZZ_SERVICE_API_KEY` | empty | Shared secret for `/sync/trigger`; empty denies all |
| `PORT` | `8000` | Listen port |

## Run locally

```bash
cd cricbuzz-data-service
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env               # set CRICBUZZ_SERVICE_API_KEY
uvicorn app.main:app --host 0.0.0.0 --port 8000
# then trigger one sync:
curl -X POST http://127.0.0.1:8000/sync/trigger -H "X-Internal-API-Key: $CRICBUZZ_SERVICE_API_KEY"
curl http://127.0.0.1:8000/sync/status
```

## Tests

Tests use saved HTML fixtures and mock transports; they never require Cricbuzz to be reachable.

```bash
cd cricbuzz-data-service
pip install -r requirements-dev.txt
pytest
```

Coverage includes: match discovery, parser correctness, missing HTML fields, invalid/empty pages, robotted access, retries/backoff, rate limiting, caching, blocked responses, multi-match sync, priority order, request budget, duplicate deliveries, corrections, out-of-order updates, single-worker locking, failure + recovery, and API schema/auth checks.

## Docker / Render

```bash
docker build -t cricbuzz-data-service .
docker run --env-file .env -p 8000:8000 cricbuzz-data-service
```

The repository root `render.yaml` defines both Render services. The Python service can be deployed independently; if it sleeps or is unreachable, the Node backend keeps serving cached matches and the demo simulator.

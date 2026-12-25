# Testing Krikbuzz Live

Three suites cover the system: Python scraper tests (fixture based, no network), Node backend tests (Vitest + real PostgreSQL), and frontend tests (Vitest + jsdom).

## Commands

Run from the repository root:

| Command | What it runs |
| --- | --- |
| `pnpm test` | Backend unit/integration suites and the frontend suite |
| `pnpm test:backend` | Backend only (`backend/vitest.config.ts`) |
| `pnpm test:frontend` | Frontend only |
| `pnpm test:scraper` | Python service pytest suite (`cricbuzz-data-service/tests`) |
| `pnpm test:load` | 50-viewer realtime fan-out load profile |
| `pnpm ws:smoke` | Standard `ws` client smoke test against a running backend |
| `REDIS_URL=redis://127.0.0.1:6379 pnpm test:redis` | Two backend processes sharing a Redis bus (skipped without `REDIS_URL`) |
| `pnpm build` | Backend typecheck + frontend production build |

Python tests need the dev dependencies:

```bash
cd cricbuzz-data-service
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
pytest            # never calls Cricbuzz: uses saved HTML fixtures + httpx.MockTransport
```

Backend integration tests use the project `DATABASE_URL` (Neon/Supabase Postgres) and create isolated `test-*` / `cb-<random>` records that are removed afterwards. Close the dev backend before running the full backend suite if it shares the same database, because the Cricbuzz sync lease is global.

## Layout

```
cricbuzz-data-service/tests/
  conftest.py                fixture loader + test Settings
  fixtures/
    live_scores.html         listing: live + upcoming + completed + duplicate link + malformed item
    match_page.html          teams, innings scorecard, batting/bowling rows, extras
    commentary.html          deliveries, wide, wicket, duplicate, correction, out-of-order, commentary-only
  test_parsers.py            discovery, parser correctness, missing fields, invalid HTML, delivery extraction/dedupe
  test_client.py             robots disallow/blocked/fail-closed, retries/backoff, 429, network failure, caching, rate limiter
  test_sync_service.py       multi-match sync, priority order, request budget, dedupe, blocked/rate-limited, single worker, recovery
  test_api.py                every documented endpoint, trigger auth/fail-closed, normalized schemas

backend/tests/
  helpers.ts                 isolated match/user factories + cleanup
  ws-client.ts               WebSocket test client recording frames
  unit/
    provider.test.ts         Cricbuzz normalization: internal ids, teams, scorelines, chase equation, deliveries, cadence
    cricket.test.ts          scoring engine
    ai.test.ts               commentary sanitizer, fallback templates, moderation
  integration/
    provider.test.ts         Cricbuzz endpoints + sync pipeline against a mock Python service:
                             mapping/dedupe/corrections/out-of-order, WS broadcast + replay, blocked source,
                             service outage + recovery, demo simulator independence, admin auth/overview/roles
    api.test.ts              health/status, errors, auth, matches, balls pagination, simulation
    predictions.test.ts      prediction windows, settlement, leaderboard
    realtime.test.ts         replay + live hand-off, reconnect exactly-once, fan-out, upgrade validation
    chat.test.ts             validation, moderation, rate limits
    redis-bus.test.ts        cross-instance pub/sub (opt-in)
frontend/src/**/*.test.ts(x) component + store + util tests
```

## Requirements → tests

| Requirement | Covered by |
| --- | --- |
| Match discovery (live/upcoming/completed) | `test_parsers.py::test_discovers_*`, `test_live_match_listing_*`, `test_{upcoming,completed}_*`; backend `test_multiple_matches_are_discovered_and_normalized` |
| Multiple match synchronization | Python `test_sync_service.py::test_multiple_matches_are_discovered_and_normalized`; backend sync tests |
| HTML parser correctness | Python `test_parsers.py` (scorecard, commentary, match page) |
| Missing HTML fields / invalid source responses | `test_parser_handles_missing_and_invalid_html_*`, `test_scorecard_missing_fields_stay_empty`, `test_blocked_*`, `test_*_after_retries_is_reported` |
| Duplicate matches | `test_discovers_every_listed_match_and_collapses_duplicates`, `test_drops_malformed_entries_and_duplicate_source_ids` |
| Duplicate deliveries | Python `test_repeated_sync_does_not_duplicate_deliveries_or_matches`, `test_dedupe_detects_*`; backend `deduplicates repeated deliveries on a second sync` |
| Score corrections | Python `test_commentary_entries_are_distinct_from_verified_deliveries` (revision 2); backend `applies score corrections without new sequence numbers` |
| Out-of-order updates | Same tests (`out_of_order`, late `15.6` stored with a new seq) |
| Rate limiting | Python `test_rate_limiter_serializes_requests`, `test_rate_limited_after_retries_is_reported`; backend `test_rate_limited_source_is_degraded_not_fabricated` |
| Service failures & recovery after restart | Python `test_blocked_source_is_reported_and_cached_data_is_kept`; backend `keeps serving cached matches … then recovers` |
| Database persistence | Backend provider integration tests (Prisma + PostgreSQL) |
| WebSocket broadcasting & replay | Backend `broadcasts new deliveries over native WebSockets and replays missed balls in order`; `realtime.test.ts` |
| Demo simulator independence | Backend `keeps the demo simulator running while the Cricbuzz service is unreachable` |
| API contract compatibility | `api.test.ts`, `realtime.test.ts`, provider integration tests against all original routes |
| Trigger protection | Python `test_manual_sync_trigger_requires_the_internal_key`, `test_manual_sync_trigger_fails_closed_without_configured_key`; backend admin auth tests |
| Frontend | `pnpm test:frontend` (components, store, utils) |

## What the suites verify

* **Scoring engine** — wides/no-balls, strike rotation, wickets, innings/cycle transitions, cards, prediction buckets (10/3/0).
* **AI guardrails** — commentary numbers are checked against delivery facts; fallback templates always exist; moderation blocks abuse while allowing banter.
* **Ask the Match** — answers come from stored snapshots, scorecards and verified deliveries; unavailable details produce an explicit "can't answer" message; AI answers are rejected if they contain numbers absent from the stored facts.
* **Realtime** — authenticated native WebSocket upgrades, persisted-before-broadcast, replay in increasing `seq` order, live hand-off, reconnect exactly-once, rejection codes (400/401/404), ping/pong.
* **Scraper compliance** — robots.txt disallow and access-denied responses stop collection and are reported; retries are conservative; cached data is retained; no deliveries are fabricated from snapshots.
* **Source honesty** — every match exposes `source_type`, `source_match_id`, `internal_match_id`, `last_synced_at`, `data_freshness`, `data_type`; upcoming fixtures have no innings; snapshot-only matches return `snapshotOnly: true` from `/balls`.

## Latest recorded runs

```
python (cricbuzz-data-service):   35 tests passed (pytest, fixture-only, ~1.3 s)
backend (vitest):                 95 tests passed across 9 files (~2.8 min, includes 20 Cricbuzz provider/sync tests)
frontend (vitest):                39 tests passed (7 files, ~2 s)
typecheck:                        backend tsc --noEmit + frontend tsc --noEmit passed
```

Environment notes for the backend suite: the realtime "caught-up cursor" assertion tolerates a genuinely new live demo delivery (another simulator process may be running), and the status test accepts either `local` or `redis` bus mode depending on whether `REDIS_URL` is reachable.

### Notes

* Tests never require Cricbuzz to be reachable: the Python suite uses saved HTML fixtures and mocked HTTP transports, and the backend provider suite uses a local mock of the Python service.
* The backend provider suite points `CRICBUZZ_SERVICE_URL` at the mock server and restores the environment afterwards.
* While building the Cricbuzz integration a real bug surfaced and was fixed: optional scorecard `data-team` attributes were being read as match-level teams, which produced duplicate teams in the match centre; team extraction now ignores innings-scoped nodes and dedupes by name.
* Live verification in this workspace: the Python service ran on `:8000` and honestly reported `scraper_state: "blocked"` because Cricbuzz returned HTTP 403 for `robots.txt` from the sandbox; the Node backend surfaced that limitation while continuing to serve the demo match. Cricbuzz ingestion paths are verified end-to-end against the mock service in the backend suite.
* Live AI verification in this workspace: after aligning the AI SDK 6 providers (`@ai-sdk/groq` / `@ai-sdk/google` 3.x) and defaulting the Groq chat model to one the workspace key can access (`qwen/qwen3.8-27b`, overridable with `GROQ_MODEL`), the demo simulator produced real `commentarySource: "ai"` lines. Admin now shows the last successful Cricbuzz sync as `Never` while the scraper is blocked instead of a misleading timestamp.

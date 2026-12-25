# Krikbuzz Live — Architecture

Krikbuzz Live is an AI-powered real-time cricket platform with three deployable parts and one database:

```
┌──────────────────────┐       ┌──────────────────────────────────┐       ┌────────────────────────────┐
│ Frontend (Vercel)    │  /api │ Node.js backend (Render)         │ HTTP  │ cricbuzz-data-service       │
│ React + Vite + TS    │──────▶│ Express 5 + ws (native)          │──────▶│ Python 3.11+ FastAPI        │
│ TanStack Query       │  /ws  │ Prisma + PostgreSQL (Supabase)   │ auth  │ httpx + BeautifulSoup4      │
│ Zustand + Tailwind   │◀──────│ JWT + bcrypt · AI SDK (Groq/     │       │ APScheduler · Pydantic      │
│                      │       │ Gemini via Gateway)              │       └─────────────┬──────────────┘
└──────────────────────┘       └──────────────────────────────────┘                     │ polite, cached
                                                                                          ▼ public pages
                                                                                  https://www.cricbuzz.com
```

* **The browser never scrapes Cricbuzz.** Only the Python service fetches public pages.
* **The Node backend keeps the original AccioJob API contract**, authentication, predictions, chat, AI and native WebSocket broadcasting. It reads the database for all public responses (the DB is the response cache).
* **PostgreSQL (Supabase-compatible) is the system of record.** Prisma migrations define all tables.
* **The Python service runs independently of the frontend.** It can be deployed, restarted or left asleep; the demo simulator and stored Cricbuzz matches keep working.

## Source and data-type model

Every match row carries:

| Field | Meaning |
| --- | --- |
| `internal_match_id` | Stable internal id. Demo: `demo`. Cricbuzz: `cb-<source_match_id>` (never the raw source id). |
| `source_type` | `CRICBUZZ` · `SIMULATOR` · `MANUAL` |
| `source_match_id` | Source-side id, kept separate from the internal id. `NULL` for the demo match. |
| `data_type` | Primary data type of the record: `DELIVERY` (demo) or `SCORE_SNAPSHOT` (Cricbuzz). |
| `last_synced_at` | Last time this record was refreshed from its source. |
| `data_freshness` | Seconds since `last_synced_at`, computed per response. |

Supported data types across the system: `DELIVERY`, `COMMENTARY`, `SCORE_SNAPSHOT`, `SCORECARD`. The UI labels them explicitly:
`CRICBUZZ LIVE`, `HISTORICAL MATCH`, `DATA DELAYED`, `LAST UPDATED`, `DEMO LIVE`, `DATA TYPE · SCORE SNAPSHOT`, `DATA TYPE · DELIVERY`, `DATA TYPE · SCORECARD`.

Rules that are enforced in code:

* A score snapshot never becomes a delivery. Deliveries only come from the Python service's `DELIVERY` records, which exist only when the source explicitly supplied an over, a ball and the runs.
* Commentary entries without ball markers stay `COMMENTARY`.
* Scorecards are stored separately (`providerScorecard`) and validated again before being returned.
* A match without deliveries returns `{ balls: [], snapshotOnly: true, dataType: 'SCORE_SNAPSHOT' }` — never invented balls.

## Data flow

### 1. Python collection (`cricbuzz-data-service`)

1. `SyncScheduler` (APScheduler) ticks every 5 s and calls `maybe_run_scheduled`, which runs a sync only when `next_sync_at` is due (`live_refresh_seconds` while a live match exists, longer for upcoming/completed).
2. `CricbuzzClient.fetch_html` checks robots.txt (cached, fails closed), enforces a minimum request gap, retries transient failures with exponential backoff and caches responses by TTL.
3. Discovery parses the public live-scores listing into matches (title, teams, scores, format, venue, status, state, start time). Malformed entries and duplicate links are dropped.
4. Active matches are prioritized: live first, then completed (scorecard + commentary), then upcoming (one-time detail fetch).
5. Each page is parsed with BeautifulSoup. Commentary parsing emits `CommentaryEntry` items; `parse_deliveries` only builds `Delivery` records for items with explicit markers and runs, dedupes repeated records and flags corrections with an incremented `revision` and out-of-order arrivals.
6. The normalized store keeps the latest summary per source id, its scorecard, commentary and verified deliveries.
7. Any refused access (403/401, "Access Denied", robots disallow) stops collection immediately and is reported through `scraper_state` + `limitation`. Failures never crash the scheduler.

### 2. Node ingestion (`backend/src/services/provider`)

1. The scheduler calls `runProviderSync('auto')` on the cadence configured by `CRICBUZZ_SYNC_INTERVAL_MS` / `CRICBUZZ_IDLE_SYNC_INTERVAL_MS`; admins can trigger `runProviderSync('manual')`, which first calls the authenticated `POST /sync/trigger` on the Python service.
2. `cricbuzz.client.ts` calls the internal endpoints with `X-Internal-API-Key`. Every payload is validated with zod (`cricbuzz.schemas.ts`). Missing key, wrong key, timeouts and invalid responses become typed `ProviderError`s.
3. `normalize.ts` maps source ids to internal ids (`cb-<source_match_id>`), builds `ProviderSnapshot` (innings, chase equation), and maps verified deliveries to `Ball` fields.
4. Matches are upserted by internal id (`sourceType = CRICBUZZ`, `serviceMatchId` persisted). Detected score changes append a `ProviderUpdate` row and publish `snapshot_updated` on the bus.
5. Deliveries are ingested per match in a PostgreSQL transaction under a per-match advisory lock:
   * `sourceRecordKey` (`delivery_key`, e.g. `2:16.4`) makes ingestion idempotent;
   * genuine new deliveries get the next strictly increasing `seq`;
   * changed repeats update the row in place (correction) without consuming a sequence number;
   * after commit each new ball is broadcast as a native WebSocket `ball` event and queued for asynchronous AI commentary;
   * `GET /api/matches/:id/balls?since=` and WS replay serve the stored rows in `seq` order.
6. Scorecards from `/matches/:id/scorecard` are stored on the match and returned in the match detail. Ask-the-Match grounds its answers in the stored snapshot, scorecard and deliveries.
7. Sync run stats (`matchesSeen/Created/Updated`, `deliveriesNew/Skipped`, `requestsMade/cacheHits`) and scraper health (`scraperState`, `scraperLimitation`, `discoveredActive`) are stored for the admin dashboard.

A PostgreSQL lease row (`provider_status.lockOwner/lockExpiresAt`) ensures only one backend instance syncs at a time. The Python service additionally serializes syncs with an `asyncio.Lock`.

### 3. Permanent demo simulator (`demo`)

* Match id is permanently `demo` (`kind = demo`, `sourceType = SIMULATOR`, `sourceMatchId = NULL`).
* `DemoSimulator` runs on the backend, leased through `simulator_locks`; `persistNextBall` serializes deliveries with an advisory lock, assigns increasing `seq`, runs innings/cycle transitions, settles over predictions atomically, queues AI commentary and broadcasts `ball`, `over_complete`, `leaderboard` and `innings_summary`.
* It never reads the Python service. Scraped ingestion only touches `cb-*` rows, so Cricbuzz data can never overwrite the demo match.
* If the Python service is blocked, asleep or down, the demo match still delivers a ball every three seconds (verified by an integration test).

## Realtime contract

* Native WebSockets (`ws`), never Socket.IO.
* `ws://<backend>/ws?matchId=<id>&since=<seq>&token=<JWT>`; non-browser clients may use `Authorization: Bearer`.
* Connections are authenticated and the match is checked before the upgrade completes.
* On connect the hub registers the client first, replays every stored ball after `since` in ascending `seq` order (paged), drains events buffered during replay, then goes live. `sendBall` skips any `seq <= lastSentSeq`, so replay is exactly-once and gap-free.
* Cricbuzz matches reuse this exact path: verified deliveries are stored in `balls` with increasing `seq`, broadcast as `ball` events, and replayed on reconnect.

## Failure modes

| Failure | Behaviour |
| --- | --- |
| Cricbuzz blocks automated access | Python stops, status `scraper_state = blocked`, limitation shown in UI/admin. Cached matches remain; staleness shown as `DATA DELAYED`. |
| Python service down / sleeping | Backend sync fails with `SCRAPER_UNAVAILABLE`; `/api/matches` and match centre keep serving stored rows; demo simulator unaffected. |
| Invalid scraper payload | zod rejects it (`INVALID_RESPONSE`); nothing is written. |
| Duplicate deliveries / corrections / out-of-order | Deduplicated by `sourceRecordKey`; corrections update in place; new late deliveries get a new `seq` and are replayed normally. |
| Backend restart | Stale "running" sync runs are swept to failed; incomplete AI commentary is requeued; simulator leadership is re-leased. |
| Two syncs at once | Python lock + PostgreSQL lease; the second attempt is skipped (auto) or rejected 409 (manual). |

## Security

* Internal endpoints are authenticated with a shared key (`X-Internal-API-Key`); `POST /sync/trigger` fails closed when the key is unset.
* Admin sync routes require a valid admin JWT verified against the database.
* No credentials are returned to the browser; secrets live in environment variables only.
* All public input is validated with zod on the Node side and Pydantic on the Python side.
* Provider match visibility toggles hide rows from every public endpoint; the demo match cannot be hidden.

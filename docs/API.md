# API Reference

Two HTTP surfaces exist:

1. **Node backend** (`/api/...`, `/ws`) — the public app contract. The original AccioJob routes are unchanged.
2. **Cricbuzz data service** (Python FastAPI) — internal, authenticated with `X-Internal-API-Key`.

All error responses from the Node backend use `{ "error": { "code": "...", "message": "..." } }`.

## Node backend — public contract (unchanged routes)

| Method | Route | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/health` | none | `{ status: "ok" }` |
| POST | `/api/auth/signup` | none | `{ name, email, password }` → `{ token, user }` |
| POST | `/api/auth/login` | none | `{ email, password }` → `{ token, user }` |
| GET | `/api/auth/me` | fan JWT | Current user |
| GET | `/api/matches` | optional | Demo + visible Cricbuzz matches + `${provider meta}` |
| GET | `/api/matches/:id` | optional | Demo snapshot or Cricbuzz match detail |
| GET | `/api/matches/:id/balls?since=<seq>&limit=` | optional | Ascending `seq` deliveries for replay/polling |
| POST | `/api/matches/:id/predictions` | fan JWT | Demo match only; Cricbuzz matches return 409 `PREDICTIONS_UNAVAILABLE` |
| GET | `/api/matches/:id/predictions` | fan JWT | My predictions |
| GET | `/api/matches/:id/leaderboard` | optional | Standings |
| GET | `/api/matches/:id/chat` | optional | Fan chat history |
| POST | `/api/matches/:id/chat` | fan JWT | Send fan chat message |
| POST | `/api/matches/:id/ask` | optional | Grounded Ask-the-Match |
| POST | `/api/matches/:id/simulate` | admin JWT | Force next demo delivery outcome |
| GET | `/api/status` | none | AI + realtime status |
| GET | `/api/admin/overview` | admin JWT | Cricbuzz scraper health, sync runs, matches, simulator, users |
| POST | `/api/admin/sync` | admin JWT | Manual Cricbuzz sync (triggers Python refresh, ingests, dedupes) |
| PATCH | `/api/admin/matches/:matchId/visibility` | admin JWT | Hide/show a Cricbuzz match (`demo` returns 400) |
| GET | `/api/admin/users?search=` | admin JWT | User list |
| PATCH | `/api/admin/users/:userId/role` | admin JWT | Promote/demote; never removes the last admin |

### `GET /api/matches`

```json
{
  "matches": [
    {
      "kind": "demo",
      "id": "demo",
      "internalMatchId": "demo",
      "sourceType": "SIMULATOR",
      "sourceMatchId": null,
      "dataType": "DELIVERY",
      "lastSyncedAt": "2026-12-25T16:00:03.000Z",
      "dataFreshness": 2,
      "name": "Mumbai Mavericks vs Chennai Chargers",
      "...": "demo progress, prediction window, last ball"
    },
    {
      "kind": "provider",
      "id": "cb-118724",
      "internalMatchId": "cb-118724",
      "sourceType": "CRICBUZZ",
      "sourceMatchId": "118724",
      "dataType": "SCORE_SNAPSHOT",
      "dataFreshness": 4,
      "name": "India vs Australia",
      "teamA": "India",
      "teamB": "Australia",
      "teamAShort": "IND",
      "teamBShort": "AUS",
      "status": "live",
      "statusText": "Australia need 34 runs in 24 balls",
      "competition": "Indian Premier League 2026",
      "matchType": "T20",
      "startTime": "2026-12-25T14:00:00.000Z",
      "totalOvers": 20,
      "innings": [
        { "team": "India", "teamShort": "IND", "teamImage": null, "runs": 162, "wickets": 6, "overs": "20", "legalBalls": 120, "runRate": 8.1 }
      ],
      "scoreline": "IND 162/6 (20) · AUS 129/4 (16)",
      "lastSyncedAt": "2026-12-25T16:00:00.000Z",
      "scorecardAvailable": true
    }
  ],
  "provider": {
    "name": "cricbuzz",
    "configured": true,
    "lastAttemptAt": "2026-12-25T16:00:00.000Z",
    "lastSuccessAt": "2026-12-25T16:00:00.000Z",
    "lastError": null,
    "stale": false,
    "staleAfterMs": 60000,
    "scraper": {
      "reachable": true,
      "service": "cricbuzz-data-service",
      "status": "ok",
      "state": "ok",
      "limitation": null,
      "lastSyncAt": "2026-12-25T16:00:00.000Z",
      "nextSyncAt": "2026-12-25T16:00:30.000Z",
      "discovered": { "live": 1, "upcoming": 1, "completed": 1, "total": 3 },
      "activeMatches": 1,
      "requestsMade": 6,
      "cacheHits": 2,
      "rateLimitPerMinute": 30,
      "lastDataFreshness": 4
    },
    "autoSync": { "enabled": true, "liveIntervalMs": 30000, "idleIntervalMs": 900000, "nextAt": "2026-12-25T16:00:30.000Z", "scheduledDelayMs": 30000 }
  },
  "serverTime": "2026-12-25T16:00:04.000Z"
}
```

### `GET /api/matches/:id/balls?since=<seq>`

* Demo match: `{ "balls": [SerializedBall...] }`.
* Cricbuzz match with stored deliveries: `{ "balls": [SerializedBall...], "dataType": "DELIVERY" }` — strictly increasing `seq`, filtered by `seq > since`.
* Cricbuzz match without deliveries: `{ "balls": [], "snapshotOnly": true, "dataType": "SCORE_SNAPSHOT" }`.

`SerializedBall` includes `seq, cycle, innings, over, ball, runs, batterRuns, extras, extraType, isLegal, wicket, wicketType, type, label, overLabel, batter, nonStriker, bowler, commentary, commentarySource, description, dataType, createdAt`.

### WebSocket

`ws(s)://<backend>/ws?matchId=<id>&since=<seq>&token=<JWT>` (or `Authorization: Bearer <JWT>`).

Events: `hello`, `ball`, `commentary`, `over_complete`, `leaderboard`, `innings_summary`, `cycle_started`, `chat`, `snapshot_updated`, `pong`.

On connect the hub replays every stored ball after `since` in ascending `seq` order before delivering live events. Cricbuzz matches use this same path for their verified deliveries.

## Cricbuzz data service (Python FastAPI)

Internal only. Every request from the Node backend sends `X-Internal-API-Key: <CRICBUZZ_SERVICE_API_KEY>`.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/health` | `{ status, service, version, time, matches_stored, last_success_at, scraper_state, limitation }` |
| GET | `/matches?state=&limit=` | `{ service, source_type, server_time, sync, matches[] }` |
| GET | `/matches/live` | Same envelope, live only |
| GET | `/matches/upcoming` | Same envelope, upcoming only |
| GET | `/matches/completed` | Same envelope, completed only |
| GET | `/matches/{match_id}` | Match detail (accepts `cb-<source_id>` or `<source_id>`) |
| GET | `/matches/{match_id}/scorecard` | `{ internal_match_id, source_type, source_match_id, data_type: "SCORECARD", available, last_synced_at, data_freshness, scorecard }` |
| GET | `/matches/{match_id}/commentary` | `{ ..., data_type: "COMMENTARY", count, entries[] }` |
| GET | `/matches/{match_id}/deliveries` | `{ ..., data_type: "DELIVERY", count, deliveries[] }` |
| GET | `/sync/status` | `SyncStatus` (see below) |
| POST | `/sync/trigger` | Requires `X-Internal-API-Key`. Runs a manual sync; `{ triggered, already_running, status }`. 401 when key missing/wrong/unset. |

### `MatchSummary` (service wire format)

| Field | Type | Notes |
| --- | --- | --- |
| `internal_match_id` | string | `cb-<source_match_id>` |
| `source_type` | `"CRICBUZZ"` | |
| `source_match_id` | string | Cricbuzz id |
| `data_type` | `"SCORE_SNAPSHOT"` | Match-level data type |
| `title`, `competition`, `format`, `venue`, `status_text` | string / null | Parsed fields; missing values stay null/empty |
| `state` | `"live" \| "upcoming" \| "completed"` | |
| `start_time` | ISO datetime / null | |
| `teams` | `{ name, short, image }[]` | |
| `innings` | `{ team, team_short, runs, wickets, overs, legal_balls, run_rate }[]` | Empty for upcoming fixtures |
| `scoreline` | string | e.g. `IND 162/6 (20) · AUS 129/4 (16)` |
| `last_synced_at` | ISO datetime | |
| `data_freshness` | integer seconds | Seconds since `last_synced_at` |
| `deliveries_available`, `commentary_available`, `scorecard_available` | boolean | |

### `Delivery`

`delivery_key` (`<innings>:<over.ball>`), `source_match_id`, `innings`, `over`, `ball`, `ball_label`, `batter`, `bowler`, `runs`, `batter_runs`, `extras`, `extra_type`, `is_legal`, `is_wicket`, `wicket_type`, `description`, `source_timestamp`, `source_type: "CRICBUZZ"`, `data_type: "DELIVERY"`, `revision`.

### `CommentaryEntry`

`source_match_id`, `innings`, `ball_label` (nullable), `over` (nullable), `ball` (nullable), `text`, `batter`, `bowler`, `runs` (nullable), `is_wicket`, `source_timestamp`, `source_type`, `data_type: "COMMENTARY"`.

### `SyncStatus`

```json
{
  "service": "cricbuzz-data-service",
  "enabled": true,
  "running": false,
  "status": "ok",
  "scraper_state": "ok",
  "limitation": null,
  "last_attempt_at": "2026-12-25T16:00:00Z",
  "last_success_at": "2026-12-25T16:00:00Z",
  "last_error": null,
  "last_error_at": null,
  "last_duration_ms": 512,
  "next_sync_at": "2026-12-25T16:00:30Z",
  "discovered": { "live": 1, "upcoming": 1, "completed": 1, "total": 3 },
  "active_matches": 1,
  "requests_made": 6,
  "cache_hits": 2,
  "retries": 0,
  "rate_limit_per_minute": 30,
  "last_data_freshness": 4
}
```

`status`: `idle | syncing | ok | degraded | blocked | error`.
`scraper_state`: `ok | blocked | robots_disallowed | rate_limited | unavailable | unknown`.

When the source refuses automated access, `status` is `blocked` and `limitation` explains why. No data is fabricated to cover the gap.

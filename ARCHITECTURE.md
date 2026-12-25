# Krikbuzz Live — Architecture

Krikbuzz Live is a real-time cricket platform with a React/Vite frontend on **Vercel**, a long-running Node.js/Express + WebSocket backend on **Render**, PostgreSQL for persistence, and optional services (Redis for multi-instance realtime, Python `cricbuzz-data-service` for legacy ingestion).

## System diagram

```mermaid
flowchart LR
  subgraph Client["Browser — Vercel frontend (React + Vite)"]
    UI["Pages: /, /matches, /matches/demo, /live, /matches/:id, /matches/:id/:feature, /admin<br/>CricketLiveProvider (15s list poll, 2s active-match poll)<br/>DemoSimulator fallback · live-ask local fallback<br/>Zustand (auth, live, ask history)"]
  end

  subgraph Render["Render — Node.js backend (krikbuzz-backend)"]
    API["Express 5 REST API<br/>/api/auth · /api/matches · /api/admin"]
    WS["Native WebSocket hub<br/>/ws?matchId=&since=&token="]
    SIM["DemoSimulator<br/>1 delivery / 3000ms"]
    AI["AI SDK layer<br/>Gemini · Groq · AI Gateway + deterministic fallbacks"]
    SYNC["Provider sync scheduler<br/>(optional)"]
  end

  DB[("PostgreSQL — Prisma<br/>users, matches, balls, predictions,<br/>chat_messages, leaderboards, summaries,<br/>provider_updates, provider_sync_runs, simulator_locks")]
  REDIS[("Redis (optional)<br/>Pub/Sub channel krikbuzz:events<br/>rate limits")]
  LIVE["External live feed<br/>https://cricbuzzscrapper.onrender.com<br/>GET /api/matches/all<br/>GET /api/match/{match_id}/ui"]
  PY["cricbuzz-data-service (optional)<br/>Python FastAPI + BeautifulSoup<br/>(internal, X-Internal-API-Key)"]

  Client -->|"GET /api/matches/all · /api/match/{id}/ui (direct, keyless)"| LIVE
  Client -->|"REST /api/* (VITE_API_BASE_URL)"| API
  Client <-->|"WebSocket /ws (VITE_WS_BASE_URL)"| WS
  API --> DB
  API --> AI
  API --> REDIS
  API -->|"optional provider sync"| PY
  WS --> DB
  WS <-->|"optional cross-instance bus"| REDIS
  SIM --> DB
  SIM --> WS
  AI -->|"commentary / moderation / ask"| API
  SYNC --> DB
  SYNC --> PY
```

ASCII fallback for quick reading:

```
Vercel (browser) ──REST /api/*──▶ Render Node backend ──Prisma──▶ PostgreSQL
       │  ▲                       │  ▲    │
       │  └────WebSocket /ws──────┘  │    └──Redis Pub/Sub (optional)
       │                             ├──DemoSimulator (demo match, 3s ticks)
       │                             ├──AI SDK (Gemini/Groq/AI Gateway + fallbacks)
       │                             └──optional sync ──▶ cricbuzz-data-service ──▶ cricbuzz.com
       └──direct GET (keyless)──▶ https://cricbuzzscrapper.onrender.com
                                   /api/matches/all · /api/match/{match_id}/ui
```

## Components and responsibilities

### Frontend (`frontend/`, React 19 + Vite + TypeScript)

- **Global live polling — `src/context/CricketLiveProvider.tsx` + `src/hooks/useCricket.ts`**
  - Polls the external match list (`/api/matches/all`) every **15s** from the app root regardless of route or `document.hidden`.
  - Polls the active provider match detail (`/api/match/{match_id}/ui`) every **2s**, unregistering on unmount and stopping once `isTerminalMatchState(state)` is true (`Complete`, `Result`, etc.).
  - One in-flight request per resource; background failures keep the last good payload; `isLoading` is true only before the first response (no skeleton flashes on refreshes).
- **Match directory — `src/pages/MatchesPage.tsx`, `src/lib/match-sections.ts`, `src/components/matches/CricketMatchCard.tsx`**
  - Strictly classifies each match from its category tag + derived state: Live = in-progress only; Upcoming = scheduled/preview only (shows formatted `match_start_timestamp` or `Time TBA`); Results = live + completed, deduped by `match_id`, badged `LIVE` / `COMPLETED`.
  - Feed quirks handled: repeated featured ids across lists (dedupe priority live → recent → upcoming, preserving upcoming `match_start_timestamp`); backend counts are ignored in favour of exact array lengths.
- **Provider match centre — `src/pages/ProviderMatchPage.tsx`, `src/pages/MatchFeaturePage.tsx`**
  - `/matches/:id` renders live scoreboard, current over, at-crease, innings, momentum, commentary from the live feed; "Fan zone" tabs link to `/matches/:id/:feature` (`commentary`, `predictions`, `leaderboard`, `chat`, `ask`, `points`).
  - Live feature panels (`ProviderPredictionsPanel`, `MatchLeaderboardPanel`, `MatchChatPanel`, `MatchAskPanel`, `LiveProviderCommentary`) read the same 2s live context; UI state (selected bucket, chat draft, Ask history) survives refreshes.
- **Demo match — `src/pages/LivePage.tsx`, `src/lib/demo-sim.ts`, `src/store/live.ts`**
  - `/live` and `/matches/demo` use the live store. The backend supplies the authoritative 24/7 simulator over REST/WebSocket; when the backend is unreachable, `DemoSimulator` in the browser produces the same `MatchSnapshot` shape every 3s, so the demo card and match centre always work. Demo match cards render even during directory loading/errors.
- **Auth + routing — `src/store/auth.ts`, `src/components/auth/*`, `src/lib/navigation.ts`**
  - JWT + user in a persisted Zustand store; `RequireAuth` and `RequireAdmin` (admin role only) guard routes; role-aware post-login routing (`resolvePostAuthPath`): admin → `/admin`, fan → `/`, never `/profile`; guarded `next` destinations are honored for the matching role.
- **Admin panel — `src/pages/AdminPage.tsx`**
  - Five tabs: Dashboard (registered users, available/live counts from the external feed, demo match status, simulator status), Match management (all stored matches + Start/Stop/Manual tick), User management (role, ACTIVE/DISABLED, activate/deactivate), Chat moderation (match/flagged filters, delete message, ban/unban), System monitoring (backend, DB, WebSocket, AI service badges + recent errors).
- **Resilient API client — `src/lib/api.ts`**
  - Attaches Bearer JWT; throws `ApiError` for non-OK responses and for successful-but-unreadable (non-JSON) responses, preventing silent `null` payloads.
  - Local fallbacks (`live-ask.ts`, `LiveProviderCommentary.tsx`) keep live commentary/Ask usable without the backend using only the external live feed data; no secrets are moved to the client.

### Backend (`backend/`, Express 5 + `ws` + Prisma)

- **REST routes:** `auth.routes.ts` (`/api/auth/*`), `match.routes.ts` (`/api/matches/*`), `admin.routes.ts` (`/api/admin/*` abstracted behind `requireAuth` + `requireAdmin`), plus `/api/health` and `/api/status` in `app.ts`. Exact paths are listed in [README.md](README.md#api-endpoints-exact-paths).
- **Auth:** JWT (`JWT_SECRET`, `JWT_EXPIRES_IN`), bcrypt hashes. `resolveUserFromToken()` re-reads role and `active` from PostgreSQL on every request/WebSocket upgrade, so role changes and deactivations take effect immediately. Login rejects inactive accounts with `403 ACCOUNT_DISABLED`.
- **Provider live context — `src/services/provider/live.ts`**
  - Fetches/normalizes `/api/match/{id}/ui` (`LIVE_MATCH_API_URL`), derives the over window (current over locked, next over open), maps recent over totals from `momentum`, and resolves `demo` / `cb-<id>` / bare Cricbuzz ids to one canonical `Match` row, auto-provisioning unsynced provider matches on demand.
- **Live predictions — `src/services/livePrediction.service.ts`**
  - Provider predictions stored with cycle 1, scoped by `{matchId, userId, cycle, innings, over}` from the live window; server validates lock/open over; `settleProviderPredictions` scores pending predictions from completed-over `momentum` totals (+10 exact, +3 adjacent, 0 miss) and stores `actualRuns`; updates `Leaderboard`.
  - Demo match predictions remain on `src/services/prediction.service.ts` and the simulator's persisted balls (unchanged flow).
- **Chat — `src/services/chat.service.ts`**
  - Resolves canonical match id (provisions provider rows when needed), runs deterministic pre-filter + AI moderation, enforces 5 messages / 10s per user/match under an advisory lock, persists `ChatMessage` (with auto-flag heuristic for the admin queue), then publishes `chat` on the realtime bus.
- **Ask AI — `src/ai/ask.ts`, `src/ai/providerAsk.ts`**
  - Demo: deterministic facts → optional LLM grounded in `FACTS` JSON → number grounding check → fallback.
  - Provider: live `live_context` (validated against the match id) or fetched live context + stored facts; deterministic live answers first, LLM only when needed, fallback otherwise. Never mixes context between match ids.
- **Realtime — `src/realtime/hub.ts`, `bus.ts`, `src/websocket` auth**
  - Native `ws` rooms keyed by canonical match id; on connect registers client, replays balls after `since` in ascending `seq`, drains buffered events, then goes live. Optional Redis Pub/Sub (`krikbuzz:events`) fans out across instances; without `REDIS_URL` events stay in-process.
- **Demo simulator — `src/simulator/simulator.ts`, `src/services/ball.service.ts`**
  - `DemoSimulator` leases `simulator_locks` (PostgreSQL) so one instance bowls the `demo` match; `persistNextBall` serializes deliveries per match with `pg_advisory_xact_lock`, assigns `seq`, handles innings/cycle rollover, prediction settlement, AI commentary queue and broadcasts.
- **Provider sync (optional) — `src/services/provider/sync.service.ts`, `scheduler.ts`, `cricbuzz.client.ts`**
  - Ingest from `cricbuzz-data-service` using `CRICBUZZ_SERVICE_URL` + shared `X-Internal-API-Key`, zod validation, dedupe via `sourceRecordKey`, `provider_updates` timeline, sync run stats and provider status rows.
- **Admin backend — `src/controllers/admin.controller.ts`**
  - Overview (users, matches, simulator, realtime, AI, `system`: backend/database/websocket/AI status + recent error list merging the in-memory ring buffer and failed sync runs), sync trigger, visibility, users (list/role/status), chat moderation (list flagged/all, delete message).
- **Error log — `src/utils/errorLog.ts`**
  - In-memory ring buffer (25 entries) fed by the error middleware (5xx `AppError` + unhandled errors), exposed through `/api/admin/overview`.

### Optional Python ingestion (`cricbuzz-data-service/`)

FastAPI app that discovers matches from public Cricbuzz pages, respects `robots.txt` (fails closed), rate-limits/caches/retries, parses scorecards/commentary/verified deliveries, and serves the internal endpoints listed in README. Not required for the public live-feed match centre, demo match, predictions, chat, leaderboard, Ask AI or admin panel; only required if you want backend-side synced provider matches and the admin sync action.

## Data model (PostgreSQL / Prisma)

Schema: `backend/prisma/schema.prisma`. Migrations: `backend/prisma/migrations/` (init, provider matches, Cricbuzz source, provider live predictions, admin panel). All tables are prefixed with snake_case `@@map` names.

### `users` (`User`)
| Field | Type | Notes |
| --- | --- | --- |
| `id` | String PK | cuid |
| `name`, `email` | String | `email` unique |
| `passwordHash` | String | bcrypt |
| `role` | enum `Role` (`fan`, `admin`) | default `fan` |
| `active` | Boolean | default true; inactive accounts cannot log in or use tokens/sockets |
| `createdAt` | DateTime | |

Relations: predictions, chatMessages, leaderboards, pushSubscriptions.

### `matches` (`Match`)
| Field | Type | Notes |
| --- | --- | --- |
| `id` | String PK | `demo` or canonical `cb-<source_match_id>` |
| `kind` | String | `demo` or `provider` |
| `sourceType` | String | `SIMULATOR` · `CRICBUZZ` · `MANUAL` |
| `sourceMatchId` | String? unique | raw Cricbuzz id; null for demo |
| `dataType` | String | `DELIVERY`, `SCORE_SNAPSHOT`, etc. |
| `name`, `teamA/B`, `teamAShort/BShort`, `venue` | String | teams may include image URLs for provider |
| `totalOvers` | Int | 6 for demo, 20/50/etc. for provider |
| `squadA`, `squadB` | Json | demo squads; provider rows use `[]` |
| `status` | String | `live` / `upcoming` / `completed` / `paused` |
| `competition`, `matchType`, `statusText`, `startTime` | | display metadata |
| `providerSnapshot`, `providerScorecard` | Json? | normalized provider data |
| `lastSyncedAt` | DateTime? | freshness source |
| `visible` | Boolean | admin visibility toggle; demo always visible (enforced) |
| `currentInnings`, `currentCycle` | Int | demo simulator cycles |
| `createdAt` | DateTime | |

Relations: balls, predictions, chatMessages, leaderboards, inningsSummaries, providerUpdates. Indexes on `(kind, status)`, `(sourceType)`. Provider matches with missing rows are auto-provisioned on first fan API call via `resolveProviderMatch`, keyed to `cb-<source>` and `sourceMatchId`.

### `balls` (`Ball`)
| Field | Notes |
| --- | --- |
| `id` PK, `matchId` FK | cascade on match delete |
| `seq` | strictly increasing per match; unique `(matchId, seq)` plus `(matchId, sourceRecordKey)` |
| `cycle`, `innings`, `overNumber`, `ballNumber` | over/ball position (indexed `(matchId, cycle, innings, overNumber)`) |
| `batterName`, `nonStrikerName`, `bowlerName` | delivery actors |
| `batterRuns`, `extras`, `extraType` (`wide`/`noball`), `isLegal`, `isWicket`, `wicketType` | outcome |
| `commentary`, `commentarySource` | AI/fallback line + source |
| `sourceRecordKey`, `sourceDescription`, `sourceTimestamp`, `dataType` | provider delivery identity and originals |
| `createdAt` | |

### `predictions` (`Prediction`)
| Field | Notes |
| --- | --- |
| `id`, `userId`, `matchId` | FKs cascade |
| `cycle`, `innings`, `over`, `bucket` | bucket `0-5` / `6-10` / `11+`; unique `(userId, matchId, cycle, innings, over)` |
| `points` | settled points (+10 exact, +3 adjacent, 0 miss) |
| `status` | enum `pending` / `scored` |
| `actualRuns` | Int? — settled over total stored for provider live matches too |
| `createdAt`, `scoredAt` | |

Index `(matchId, cycle, innings, over)`. Demo uses the simulator cycle; provider matches use cycle `1`.

### `chat_messages` (`ChatMessage`)
`id`, `userId`, `matchId`, `text`, `flagged` (Boolean default false), `flagReason` (String?), `createdAt`. Indexes on `(matchId, createdAt)` and `(userId, matchId, createdAt)`. Moderation blocks unsafe messages before insert; borderline messages are stored flagged for admin review.

### `leaderboards` (`Leaderboard`)
`id`, `userId`, `matchId`, `points`, `correctPredictions`, `predictionCount`, `updatedAt`; unique `(userId, matchId)`, index `(matchId, points)`. Match-specific standings only.

### `innings_summaries` (`InningsSummary`)
`id`, `matchId`, `cycle`, `innings`, `summary`, `highlights` (Json), `source` (`ai`/fallback), `createdAt`; unique `(matchId, cycle, innings)`.

### `provider_updates` (`ProviderUpdate`)
`id`, `matchId`, `at`, `state`, `statusText`, `scoreline`; index `(matchId, at)` — timeline of detected provider score changes.

### `provider_sync_runs` (`ProviderSyncRun`) and `provider_status` (`ProviderStatus`)
Sync run history/counters (`matchesSeen/Created/Updated`, `deliveriesNew/Skipped`, `requestsMade/cacheHits`, `durationMs`, `error`) and provider/scraper status plus a lease (`lockOwner`, `lockExpiresAt`) ensuring one sync leader.

### `simulator_locks` (`SimulatorLock`)
`id` (e.g. `sim:demo`), `ownerId`, `expiresAt`, `updatedAt` — lease row for the demo simulator leader.

### `push_subscriptions` (`PushSubscription`)
`id`, `userId?`, `endpoint` unique, `p256dh`, `auth`, `createdAt` (schema scaffold for browser push).

### Identity and scoping rules
- **Demo:** id `demo`, `kind = demo`, `sourceType = SIMULATOR`, never hidden, never overwritten by provider ingestion.
- **Provider:** canonical internal id `cb-<source_match_id>`; browser routes use the raw Cricbuzz id (`/matches/179353`), while backend/WebSocket rooms and DB rows use `cb-179353`; `providerBackendMatchId()` maps frontend ids to `cb-<id>` and backend helpers resolve either form.
- **Scoping:** predictions unique per `(user, match, cycle, innings, over)`, chat keyed by canonical match id, leaderboards and queries filtered by `matchId`, Ask context validated against the requested match id, Ask history stored per match scope. No cross-match leakage in DB queries, WebSocket rooms, or React state keys.

## Trade-offs

| Decision | Benefit | Cost / mitigation |
| --- | --- | --- |
| Direct browser → external live feed (`/api/matches/all`, `/api/match/{id}/ui`) | Live scores work without depending on the backend; no keys/secrets needed; lower latency | Depends on third-party uptime/CORS and inconsistent payload shapes; mitigated by strict classification/dedupe, graceful fallbacks (`Time TBA`, local live Ask/commentary, unavailable states) and stable `demo` fallback |
| Always-on polling (15s list, 2s active detail; no `document.hidden` pause) over WebSockets for external matches | Simple HTTP, no socket lifecycle for third-party feed; works in background tabs | More requests in background; mitigated by in-flight guard, only active match polled at 2s, stop on terminal state, silent background errors |
| Dual demo implementation: backend `DemoSimulator` + browser `frontend/src/lib/demo-sim.ts` fallback | Demo match and `/live` never disappear (preview, cold start, offline backend) | Two scoring implementations to keep aligned; fallback only starts when backend snapshot fails, backend remains authoritative when reachable |
| Backend kept for auth/DB/AI/WebSocket; multi-user features need Postgres + Node server | Secrets (`JWT_SECRET`, AI keys) and writes stay server-side; RLS-like checks via server-side authz; realtime chat works | Requires Render + Postgres for login/admin/chat/predictions persistence; frontend-only preview degrades gracefully (live feed works, local Ask/commentary fallback, friendly unavailable states) |
| Provider matches auto-provisioned on first fan call (`resolveProviderMatch`) | Fan features work for any live match immediately without waiting for the Python sync | One external fetch/write on first interaction per match (8s timeout); existing visible rows are reused; Python sync remains optional |
| Provider predictions settled from live `momentum` totals | Uses real live data, no fabricated deliveries; `actualRuns` stored for settled rows | Momentum carries recent overs only; settlements depend on observing an over finish (frontend polls predictions while open/on page). Demo match settlement is exact from persisted `Ball` rows |
| Polling for predictions/leaderboard (3s / 5s on provider matches) + WebSocket chat + polling fallback | Realtime where it matters (chat/balls), simplicity for read-only boards | Slight delay on boards; React Query dedupes/refetches and in-flight guards prevent overlap |
| Strict feed tagging (`live`/`upcoming`/`recent` + derived state) with dedupe priority live → recent → upcoming | Prevents previews/results leaking into Live tab and duplicates in Results; preserves upcoming start timestamps | Requires reconciling duplicated featured ids; categories are trusted only after title-derived state overrides |
| AI: deterministic answers first, LLM only when needed, facts/number grounding, template fallbacks | Cheap, grounded, works without keys; reduces hallucination; graceful degradation | Less fluent when fallback is used; runtime provider availability shown in `/api/status` and admin System monitoring; no raw prompt/response audit log table (privacy/simplicity) — only per-record `source` fields and in-memory error ring buffer |
| JWT bearer tokens in persisted Zustand store | Simple SPA auth | Browser storage accessible to XSS; mitigated by server-side role/active re-checks on every request and short expiry option (`JWT_EXPIRES_IN`) |
| Redis optional (`REDIS_URL`) for Pub/Sub + rate limits | Single-instance deployments need no extra service; multi-instance fan-out possible | Without Redis, realtime and rate limits are per-instance (fine for one Render instance); bus falls back to local mode |
| PostgreSQL advisory locks (`pg_advisory_xact_lock`) + `simulator_locks` lease | Safe concurrent deliveries/settlement across instances without duplicate sequences | Requires PostgreSQL (not SQLite); migrations must run before start (`prisma migrate deploy` in Render build) |
| CORS exact-origin allowlist (`CORS_ORIGINS`) | Tight browser access control; no wildcard by default | Vercel preview URLs are unique; must be added explicitly (production domain `krikbuzz-dm.vercel.app` must be in the list) |
| Python data service optional | Live match centre/fan features/admin dashboard work without it | Backend-side provider sync/admin "Sync live data now" only works when `CRICBUZZ_SERVICE_URL` + key are configured |
| Admin error history in-memory ring buffer + persisted sync failures | No extra table/migration for monitoring; instant `/api/admin/overview` status | Ring buffer resets on restart; persisted failed sync runs supplement it |

## Security and failure handling

- **AuthZ:** every protected read/mutation authorizes server-side (`requireAuth`, `requireAdmin`, DB re-read of role + `active`); admin self-deactivation and last-admin removal are blocked; inactive users rejected at login, REST and WebSocket upgrade.
- **Validation:** zod schemas for auth, predictions, chat, ask, simulate and admin payloads; chat moderation before persistence; rate limits (`RATE_LIMIT_*`, chat 5/10s) and ask/predict limiters; JWT in query only for WebSocket upgrade (browsers cannot set WS headers), otherwise `Authorization: Bearer`.
- **No secrets in frontend:** only `VITE_API_BASE_URL` / `VITE_WS_BASE_URL` / public live-feed URL are exposed; DB/JWT/AI keys live in Render env. Vite `VITE_*` values are treated as public.
- **Failure modes:** external feed unavailable → directory/fan panels degrade or show last data, demo match unaffected; backend unreachable → live commentary/Ask use live-feed fallback, leaderboard shows unavailable state, auth gates prompt retry; provider sync blocked/unavailable → typed `ProviderError`, cached rows remain, demo simulator continues; duplicate/repeated feed ids → dedupe; overlapping polls → skipped ticks; non-JSON 200 responses → `ApiError` (`INVALID_RESPONSE`) instead of silent `null`.
- **Persistence:** all schema changes use Prisma migrations; Render build runs `corepack pnpm --filter backend db:generate && corepack pnpm --filter backend db:migrate`; seed via `corepack pnpm --filter backend db:seed`.

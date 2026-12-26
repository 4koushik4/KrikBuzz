# Krikbuzz Live — Architecture

Krikbuzz Live is a real-time cricket platform with a mobile-first white + neon green React/Vite frontend, a long-running Node.js/Express + WebSocket backend, a resilient same-origin live-feed proxy (`/api/cricket`), **Supabase** (`public.app_users`) for persistent user profile storage, and optional services (Redis for multi-instance realtime, Python `cricbuzz-data-service` for legacy ingestion).

## System diagram

```mermaid
flowchart LR
  subgraph Client["Browser — React + Vite (mobile-first white + neon green)"]
    UI["Pages: /, /matches, /live, /matches/:id, /predict, /chat, /profile, /admin<br/>CricketLiveProvider (15s list poll, 2s active-match poll)<br/>3D Wagon Wheel Replay (Three.js) · 6/4/W Banger Overlay<br/>Momentum Bar/Line Toggle · Floating AI Chat Launcher<br/>Zustand (auth, live, ask history)"]
  end

  subgraph Server["Node.js backend (Express 5 + ws)"]
    API["REST API<br/>/api/auth · /api/matches · /api/admin · /api/cricket"]
    WS["Native WebSocket hub<br/>/ws?matchId=&since=&token=<br/>chat, chat_reaction, chat_burst, balls"]
    SIM["DemoSimulator<br/>1 delivery / 3000ms"]
    USERSTORE["userStorage.service.ts<br/>profile metadata + Supabase sync"]
    AI["AI SDK layer<br/>Gemini · Groq · AI Gateway + deterministic fallbacks"]
    SYNC["Provider sync scheduler (optional)"]
  end

  SUPA[("Supabase (PostgreSQL)<br/>public.app_users (RLS enabled)<br/>hydrated on boot, synced on write")]
  DB[("Runtime Store / Prisma<br/>matches, balls, predictions, chat_messages,<br/>leaderboards, summaries, provider_updates,<br/>provider_sync_runs, simulator_locks")]
  REDIS[("Redis (optional)<br/>Pub/Sub channel krikbuzz:events<br/>rate limits")]
  LIVE["Upstream live feed<br/>https://cricbuzzscrapper.onrender.com<br/>GET /api/matches/all · /api/match/{id}/ui"]
  PY["cricbuzz-data-service (optional)<br/>Python FastAPI + BeautifulSoup"]

  Client -->|"GET /api/cricket/* (same-origin proxy)"| API
  Client -->|"REST /api/*"| API
  Client <-->|"WebSocket /ws"| WS
  API -->|"cached + retry + fallback preview"| LIVE
  API --> USERSTORE
  USERSTORE -->|"service-role REST (server-side)"| SUPA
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
Browser (React + Vite + Three.js)
   ├──GET /api/cricket/*──▶ Express proxy (cache + retry + _fallback preview) ──▶ cricbuzzscrapper.onrender.com
   ├──REST /api/*─────────▶ Express API ──▶ userStorage.service.ts ──▶ Supabase public.app_users (RLS)
   │                                    ├──▶ Prisma / runtime in-memory store
   │                                    ├──▶ AI SDK (Gemini / Groq / AI Gateway + fallbacks)
   │                                    └──▶ Redis Pub/Sub (optional)
   └──WebSocket /ws───────▶ Native WS Hub (balls, chat, chat_reaction, chat_burst)
```

## Components and responsibilities

### Frontend (`frontend/`, React 19 + Vite + TypeScript)

- **Global live polling — `src/context/CricketLiveProvider.tsx` + `src/hooks/useCricket.ts` + `src/lib/cricket-api.ts`**
  - Fetches through the same-origin Express proxy (`/api/cricket`) by default (eliminating browser CORS failures).
  - Polls the match list (`/api/cricket/api/matches/all`) every **15s** from the app root regardless of route or `document.hidden`.
  - Polls the active provider match detail (`/api/cricket/api/match/{match_id}/ui`) every **2s**, unregistering on unmount and stopping once `isTerminalMatchState(state)` is true (`Complete`, `Result`, etc.).
  - One in-flight request per resource; background failures keep the last good payload; `isLoading` is true only before the first response.
- **Navigation & match pickers — `src/components/layout/AppShell.tsx`, `LiveMatchPicker`, `PredictPage`, `ChatPage`**
  - White + electric neon green mobile-first palette (`index.css`, high-contrast `.text-primary` ink).
  - Navigating to `/predict` or `/chat` shows all live matches first so fans choose a match instead of jumping straight to the demo match.
  - Floating **AI Chat** launcher button sits above the bottom navigation bar and opens a responsive live match selector modal routing to `/matches/:matchId/ask`.
- **Match directory — `src/pages/MatchesPage.tsx`, `src/lib/match-sections.ts`, `src/lib/cricket.ts`, `src/components/matches/CricketMatchCard.tsx`**
  - Strictly classifies each match from its category tag + derived state: Live = in-progress only; Upcoming = scheduled/preview only (shows formatted `match_start_timestamp` or `Time TBA`); Results = live + completed, deduped by `match_id`, badged `LIVE` / `COMPLETED`.
  - Parses compact bullet-formatted result titles (`<descriptor> • <venue> <TeamA> <CODE_A> <scoreA> <TeamB> <CODE_B> <scoreB> <result>`) so home/result cards never overflow horizontally.
- **3D Wagon Wheel Live Replay — `src/components/replay/` (`WagonWheelReplay.tsx`, `stadium3d.ts`, `shot-data.ts`)**
  - Embedded on every live match (`ProviderMatchPage.tsx` and `LivePage.tsx`).
  - Procedural Three.js stadium (`RoomEnvironment` + `PMREMGenerator`, `CanvasTexture` mown grass oval, 22-yard pitch, `"KRIKBUZZ LIVE"` LED perimeter ribbon, grounded stumps/bails, floodlight towers, `OrbitControls` with `side`/`bowler`/`overhead` camera presets, software WebGL guard, full `dispose()`).
  - Deterministic shot extraction from live commentary (`extractProviderShots`) and demo deliveries (`extractDemoShots`), plus `3D Replay` / `2D Map` toggle, fullscreen expand, `Live` / `Players` / `Pitch Map` / `Compare` tabs, `Zones` wedges, speed `0.5×–2×`, `Share PNG`, and static `ILLUSTRATIVE PATH` badge.
- **6 / 4 / Wicket celebration overlay — `src/components/match/MatchEventBanger.tsx`**
  - Watches for newly arrived live deliveries (`seq` baseline in `LivePage.tsx`; commentary head-key baseline in `ProviderMatchPage.tsx`) without firing on initial mount.
  - Displays a high-energy shockwave + particle celebration banner for **6**, **4**, and **Wicket** (auto-dismiss after 2.8s or tap to clear).
- **Momentum Bar / Line toggle — `src/components/cricket/CricketMomentumChart.tsx`, `src/components/match/RunsPerOverChart.tsx`**
  - Segmented **Bar / Line** toggle built with Recharts `BarChart` and `LineChart` on both live-feed matches and the demo match.
- **Fan chat + JioHotstar-style reactions — `src/components/match/MatchChatPanel.tsx`**
  - Renders user avatars (initials + deterministic tones) and per-message cricket reaction chips (`fire`, `clap`, `six`, `four`, `wicket`, `laugh`) synced via `POST .../reactions` and WS `chat_reaction`.
  - Quick emoji reaction bar positioned directly above the text input: tapping any emoji immediately closes the bar and launches floating curved reaction streams (`hotstar-float`) across the room via ephemeral `POST .../chat/burst` and WS `chat_burst`—never posting emoji messages into chat history, and usable whether signed in or signed out.
- **Provider match centre — `src/pages/ProviderMatchPage.tsx`, `src/pages/MatchFeaturePage.tsx`**
  - `/matches/:id` renders live scoreboard, `WagonWheelReplay`, current over, at-crease, innings, momentum (Bar/Line toggle), and commentary. When the backend proxy returns `_fallback: true` with no scorecard data yet, shows a clean **Match preview** notice with scheduled start time instead of an error screen.
- **Demo match — `src/pages/LivePage.tsx`, `src/lib/demo-sim.ts`, `src/store/live.ts`**
  - `/live` and `/matches/demo` use the live store plus `WagonWheelReplay` and `MatchEventBanger`. The backend supplies the authoritative 24/7 simulator; when unreachable, browser `DemoSimulator` keeps the card and match centre active.
- **Auth, profile & routing — `src/store/auth.ts`, `src/pages/ProfilePage.tsx`, `src/components/auth/*`, `src/lib/navigation.ts`**
  - JWT + user profile in a persisted Zustand store; `ProfilePage` refreshes `GET /api/auth/me` on mount (so admin updates reflect immediately) and provides an **Edit** form (`PATCH /api/auth/me`) for `name`, `favoriteTeam`, `city`, and `bio`.
- **Admin panel — `src/pages/AdminPage.tsx`**
  - Five tabs: Dashboard, Match management, User management (displays **Supabase sync status**, profile metadata column, inline **Edit** form calling `PATCH /api/admin/users/:userId`, activate/deactivate), Chat moderation, System monitoring.
- **Resilient API client — `src/lib/api.ts`**
  - Attaches Bearer JWT; supports `updateMe`, `sendChatBurst`, `toggleReaction`, and `admin.updateUser`; throws `ApiError` for non-OK or non-JSON responses.

### Backend (`backend/`, Express 5 + `ws` + Prisma / runtime store + Supabase sync)

- **REST routes:** `auth.routes.ts` (`/api/auth/*`), `match.routes.ts` (`/api/matches/*`), `admin.routes.ts` (`/api/admin/*` behind `requireAuth` + `requireAdmin`), `cricket.routes.ts` (`/api/cricket/*`), plus `/api/health` and `/api/status` in `app.ts`. Exact paths are listed in [README.md](README.md#api-endpoints-exact-paths).
- **Same-origin cricket proxy — `src/routes/cricket.routes.ts`**
  - Proxies `https://cricbuzzscrapper.onrender.com` with 10s match-list TTL cache, 1.5s match-detail TTL cache, in-flight request deduplication (`matchesInFlight`), 25s timeout + single retry, strict `SAFE_MATCH_ID` validation, and alias routes (`/matches/all` & `/api/matches/all`, `/match/:matchId/ui` & `/api/match/:matchId/ui`).
  - When upstream fails (e.g. CORS-less HTTP 500 or 404) for a match present in the cached directory, synthesizes a valid preview payload (`_fallback: true`) parsed from the list title and timestamp.
- **Persistent user storage — `src/services/userStorage.service.ts` + `supabase/schema.sql`**
  - Manages extended profile fields (`favoriteTeam`, `city`, `bio`, `updatedAt`, `lastSeenAt`) alongside core account rows.
  - When `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are configured in server env, hydrates users from Supabase `public.app_users` on boot (`bootstrap.ts`) and upserts on signup, login, self-edit (`PATCH /api/auth/me`), and admin edits (`PATCH /api/admin/users/:userId`, `/role`, `/status`) using parameterized PostgREST query strings and an HTTPS URL safety check.
  - Exposes live storage health (`provider`, `configured`, `hasServiceKey`, `tableReady`, `lastSyncedAt`, `lastError`, `setupHint`) in `GET /api/admin/users` without ever revealing keys or password hashes.
- **Auth:** JWT (`JWT_SECRET`, `JWT_EXPIRES_IN`), bcrypt hashes. `resolveUserFromToken()` re-reads role and `active` on every request/WebSocket upgrade. Self-service `PATCH /api/auth/me` strictly rejects role/active modifications.
- **Provider live context — `src/services/provider/live.ts`**
  - Fetches/normalizes `/api/match/{id}/ui` (`LIVE_MATCH_API_URL`), derives the over window, maps recent over totals from `momentum`, and resolves `demo` / `cb-<id>` / bare Cricbuzz ids to one canonical `Match` row.
- **Live predictions — `src/services/livePrediction.service.ts`**
  - Provider predictions stored with cycle 1, scoped by `{matchId, userId, cycle, innings, over}`; settled from `momentum` totals (+10/+3/0). Demo predictions run via `src/services/prediction.service.ts`.
- **Chat & live reactions — `src/services/chat.service.ts`**
  - Persists moderated messages (`5 / 10s` per user/match), toggles per-message reactions (`chat_reaction` WS event), and broadcasts ephemeral JioHotstar-style floating bursts (`broadcastChatBurst` → `chat_burst` WS event, rate-limited `40 / 10s`, validated against an explicit emoji allowlist, zero DB inserts).
- **Ask AI — `src/ai/ask.ts`, `src/ai/providerAsk.ts`**
  - Deterministic facts first → optional LLM grounded in `FACTS` JSON → numeric grounding check → fallback.
- **Realtime — `src/realtime/hub.ts`, `bus.ts`**
  - Native `ws` rooms keyed by canonical match id. Optional Redis Pub/Sub (`krikbuzz:events`) fans out across instances; local in-memory bus when unset.
- **Demo simulator — `src/simulator/simulator.ts`, `src/services/ball.service.ts`**
  - `DemoSimulator` bowls the `demo` match every 3s, settles predictions, queues AI commentary, and broadcasts deliveries.
- **Provider sync (optional) — `src/services/provider/sync.service.ts`, `scheduler.ts`, `cricbuzz.client.ts`**
  - Optional ingest from `cricbuzz-data-service` using `CRICBUZZ_SERVICE_URL` + shared `X-Internal-API-Key`.
- **Admin backend — `src/controllers/admin.controller.ts`**
  - Overview, sync trigger, match visibility, users (enriched list + storage status, full profile/role/status edit with self/last-admin guards), and chat moderation.
- **Error log — `src/utils/errorLog.ts`**
  - In-memory ring buffer (25 entries) exposed through `/api/admin/overview`.

### Optional Python ingestion (`cricbuzz-data-service/`)

FastAPI app that discovers matches from public Cricbuzz pages, respects `robots.txt` (fails closed), rate-limits/caches/retries, parses scorecards/commentary/verified deliveries, and serves the internal endpoints listed in README. Not required for the public live-feed match centre, demo match, predictions, chat, leaderboard, Ask AI or admin panel; only required if you want backend-side synced provider matches and the admin sync action.

## Data model (PostgreSQL / Prisma)

Schema: `backend/prisma/schema.prisma`. Migrations: `backend/prisma/migrations/` (init, provider matches, Cricbuzz source, provider live predictions, admin panel). All tables are prefixed with snake_case `@@map` names.

### `users` (`User`) & Supabase `public.app_users`
Prisma schema: `users` (`id`, `name`, `email`, `passwordHash`, `role`, `active`, `createdAt`).

For persistent cloud user storage, [`supabase/schema.sql`](supabase/schema.sql) defines `public.app_users` with Row Level Security enabled (`anon` / `authenticated` revoked; Express writes via `SUPABASE_SERVICE_ROLE_KEY`):

| Column | Type | Notes |
| --- | --- | --- |
| `id` | text PK | matches app user id |
| `email` | text unique | normalized lowercase |
| `name` | text | 2–40 chars |
| `role` | text | `'fan'` or `'admin'` |
| `active` | boolean | default `true`; disabled accounts rejected on login/REST/WS |
| `favorite_team` | text | optional profile preference (≤40 chars) |
| `city` | text | optional profile location (≤40 chars) |
| `bio` | text | optional short bio (≤160 chars) |
| `password_hash` | text | bcrypt hash (never returned by API) |
| `created_at`, `updated_at`, `last_seen_at` | timestamptz | `updated_at` maintained by trigger |

Relations (Prisma): predictions, chatMessages, leaderboards, pushSubscriptions.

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
| Same-origin Express proxy (`/api/cricket`) instead of direct browser fetch | Eliminates CORS-less upstream 500 errors, absorbs cold starts via retry + dedupe, and returns clean `_fallback: true` previews for matches missing detail data | Slight proxy hop; mitigated by 10s list cache & 1.5s detail cache |
| Ephemeral `chat_burst` WebSocket events for quick emojis | Authentic JioHotstar-style floating live reactions with zero database write load or chat history clutter | Not persisted across refreshes (by design); rate-limited (`40 / 10s`) and validated against an emoji allowlist |
| Procedural Three.js stadium (`stadium3d.ts`) | Fast load, zero external `.glb`/`.png` assets, clean light/neon-green styling, works on mobile WebGL | Paths are illustrative (derived from commentary keywords & run count), clearly badged `ILLUSTRATIVE PATH` |
| Supabase `public.app_users` sidecar sync (`userStorage.service.ts`) | Persists user accounts and editable profile fields (`favoriteTeam`, `city`, `bio`) without blocking local/preview runtime or altering Prisma client types | Requires running `supabase/schema.sql` once and setting `SUPABASE_SERVICE_ROLE_KEY` in server env; falls back cleanly to in-memory storage otherwise |
| Always-on polling (15s list, 2s active detail; no `document.hidden` pause) | Simple HTTP, no socket lifecycle for third-party feed; works in background tabs | More requests in background; mitigated by in-flight guard, stop on terminal state, silent background errors |
| Dual demo implementation: backend `DemoSimulator` + browser `frontend/src/lib/demo-sim.ts` fallback | Demo match and `/live` never disappear (preview, cold start, offline backend) | Two scoring implementations to keep aligned; backend remains authoritative when reachable |
| Provider matches auto-provisioned on first fan call (`resolveProviderMatch`) | Fan features work for any live match immediately without waiting for the Python sync | One external fetch/write on first interaction per match |
| Provider predictions settled from live `momentum` totals | Uses real live data, no fabricated deliveries; `actualRuns` stored for settled rows | Momentum carries recent overs only; demo match settlement is exact from persisted `Ball` rows |
| AI: deterministic answers first, LLM only when needed, facts/number grounding, template fallbacks | Cheap, grounded, works without keys; reduces hallucination; graceful degradation | Less fluent when fallback is used; runtime provider availability shown in `/api/status` and admin System monitoring |
| JWT bearer tokens in persisted Zustand store | Simple SPA auth | Mitigated by server-side role/active re-checks on every request and short expiry option (`JWT_EXPIRES_IN`) |
| Redis optional (`REDIS_URL`) for Pub/Sub + rate limits | Single-instance deployments need no extra service; multi-instance fan-out possible | Without Redis, realtime and rate limits are per-instance |
| CORS exact-origin allowlist (`CORS_ORIGINS`) | Tight browser access control; no wildcard by default | Preview URLs must be added explicitly |
| Python data service optional | Live match centre/fan features/admin dashboard work without it | Backend-side provider sync only works when `CRICBUZZ_SERVICE_URL` + key are configured |

## Security and failure handling

- **AuthZ:** every protected read/mutation authorizes server-side (`requireAuth`, `requireAdmin`, DB re-read of role + `active`); self-service `PATCH /api/auth/me` cannot touch `role` or `active`; admin self-deactivation and last-admin removal are blocked; inactive users rejected at login, REST and WebSocket upgrade.
- **Validation & safe queries:** zod schemas for auth, profile updates, predictions, chat, burst emojis (strict allowlist), ask, simulate and admin payloads; Supabase REST queries built via `URLSearchParams` with HTTPS origin checks; rate limits (`RATE_LIMIT_*`, chat `5 / 10s`, burst `40 / 10s`).
- **No secrets in frontend or source:** `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, and AI keys live exclusively in server-side env (`.env.example` holds empty placeholders only). `public.app_users` enables RLS with `anon`/`authenticated` revoked so publishable keys cannot read or modify user records directly.
- **Failure modes:** upstream scraper 404/500/CORS failure → `/api/cricket` proxy retries once, falls back to stale cache, or returns a clean `_fallback: true` Match Preview payload; Supabase unconfigured/table missing → falls back to runtime store and displays clear setup hint in **Admin → User management**; backend unreachable → live commentary/Ask use local live-feed fallbacks.

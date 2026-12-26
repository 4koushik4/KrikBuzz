# Krikbuzz Live

AI-powered real-time cricket platform featuring a white + neon green mobile-first UI, live scores routed through a resilient same-origin proxy, a permanent 24/7 demo match, an interactive **3D Wagon Wheel Live Replay**, full-screen **6 / 4 / Wicket** celebration bangers, **Bar / Line** momentum charts, over predictions, match-scoped leaderboards, moderated fan chat with avatars, per-message reactions and **JioHotstar-style floating live reactions**, grounded Ask-the-Match AI, editable user profiles synced with Admin & **Supabase**, and a compact admin panel.

- **Frontend:** React 19 · Vite · TypeScript · Tailwind CSS v4 · Three.js · Zustand · TanStack Query · Recharts — deploy on **Vercel** (`frontend/`).
- **Backend:** Node.js · Express 5 · native WebSockets (`ws`) · JWT + bcrypt · Prisma (with built-in in-memory mock fallback for local preview) · Supabase REST sync · AI SDK (Gemini / Groq / AI Gateway) — deploy on **Render** (`backend/`, long-running web service).
- **Database & User Storage:** **Supabase** (`public.app_users` via `supabase/schema.sql`, RLS-locked) for persistent user accounts and profile sync, plus PostgreSQL / Prisma schema for relational match data.
- **Optional ingestion service:** Python 3.11+ · FastAPI (`cricbuzz-data-service/`) for legacy backend-side Cricbuzz sync.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the diagram, data model and trade-offs. Additional references: [docs/API.md](docs/API.md), [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), [docs/TESTING.md](docs/TESTING.md).

---

## Setup

### Prerequisites

- Node.js 22+ (Render's default Node 26 works with `corepack pnpm`)
- pnpm `12.3.4` (declared in `packageManager`; use `corepack pnpm ...` if `corepack enable` is blocked on a read-only filesystem)
- PostgreSQL database (Neon / Supabase / any Postgres)
- Optional: Python 3.11+ for `cricbuzz-data-service`

### 1. Install dependencies

```bash
corepack pnpm install --frozen-lockfile
```

### 2. Configure environment variables

Copy the example files and fill in the values:

```bash
cp backend/.env.example backend/.env        # backend reads this (+ root .env.development.local in v0)
cp frontend/.env.example frontend/.env.local
# Full deployment reference for both services: .env.example at the repo root
```

- **Local dev:** leave `VITE_API_BASE_URL` and `VITE_WS_BASE_URL` empty in `frontend/.env.local` so Vite proxies `/api` and `/ws` to `http://localhost:4000`. Set `DATABASE_URL` and `DATABASE_URL_UNPOOLED` and `JWT_SECRET` in `backend/.env`.
- **Deploy:** set backend variables on Render and only the two `VITE_*` URLs on Vercel (see **Deployment** below). Never put DB URLs, `JWT_SECRET`, or AI keys in Vercel `VITE_*` variables.

Full variable reference: [`.env.example`](.env.example), [`backend/.env.example`](backend/.env.example), [`frontend/.env.example`](frontend/.env.example).

### 3. Database schema and seed data

```bash
pnpm db:generate
pnpm db:migrate
pnpm db:seed
```

`pnpm db:seed` is idempotent for the permanent demo match and creates/refreshes the admin and demo fan accounts from `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `DEMO_FAN_EMAIL` / `DEMO_FAN_PASSWORD`.

### 4. Run locally

```bash
pnpm dev            # backend :4000 + frontend :5173
# or individually:
pnpm dev:backend    # Express + WebSocket + demo simulator on :4000
pnpm dev:frontend   # Vite on :5173 (proxies /api and /ws to :4000)
```

Open <http://localhost:5173>. The admin panel is at `/admin`; the permanent demo match is at `/live` and `/matches/demo`.

Optional Python ingestion service (only needed for backend-side Cricbuzz provider sync, not for the external live-feed match centre or fan features):

```bash
cd cricbuzz-data-service
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env              # set CRICBUZZ_SERVICE_API_KEY
cd ..
pnpm dev:scraper                  # or: (cd cricbuzz-data-service && uvicorn app.main:app --host 0.0.0.0 --port 8000)
```

### Exact tool/script names

Root scripts (`package.json`):

| Tool/script | Purpose |
| --- | --- |
| `pnpm dev` | `pnpm --parallel --filter backend --filter frontend dev` |
| `pnpm dev:backend` | `pnpm --filter backend dev` (tsx watch) |
| `pnpm dev:frontend` | `pnpm --filter frontend dev` (Vite, port 5173) |
| `pnpm build` | `pnpm --filter backend typecheck && pnpm --filter frontend build` |
| `pnpm test` | backend Vitest + frontend Vitest |
| `pnpm test:backend` | `pnpm --filter backend test` |
| `pnpm test:frontend` | `pnpm --filter frontend test` |
| `pnpm test:scraper` | Python pytest suite |
| `pnpm dev:scraper` | `uvicorn app.main:app --host 0.0.0.0 --port 8000` |
| `pnpm test:load` | realtime load profile |
| `pnpm ws:smoke` | WebSocket smoke test |
| `pnpm db:generate` | `prisma generate` |
| `pnpm db:migrate` | `prisma migrate deploy` |
| `pnpm db:migrate:dev` | `prisma migrate dev` |
| `pnpm db:seed` | seed admin, demo fan, permanent demo match |
| `pnpm test:redis` | Redis bus integration test |

Backend package scripts: `dev`, `start`, `typecheck`, `test`, `test:load`, `ws:smoke`, `db:generate`, `db:migrate`, `db:migrate:dev`, `db:seed`, `admin:create`. Frontend package scripts: `dev`, `build`, `preview`, `typecheck`, `test`.

Render build/start commands (see `render.yaml`):

```bash
# buildCommand
corepack pnpm install --frozen-lockfile && corepack pnpm --filter backend db:generate && corepack pnpm --filter backend db:migrate
# startCommand
corepack pnpm --filter backend start
```

### Verification

```bash
pnpm test:frontend   # 120 tests, 23 files (Vitest + jsdom)
pnpm test:backend    # Vitest + PostgreSQL integration suite (needs DATABASE_URL)
pnpm test:scraper    # Python fixture tests (optional service)
pnpm build
```

Backend unit tests can also be run without a database:

```bash
JWT_SECRET=test-secret-at-least-16-chars pnpm --filter backend exec vitest run tests/unit
```

---

## `.env.example`

The root [`.env.example`](.env.example) is the complete deployment reference. The main groups:

### Backend (Render)

| Variable | Required | Notes |
| --- | --- | --- |
| `NODE_ENV` | prod | `production` on Render |
| `PORT` | optional | `4000` (Render routes to the port the app listens on) |
| `JWT_SECRET` | yes | ≥16 chars; signs fan/admin JWTs |
| `JWT_EXPIRES_IN` | optional | default `7d` |
| `CORS_ORIGINS` | prod | Exact comma-separated origins allowed to call `/api` (no trailing slash, no wildcard), e.g. `https://krikbuzz-dm.vercel.app,http://localhost:5173` |
| `DATABASE_URL` | yes | Pooled PostgreSQL URL used by Prisma runtime |
| `DATABASE_URL_UNPOOLED` | yes | Direct PostgreSQL URL used for migrations (`directUrl`) |
| `LIVE_MATCH_API_URL` | optional | Default `https://cricbuzzscrapper.onrender.com` — server-side live context for provider match fan features/Ask |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | seed | Admin account created by `pnpm db:seed` (defaults `admin@krikbuzz.test` / `AdminPass123!`) |
| `DEMO_FAN_EMAIL`, `DEMO_FAN_PASSWORD` | seed | Demo fan account (defaults `fan@krikbuzz.test` / `FanPass123!`) |
| `AI_ENABLED`, `AI_MODEL`, `AI_TIMEOUT_MS` | optional | defaults `true`, `google/gemini-2.5-flash-lite`, `6000` |
| `GEMINI_API_KEY` / `GOOGLE_GENERATIVE_AI_API_KEY`, `GEMINI_MODEL` | optional | Gemini provider (first in resolution order) |
| `GROQ_API_KEY`, `GROQ_MODEL` | optional | Groq provider; default model `qwen/qwen3.8-27b` |
| `AI_GATEWAY_API_KEY` | optional | Vercel AI Gateway provider (uses `AI_MODEL`) |
| `SIMULATOR_ENABLED`, `SIMULATOR_INTERVAL_MS` | optional | defaults `true`, `3000` (permanent `demo` match) |
| `CRICBUZZ_SERVICE_URL`, `CRICBUZZ_SERVICE_API_KEY`, `CRICBUZZ_SYNC_ENABLED`, `CRICBUZZ_SYNC_INTERVAL_MS`, `CRICBUZZ_IDLE_SYNC_INTERVAL_MS`, `CRICBUZZ_TIMEOUT_MS` | optional | Only for the optional Python `cricbuzz-data-service` sync; set `CRICBUZZ_SYNC_ENABLED=false` when not deployed |
| `SUPABASE_URL` | optional | Supabase project URL for persistent user profile storage (`public.app_users`) |
| `SUPABASE_PUBLISHABLE_KEY` | optional | Supabase publishable key (never used to bypass RLS) |
| `SUPABASE_SERVICE_ROLE_KEY` | optional (for cloud sync) | Server-side secret key used by `userStorage.service.ts` to hydrate & sync `public.app_users` (keep server-side only; never prefix with `VITE_`) |
| `REDIS_URL` | optional | Shared realtime Pub/Sub channel `krikbuzz:events` + Redis-backed rate limits; local in-memory bus used when unset |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`, `CHAT_WINDOW_MS`, `CHAT_MAX_MESSAGES` | optional | defaults `60000`, `6000`, `10000`, `5` |

### Frontend (Vercel)

| Variable | Value |
| --- | --- |
| `VITE_API_BASE_URL` | Backend origin, e.g. `https://krikbuzz-backend-ye4d.onrender.com` (required for auth/admin/chat/predictions/Ask) |
| `VITE_WS_BASE_URL` | Backend WebSocket origin, e.g. `wss://krikbuzz-backend-ye4d.onrender.com` |
| `NEXT_PUBLIC_API_BASE_URL` or `VITE_CRICKET_API_BASE_URL` | Optional override for the live cricket feed; leave unset to default to the same-origin backend proxy `/api/cricket` |

Vite bakes `VITE_*` values at build time — redeploy after changing them. `VITE_` values are public; never put secrets in them.

### Supabase user storage setup

1. Open your Supabase Dashboard → **SQL Editor** and run [`supabase/schema.sql`](supabase/schema.sql) once to create the RLS-protected `public.app_users` table and `updated_at` trigger.
2. Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in your backend environment / **Settings → Secrets**.
3. Restart the server. The backend automatically hydrates users on startup and syncs every signup, login, profile update, and admin edit. Live sync status is displayed in **Admin → User management**.

### Deployment notes

- **Database:** create PostgreSQL, then use pooled URL for `DATABASE_URL` and direct URL for `DATABASE_URL_UNPOOLED`.
- **Render blueprint (`render.yaml`):** creates `krikbuzz-backend` (Node) and optional `krikbuzz-cricbuzz-data` (Python). Health check path is `/api/health`. Use `corepack pnpm ...` commands (not `corepack enable`) on Render's read-only `/usr/bin`.
- **After the first backend deploy:** verify `GET /api/health` → `{"status":"ok"}`, then run `corepack pnpm --filter backend db:seed` in Render Shell to create/refresh the admin account.
- **Vercel:** Root Directory `frontend`, framework Vite, install/build configured in `frontend/vercel.json` (`pnpm install --no-frozen-lockfile --filter frontend...` + `pnpm build`), output `dist` with SPA rewrite. Set the `VITE_*` variables for Production/Preview/Development, then redeploy.
- **CORS:** add the exact Vercel production domain (and any custom/preview origins you use) to Render `CORS_ORIGINS`; env changes restart the Render service.
- Reference deployment used during development: frontend `https://krikbuzz-dm.vercel.app`, backend `https://krikbuzz-backend-ye4d.onrender.com`. Render free instances cold-start (first request can take ~30–60s).

---

## Test logins

Created by `pnpm db:seed` (override via `ADMIN_EMAIL`/`ADMIN_PASSWORD`/`DEMO_FAN_EMAIL`/`DEMO_FAN_PASSWORD`):

| Role | Email | Password | Lands on after login |
| --- | --- | --- | --- |
| Admin | `admin@krikbuzz.test` | `AdminPass123!` | `/admin` |
| Fan (demo) | `fan@krikbuzz.test` | `FanPass123!` | `/` (home) |

- `/signup` always creates a `fan` account (role cannot be self-assigned) and is active by default.
- Admins can deactivate/reactivate accounts from `/admin` → User management. Deactivated accounts cannot log in (`ACCOUNT_DISABLED`) and existing tokens/WebSocket upgrades are rejected.
- Post-login routing: admins → `/admin`, fans → `/`; `/profile` is not a post-login landing page. Guarded deep links (`next=/matches/...`) are restored for the matching role, and fans are never redirected to `/admin`.
- `/admin` is protected on the client (`RequireAdmin`, admin role only) and on every backend `/api/admin/*` route (`requireAuth` + `requireAdmin`, role re-read from the database).

---

## Feature status

| Feature | Status | Notes |
| --- | --- | --- |
| White + neon green mobile-first UI | Done | Clean light surface palette with electric neon green accents, compact cards, floating **AI Chat** launcher modal above bottom navigation, parsed result cards |
| Same-origin live feed proxy | Done | `backend/src/routes/cricket.routes.ts` mounted at `/api/cricket` (aliases `/matches/all`, `/api/matches/all`, `/match/:id/ui`, `/api/match/:id/ui`); 10s list cache, 1.5s detail cache, in-flight dedupe, 25s timeout + retry, and synthesized preview payloads (`_fallback: true`) when upstream returns 404/500 |
| Live match directory | Done | Fetches via `/api/cricket/api/matches/all`; strict All / Live / Upcoming / Results tabs, `match_id` dedupe, formatted local start time (`Time TBA` fallback), compact bullet-title parser |
| Global always-on polling | Done | `CricketLiveProvider` at app root: match list every 15s, active match detail every 2s, no pause on `document.hidden`, in-flight guard, silent background errors, loading only on first load |
| Live match centre (provider) | Done | Scoreboard, current over, at-crease, innings, momentum, commentary, **3D Wagon Wheel Live Replay**, and clean Match Preview banner when `_fallback: true`; polling stops once state is terminal (`Complete` / `Result`, etc.) |
| 3D Wagon Wheel Live Replay | Done | Procedural Three.js stadium (`WagonWheelReplay.tsx`, `stadium3d.ts`, `shot-data.ts`) on every live match and demo match: 3D/2D toggle, fullscreen expand, Live / Players / Pitch Map / Compare tabs, Zones overlay, speed (`0.5×–2×`), Share PNG, shot filters (`All`/`6s`/`4s`/`3s`/`2s`/`1s`), Side/Bowler/Overhead cameras |
| 6 / 4 / Wicket celebration bangers | Done | Full-screen `MatchEventBanger.tsx` overlay with shockwave rings and spark particles triggered automatically on new live **6s**, **4s**, and **wickets** (auto-dismiss 2.8s or tap) |
| Momentum Bar / Line toggle | Done | Segmented **Bar / Line** chart toggle on both `CricketMomentumChart.tsx` (live matches) and `RunsPerOverChart.tsx` (demo match) |
| Live match pickers (`/predict`, `/chat`, AI Chat) | Done | Navigating to `/predict`, `/chat`, or clicking the floating **AI Chat** button lists all available live matches first so fans pick a match directly |
| Permanent demo match | Done | Match id `demo`; backend `DemoSimulator` (WebSocket + REST) plus browser-native fallback (`frontend/src/lib/demo-sim.ts`) so the demo card and `/live` match centre keep working without a backend; never hidden |
| Over predictions | Done | Demo match via simulator; real live matches via backend `livePrediction.service.ts`, scoped by `{match_id, innings, over}`; next-over window derived from live feed, locks when over starts, settles +10/+3/0, stores `actualRuns` |
| Fan leaderboard | Done | Match-scoped standings from `GET /api/matches/:id/leaderboard`; provider matches poll every 5s, current user rank/score highlighted |
| Fan chat + avatars + reactions | Done | Per-match room keyed by canonical match id (`cb-<source_id>` / `demo`); distinct user avatars, per-message cricket reactions (`fire`, `clap`, `six`, `four`, `wicket`, `laugh`), and a **JioHotstar-style quick emoji bar** over the input that closes on tap and floats live reactions across the room without posting chat messages (works signed in or signed out) |
| Editable user profiles + Supabase sync | Done | Users update `name`, `favoriteTeam`, `city`, and `bio` via `/profile` (`PATCH /api/auth/me`); Admin updates any user via `/admin` (`PATCH /api/admin/users/:userId`); changes reflect on both sides and sync to Supabase `public.app_users` when configured |
| Ask Krikbuzz AI | Done | Grounded answers from stored scorecard/deliveries (demo) or live match context + stored facts (provider); per-match isolated conversation history; tailored live quick prompts; frontend local deterministic live-feed fallback when backend is unreachable |
| AI commentary | Done | Async per-delivery generation on backend with deterministic fallback; provider match commentary shows live feed ball-by-ball text |
| Admin panel (`/admin`) | Done | 5 tabs: Dashboard, Match management, User management (Supabase sync status bar, profile metadata column, inline Edit panel, activate/deactivate), Chat moderation, System monitoring |
| Auth, roles, account status | Done | JWT + bcrypt, `fan` / `admin` roles, `User.active` toggle, inactive users blocked at login and on every authenticated request/WS |
| Optional Python Cricbuzz ingestion | Available, optional | `cricbuzz-data-service` + backend provider sync/admin sync; not required for the live match centre, demo match or fan features |
| Backend integration tests | Suites present | Require a real PostgreSQL `DATABASE_URL`; backend unit tests and all frontend tests run without DB |

**Known boundaries:** auth, chat persistence/realtime, prediction settlement, leaderboard rows and admin actions require the Node backend; without `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (and `supabase/schema.sql`), user accounts run in the built-in in-memory store and reset on server restart. Vercel preview URLs are unique — add each to `CORS_ORIGINS` if it should reach the backend. Render free instances cold-start.

---

## API endpoints (exact paths)

Base URL: `VITE_API_BASE_URL` (local default via Vite proxy `http://localhost:5173/api` → `http://localhost:4000/api`). Errors use `{ "error": { "code": "...", "message": "..." } }`.

| Method | Endpoint | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/api/health` | none | Liveness: `{ "status": "ok" }` |
| GET | `/api/status` | none | AI + realtime status |
| GET | `/api/cricket/matches/all` & `/api/cricket/api/matches/all` | none | Cached same-origin proxy for live/recent/upcoming matches (10s TTL, retry + dedupe) |
| GET | `/api/cricket/match/:id/ui` & `/api/cricket/api/match/:id/ui` | none | Cached match detail proxy (1.5s TTL) with clean `_fallback: true` preview on upstream failure |
| POST | `/api/auth/signup` | none | Create fan account `{ name, email, password }` → `{ token, user }` (syncs to Supabase) |
| POST | `/api/auth/login` | none | `{ email, password }` → `{ token, user }` (updates `lastSeenAt`, inactive → 403 `ACCOUNT_DISABLED`) |
| GET | `/api/auth/me` | fan JWT | Latest stored user profile (reflects admin updates immediately) |
| PATCH | `/api/auth/me` | fan JWT | Update own `{ name?, favoriteTeam?, city?, bio? }` (role/active locked) |
| GET | `/api/matches` | optional | Demo + provider match summaries (`MatchesResponse`) |
| GET | `/api/matches/:id` | optional | Demo snapshot or provider match detail |
| GET | `/api/matches/:id/balls?since=<seq>&limit=` | optional | Ascending-`seq` deliveries (or `snapshotOnly: true`) |
| POST | `/api/matches/:id/predictions` | fan JWT | `{ innings, over, bucket }` — demo + provider live matches |
| GET | `/api/matches/:id/predictions` | fan JWT | My predictions + current window |
| GET | `/api/matches/:id/leaderboard` | optional | Match-scoped standings |
| GET | `/api/matches/:id/chat` | optional | Chat history for this match (includes reaction counts) |
| POST | `/api/matches/:id/chat` | fan JWT | `{ text }` — moderated, rate-limited |
| POST | `/api/matches/:id/chat/burst` | optional | `{ emoji, label, id? }` — ephemeral JioHotstar-style floating live reaction broadcast (never stored as a message) |
| POST | `/api/matches/:id/chat/:messageId/reactions` | fan JWT | `{ reaction }` — toggle per-message cricket reaction (`fire`, `clap`, `six`, `four`, `wicket`, `laugh`) |
| POST | `/api/matches/:id/ask` | optional | `{ question, live_context? }` — grounded Ask-the-Match |
| POST | `/api/matches/:id/simulate` | admin JWT | `{ action: "start" \| "stop" \| "tick", outcome? }` |
| GET | `/api/admin/overview` | admin JWT | Dashboard/matches/users/system monitoring snapshot |
| POST | `/api/admin/sync` | admin JWT | Manual provider sync (optional Python service) |
| PATCH | `/api/admin/matches/:matchId/visibility` | admin JWT | Hide/show provider match (`demo` cannot be hidden) |
| GET | `/api/admin/users?search=` | admin JWT | User list incl. profile fields (`favoriteTeam`, `city`, `bio`, `updatedAt`) + `storage` status |
| PATCH | `/api/admin/users/:userId` | admin JWT | Update `{ name?, favoriteTeam?, city?, bio?, role?, active? }` (self/last-admin guards, syncs to Supabase) |
| PATCH | `/api/admin/users/:userId/role` | admin JWT | `{ role: "fan" \| "admin" }` (last admin protected) |
| PATCH | `/api/admin/users/:userId/status` | admin JWT | `{ active: boolean }` (self/last-admin protections) |
| GET | `/api/admin/chat?matchId=&flagged=&limit=` | admin JWT | Chat moderation list incl. flagged messages |
| DELETE | `/api/admin/chat/:messageId` | admin JWT | Remove a chat message |

**WebSocket:** `ws(s)://<backend>/ws?matchId=<id>&since=<seq>&token=<JWT>` (or `Authorization: Bearer <JWT>`). Events: `hello`, `ball`, `commentary`, `over_complete`, `leaderboard`, `innings_summary`, `cycle_started`, `chat`, `chat_reaction`, `chat_burst`, `snapshot_updated`, `pong`.

**Upstream live feed (proxied server-side by `/api/cricket`):** `GET https://cricbuzzscrapper.onrender.com/api/matches/all` and `GET https://cricbuzzscrapper.onrender.com/api/match/{match_id}/ui`.

**Python `cricbuzz-data-service` (optional, internal `X-Internal-API-Key`):** `GET /health`, `GET /matches`, `GET /matches/live`, `GET /matches/upcoming`, `GET /matches/completed`, `GET /matches/{match_id}`, `GET /matches/{match_id}/scorecard`, `GET /matches/{match_id}/commentary`, `GET /matches/{match_id}/deliveries`, `GET /sync/status`, `POST /sync/trigger`.

Match id rules: demo is always `demo`; provider rows use canonical `cb-<source_match_id>` in the database/WebSocket rooms/rankings, while the browser routes use the public Cricbuzz id (`/matches/<id>`) and `providerBackendMatchId()` maps to `cb-<id>`. The backend resolves either form and auto-provisions unsynced provider rows from the live feed on first fan interaction.

---

## AI usage log

Provider selection is automatic in `backend/src/ai/provider.ts` (`resolveModel`): `GEMINI_API_KEY` (or `GOOGLE_GENERATIVE_AI_API_KEY`) → `GROQ_API_KEY` → `AI_GATEWAY_API_KEY` → deterministic fallback. `AI_ENABLED=false` disables LLM calls. No AI provider keys are ever shipped to the frontend.

| AI touchpoint | Code | Trigger | Guardrails / grounding | Fallback |
| --- | --- | --- | --- | --- |
| Delivery commentary | `backend/src/ai/commentary.ts` (`generateBallCommentary`), `jobs/commentaryQueue.ts`, `services/ball.service.ts` | Each persisted delivery (demo + provider deliveries) | Prompt built from delivery facts only; output sanitized and number-checked; stored `source: "ai"` or `"fallback"` on the ball | `fallbackCommentary(facts)` deterministic template |
| Fan chat moderation | `backend/src/ai/moderation.ts` (`moderateMessage`, `filterModerate`) | Every `POST /api/matches/:id/chat` before insert/broadcast | Deterministic `filterModerate` pre-check (threats, links, severe terms) always runs; AI classifier returns `{ allowed, reason }`; blocked messages are never stored | Deterministic filter result |
| Admin chat flagging | `backend/src/ai/moderation.ts` (`moderationFlagReason`) | Chat message creation + admin chat read | Non-blocking heuristic (abusive terms, all-caps shouting, link/contact spam) sets `ChatMessage.flagged` / `flagReason` for review | Message stored unflagged |
| Ask-the-Match — demo/generated matches | `backend/src/ai/ask.ts` (`answerMatchQuestion`, `answerFromFacts`, `answerMatchesFacts`) | `POST /api/matches/:id/ask` | Deterministic answers first; LLM prompt includes `FACTS` JSON from stored scorecard/balls; answer numbers verified against facts; unknown entities rejected | Deterministic answer / `fallbackAnswer(facts)` with `source: "database"` or `"fallback"` |
| Ask-the-Match — provider live matches | `backend/src/ai/providerAsk.ts` (`answerProviderQuestion`, `answerProviderFromFacts`, `buildProviderFactsFromLive`, `providerAnswerIsGrounded`) | `POST /api/matches/:id/ask` with `live_context` from `/api/match/{match_id}/ui` (or fetched via `LIVE_MATCH_API_URL`) | Live context must match the requested match id; deterministic answers for score, target/chase, at-crease, bowler, run rate, last over/ball, top scorer, boundaries/extras, result; LLM sees only `FACTS` JSON; numeric grounding check | Deterministic live answer / `fallbackAnswer(facts)`; suggestions `LIVE_PROVIDER_SUGGESTIONS` vs `PROVIDER_SUGGESTIONS` |
| Innings summary | `backend/src/services/summary.service.ts` (`ensureInningsSummary`) | Innings completion | Summary built from stored deliveries; `source` recorded on `InningsSummary` | Deterministic summary |
| Local live-feed Ask fallback (no LLM) | `frontend/src/lib/live-ask.ts` (`answerLiveQuestionLocal`), `MatchAskPanel.tsx` | Backend unreachable (network/5xx/non-JSON) on a provider live match | Answers only from that match's live UI JSON; returns `null` instead of guessing; conversation history stored per match in `frontend/src/store/ask.ts` | Short offline message listing what to ask |

Runtime observability: `GET /api/status` returns `{ ai: { available, provider, model }, realtime }`; `GET /api/admin/overview` exposes `ai` and `system.ai` plus the recent error ring buffer (`backend/src/utils/errorLog.ts`). The app does not persist raw prompts or AI responses in a database log table; the generated commentary/answers and their `source` (`ai`, `fallback`, `database`, `database+ai`) are stored with their records. Current deployment reference status: AI available via Groq (`qwen/qwen3.8-27b`), Redis bus configured.

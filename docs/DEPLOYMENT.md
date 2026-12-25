# Deploying Krikbuzz Live

Krikbuzz Live is three independently deployable processes plus a PostgreSQL database:

| Part | Stack | Host | Config in repo |
| --- | --- | --- | --- |
| `frontend/` | React + Vite + TypeScript + Tailwind, React Router, Zustand, TanStack Query, Recharts | **Vercel** | `frontend/vercel.json` |
| `backend/` | Node.js, Express 5, `ws` (native WebSocket), Prisma, JWT + bcrypt, AI SDK (Groq / Gemini via Gateway) | **Render** (long-running web service) | `render.yaml` |
| `cricbuzz-data-service/` | Python 3.11+, FastAPI, httpx, BeautifulSoup4, Pydantic, APScheduler | **Render** (python web service) | `render.yaml`, `Dockerfile` |
| Database | PostgreSQL (Supabase PostgreSQL or any Postgres such as Neon) | **Supabase** | `backend/prisma/schema.prisma` |

> The Node backend must stay a long-running process: it hosts the native `/ws` feed, the permanent demo simulator and the sync scheduler. Serverless functions are not a fit.

## Deployment order

1. **Database** — create/use a PostgreSQL database (Supabase or compatible). Copy the pooled and direct connection strings into `DATABASE_URL` and `DATABASE_URL_UNPOOLED`.
2. **Cricbuzz data service (Render)** — deploy `krikbuzz-cricbuzz-data` and set a strong `CRICBUZZ_SERVICE_API_KEY`. Copy its public URL.
3. **Node backend (Render)** — deploy `krikbuzz-backend` with the database URLs, `JWT_SECRET`, `CORS_ORIGINS`, `CRICBUZZ_SERVICE_URL` (from step 2) and the **same** `CRICBUZZ_SERVICE_API_KEY`. The build command runs `prisma migrate deploy` automatically.
4. **Frontend (Vercel)** — import `frontend/`, set `VITE_API_BASE_URL` and `VITE_WS_BASE_URL` to the backend origin, and deploy. `frontend/vercel.json` adds the SPA rewrite and Vite output settings.

The service can also be deployed from `cricbuzz-data-service/Dockerfile` on any container host:

```bash
docker build -t cricbuzz-data-service ./cricbuzz-data-service
docker run --env-file ./cricbuzz-data-service/.env -p 8000:8000 cricbuzz-data-service
```

## Environment variables

### Backend (Render)

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` / `DATABASE_URL_UNPOOLED` | yes | PostgreSQL pooled + direct connections (Prisma). |
| `JWT_SECRET` | yes | ≥16 chars; signs fan/admin JWTs. |
| `CORS_ORIGINS` | prod | Comma-separated frontend origins allowed to call `/api`. |
| `CRICBUZZ_SERVICE_URL` | for real matches | Base URL of the Python data service. |
| `CRICBUZZ_SERVICE_API_KEY` | for real matches | Shared internal key. Missing key means the backend skips sync (fails closed for manual sync). |
| `CRICBUZZ_SYNC_ENABLED` | optional | `true` (default) turns the ingestion scheduler on/off. |
| `CRICBUZZ_SYNC_INTERVAL_MS` | optional | Ingestion cadence while a live match exists (default `30000`). |
| `CRICBUZZ_IDLE_SYNC_INTERVAL_MS` | optional | Ingestion cadence with no live match (default `900000`). |
| `CRICBUZZ_TIMEOUT_MS` | optional | Internal HTTP timeout (default `15000`). |
| `GROQ_API_KEY` **or** AI Gateway auth | optional | Enables LLM commentary, moderation and Ask-the-Match; without one the app uses grounded templates. |
| `AI_ENABLED`, `AI_MODEL`, `AI_TIMEOUT_MS` | optional | AI tuning. |
| `SIMULATOR_ENABLED`, `SIMULATOR_INTERVAL_MS` | optional | Permanent demo simulator (default one ball every `3000` ms). |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `DEMO_FAN_EMAIL`, `DEMO_FAN_PASSWORD` | seed only | First admin + demo fan for `pnpm db:seed`. |
| `PORT`, `JWT_EXPIRES_IN`, `REDIS_URL`, `RATE_LIMIT_*`, `CHAT_*` | optional | Defaults in `backend/src/config/env.ts`. `REDIS_URL` enables a shared bus for multiple backend instances. |

### Cricbuzz data service (Render)

| Variable | Default | Purpose |
| --- | --- | --- |
| `CRICBUZZ_SERVICE_API_KEY` | empty | Shared secret; must match the backend. Empty denies `POST /sync/trigger` (fail closed). |
| `CRICBUZZ_BASE_URL` | `https://www.cricbuzz.com` | Public source origin. |
| `CRICBUZZ_USER_AGENT` | `KrikbuzzDataBot/1.0 (+…)` | Identifies our client in robots checks. |
| `CRICBUZZ_MIN_REQUEST_INTERVAL_SECONDS` | `2.0` | Minimum gap between source requests. |
| `CRICBUZZ_REQUEST_TIMEOUT_SECONDS` | `12` | Per-request timeout. |
| `CRICBUZZ_MAX_RETRIES` | `3` | Transient-error retries. |
| `CRICBUZZ_BACKOFF_BASE_SECONDS` | `1.0` | Exponential backoff base. |
| `CRICBUZZ_CACHE_TTL_SECONDS` | `20` | Page cache TTL. |
| `CRICBUZZ_MAX_REQUESTS_PER_SYNC` | `40` | Request budget per sync. |
| `CRICBUZZ_LIVE_REFRESH_SECONDS` | `30` | Live refresh cadence. |
| `CRICBUZZ_UPCOMING_REFRESH_SECONDS` | `600` | Upcoming refresh cadence. |
| `CRICBUZZ_COMPLETED_REFRESH_SECONDS` | `3600` | Completed scorecard refresh cadence. |
| `CRICBUZZ_SYNC_ENABLED` | `true` | Scheduler on/off. |
| `CRICBUZZ_RESPECT_ROBOTS_TXT` / `CRICBUZZ_ROBOTS_FAIL_CLOSED` | `true` / `true` | Robots policy (fails closed when robots.txt is unreadable). |
| `PORT` | `8000` | Listen port. |

### Frontend (Vercel)

| Variable | Example | Purpose |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `https://krikbuzz-backend.onrender.com` | Backend API origin (empty in dev to use the Vite proxy). |
| `VITE_WS_BASE_URL` | `wss://krikbuzz-backend.onrender.com` | WebSocket origin; the client appends `/ws?matchId=…&since=…&token=…`. |

No secret (neither the internal API key nor AI keys) may be placed in a `VITE_*` variable.

## Local development

```bash
pnpm install

# 1. Python data service
cd cricbuzz-data-service
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env          # set CRICBUZZ_SERVICE_API_KEY
uvicorn app.main:app --host 0.0.0.0 --port 8000 &
cd ..

# 2. Backend env
cp backend/.env.example backend/.env   # set DATABASE_URL, JWT_SECRET and the same CRICBUZZ_SERVICE_API_KEY

# 3. Database + dev servers
pnpm db:migrate
pnpm db:seed
pnpm dev          # backend :4000 + frontend :5173 (Vite proxies /api and /ws)
```

`pnpm db:seed` is idempotent for the demo match: it keeps the running ball history and source identity (`demo` / `SIMULATOR`).

## How real-world match sync works

* **Python collects, Node ingests.** The Python service discovers live/upcoming/completed matches on public Cricbuzz pages, refreshes live matches most often, caches pages, rate-limits itself and stops on refusal. The Node backend authenticates to it, validates every payload with zod, maps `source_match_id` → internal `cb-<id>`, persists matches/deliveries/scorecards and broadcasts.
* **Stable ids.** Internal match ids are `cb-<source_match_id>`; Cricbuzz ids are never used directly. The demo match keeps the exact id `demo`.
* **Deliveries.** Verified `DELIVERY` records are stored in `balls` with `sourceRecordKey`, a strictly increasing internal `seq`, the original source description and timestamp. Duplicates are skipped, corrections update in place, late arrivals get a new `seq`. AI commentary is generated asynchronously for each new delivery and broadcast as `commentary`.
* **Scorecards + snapshots.** Score snapshots power the scoreboard and chase equation; stored scorecards render full batting/bowling tables. Nothing is invented when a page lacks a field.
* **Honest failure.** If Cricbuzz refuses automated access, the service reports `scraper_state: "blocked"` with a limitation message. The UI shows `DATA DELAYED`, the admin shows the limitation and the last stored data stays available. If the Python service sleeps or is down, the backend continues serving cached matches and the demo simulator.
* **Visibility & freshness.** Admins can hide/show Cricbuzz matches; the `demo` match can never be hidden. Every response carries `source_type`, `source_match_id`, `internal_match_id`, `last_synced_at`, `data_freshness` and `data_type`; the UI labels them (`CRICBUZZ LIVE`, `HISTORICAL MATCH`, `DATA DELAYED`, `LAST UPDATED`, `DEMO LIVE`).

## Demo match and simulator

The `demo` match is generated by the backend (`SIMULATOR_ENABLED`). It persists a delivery every `SIMULATOR_INTERVAL_MS` with increasing sequence numbers, runs innings/cycle transitions indefinitely and is completely independent of the Cricbuzz service. Leadership is leased in `simulator_locks`; `persistNextBall` serializes deliveries with a PostgreSQL advisory lock. Cricbuzz ingestion only touches `cb-*` rows, so the demo match can never be overwritten.

## Notes and limitations

* Scraping Cricbuzz may be unavailable or refused from some hosts (CI, cloud egress). The service reports that honestly instead of faking data; the app remains fully usable through the demo match and any previously cached matches.
* Respected: robots.txt, published access restrictions and conservative rate limits. Not done: CAPTCHA bypass, proxy rotation, private API usage or credential use.
* Frontend hosting must keep the SPA rewrite (`frontend/vercel.json` does).

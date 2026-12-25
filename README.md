# Krikbuzz Live

An AI-powered real-time cricket platform: live scores, ball-by-ball commentary, over predictions, a fan leaderboard, moderated fan chat and grounded Ask-the-Match — built for the AccioJob Full Stack Developer Round 2 evaluation.

Real-world matches come from **Cricbuzz** through an independent Python data service (`cricbuzz-data-service`). A permanent demo match (`demo`) runs 24/7 from our own simulator, independent of Cricbuzz, and never goes dark.

## Stack

| Part | Stack |
| --- | --- |
| `frontend/` | React · Vite · TypeScript · Tailwind CSS · Zustand · TanStack Query |
| `backend/` | Node.js · Express 5 · native WebSockets (`ws`) · JWT + bcrypt · Prisma · AI SDK (Groq / Gemini via AI Gateway) |
| `cricbuzz-data-service/` | Python 3.11+ · FastAPI · httpx · BeautifulSoup4 · Pydantic · APScheduler |
| Database | PostgreSQL (Supabase-compatible; Prisma migrations) |

## Repository layout

```
frontend/                 React app (Vercel config in frontend/vercel.json)
backend/                  Node API + native WebSocket hub + demo simulator + Cricbuzz ingestion
cricbuzz-data-service/    Python scraper/normalizer API (Dockerfile, README)
docs/
  ARCHITECTURE.md         System design, data flow, source/data-type model, failure modes
  API.md                  Node public contract + Python internal service endpoints
  DEPLOYMENT.md           Vercel + Render + Supabase/Postgres deployment guide
  TESTING.md              Test suites, coverage mapping and latest results
render.yaml               Render blueprint for the Node backend + Python data service
```

## Quick start (local)

```bash
pnpm install

# Python data service
cd cricbuzz-data-service
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env            # set CRICBUZZ_SERVICE_API_KEY
uvicorn app.main:app --host 0.0.0.0 --port 8000 &
cd ..

# Backend config
cp backend/.env.example backend/.env   # set DATABASE_URL, JWT_SECRET and the same CRICBUZZ_SERVICE_API_KEY

pnpm db:migrate                 # prisma migrate deploy
pnpm db:seed                    # admin, demo fan, permanent demo match
pnpm dev                        # backend :4000 + frontend :5173
```

Open the frontend at `http://localhost:5173`. The admin dashboard is at `/admin` (seeded admin credentials are in `backend/.env.example`).

## Key behaviour

* **Source identity** — every match exposes `source_type` (`CRICBUZZ` · `SIMULATOR` · `MANUAL`), `source_match_id`, `internal_match_id` (`demo` or `cb-<source_id>`), `last_synced_at`, `data_freshness` and `data_type` (`DELIVERY` · `COMMENTARY` · `SCORE_SNAPSHOT` · `SCORECARD`). The UI labels them: `CRICBUZZ LIVE`, `HISTORICAL MATCH`, `DATA DELAYED`, `LAST UPDATED`, `DEMO LIVE`.
* **Polite collection** — the Python service checks robots.txt (fails closed), rate-limits, caches, retries with backoff, and stops immediately if Cricbuzz refuses access, reporting the limitation. It never bypasses CAPTCHAs, rotates identities or uses private APIs.
* **No fabricated data** — score snapshots are never converted into deliveries. Verified `DELIVERY` records only; missing values stay missing and AI answers say so.
* **Realtime** — native WebSockets only (`/ws?matchId=<id>&since=<seq>&token=<JWT>`), persisted-before-broadcast, replay of every missed delivery in `seq` order before live events.
* **Resilience** — if the Python service sleeps or is unreachable, the Node backend keeps serving cached matches and the demo simulator keeps bowling.
* **Admin** — scraper health, last sync, active matches discovered, sync logs, match visibility and user roles at `/admin`.

## Verification

```bash
pnpm test:scraper      # Python fixture-based tests (needs requirements-dev.txt)
pnpm test:backend      # Vitest + PostgreSQL (includes a mock Cricbuzz data service)
pnpm test:frontend     # Vitest + jsdom
pnpm build             # backend typecheck + frontend production build
```

See [docs/TESTING.md](docs/TESTING.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/API.md](docs/API.md) and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

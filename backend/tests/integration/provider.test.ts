import http from 'node:http'
import type { Prisma } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startServer } from '../../src/bootstrap'
import { env } from '../../src/config/env'
import { prisma } from '../../src/config/prisma'
import { DEMO_MATCH } from '../../src/fixtures/demoMatch'
import { demoSimulator } from '../../src/simulator/simulator'
import type {
  WireDelivery,
  WireMatchesResponse,
  WireScorecard,
  WireSyncStatus,
} from '../../src/services/provider/cricbuzz.schemas'
import { authHeaders, createTestUser, deleteTestMatches, deleteTestUsers, purgeOldTestData, uniqueId } from '../helpers'
import { TestSocket, wsUrl } from '../ws-client'

let base: string
let closeServer: () => Promise<void>
const matchIds: string[] = []
const userIds: string[] = []

const INTERNAL_KEY = 'test-internal-key'
const SYNC_MATCH_IDS = ['cb-118724', 'cb-118726']
const originalUrl = env.CRICBUZZ_SERVICE_URL
const originalKey = env.CRICBUZZ_SERVICE_API_KEY
const originalSimEnabled = env.SIMULATOR_ENABLED
const originalSimInterval = env.SIMULATOR_INTERVAL_MS

let mockServer: http.Server
let mockBase: string

const PROVIDER_SNAPSHOT = {
  state: 'completed',
  statusText: 'Alpha won by 5 wkts',
  innings: [
    { team: 'Alpha XI', teamShort: 'ALP', teamImage: null, runs: 162, wickets: 10, overs: '20', legalBalls: 120, runRate: 8.1 },
    { team: 'Beta XI', teamShort: 'BET', teamImage: null, runs: 163, wickets: 5, overs: '18.3', legalBalls: 111, runRate: 8.81 },
  ],
  target: null,
  runsNeeded: null,
  ballsRemaining: null,
  requiredRunRate: null,
}

const SCORECARD: WireScorecard = {
  innings: [
    {
      innings: 1,
      team: 'India',
      team_short: 'IND',
      runs: 162,
      wickets: 6,
      overs: '20',
      run_rate: 8.1,
      extras: { total: 21, wides: 7, noballs: 1, byes: 4, leg_byes: 9 },
      batting: [
        { name: 'Rohit Sharma', runs: 42, balls: 28, fours: 4, sixes: 2, strike_rate: 150, dismissal: 'c Carey b Starc', status: 'out' },
        { name: 'Virat Kohli', runs: 68, balls: 46, fours: 6, sixes: 1, strike_rate: 147.83, dismissal: null, status: 'not-out' },
      ],
      bowling: [{ name: 'Mitchell Starc', overs: '4', maidens: 0, runs_conceded: 32, wickets: 2, economy: 8, wides: 1, noballs: 0 }],
    },
    {
      innings: 2,
      team: 'Australia',
      team_short: 'AUS',
      runs: 129,
      wickets: 4,
      overs: '16',
      run_rate: 8.06,
      extras: { total: 9, wides: 5, noballs: 0, byes: 1, leg_byes: 3 },
      batting: [
        { name: 'Travis Head', runs: 57, balls: 34, fours: 6, sixes: 2, strike_rate: 167.65, dismissal: null, status: 'not-out' },
      ],
      bowling: [{ name: 'Jasprit Bumrah', overs: '4', maidens: 0, runs_conceded: 24, wickets: 2, economy: 6, wides: 1, noballs: 0 }],
    },
  ],
}

function delivery(overrides: Partial<WireDelivery> = {}): WireDelivery {
  return {
    delivery_key: '2:16.1',
    source_match_id: '118724',
    innings: 2,
    over: 16,
    ball: 1,
    ball_label: '16.1',
    batter: 'Travis Head',
    bowler: 'Jasprit Bumrah',
    runs: 4,
    batter_runs: 4,
    extras: 0,
    extra_type: null,
    is_legal: true,
    is_wicket: false,
    wicket_type: null,
    description: 'FOUR! Head punches Bumrah through the covers.',
    source_timestamp: '2026-12-25T16:10:00Z',
    source_type: 'CRICBUZZ',
    data_type: 'DELIVERY',
    revision: 1,
    ...overrides,
  }
}

const INITIAL_DELIVERIES: WireDelivery[] = [
  delivery(),
  delivery({
    delivery_key: '2:16.2',
    ball: 2,
    ball_label: '16.2',
    runs: 1,
    batter_runs: 0,
    extras: 1,
    extra_type: 'wide',
    is_legal: false,
    description: 'Wide down the leg side.',
  }),
  delivery({
    delivery_key: '2:16.3',
    ball: 3,
    ball_label: '16.3',
    runs: 0,
    batter_runs: 0,
    batter: 'Mitchell Marsh',
    is_wicket: true,
    wicket_type: 'caught',
    description: 'OUT! Marsh slices it to cover.',
  }),
]

const mockState: { deliveries: WireDelivery[]; matchesMode: 'ok' | 'blocked'; syncRunning: boolean } = {
  deliveries: INITIAL_DELIVERIES.map((item) => ({ ...item })),
  matchesMode: 'ok',
  syncRunning: false,
}

function nowIso(): string {
  return new Date().toISOString()
}

function syncStatus(overrides: Partial<WireSyncStatus> = {}): WireSyncStatus {
  return {
    service: 'cricbuzz-data-service',
    enabled: true,
    running: false,
    status: mockState.matchesMode === 'blocked' ? 'blocked' : 'ok',
    scraper_state: mockState.matchesMode === 'blocked' ? 'blocked' : 'ok',
    limitation: mockState.matchesMode === 'blocked' ? 'Cricbuzz refused automated access (HTTP 403); stopped collecting.' : null,
    last_attempt_at: nowIso(),
    last_success_at: mockState.matchesMode === 'blocked' ? null : nowIso(),
    last_error: mockState.matchesMode === 'blocked' ? 'Cricbuzz refused automated access (HTTP 403); stopped collecting.' : null,
    last_error_at: mockState.matchesMode === 'blocked' ? nowIso() : null,
    last_duration_ms: 42,
    next_sync_at: new Date(Date.now() + 30_000).toISOString(),
    discovered: { live: 1, upcoming: 1, completed: 0, total: 2 },
    active_matches: 1,
    requests_made: 6,
    cache_hits: 2,
    retries: 0,
    rate_limit_per_minute: 30,
    last_data_freshness: 1,
    ...overrides,
  }
}

function wireMatches(): WireMatchesResponse {
  const syncedAt = nowIso()
  return {
    service: 'cricbuzz-data-service',
    source_type: 'CRICBUZZ',
    server_time: syncedAt,
    sync: syncStatus(),
    matches: [
      {
        internal_match_id: 'cb-118724',
        source_type: 'CRICBUZZ',
        source_match_id: '118724',
        data_type: 'SCORE_SNAPSHOT',
        title: 'India vs Australia',
        competition: 'Indian Premier League 2026',
        format: 'T20',
        venue: 'Wankhede Stadium, Mumbai',
        state: 'live',
        status_text: 'Australia need 34 runs in 24 balls',
        start_time: '2026-12-25T14:00:00Z',
        teams: [
          { name: 'India', short: 'IND', image: null },
          { name: 'Australia', short: 'AUS', image: null },
        ],
        innings: [
          { team: 'India', team_short: 'IND', runs: 162, wickets: 6, overs: '20', legal_balls: 120, run_rate: 8.1 },
          { team: 'Australia', team_short: 'AUS', runs: 129, wickets: 4, overs: '16', legal_balls: 96, run_rate: 8.06 },
        ],
        scoreline: 'IND 162/6 (20) · AUS 129/4 (16)',
        source_url: 'https://www.cricbuzz.com/live-cricket-scores/118724/india-vs-australia-3rd-t20i',
        last_synced_at: syncedAt,
        data_freshness: 0,
        deliveries_available: true,
        commentary_available: true,
        scorecard_available: true,
      },
      {
        internal_match_id: 'cb-118726',
        source_type: 'CRICBUZZ',
        source_match_id: '118726',
        data_type: 'SCORE_SNAPSHOT',
        title: 'Sri Lanka vs Bangladesh',
        competition: 'Asia Cup 2026',
        format: 'T20',
        venue: 'Dubai International Cricket Stadium',
        state: 'upcoming',
        status_text: 'Match starts at 09:00 GMT',
        start_time: '2026-12-26T09:00:00Z',
        teams: [
          { name: 'Sri Lanka', short: 'SL', image: null },
          { name: 'Bangladesh', short: 'BAN', image: null },
        ],
        innings: [],
        scoreline: 'Match starts at 09:00 GMT',
        source_url: 'https://www.cricbuzz.com/live-cricket-scores/118726/sri-lanka-vs-bangladesh-1st-t20i',
        last_synced_at: syncedAt,
        data_freshness: 0,
        deliveries_available: false,
        commentary_available: false,
        scorecard_available: false,
      },
    ],
  }
}

function startMockService(): Promise<string> {
  return new Promise((resolve) => {
    mockServer = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(body))
      }
      const path = url.pathname
      const status = syncStatus()

      if (req.method === 'POST' && path === '/sync/trigger') {
        if (req.headers['x-internal-api-key'] !== INTERNAL_KEY) return send(401, { detail: 'Invalid or missing internal API key' })
        return send(200, { triggered: true, already_running: false, status })
      }
      if (path === '/health') {
        return send(200, {
          status: 'ok',
          service: 'cricbuzz-data-service',
          version: '1.0.0',
          time: nowIso(),
          matches_stored: 2,
          last_success_at: status.last_success_at,
          scraper_state: status.scraper_state,
          limitation: status.limitation,
        })
      }
      if (path === '/sync/status') return send(200, status)
      if (path === '/matches') {
        if (req.headers['x-internal-api-key'] !== INTERNAL_KEY) return send(401, { detail: 'Invalid or missing internal API key' })
        return send(200, wireMatches())
      }
      if (path === '/matches/118724/deliveries') {
        return send(200, {
          internal_match_id: 'cb-118724',
          source_type: 'CRICBUZZ',
          source_match_id: '118724',
          data_type: 'DELIVERY',
          count: mockState.deliveries.length,
          last_synced_at: nowIso(),
          data_freshness: 0,
          deliveries: mockState.deliveries,
        })
      }
      if (path === '/matches/118726/deliveries') {
        return send(200, {
          internal_match_id: 'cb-118726',
          source_type: 'CRICBUZZ',
          source_match_id: '118726',
          data_type: 'DELIVERY',
          count: 0,
          last_synced_at: nowIso(),
          data_freshness: 0,
          deliveries: [],
        })
      }
      if (path === '/matches/118724/scorecard') {
        return send(200, {
          internal_match_id: 'cb-118724',
          source_type: 'CRICBUZZ',
          source_match_id: '118724',
          data_type: 'SCORECARD',
          available: true,
          last_synced_at: nowIso(),
          data_freshness: 0,
          scorecard: SCORECARD,
        })
      }
      if (path === '/matches/118726/scorecard') {
        return send(200, {
          internal_match_id: 'cb-118726',
          source_type: 'CRICBUZZ',
          source_match_id: '118726',
          data_type: 'SCORECARD',
          available: false,
          last_synced_at: null,
          data_freshness: null,
          scorecard: null,
        })
      }
      return send(404, { detail: 'Match not found' })
    })
    mockServer.listen(0, '127.0.0.1', () => {
      const address = mockServer.address()
      const port = typeof address === 'object' && address ? address.port : 0
      resolve(`http://127.0.0.1:${port}`)
    })
  })
}

async function ensureDemoMatch(): Promise<void> {
  const existing = await prisma.match.findUnique({ where: { id: 'demo' } })
  if (existing) return
  await prisma.match.create({
    data: {
      id: DEMO_MATCH.id,
      kind: 'demo',
      sourceType: 'SIMULATOR',
      dataType: 'DELIVERY',
      name: DEMO_MATCH.name,
      teamA: DEMO_MATCH.teamA,
      teamB: DEMO_MATCH.teamB,
      teamAShort: DEMO_MATCH.teamAShort,
      teamBShort: DEMO_MATCH.teamBShort,
      venue: DEMO_MATCH.venue,
      totalOvers: DEMO_MATCH.totalOvers,
      squadA: [...DEMO_MATCH.squadA],
      squadB: [...DEMO_MATCH.squadB],
      status: 'live',
      currentInnings: 1,
      currentCycle: 1,
    },
  })
}

beforeAll(async () => {
  await purgeOldTestData()
  await prisma.match.deleteMany({ where: { id: { in: SYNC_MATCH_IDS } } })
  await ensureDemoMatch()
  mockBase = await startMockService()
  env.CRICBUZZ_SERVICE_URL = mockBase
  env.CRICBUZZ_SERVICE_API_KEY = INTERNAL_KEY
  const started = await startServer({ port: 0, simulator: false, providerSync: false, host: '127.0.0.1' })
  base = `http://127.0.0.1:${started.port}`
  closeServer = started.close
})

afterAll(async () => {
  env.CRICBUZZ_SERVICE_URL = originalUrl
  env.CRICBUZZ_SERVICE_API_KEY = originalKey
  env.SIMULATOR_ENABLED = originalSimEnabled
  env.SIMULATOR_INTERVAL_MS = originalSimInterval
  await prisma.match.deleteMany({ where: { id: { in: SYNC_MATCH_IDS } } })
  await deleteTestMatches(matchIds)
  await deleteTestUsers(userIds)
  await closeServer()
  await new Promise<void>((resolve) => mockServer.close(() => resolve()))
})

async function api(path: string, init: RequestInit = {}) {
  const response = await fetch(`${base}${path}`, init)
  const text = await response.text()
  let body: any = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  return { status: response.status, body }
}

async function createProviderMatch(overrides: { visible?: boolean; scorecard?: boolean } = {}): Promise<{ id: string; sourceMatchId: string }> {
  const sourceMatchId = String(100000 + Math.floor(Math.random() * 899999))
  const id = `cb-${sourceMatchId}`
  await prisma.match.create({
    data: {
      id,
      kind: 'provider',
      sourceType: 'CRICBUZZ',
      sourceMatchId,
      dataType: 'SCORE_SNAPSHOT',
      name: 'Alpha XI vs Beta XI',
      teamA: 'Alpha XI',
      teamB: 'Beta XI',
      teamAShort: 'ALP',
      teamBShort: 'BET',
      venue: 'Integration Ground',
      totalOvers: 20,
      squadA: [],
      squadB: [],
      status: 'completed',
      competition: 'Integration Cup',
      matchType: 'T20',
      startTime: new Date('2026-12-22T10:00:00.000Z'),
      statusText: 'Alpha won by 5 wkts',
      providerSnapshot: PROVIDER_SNAPSHOT,
      providerScorecard: overrides.scorecard ? (SCORECARD as unknown as Prisma.InputJsonValue) : undefined,
      lastSyncedAt: new Date(),
      visible: overrides.visible ?? true,
    },
  })
  await prisma.providerUpdate.create({
    data: {
      matchId: id,
      state: 'completed',
      statusText: 'Alpha won by 5 wkts',
      scoreline: 'ALP 162/10 (20) · BET 163/5 (18.3)',
      at: new Date('2026-12-22T13:30:00.000Z'),
    },
  })
  matchIds.push(id)
  return { id, sourceMatchId }
}

async function insertDelivery(matchId: string, seq: number, overrides: Partial<WireDelivery> = {}) {
  const item = delivery({ source_match_id: matchId.replace('cb-', ''), ...overrides })
  return prisma.ball.create({
    data: {
      matchId,
      seq,
      cycle: 1,
      innings: item.innings,
      overNumber: item.over,
      ballNumber: item.ball,
      batterName: item.batter ?? 'Unknown batter',
      nonStrikerName: '',
      bowlerName: item.bowler ?? 'Unknown bowler',
      batterRuns: item.batter_runs,
      extras: item.extras,
      extraType: item.extra_type === 'wide' || item.extra_type === 'noball' ? item.extra_type : null,
      isLegal: item.is_legal,
      isWicket: item.is_wicket,
      wicketType: item.wicket_type,
      sourceRecordKey: item.delivery_key,
      sourceDescription: item.description,
      sourceTimestamp: new Date(item.source_timestamp ?? Date.now()),
      dataType: 'DELIVERY',
    },
  })
}

async function adminToken(): Promise<string> {
  const admin = await createTestUser('admin')
  userIds.push(admin.id)
  return admin.token
}

describe('Cricbuzz match centre endpoints', () => {
  it('lists Cricbuzz matches alongside the demo match with source metadata and scraper freshness', async () => {
    const { id, sourceMatchId } = await createProviderMatch()
    const list = await api('/api/matches')
    expect(list.status).toBe(200)
    expect(list.body.provider).toMatchObject({ name: 'cricbuzz', configured: true })
    expect(list.body.provider.scraper).toMatchObject({ reachable: true, state: 'ok', discovered: { live: 1, total: 2 } })
    expect(list.body.provider).not.toHaveProperty('quota')

    const demo = list.body.matches.find((match: { id: string }) => match.id === 'demo')
    expect(demo).toMatchObject({ kind: 'demo', sourceType: 'SIMULATOR', internalMatchId: 'demo', dataType: 'DELIVERY' })
    expect(typeof demo.dataFreshness === 'number' || demo.dataFreshness === null).toBe(true)

    const summary = list.body.matches.find((match: { id: string }) => match.id === id)
    expect(summary).toMatchObject({
      kind: 'provider',
      id,
      internalMatchId: id,
      sourceType: 'CRICBUZZ',
      sourceMatchId,
      dataType: 'SCORE_SNAPSHOT',
      status: 'completed',
      competition: 'Integration Cup',
      matchType: 'T20',
      scoreline: 'ALP 162/10 (20) · BET 163/5 (18.3)',
    })
    expect(typeof summary.dataFreshness).toBe('number')
    expect(summary.innings).toHaveLength(2)
  })

  it('serves detail with source fields, updates, and keeps delivery availability explicit', async () => {
    const { id } = await createProviderMatch()
    const detail = await api(`/api/matches/${id}`)
    expect(detail.status).toBe(200)
    expect(detail.body.kind).toBe('provider')
    expect(detail.body.match).toMatchObject({
      id,
      internalMatchId: id,
      sourceType: 'CRICBUZZ',
      dataType: 'SCORE_SNAPSHOT',
      totalOvers: 20,
    })
    expect(detail.body.match).not.toHaveProperty('providerId')
    expect(detail.body.snapshot.innings[0]).toMatchObject({ team: 'Alpha XI', runs: 162, wickets: 10 })
    expect(detail.body.updates).toHaveLength(1)
    expect(detail.body.updates[0].scoreline).toBe('ALP 162/10 (20) · BET 163/5 (18.3)')
    expect(detail.body.provider).toHaveProperty('scraper')
    expect(detail.body).toMatchObject({ lastSeq: 0, deliveryCount: 0, scorecard: null })

    const balls = await api(`/api/matches/${id}/balls?since=0`)
    expect(balls.status).toBe(200)
    expect(balls.body).toEqual({ balls: [], snapshotOnly: true, dataType: 'SCORE_SNAPSHOT' })
  })

  it('replays stored verified deliveries with increasing sequence numbers and source descriptions', async () => {
    const { id } = await createProviderMatch()
    await insertDelivery(id, 1, { delivery_key: '2:16.1' })
    await insertDelivery(id, 2, {
      delivery_key: '2:16.2',
      ball: 2,
      ball_label: '16.2',
      runs: 1,
      batter_runs: 0,
      extras: 1,
      extra_type: 'wide',
      is_legal: false,
      description: 'Wide down the leg side.',
    })

    const all = await api(`/api/matches/${id}/balls?since=0`)
    expect(all.status).toBe(200)
    expect(all.body.snapshotOnly).toBeFalsy()
    expect(all.body.dataType).toBe('DELIVERY')
    expect(all.body.balls.map((ball: { seq: number }) => ball.seq)).toEqual([1, 2])
    expect(all.body.balls[0]).toMatchObject({
      over: 16,
      ball: 1,
      overLabel: '16.1',
      label: '4',
      batter: 'Travis Head',
      description: 'FOUR! Head punches Bumrah through the covers.',
      dataType: 'DELIVERY',
      runs: 4,
    })
    expect(all.body.balls[1]).toMatchObject({ extraType: 'wide', extras: 1, isLegal: false, runs: 1 })

    const since = await api(`/api/matches/${id}/balls?since=1`)
    expect(since.body.balls.map((ball: { seq: number }) => ball.seq)).toEqual([2])

    const detail = await api(`/api/matches/${id}`)
    expect(detail.body.lastSeq).toBe(2)
    expect(detail.body.deliveryCount).toBe(2)
  })

  it('hides invisible Cricbuzz matches from the public API', async () => {
    const { id } = await createProviderMatch({ visible: false })
    const list = await api('/api/matches')
    expect(list.body.matches.some((match: { id: string }) => match.id === id)).toBe(false)
    expect((await api(`/api/matches/${id}`)).status).toBe(404)
    expect((await api(`/api/matches/${id}/balls?since=0`)).status).toBe(404)
    expect((await api(`/api/matches/${id}/chat`)).status).toBe(404)
  })

  it('answers questions from stored snapshot data and admits what is not stored', async () => {
    const { id } = await createProviderMatch()
    const score = await api(`/api/matches/${id}/ask`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ question: 'What is the current score?' }),
    })
    expect(score.status).toBe(200)
    expect(score.body.source).toBe('database')
    expect(score.body.answer).toContain('162/10')
    expect(score.body.answer).toContain('163/5')

    const players = await api(`/api/matches/${id}/ask`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ question: 'Who is the top scorer?' }),
    })
    expect(players.status).toBe(200)
    expect(players.body.answer.toLowerCase()).toContain("can't answer")
  })

  it('answers from the stored scorecard and verified deliveries when they exist', async () => {
    const { id } = await createProviderMatch({ scorecard: true })
    await insertDelivery(id, 1, { delivery_key: '2:16.1' })

    const topScorer = await api(`/api/matches/${id}/ask`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ question: 'Who is the top scorer?' }),
    })
    expect(topScorer.status).toBe(200)
    expect(topScorer.body.answer).toContain('Virat Kohli')
    expect(topScorer.body.answer).toContain('68')

    const lastBall = await api(`/api/matches/${id}/ask`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ question: 'What happened on the last ball?' }),
    })
    expect(lastBall.status).toBe(200)
    expect(lastBall.body.answer).toContain('16.1')
    expect(lastBall.body.answer).toContain('FOUR!')
  })

  it('rejects over predictions on Cricbuzz matches without a delivery stream', async () => {
    const { id } = await createProviderMatch()
    const fan = await createTestUser('fan')
    userIds.push(fan.id)

    const attempt = await api(`/api/matches/${id}/predictions`, {
      method: 'POST',
      headers: authHeaders(fan.token),
      body: JSON.stringify({ innings: 1, over: 0, bucket: '0-5' }),
    })
    expect(attempt.status).toBe(409)
    expect(attempt.body.error.code).toBe('PREDICTIONS_UNAVAILABLE')

    const mine = await api(`/api/matches/${id}/predictions`, { headers: authHeaders(fan.token) })
    expect(mine.status).toBe(200)
    expect(mine.body.predictions).toEqual([])
    expect(mine.body.window.openOver).toBeNull()
  })

  it('accepts fan chat on Cricbuzz matches', async () => {
    const { id } = await createProviderMatch()
    const fan = await createTestUser('fan')
    userIds.push(fan.id)
    const posted = await api(`/api/matches/${id}/chat`, {
      method: 'POST',
      headers: authHeaders(fan.token),
      body: JSON.stringify({ text: 'What a chase!' }),
    })
    expect(posted.status).toBe(201)
    const history = await api(`/api/matches/${id}/chat`)
    expect(history.body.messages.some((message: { text: string }) => message.text === 'What a chase!')).toBe(true)
  })
})

describe('Cricbuzz sync pipeline (mock data service)', () => {
  it('creates matches from mapped source ids and persists verified deliveries with sequence numbers', async () => {
    mockState.deliveries = INITIAL_DELIVERIES.map((item) => ({ ...item }))
    const admin = await adminToken()
    const sync = await api('/api/admin/sync', { method: 'POST', headers: authHeaders(admin) })
    expect(sync.status).toBe(200)
    expect(sync.body.outcome).toMatchObject({
      status: 'success',
      matchesSeen: 2,
      matchesCreated: 2,
      deliveriesNew: 3,
      deliveriesSkipped: 0,
    })
    expect(sync.body.provider.scraper).toMatchObject({ reachable: true, state: 'ok' })

    const list = await api('/api/matches')
    const created = list.body.matches.find((match: { id: string }) => match.id === 'cb-118724')
    expect(created).toMatchObject({
      internalMatchId: 'cb-118724',
      sourceType: 'CRICBUZZ',
      sourceMatchId: '118724',
      dataType: 'SCORE_SNAPSHOT',
      status: 'live',
      teamA: 'India',
      teamB: 'Australia',
      scorecardAvailable: true,
    })
    expect(created.scoreline).toBe('IND 162/6 (20) · AUS 129/4 (16)')

    const upcoming = list.body.matches.find((match: { id: string }) => match.id === 'cb-118726')
    expect(upcoming).toMatchObject({ sourceMatchId: '118726', status: 'upcoming', sourceType: 'CRICBUZZ' })

    const detail = await api('/api/matches/cb-118724')
    expect(detail.status).toBe(200)
    expect(detail.body.match).toMatchObject({ sourceType: 'CRICBUZZ', sourceMatchId: '118724', status: 'live' })
    expect(detail.body.scorecard.innings).toHaveLength(2)
    expect(detail.body.scorecard.innings[0].batting[0].name).toBe('Rohit Sharma')
    expect(detail.body.snapshot).toMatchObject({ target: 163, runsNeeded: 34, ballsRemaining: 24, requiredRunRate: 8.5 })
    expect(detail.body.lastSeq).toBe(3)
    expect(detail.body.deliveryCount).toBe(3)

    const balls = await api('/api/matches/cb-118724/balls?since=0')
    expect(balls.body.dataType).toBe('DELIVERY')
    expect(balls.body.balls.map((ball: { seq: number }) => ball.seq)).toEqual([1, 2, 3])
    expect(balls.body.balls[1]).toMatchObject({ extraType: 'wide', extras: 1, isLegal: false })
    expect(balls.body.balls[2]).toMatchObject({ wicket: true, wicketType: 'caught', description: 'OUT! Marsh slices it to cover.' })

    // Upcoming match without deliveries stays explicitly snapshot-only.
    const noBalls = await api('/api/matches/cb-118726/balls?since=0')
    expect(noBalls.body).toEqual({ balls: [], snapshotOnly: true, dataType: 'SCORE_SNAPSHOT' })
  })

  it('deduplicates repeated deliveries on a second sync', async () => {
    const admin = await adminToken()
    const sync = await api('/api/admin/sync', { method: 'POST', headers: authHeaders(admin) })
    expect(sync.status).toBe(200)
    expect(sync.body.outcome).toMatchObject({
      status: 'success',
      matchesSeen: 2,
      matchesCreated: 0,
      matchesUpdated: 0,
      deliveriesNew: 0,
      deliveriesSkipped: 3,
    })
    const stored = await prisma.ball.count({ where: { matchId: 'cb-118724' } })
    expect(stored).toBe(3)
  })

  it('broadcasts new deliveries over native WebSockets and replays missed balls in order', async () => {
    const fan = await createTestUser('fan')
    userIds.push(fan.id)
    const admin = await adminToken()

    const socket = new TestSocket(wsUrl(base, { matchId: 'cb-118724', since: 0, token: fan.token }))
    await socket.waitOpen()
    await socket.waitForBalls(3)
    expect(socket.ballSeqs()).toEqual([1, 2, 3])

    mockState.deliveries = [
      ...mockState.deliveries,
      delivery({
        delivery_key: '2:16.4',
        ball: 4,
        ball_label: '16.4',
        runs: 1,
        batter_runs: 1,
        batter: 'Travis Head',
        is_wicket: false,
        wicket_type: null,
        description: 'Head works it to mid-wicket for a single.',
      }),
    ]

    const sync = await api('/api/admin/sync', { method: 'POST', headers: authHeaders(admin) })
    expect(sync.status).toBe(200)
    expect(sync.body.outcome).toMatchObject({ deliveriesNew: 1, deliveriesSkipped: 3 })

    await socket.waitForBalls(4)
    expect(socket.ballSeqs()).toEqual([1, 2, 3, 4])
    socket.close()

    // A reconnect from since=3 receives only the missed delivery.
    const reconnected = new TestSocket(wsUrl(base, { matchId: 'cb-118724', since: 3, token: fan.token }))
    await reconnected.waitOpen()
    await reconnected.waitForBalls(1)
    expect(reconnected.ballSeqs()).toEqual([4])
    reconnected.close()

    const missed = await api('/api/matches/cb-118724/balls?since=3')
    expect(missed.body.balls.map((ball: { seq: number }) => ball.seq)).toEqual([4])
  })

  it('applies score corrections without new sequence numbers and ingests out-of-order deliveries', async () => {
    const admin = await adminToken()
    mockState.deliveries = mockState.deliveries.map((item) =>
      item.delivery_key === '2:16.2' ? { ...item, runs: 2, extras: 2, batter_runs: 0, description: 'Wide corrected to two runs.' } : item,
    )
    mockState.deliveries = [
      ...mockState.deliveries,
      delivery({
        delivery_key: '2:15.6',
        over: 15,
        ball: 6,
        ball_label: '15.6',
        runs: 6,
        batter_runs: 6,
        batter: 'Travis Head',
        bowler: 'Hardik Pandya',
        description: 'SIX! Head clears the ropes over long-on.',
        source_timestamp: '2026-12-25T16:08:10Z',
      }),
    ]

    const sync = await api('/api/admin/sync', { method: 'POST', headers: authHeaders(admin) })
    expect(sync.status).toBe(200)
    expect(sync.body.outcome).toMatchObject({ deliveriesNew: 1, deliveriesSkipped: 3 })

    const balls = await api('/api/matches/cb-118724/balls?since=0')
    expect(balls.body.balls.map((ball: { seq: number }) => ball.seq)).toEqual([1, 2, 3, 4, 5])
    const corrected = balls.body.balls.find((ball: { overLabel: string }) => ball.overLabel === '16.2')
    expect(corrected).toMatchObject({ seq: 2, runs: 2, extras: 2, batterRuns: 0, description: 'Wide corrected to two runs.' })
    const outOfOrder = balls.body.balls.find((ball: { overLabel: string }) => ball.overLabel === '15.6')
    expect(outOfOrder).toMatchObject({ seq: 5, runs: 6, batter: 'Travis Head', bowler: 'Hardik Pandya' })

    const detail = await api('/api/matches/cb-118724')
    expect(detail.body.lastSeq).toBe(5)
    expect(detail.body.deliveryCount).toBe(5)
  })

  it('states the scraper limitation when the source is blocked, without fabricating matches', async () => {
    const admin = await adminToken()
    mockState.matchesMode = 'blocked'
    try {
      const sync = await api('/api/admin/sync', { method: 'POST', headers: authHeaders(admin) })
      expect(sync.status).toBe(200)
      expect(sync.body.outcome.status).toBe('success')
      expect(sync.body.provider.scraper).toMatchObject({ state: 'blocked' })
      expect(sync.body.provider.scraper.limitation).toContain('refused automated access')
      expect(sync.body.provider.lastError).toContain('refused automated access')
      // Cached matches stay available while the source is blocked.
      const list = await api('/api/matches')
      expect(list.body.matches.some((match: { id: string }) => match.id === 'cb-118724')).toBe(true)
    } finally {
      mockState.matchesMode = 'ok'
    }
    const recovered = await api('/api/admin/sync', { method: 'POST', headers: authHeaders(admin) })
    expect(recovered.status).toBe(200)
    expect(recovered.body.provider.scraper).toMatchObject({ state: 'ok' })
  })

  it('keeps serving cached matches and the demo match when the data service is unreachable, then recovers', async () => {
    const admin = await adminToken()
    env.CRICBUZZ_SERVICE_URL = 'http://127.0.0.1:1'
    try {
      const sync = await api('/api/admin/sync', { method: 'POST', headers: authHeaders(admin) })
      expect(sync.status).toBe(503)
      expect(sync.body.error.code).toBe('SCRAPER_UNAVAILABLE')

      const list = await api('/api/matches')
      expect(list.status).toBe(200)
      expect(list.body.matches.some((match: { id: string }) => match.id === 'cb-118724')).toBe(true)
      expect(list.body.matches.some((match: { id: string }) => match.id === 'demo')).toBe(true)
      expect((await api('/api/matches/cb-118724')).status).toBe(200)
      expect((await api('/api/matches/demo')).status).toBe(200)
    } finally {
      env.CRICBUZZ_SERVICE_URL = mockBase
    }

    const recovered = await api('/api/admin/sync', { method: 'POST', headers: authHeaders(admin) })
    expect(recovered.status).toBe(200)
    expect(recovered.body.outcome.status).toBe('success')
  })

  it('keeps the demo simulator running while the Cricbuzz service is unreachable', async () => {
    env.SIMULATOR_ENABLED = true
    env.SIMULATOR_INTERVAL_MS = 250
    env.CRICBUZZ_SERVICE_URL = 'http://127.0.0.1:1'
    // Take over the simulator lease so this in-process simulator leads even if
    // another backend instance is running against the same database.
    await prisma.simulatorLock.deleteMany({})
    const before = await prisma.ball.count({ where: { matchId: 'demo' } })
    demoSimulator.start()
    try {
      let after = before
      const deadline = Date.now() + 10_000
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 300))
        after = await prisma.ball.count({ where: { matchId: 'demo' } })
        if (after > before) break
      }
      expect(after).toBeGreaterThan(before)

      const demo = await api('/api/matches/demo')
      expect(demo.status).toBe(200)
      expect(demo.body.kind).toBe('demo')
      expect(demo.body.match.sourceType).toBe('SIMULATOR')
      expect(demo.body.match.sourceMatchId).toBeNull()
      expect(demo.body.lastSeq).toBeGreaterThan(0)

      const list = await api('/api/matches')
      const demoSummary = list.body.matches.find((match: { id: string }) => match.id === 'demo')
      expect(demoSummary).toMatchObject({ sourceType: 'SIMULATOR', dataType: 'DELIVERY' })
      expect(demoSummary.lastSyncedAt).toBeTruthy()
    } finally {
      demoSimulator.stop()
      env.CRICBUZZ_SERVICE_URL = mockBase
      env.SIMULATOR_ENABLED = originalSimEnabled
      env.SIMULATOR_INTERVAL_MS = originalSimInterval
    }
  })
})

describe('admin API', () => {
  it('requires an admin role for every admin route', async () => {
    const fan = await createTestUser('fan')
    userIds.push(fan.id)

    expect((await api('/api/admin/overview')).status).toBe(401)
    expect((await api('/api/admin/overview', { headers: authHeaders(fan.token) })).status).toBe(403)
    expect((await api('/api/admin/sync', { method: 'POST', headers: authHeaders(fan.token) })).status).toBe(403)
    expect((await api('/api/admin/users', { headers: authHeaders(fan.token) })).status).toBe(403)
  })

  it('returns Cricbuzz scraper health, sync logs, simulator status and matches for admins', async () => {
    const admin = await adminToken()
    const { id } = await createProviderMatch()

    const overview = await api('/api/admin/overview', { headers: authHeaders(admin) })
    expect(overview.status).toBe(200)
    expect(overview.body.provider).toMatchObject({ name: 'cricbuzz', configured: true })
    expect(overview.body.provider.scraper).toMatchObject({ reachable: true, state: 'ok' })
    expect(overview.body.provider.status).toHaveProperty('lastSuccessAt')
    expect(Array.isArray(overview.body.syncRuns)).toBe(true)
    expect(Array.isArray(overview.body.failedRuns)).toBe(true)
    expect(overview.body.simulator).toMatchObject({ enabled: false, running: false })
    const row = overview.body.matches.find((match: { id: string }) => match.id === id)
    expect(row).toMatchObject({ sourceType: 'CRICBUZZ', dataType: 'SCORE_SNAPSHOT' })
    expect(row).toHaveProperty('sourceMatchId')
    expect(overview.body.realtime).toHaveProperty('connections')
    expect(overview.body.ai).toHaveProperty('available')
  })

  it('refuses a manual sync cleanly when the service key is missing', async () => {
    const admin = await adminToken()
    env.CRICBUZZ_SERVICE_API_KEY = ''
    try {
      const sync = await api('/api/admin/sync', { method: 'POST', headers: authHeaders(admin) })
      expect(sync.status).toBe(503)
      expect(sync.body.error.code).toBe('PROVIDER_NOT_CONFIGURED')
    } finally {
      env.CRICBUZZ_SERVICE_API_KEY = INTERNAL_KEY
    }
  })

  it('toggles visibility for Cricbuzz matches only', async () => {
    const admin = await adminToken()
    const { id } = await createProviderMatch()

    const hide = await api(`/api/admin/matches/${id}/visibility`, {
      method: 'PATCH',
      headers: authHeaders(admin),
      body: JSON.stringify({ visible: false }),
    })
    expect(hide.status).toBe(200)
    expect(hide.body.match).toEqual({ id, visible: false })
    expect((await api(`/api/matches/${id}`)).status).toBe(404)

    const show = await api(`/api/admin/matches/${id}/visibility`, {
      method: 'PATCH',
      headers: authHeaders(admin),
      body: JSON.stringify({ visible: true }),
    })
    expect(show.status).toBe(200)
    expect((await api(`/api/matches/${id}`)).status).toBe(200)

    const demo = await api('/api/admin/matches/demo/visibility', {
      method: 'PATCH',
      headers: authHeaders(admin),
      body: JSON.stringify({ visible: false }),
    })
    expect(demo.status).toBe(400)
    expect(demo.body.error.code).toBe('DEMO_ALWAYS_VISIBLE')
  })

  it('lists users and changes roles, protecting the last admin', async () => {
    const admin = await createTestUser('admin')
    const fan = await createTestUser('fan', 'Role Tester')
    userIds.push(admin.id, fan.id)

    const users = await api('/api/admin/users?search=Role%20Tester', { headers: authHeaders(admin.token) })
    expect(users.status).toBe(200)
    expect(users.body.users.some((user: { id: string; role: string }) => user.id === fan.id && user.role === 'fan')).toBe(true)

    const promote = await api(`/api/admin/users/${fan.id}/role`, {
      method: 'PATCH',
      headers: authHeaders(admin.token),
      body: JSON.stringify({ role: 'admin' }),
    })
    expect(promote.status).toBe(200)
    expect(promote.body.user.role).toBe('admin')

    const demote = await api(`/api/admin/users/${fan.id}/role`, {
      method: 'PATCH',
      headers: authHeaders(admin.token),
      body: JSON.stringify({ role: 'fan' }),
    })
    expect(demote.status).toBe(200)
    expect(demote.body.user.role).toBe('fan')

    const invalid = await api(`/api/admin/users/${fan.id}/role`, {
      method: 'PATCH',
      headers: authHeaders(admin.token),
      body: JSON.stringify({ role: 'superadmin' }),
    })
    expect(invalid.status).toBe(400)
  })
})

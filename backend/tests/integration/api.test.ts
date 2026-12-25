import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Server } from 'node:http'
import { startServer } from '../../src/bootstrap'
import {
  authHeaders,
  createTestMatch,
  createTestUser,
  deleteTestMatches,
  deleteTestUsers,
  purgeOldTestData,
  uniqueId,
} from '../helpers'

let base: string
let closeServer: () => Promise<void>
const matchIds: string[] = []
const userIds: string[] = []

beforeAll(async () => {
  await purgeOldTestData()
  const started = await startServer({ port: 0, simulator: false, host: '127.0.0.1' })
  base = `http://127.0.0.1:${started.port}`
  closeServer = started.close
})

afterAll(async () => {
  await deleteTestMatches(matchIds)
  await deleteTestUsers(userIds)
  await closeServer()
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
  return { status: response.status, body, headers: response.headers }
}

describe('service health and error handling', () => {
  it('exposes liveness and status endpoints', async () => {
    const health = await api('/api/health')
    expect(health.status).toBe(200)
    expect(health.body).toEqual({ status: 'ok' })
    expect(health.headers.get('x-content-type-options')).toBe('nosniff')
    expect(health.headers.get('x-frame-options')).toBe('SAMEORIGIN')
    expect(health.headers.get('x-powered-by')).toBeNull()

    const status = await api('/api/status')
    expect(status.status).toBe(200)
    expect(status.body.ai).toMatchObject({ available: false, provider: 'none' })
    // The bus runs on Redis when REDIS_URL is reachable and falls back to local mode otherwise.
    expect(['local', 'redis']).toContain(status.body.realtime.bus)
    expect(typeof status.body.realtime.redisConfigured).toBe('boolean')
  })

  it('returns structured errors for unknown routes, bad JSON and oversized bodies', async () => {
    const missing = await api('/api/does-not-exist')
    expect(missing.status).toBe(404)
    expect(missing.body.error.code).toBe('NOT_FOUND')

    const badJson = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{not valid json',
    })
    expect(badJson.status).toBe(400)
    const badJsonBody = (await badJson.json()) as { error: { code: string } }
    expect(badJsonBody.error.code).toBe('INVALID_JSON')

    const huge = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(120_000) }),
    })
    expect(huge.status).toBe(413)
    const hugeBody = (await huge.json()) as { error: { code: string } }
    expect(hugeBody.error.code).toBe('PAYLOAD_TOO_LARGE')
  })
})

describe('auth', () => {
  it('signs up fans, never lets clients self-assign admin, and rejects duplicates', async () => {
    const email = `${uniqueId('signup')}@test.krikbuzz.local`
    const created = await api('/api/auth/signup', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ name: 'Meera Fan', email, password: 'StrongPass123!', role: 'admin' }),
    })
    expect(created.status).toBe(201)
    expect(created.body.token).toBeTypeOf('string')
    expect(created.body.user).toMatchObject({ email, name: 'Meera Fan', role: 'fan' })
    expect(created.body.user.passwordHash).toBeUndefined()
    userIds.push(created.body.user.id)

    const duplicate = await api('/api/auth/signup', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ name: 'Copy Cat', email, password: 'StrongPass123!' }),
    })
    expect(duplicate.status).toBe(409)
    expect(duplicate.body.error.code).toBe('EMAIL_TAKEN')
  })

  it('validates signup input and reports field-level details', async () => {
    const response = await api('/api/auth/signup', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ name: 'A', email: 'not-an-email', password: 'short' }),
    })
    expect(response.status).toBe(400)
    expect(response.body.error.code).toBe('VALIDATION_ERROR')
    const paths = response.body.error.details.map((detail: { path: string }) => detail.path)
    expect(paths).toEqual(expect.arrayContaining(['name', 'email', 'password']))
  })

  it('logs in with valid credentials and rejects wrong passwords', async () => {
    const email = `${uniqueId('login')}@test.krikbuzz.local`
    const signup = await api('/api/auth/signup', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ name: 'Kunal Fan', email, password: 'CorrectHorse1!' }),
    })
    userIds.push(signup.body.user.id)

    const wrong = await api('/api/auth/login', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ email, password: 'WrongPassword1!' }),
    })
    expect(wrong.status).toBe(401)
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS')

    const unknown = await api('/api/auth/login', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ email: 'ghost@test.krikbuzz.local', password: 'WrongPassword1!' }),
    })
    expect(unknown.status).toBe(401)
    expect(unknown.body.error.code).toBe('INVALID_CREDENTIALS')

    const ok = await api('/api/auth/login', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ email: email.toUpperCase(), password: 'CorrectHorse1!' }),
    })
    expect(ok.status).toBe(200)
    expect(ok.body.user.email).toBe(email)
    expect(ok.body.token).toBeTypeOf('string')
  })

  it('protects /api/auth/me and rejects tampered tokens', async () => {
    const user = await createTestUser('fan', 'Riya Fan')
    userIds.push(user.id)

    const anonymous = await api('/api/auth/me')
    expect(anonymous.status).toBe(401)
    expect(anonymous.body.error.code).toBe('UNAUTHENTICATED')

    const forged = await api('/api/auth/me', { headers: authHeaders(`${user.token.slice(0, -4)}aaaa`) })
    expect(forged.status).toBe(401)

    const me = await api('/api/auth/me', { headers: authHeaders(user.token) })
    expect(me.status).toBe(200)
    expect(me.body.user).toMatchObject({ id: user.id, email: user.email, role: 'fan' })
  })
})

describe('matches, balls and simulation', () => {
  it('lists matches and returns a complete snapshot for a fresh match', async () => {
    const matchId = await createTestMatch()
    matchIds.push(matchId)

    const list = await api('/api/matches')
    expect(list.status).toBe(200)
    expect(list.body.matches.some((match: { id: string }) => match.id === matchId)).toBe(true)

    const snapshot = await api(`/api/matches/${matchId}`)
    expect(snapshot.status).toBe(200)
    expect(snapshot.body.match).toMatchObject({ id: matchId, totalOvers: 6, currentInnings: 1, currentCycle: 1 })
    expect(snapshot.body.progress).toMatchObject({
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      overNumber: 0,
      ballNumber: 1,
      matchStarted: false,
      striker: 'Arjun Rathore',
      nonStriker: 'Vihaan Malhotra',
    })
    expect(snapshot.body.predictionWindow).toMatchObject({ openOver: 0, lockedOver: null })
    expect(snapshot.body.lastSeq).toBe(0)
    expect(snapshot.body.scorecard.batting.filter((row: { status: string }) => row.status === 'yet-to-bat')).toHaveLength(9)
  })

  it('returns 404 for unknown matches and validates balls pagination', async () => {
    const missing = await api('/api/matches/nope-not-here')
    expect(missing.status).toBe(404)
    expect(missing.body.error.code).toBe('NOT_FOUND')

    const matchId = await createTestMatch()
    matchIds.push(matchId)
    const badLimit = await api(`/api/matches/${matchId}/balls?limit=0`)
    expect(badLimit.status).toBe(400)
    const hugeLimit = await api(`/api/matches/${matchId}/balls?limit=99999`)
    expect(hugeLimit.status).toBe(400)
    const badSince = await api(`/api/matches/${matchId}/balls?since=-5`)
    expect(badSince.status).toBe(400)
  })

  it('restricts simulation to signed-in admins', async () => {
    const matchId = await createTestMatch()
    matchIds.push(matchId)
    const fan = await createTestUser('fan', 'Fan One')
    const admin = await createTestUser('admin', 'Admin One')
    userIds.push(fan.id, admin.id)

    const anonymous = await api(`/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ action: 'tick' }),
    })
    expect(anonymous.status).toBe(401)

    const fanAttempt = await api(`/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: authHeaders(fan.token),
      body: JSON.stringify({ action: 'tick' }),
    })
    expect(fanAttempt.status).toBe(403)
    expect(fanAttempt.body.error.code).toBe('FORBIDDEN')

    const adminTick = await api(`/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: authHeaders(admin.token),
      body: JSON.stringify({ action: 'tick', outcome: 'six' }),
    })
    expect(adminTick.status).toBe(201)
    expect(adminTick.body.ball).toMatchObject({ seq: 1, batterRuns: 6, runs: 6, isLegal: true, over: 0, ball: 1 })

    const invalidOutcome = await api(`/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: authHeaders(admin.token),
      body: JSON.stringify({ action: 'tick', outcome: 'boundary' }),
    })
    expect(invalidOutcome.status).toBe(400)

    const second = await api(`/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: authHeaders(admin.token),
      body: JSON.stringify({ action: 'tick', outcome: 'wicket' }),
    })
    expect(second.status).toBe(201)
    expect(second.body.ball).toMatchObject({ seq: 2, wicket: true, isLegal: true })

    const balls = await api(`/api/matches/${matchId}/balls?since=0&limit=10`)
    expect(balls.body.balls.map((ball: { seq: number }) => ball.seq)).toEqual([1, 2])
    const sinceOne = await api(`/api/matches/${matchId}/balls?since=1`)
    expect(sinceOne.body.balls.map((ball: { seq: number }) => ball.seq)).toEqual([2])

    const snapshot = await api(`/api/matches/${matchId}`)
    expect(snapshot.body.progress).toMatchObject({ runs: 6, wickets: 1, legalBalls: 2, ballNumber: 3 })
  })
})

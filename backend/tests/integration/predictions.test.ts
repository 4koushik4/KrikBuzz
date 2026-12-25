import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startServer } from '../../src/bootstrap'
import { persistNextBall } from '../../src/services/ball.service'
import { authHeaders, createTestMatch, createTestUser, deleteTestMatches, deleteTestUsers, purgeOldTestData } from '../helpers'

let base: string
let closeServer: () => Promise<void>
let matchId: string
const matchIds: string[] = []
const userIds: string[] = []
let fanA: Awaited<ReturnType<typeof createTestUser>>
let fanB: Awaited<ReturnType<typeof createTestUser>>

beforeAll(async () => {
  await purgeOldTestData()
  const started = await startServer({ port: 0, simulator: false, host: '127.0.0.1' })
  base = `http://127.0.0.1:${started.port}`
  closeServer = started.close
  matchId = await createTestMatch()
  matchIds.push(matchId)
  fanA = await createTestUser('fan', 'Aarav Predictor')
  fanB = await createTestUser('fan', 'Bela Predictor')
  userIds.push(fanA.id, fanB.id)
})

afterAll(async () => {
  await deleteTestMatches(matchIds)
  await deleteTestUsers(userIds)
  await closeServer()
})

async function api(path: string, init: RequestInit = {}) {
  const response = await fetch(`${base}${path}`, init)
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : null }
}

function predict(user: { token: string }, body: Record<string, unknown>) {
  return api(`/api/matches/${matchId}/predictions`, {
    method: 'POST',
    headers: authHeaders(user.token),
    body: JSON.stringify(body),
  })
}

async function bowl(count: number, outcome: Parameters<typeof persistNextBall>[1]) {
  for (let index = 0; index < count; index += 1) await persistNextBall(matchId, outcome)
}

describe('prediction windows, settlement and leaderboard', () => {
  it('requires auth and validates prediction input', async () => {
    const anonymous = await api(`/api/matches/${matchId}/predictions`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ innings: 1, over: 0, bucket: '6-10' }),
    })
    expect(anonymous.status).toBe(401)

    const badBucket = await predict(fanA, { innings: 1, over: 0, bucket: '20-25' })
    expect(badBucket.status).toBe(400)
    expect(badBucket.body.error.code).toBe('INVALID_BUCKET')

    const badOver = await predict(fanA, { innings: 1, over: 9, bucket: '6-10' })
    expect(badOver.status).toBe(400)
    expect(badOver.body.error.code).toBe('INVALID_OVER')

    const badInnings = await predict(fanA, { innings: 3, over: 0, bucket: '6-10' })
    expect(badInnings.status).toBe(400)
    expect(badInnings.body.error.code).toBe('VALIDATION_ERROR')

    const notOpen = await predict(fanA, { innings: 1, over: 2, bucket: '6-10' })
    expect(notOpen.status).toBe(409)
    expect(notOpen.body.error.code).toBe('PREDICTION_NOT_OPEN')
  })

  it('accepts one prediction per fan per open over and blocks duplicates', async () => {
    const first = await predict(fanA, { innings: 1, over: 0, bucket: '6-10' })
    expect(first.status).toBe(201)
    expect(first.body.prediction).toMatchObject({ innings: 1, over: 0, bucket: '6-10', status: 'pending', points: 0 })
    expect(first.body.window).toMatchObject({ openOver: 0 })

    const duplicate = await predict(fanA, { innings: 1, over: 0, bucket: '11+' })
    expect(duplicate.status).toBe(409)
    expect(duplicate.body.error.code).toBe('DUPLICATE_PREDICTION')
  })

  it('locks the over in progress while the next over stays open', async () => {
    await persistNextBall(matchId, 'four')
    await persistNextBall(matchId, 'four')

    const locked = await predict(fanB, { innings: 1, over: 0, bucket: '11+' })
    expect(locked.status).toBe(409)
    expect(locked.body.error.code).toBe('PREDICTION_LOCKED')

    const nextOver = await predict(fanB, { innings: 1, over: 1, bucket: '0-5' })
    expect(nextOver.status).toBe(201)
  })

  it('scores a near miss as 3 points and publishes over completion', async () => {
    // Over 0 so far: 4, 4. Finish with 4, 4, 4, 0 => 20 runs ("11+"), fanA predicted "6-10".
    await persistNextBall(matchId, 'four')
    await persistNextBall(matchId, 'four')
    await persistNextBall(matchId, 'four')
    const last = await persistNextBall(matchId, 'dot')

    expect(last.overCompleted).toMatchObject({ over: 0, innings: 1, runs: 20, actualBucket: '11+', predictionsScored: 1 })

    const mine = await api(`/api/matches/${matchId}/predictions`, { headers: authHeaders(fanA.token) })
    expect(mine.status).toBe(200)
    expect(mine.body.predictions).toHaveLength(1)
    expect(mine.body.predictions[0]).toMatchObject({
      over: 0,
      bucket: '6-10',
      status: 'scored',
      points: 3,
      actualRuns: 20,
      actualBucket: '11+',
    })

    const leaderboard = await api(`/api/matches/${matchId}/leaderboard`)
    expect(leaderboard.status).toBe(200)
    expect(leaderboard.body.entries[0]).toMatchObject({
      userId: fanA.id,
      name: 'Aarav Predictor',
      points: 3,
      correctPredictions: 0,
      predictionCount: 1,
      rank: 1,
    })
  })

  it('awards 10 points for an exact bucket and ranks the leaderboard', async () => {
    // fanB predicted over 1 as "0-5"; bowl six dots.
    await bowl(6, 'dot')
    // Empty over still completes and is settled by the sixth legal ball.
    const overOneBalls = await api(`/api/matches/${matchId}/balls?since=6`)
    expect(overOneBalls.body.balls).toHaveLength(6)

    const mineB = await api(`/api/matches/${matchId}/predictions`, { headers: authHeaders(fanB.token) })
    expect(mineB.body.predictions[0]).toMatchObject({ over: 1, status: 'scored', points: 10, actualRuns: 0, actualBucket: '0-5' })

    const leaderboard = await api(`/api/matches/${matchId}/leaderboard`)
    expect(leaderboard.body.entries.map((entry: { name: string }) => entry.name)).toEqual(['Bela Predictor', 'Aarav Predictor'])
    expect(leaderboard.body.entries[0]).toMatchObject({ points: 10, correctPredictions: 1, predictionCount: 1, rank: 1 })
    expect(leaderboard.body.entries[1]).toMatchObject({ points: 3, correctPredictions: 0, rank: 2 })
  })

  it('treats wides as extra runs without consuming a legal ball', async () => {
    // Over 2 opens once over 1 completes. fanA predicts 0-5.
    const prediction = await predict(fanA, { innings: 1, over: 2, bucket: '0-5' })
    expect(prediction.status).toBe(201)

    const wide = await persistNextBall(matchId, 'wide')
    expect(wide.serialized).toMatchObject({
      over: 2,
      ball: 1,
      extraType: 'wide',
      extras: 1,
      runs: 1,
      isLegal: false,
      batterRuns: 0,
      label: 'wd',
    })

    const snapshot = await api(`/api/matches/${matchId}`)
    expect(snapshot.body.progress).toMatchObject({ runs: 21, legalBalls: 12, overNumber: 2, ballNumber: 1 })
    expect(snapshot.body.scorecard.score.extras).toMatchObject({ total: 1, wides: 1, noballs: 0 })

    // Wide + 6 dots = 1 run in the over -> "0-5", exact hit for fanA.
    await persistNextBall(matchId, 'dot')
    const afterWide = await api(`/api/matches/${matchId}`)
    expect(afterWide.body.progress).toMatchObject({ legalBalls: 13, overNumber: 2, ballNumber: 2 })
    await bowl(5, 'dot')

    const mine = await api(`/api/matches/${matchId}/predictions`, { headers: authHeaders(fanA.token) })
    const overTwo = mine.body.predictions.find((row: { over: number }) => row.over === 2)
    expect(overTwo).toMatchObject({ status: 'scored', points: 10, actualRuns: 1, actualBucket: '0-5' })
  })

  it('pauses predictions at the innings break and reopens for the chase', async () => {
    // Finish overs 3, 4, 5 of innings 1 with dots.
    for (let over = 3; over < 6; over += 1) await bowl(6, 'dot')

    const breakSnapshot = await api(`/api/matches/${matchId}`)
    expect(breakSnapshot.body.progress).toMatchObject({
      innings: 1,
      inningsComplete: true,
      inningsBreak: true,
      cycleComplete: false,
      runs: 21,
      legalBalls: 36,
    })
    expect(breakSnapshot.body.predictionWindow).toMatchObject({ inningsBreak: true, openOver: null })

    const duringBreak = await predict(fanA, { innings: 1, over: 5, bucket: '0-5' })
    expect(duringBreak.status).toBe(409)
    expect(duringBreak.body.error.code).toBe('PREDICTION_LOCKED')
    const wrongInnings = await predict(fanA, { innings: 2, over: 0, bucket: '0-5' })
    expect(wrongInnings.status).toBe(409)

    const chaseStart = await persistNextBall(matchId, 'single')
    expect(chaseStart.serialized).toMatchObject({ innings: 2, over: 0, ball: 1, batter: 'Karthik Subramanian' })

    const chasePrediction = await predict(fanA, { innings: 2, over: 1, bucket: '6-10' })
    expect(chasePrediction.status).toBe(201)

    const chaseSnapshot = await api(`/api/matches/${matchId}`)
    expect(chaseSnapshot.body.match.currentInnings).toBe(2)
    expect(chaseSnapshot.body.progress).toMatchObject({ innings: 2, target: 22, runs: 1 })
    expect(chaseSnapshot.body.firstInningsCard.score.runs).toBe(21)
  })

  it('completes the cycle and starts a fresh one on the next delivery', async () => {
    // We already have 1 legal ball in innings 2. Bowl the remaining 35.
    await bowl(35, 'dot')

    const done = await api(`/api/matches/${matchId}`)
    expect(done.body.progress).toMatchObject({ innings: 2, inningsComplete: true, cycleComplete: true, inningsBreak: false })

    const locked = await predict(fanA, { innings: 2, over: 5, bucket: '0-5' })
    expect(locked.status).toBe(409)
    expect(locked.body.error.code).toBe('PREDICTION_LOCKED')

    // Innings summaries are written asynchronously right after completion.
    let summaries: any[] = []
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const snapshot = await api(`/api/matches/${matchId}`)
      summaries = snapshot.body.summaries
      if (summaries.length === 2) break
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
    expect(summaries).toHaveLength(2)
    expect(summaries.map((row) => row.innings)).toEqual([1, 2])
    for (const row of summaries) {
      expect(row.summary.length).toBeGreaterThan(20)
      expect(row.highlights.length).toBeGreaterThanOrEqual(2)
      expect(row.source).toBe('fallback')
    }

    const kickoff = await persistNextBall(matchId, 'dot')
    expect(kickoff.newCycleStarted).toBe(true)
    expect(kickoff.serialized).toMatchObject({ cycle: 2, innings: 1, over: 0, ball: 1 })

    const fresh = await api(`/api/matches/${matchId}`)
    expect(fresh.body.match.currentCycle).toBe(2)
    expect(fresh.body.progress).toMatchObject({ cycle: 2, innings: 1, runs: 0, legalBalls: 1, ballNumber: 2 })
    expect(fresh.body.summaries).toHaveLength(0)

    const freshPrediction = await predict(fanA, { innings: 1, over: 1, bucket: '11+' })
    expect(freshPrediction.status).toBe(201)
    expect(freshPrediction.body.prediction.cycle).toBe(2)
  })
})

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startServer } from '../../src/bootstrap'
import { persistNextBall } from '../../src/services/ball.service'
import { createTestMatch, createTestUser, deleteTestMatches, deleteTestUsers, purgeOldTestData } from '../helpers'
import { TestSocket, probeUpgrade, wsUrl } from '../ws-client'

let base: string
let closeServer: () => Promise<void>
let fanToken: string
const matchIds: string[] = []
const userIds: string[] = []
const sockets: TestSocket[] = []

beforeAll(async () => {
  await purgeOldTestData()
  const started = await startServer({ port: 0, simulator: false, host: '127.0.0.1' })
  base = `http://127.0.0.1:${started.port}`
  closeServer = started.close
  const fan = await createTestUser('fan', 'Realtime Fan')
  userIds.push(fan.id)
  fanToken = fan.token
})

afterAll(async () => {
  for (const socket of sockets) socket.close()
  await deleteTestMatches(matchIds)
  await deleteTestUsers(userIds)
  await closeServer()
})

function connect(matchId: string, options: { since?: number; token?: string } = {}): TestSocket {
  // The hub only accepts authenticated fan connections.
  const socket = new TestSocket(wsUrl(base, { matchId, token: fanToken, ...options }))
  sockets.push(socket)
  return socket
}

const isSequential = (seqs: number[]) => seqs.every((seq, index) => index === 0 || seq === seqs[index - 1] + 1)
const unique = (seqs: number[]) => new Set(seqs).size === seqs.length

describe('realtime hub', () => {
  it('replays missed balls in order, then streams live without gaps or duplicates', async () => {
    const matchId = await createTestMatch()
    matchIds.push(matchId)

    for (let index = 0; index < 5; index += 1) await persistNextBall(matchId, 'single')

    const socket = connect(matchId, { since: 0 })
    await socket.waitForBalls(5)
    expect(socket.ballSeqs()).toEqual([1, 2, 3, 4, 5])
    expect(socket.frames[0].event.type).toBe('hello')
    expect(socket.frames[0].event.matchId).toBe(matchId)

    await persistNextBall(matchId, 'four')
    await socket.waitForBalls(6)
    expect(socket.ballSeqs()).toEqual([1, 2, 3, 4, 5, 6])
    const liveBall = socket.frames.filter((frame) => frame.event.type === 'ball').at(-1)!
    expect(liveBall.event.ball).toMatchObject({ seq: 6, batterRuns: 4 })

    // Fallback commentary is queued per ball and broadcast after persistence.
    await socket.waitFor((frame) => frame.event.type === 'commentary' && frame.event.seq === 6, 5000, 'commentary seq 6')
    const commentary = socket.frames.find((frame) => frame.event.type === 'commentary' && frame.event.seq === 6)!
    expect(commentary.event).toMatchObject({ type: 'commentary', seq: 6, source: 'fallback' })
    expect(commentary.event.commentary).toMatch(/^Four! .+ times .+ beautifully through the gap\.$/)

    // Finishing the over publishes over_complete and the updated leaderboard.
    for (let index = 0; index < 5; index += 1) await persistNextBall(matchId, 'dot')
    const overEvent = await socket.waitFor((frame) => frame.event.type === 'over_complete', 5000, 'over_complete')
    expect(overEvent.event).toMatchObject({ cycle: 1, innings: 1, over: 0, totalRuns: 9, actualBucket: '6-10' })
    const leaderboard = await socket.waitFor((frame) => frame.event.type === 'leaderboard', 5000, 'leaderboard')
    expect(Array.isArray(leaderboard.event.entries)).toBe(true)

    // A fresh connection with the latest cursor receives no replay.
    const fresh = connect(matchId, { since: 11 })
    await fresh.waitFor((frame) => frame.event.type === 'hello')
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(fresh.ballSeqs()).toEqual([])

    // since=5 replays only what was missed.
    const catchUp = connect(matchId, { since: 5 })
    await catchUp.waitForBalls(6)
    expect(catchUp.ballSeqs()).toEqual([6, 7, 8, 9, 10, 11])
  })

  it('delivers every ball exactly once across an abrupt reconnect mid-stream', async () => {
    const matchId = await createTestMatch()
    matchIds.push(matchId)

    const first = connect(matchId, { since: 0 })
    await first.waitFor((frame) => frame.event.type === 'hello')

    const burst = (async () => {
      for (let index = 0; index < 10; index += 1) {
        await persistNextBall(matchId, 'single')
        await new Promise((resolve) => setTimeout(resolve, 40))
      }
    })()

    await first.waitForBalls(3, 15000)
    first.close()
    const lastSeen = Math.max(...first.ballSeqs())

    const second = connect(matchId, { since: lastSeen })
    await second.waitForBalls(10 - lastSeen, 20000)
    await burst

    const combined = [...new Set([...first.ballSeqs(), ...second.ballSeqs()])].sort((a, b) => a - b)
    expect(combined).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(isSequential(second.ballSeqs())).toBe(true)
    expect(unique(second.ballSeqs())).toBe(true)
    expect(Math.min(...second.ballSeqs())).toBe(lastSeen + 1)
  })

  it('fans out each ball to 50 concurrent viewers within the latency budget', async () => {
    const matchId = await createTestMatch()
    matchIds.push(matchId)

    const clients: TestSocket[] = []
    for (let index = 0; index < 50; index += 1) {
      clients.push(new TestSocket(wsUrl(base, { matchId, since: 0, token: fanToken })))
    }
    sockets.push(...clients)
    await Promise.all(clients.map((client) => client.waitOpen(10000)))
    await Promise.all(clients.map((client) => client.waitFor((frame) => frame.event.type === 'hello', 10000, 'hello')))

    const latencies: number[] = []
    const tickDurations: number[] = []
    for (const outcome of ['four', 'wicket'] as const) {
      const startedAt = performance.now()
      const result = await persistNextBall(matchId, outcome)
      // persistNextBall awaits publishEvent, so the resolved timestamp approximates
      // the moment the frame left the server; arrival - resolved is fan-out latency.
      const publishedAt = performance.now()
      tickDurations.push(publishedAt - startedAt)
      const expectSeq = result.serialized.seq
      await Promise.all(
        clients.map((client) =>
          client.waitFor((frame) => frame.event.type === 'ball' && frame.event.seq === expectSeq, 3000, `seq ${expectSeq}`),
        ),
      )
      for (const client of clients) {
        const frame = client.frames.find((entry) => entry.event.type === 'ball' && entry.event.seq === expectSeq)!
        latencies.push(Math.max(0, frame.at - publishedAt))
      }
    }

    latencies.sort((a, b) => a - b)
    const p50 = latencies[Math.floor(latencies.length * 0.5)]
    const p95 = latencies[Math.floor(latencies.length * 0.95)]
    console.info(
      `[realtime] 50 viewers x 2 balls: deliveries=${latencies.length} fanout p50=${p50.toFixed(1)}ms p95=${p95.toFixed(1)}ms max=${latencies.at(-1)!.toFixed(1)}ms; persistNextBall=${tickDurations.map((value) => value.toFixed(0)).join(',')}ms`,
    )

    for (const client of clients) {
      expect(client.ballSeqs()).toEqual([1, 2])
    }
    expect(p95).toBeLessThan(250)
  })

  it('rejects bad upgrade requests, requires a JWT, and answers ping frames', async () => {
    const matchId = await createTestMatch()
    matchIds.push(matchId)

    expect(await probeUpgrade(wsUrl(base, { matchId: null }))).toEqual({ status: 400 })
    expect(await probeUpgrade(wsUrl(base, { matchId: 'no-such-match', token: fanToken }))).toEqual({ status: 404 })
    expect(await probeUpgrade(wsUrl(base, { matchId, path: '/socket', since: 0, token: fanToken }))).toEqual({ status: 404 })
    expect(await probeUpgrade(wsUrl(base, { matchId, since: 0, token: 'not-a-real-token' }))).toEqual({ status: 401 })

    // No credentials at all: anonymous fans are never admitted.
    expect(await probeUpgrade(wsUrl(base, { matchId, since: 0 }))).toEqual({ status: 401 })
    expect(await probeUpgrade(wsUrl(base, { matchId, since: 0, token: '' }))).toEqual({ status: 401 })
    expect(await probeUpgrade(wsUrl(base, { matchId, since: 0 }), { headers: { authorization: 'Bearer not-a-real-token' } })).toEqual({
      status: 401,
    })

    // A non-browser client may present the same JWT through Authorization instead of ?token=.
    const viaHeader = probeUpgrade(wsUrl(base, { matchId, since: 0 }), { headers: { authorization: `Bearer ${fanToken}` } })
    expect(await viaHeader).toEqual({ opened: true })

    const authed = connect(matchId, { since: 0 })
    await authed.waitFor((frame) => frame.event.type === 'hello')
    authed.ws.send(JSON.stringify({ type: 'ping' }))
    const pong = await authed.waitFor((frame) => frame.event.type === 'pong', 3000, 'pong')
    expect(Date.parse(pong.event.time)).not.toBeNaN()

    // Garbage frames are ignored and do not close the stream.
    authed.ws.send('not json at all')
    await authed.waitFor((frame) => frame.event.type === 'hello')
    expect(authed.ws.readyState).toBe(authed.ws.OPEN)
  })

  it('honours the exact /ws?matchId=demo&since=0&token=<JWT> contract', async () => {
    // The literal production URL shape, against the always-on demo match.
    expect(await probeUpgrade(wsUrl(base, { matchId: 'demo', since: 0 }))).toEqual({ status: 401 })

    const snapshot = (await (await fetch(`${base}/api/matches/demo`)).json()) as { lastSeq: number }
    expect(snapshot.lastSeq).toBeGreaterThan(0)

    const demoSocket = connect('demo', { since: 0 })
    const hello = await demoSocket.waitFor((frame) => frame.event.type === 'hello', 5000, 'hello')
    expect(hello.event).toMatchObject({ type: 'hello', matchId: 'demo' })
    expect(typeof hello.event.serverTime).toBe('string')

    // since=0 replays the entire persisted history from PostgreSQL.
    await demoSocket.waitFor((frame) => frame.event.type === 'ball' && frame.event.seq >= snapshot.lastSeq, 15000, 'demo replay')
    const balls = demoSocket.frames.filter((frame) => frame.event.type === 'ball')
    const seqs = balls.map((frame) => frame.event.seq as number)
    expect(seqs[0]).toBe(1)
    expect(seqs.length).toBeGreaterThanOrEqual(snapshot.lastSeq)
    for (let index = 0; index < balls.length; index += 1) {
      const event = balls[index].event
      expect(event.type).toBe('ball')
      expect(typeof event.seq).toBe('number')
      expect(event.ball).toMatchObject({ seq: event.seq })
      expect(typeof event.ball.runs).toBe('number')
      expect(typeof event.ball.wicket).toBe('boolean')
      expect(typeof event.ball.innings).toBe('number')
      expect(typeof event.ball.over).toBe('number')
      if (index > 0) expect(event.seq).toBeGreaterThan(seqs[index - 1])
    }

    // A cursor at the latest seq replays nothing already seen. A genuinely new
    // live delivery (e.g. from a simulator running in another process) may still arrive.
    const caughtUp = connect('demo', { since: seqs.at(-1)! })
    await caughtUp.waitFor((frame) => frame.event.type === 'hello', 5000, 'caught-up hello')
    await new Promise((resolve) => setTimeout(resolve, 300))
    const latestSeen = seqs.at(-1)!
    expect(caughtUp.ballSeqs().filter((seq) => seq <= latestSeen)).toEqual([])
    expect(caughtUp.ballSeqs().every((seq) => seq > latestSeen)).toBe(true)
  })
})

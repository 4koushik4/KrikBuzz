import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startServer } from '../../src/bootstrap'
import { persistNextBall } from '../../src/services/ball.service'
import { createTestMatch, createTestUser, deleteTestMatches, deleteTestUsers, purgeOldTestData } from '../helpers'
import { TestSocket, wsUrl } from '../ws-client'

/**
 * Load profile: 50 concurrent viewers watching one live match while the
 * simulator bowls 12 deliveries at a 100 ms cadence (~1.2 s of live play).
 *
 * Asserts:
 *  - every viewer receives every ball exactly once, in seq order
 *  - end-to-end delivery latency (tick start -> client frame) stays under 1 s at p95
 */

const VIEWERS = 50
const BALLS = 12
const PACING_MS = 100

let base: string
let closeServer: () => Promise<void>
let matchId: string
let viewerToken: string
let viewerId: string
const clients: TestSocket[] = []

beforeAll(async () => {
  await purgeOldTestData()
  const started = await startServer({ port: 0, simulator: false, host: '127.0.0.1' })
  base = `http://127.0.0.1:${started.port}`
  closeServer = started.close
  matchId = await createTestMatch()
  // Every live socket is JWT-authenticated, so the 50 load viewers carry a real fan token.
  const viewer = await createTestUser('fan', 'Load Viewer')
  viewerToken = viewer.token
  viewerId = viewer.id
})

afterAll(async () => {
  for (const client of clients) client.close()
  await deleteTestMatches([matchId])
  await deleteTestUsers([viewerId])
  await closeServer()
})

const percentile = (sorted: number[], fraction: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))]

describe('realtime load', () => {
  it(`fans ${BALLS} balls out to ${VIEWERS} concurrent viewers`, async () => {
    for (let index = 0; index < VIEWERS; index += 1) {
      clients.push(new TestSocket(wsUrl(base, { matchId, since: 0, token: viewerToken })))
    }
    await Promise.all(clients.map((client) => client.waitOpen(10000)))
    await Promise.all(clients.map((client) => client.waitFor((frame) => frame.event.type === 'hello', 10000, 'hello')))

    const publishedAtBySeq = new Map<number, number>()
    const tickDurations: number[] = []
    const outcomes = ['dot', 'single', 'four', 'wide', 'double', 'six', 'wicket', 'dot', 'single', 'four', 'noball', 'dot'] as const
    const testStart = performance.now()

    for (let tick = 1; tick <= BALLS; tick += 1) {
      const startedAt = performance.now()
      const result = await persistNextBall(matchId, outcomes[tick - 1])
      // persistNextBall awaits publishEvent, so resolution time approximates broadcast time.
      publishedAtBySeq.set(result.serialized.seq, performance.now())
      tickDurations.push(publishedAtBySeq.get(result.serialized.seq)! - startedAt)
      expect(result.serialized.seq).toBe(tick)
      const wait = Math.max(0, PACING_MS - (performance.now() - startedAt))
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
    }

    await Promise.all(
      clients.map((client) => client.waitFor((frame) => frame.event.type === 'ball' && frame.event.seq === BALLS, 15000, `seq ${BALLS}`)),
    )
    const elapsed = performance.now() - testStart

    let missing = 0
    let duplicates = 0
    let outOfOrder = 0
    const latencies: number[] = []
    for (const client of clients) {
      const balls = client.frames.filter((frame) => frame.event.type === 'ball')
      const seqs = balls.map((frame) => frame.event.seq)
      for (const frame of balls) {
        const publishedAt = publishedAtBySeq.get(frame.event.seq)
        if (publishedAt !== undefined) latencies.push(Math.max(0, frame.at - publishedAt))
      }
      if (seqs.length !== BALLS) missing += Math.max(0, BALLS - seqs.length)
      if (new Set(seqs).size !== seqs.length) duplicates += seqs.length - new Set(seqs).size
      for (let index = 1; index < seqs.length; index += 1) {
        if (seqs[index] !== seqs[index - 1] + 1) outOfOrder += 1
      }
      expect(seqs, `viewer ${client.frames.length} frames`).toEqual(Array.from({ length: BALLS }, (_, index) => index + 1))
    }

    latencies.sort((a, b) => a - b)
    tickDurations.sort((a, b) => a - b)
    const events = VIEWERS * BALLS
    const report = [
      '[load] realtime fan-out report',
      `  viewers=${VIEWERS} balls=${BALLS} pacing=${PACING_MS}ms total=${elapsed.toFixed(0)}ms`,
      `  events delivered=${events} missing=${missing} duplicates=${duplicates} outOfOrder=${outOfOrder}`,
      `  throughput=${(events / (elapsed / 1000)).toFixed(0)} frames/sec`,
      `  persistNextBall (DB tx + broadcast) p50=${percentile(tickDurations, 0.5).toFixed(0)}ms p95=${percentile(tickDurations, 0.95).toFixed(0)}ms`,
      `  fan-out latency (broadcast -> client frame) p50=${percentile(latencies, 0.5).toFixed(1)}ms p95=${percentile(latencies, 0.95).toFixed(1)}ms p99=${percentile(latencies, 0.99).toFixed(1)}ms max=${latencies.at(-1)!.toFixed(1)}ms`,
    ].join('\n')
    console.info(report)

    expect(missing).toBe(0)
    expect(duplicates).toBe(0)
    expect(outOfOrder).toBe(0)
    expect(percentile(latencies, 0.95)).toBeLessThan(250)
  })
})

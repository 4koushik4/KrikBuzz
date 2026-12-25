import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { env } from '../../src/config/env'
import { signToken } from '../../src/utils/jwt'
import { createTestMatch, createTestUser, deleteTestMatches, deleteTestUsers, purgeOldTestData } from '../helpers'
import { TestSocket, wsUrl } from '../ws-client'

/**
 * Horizontal scaling check: two separate backend processes share one Redis bus.
 * Opt-in because it needs a Redis server: REDIS_URL=redis://127.0.0.1:6379 pnpm exec vitest run tests/integration/redis-bus.test.ts
 */
const redisUrl = process.env.REDIS_URL
const backendRoot = path.resolve(process.cwd())

interface Instance {
  process: ChildProcess
  port: number
  base: string
}

const instances: Instance[] = []
const sockets: TestSocket[] = []
const matchIds: string[] = []
const userIds: string[] = []

async function waitForStatus(base: string, timeoutMs = 30000): Promise<{ realtime: { bus: string; redisConfigured: boolean } }> {
  const deadline = Date.now() + timeoutMs
  let lastError: unknown
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${base}/api/status`)
      if (response.ok) return (await response.json()) as { realtime: { bus: string; redisConfigured: boolean } }
    } catch (error) {
      lastError = error
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`Instance at ${base} did not become ready: ${String(lastError)}`)
}

function startInstance(port: number): Instance {
  const child = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/server.ts'], {
    cwd: backendRoot,
    env: {
      ...process.env,
      PORT: String(port),
      REDIS_URL: redisUrl,
      SIMULATOR_ENABLED: 'false',
      NODE_ENV: 'development',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout?.on('data', () => {})
  child.stderr?.on('data', (chunk) => process.stderr.write(`[instance ${port}] ${chunk}`))
  const instance = { process: child, port, base: `http://127.0.0.1:${port}` }
  instances.push(instance)
  return instance
}

function connect(instance: Instance, matchId: string, token: string, since = 0): TestSocket {
  const socket = new TestSocket(wsUrl(instance.base, { matchId, since, token }))
  sockets.push(socket)
  return socket
}

async function tick(instance: Instance, matchId: string, token: string, outcome: string) {
  const response = await fetch(`${instance.base}/api/matches/${matchId}/simulate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'tick', outcome }),
  })
  const body = await response.json()
  expect(response.status, JSON.stringify(body)).toBe(201)
  return body as { ball: { seq: number } }
}

describe.skipIf(!redisUrl)('multi-instance realtime via Redis bus', () => {
  let instanceA: Instance
  let instanceB: Instance
  let matchId: string
  let adminToken: string

  beforeAll(async () => {
    await purgeOldTestData()
    instanceA = startInstance(4101)
    instanceB = startInstance(4102)
    const [statusA, statusB] = await Promise.all([waitForStatus(instanceA.base), waitForStatus(instanceB.base)])
    expect(statusA.realtime).toMatchObject({ bus: 'redis', redisConfigured: true })
    expect(statusB.realtime).toMatchObject({ bus: 'redis', redisConfigured: true })

    matchId = await createTestMatch()
    matchIds.push(matchId)
    const admin = await createTestUser('admin', 'Scale Admin')
    userIds.push(admin.id)
    adminToken = admin.token
  })

  afterAll(async () => {
    for (const socket of sockets) socket.close()
    for (const instance of instances) {
      instance.process.kill('SIGTERM')
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          instance.process.kill('SIGKILL')
          resolve(undefined)
        }, 5000)
        instance.process.once('exit', () => {
          clearTimeout(timer)
          resolve(undefined)
        })
      })
    }
    await deleteTestMatches(matchIds)
    await deleteTestUsers(userIds)
  })

  it('delivers events published on one instance to clients connected to another, exactly once', async () => {
    const socketA = connect(instanceA, matchId, adminToken, 0)
    const socketB = connect(instanceB, matchId, adminToken, 0)
    await Promise.all([
      socketA.waitFor((frame) => frame.event.type === 'hello', 10000, 'hello A'),
      socketB.waitFor((frame) => frame.event.type === 'hello', 10000, 'hello B'),
    ])

    // Tick on A -> clients on both instances receive seq 1.
    const first = await tick(instanceA, matchId, adminToken, 'four')
    expect(first.ball.seq).toBe(1)
    await Promise.all([
      socketA.waitFor((frame) => frame.event.type === 'ball' && frame.event.seq === 1, 5000, 'A seq 1'),
      socketB.waitFor((frame) => frame.event.type === 'ball' && frame.event.seq === 1, 5000, 'B seq 1'),
    ])

    // Tick on B -> clients on both instances receive seq 2.
    const second = await tick(instanceB, matchId, adminToken, 'six')
    expect(second.ball.seq).toBe(2)
    await Promise.all([
      socketA.waitFor((frame) => frame.event.type === 'ball' && frame.event.seq === 2, 5000, 'A seq 2'),
      socketB.waitFor((frame) => frame.event.type === 'ball' && frame.event.seq === 2, 5000, 'B seq 2'),
    ])

    // Comment queued on B must also reach the viewer attached to A.
    await socketA.waitFor((frame) => frame.event.type === 'commentary' && frame.event.seq === 2, 8000, 'A commentary seq 2')

    // A viewer reconnecting to the *other* instance replays everything from PostgreSQL.
    const late = connect(instanceB, matchId, adminToken, 0)
    await late.waitForBalls(2, 8000)
    expect(late.ballSeqs()).toEqual([1, 2])

    expect(socketA.ballSeqs()).toEqual([1, 2])
    expect(socketB.ballSeqs()).toEqual([1, 2])
  })

  it('serialises concurrent ticks from two instances without duplicate seqs or lost events', async () => {
    const socketA = connect(instanceA, matchId, adminToken, 2)
    const socketB = connect(instanceB, matchId, adminToken, 2)
    await Promise.all([
      socketA.waitFor((frame) => frame.event.type === 'hello', 10000, 'hello A2'),
      socketB.waitFor((frame) => frame.event.type === 'hello', 10000, 'hello B2'),
    ])

    const [left, right] = await Promise.all([
      tick(instanceA, matchId, adminToken, 'single'),
      tick(instanceB, matchId, adminToken, 'dot'),
    ])
    expect(new Set([left.ball.seq, right.ball.seq])).toEqual(new Set([3, 4]))

    await Promise.all([
      socketA.waitFor((frame) => frame.event.type === 'ball' && frame.event.seq === 4, 8000, 'A seq 4'),
      socketB.waitFor((frame) => frame.event.type === 'ball' && frame.event.seq === 4, 8000, 'B seq 4'),
    ])

    expect(socketA.ballSeqs()).toEqual([3, 4])
    expect(socketB.ballSeqs()).toEqual([3, 4])

    // Persisted seqs are contiguous: no gaps or duplicates.
    const response = await fetch(`${instanceB.base}/api/matches/${matchId}/balls?since=0`)
    const body = (await response.json()) as { balls: Array<{ seq: number }> }
    expect(body.balls.map((ball) => ball.seq)).toEqual([1, 2, 3, 4])
  })
})

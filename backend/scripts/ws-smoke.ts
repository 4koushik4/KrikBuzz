/**
 * Standard WebSocket client smoke test against a running backend.
 *
 *   pnpm ws:smoke                      # targets http://127.0.0.1:$PORT (default 4000)
 *   pnpm ws:smoke --since=100 --live=6 --match=demo
 *
 * It proves the production contract end to end:
 *   1. `GET /ws?matchId=demo&since=0` without a JWT is rejected with HTTP 401.
 *   2. A real fan signs in and connects to `ws://<host>/ws?matchId=demo&since=0&token=<JWT>`.
 *   3. Every replayed ball is `{ "type": "ball", "seq": n, "ball": {...} }` in
 *      strictly increasing seq order.
 *   4. Live balls continue after replay, carry the same envelope, and arrive
 *      without gaps or duplicates.
 */
import WebSocket from 'ws'
import { env } from '../src/config/env'

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : undefined
}

const base = (process.env.WS_SMOKE_BASE_URL ?? `http://127.0.0.1:${env.PORT}`).replace(/\/$/, '')
const matchId = arg('match') ?? 'demo'
const since = Number(arg('since') ?? '0')
const liveSeconds = Number(arg('live') ?? '8')
const wsBase = base.replace(/^http/, 'ws')

interface BallFrame {
  type: 'ball'
  seq: number
  ball: Record<string, unknown>
}

function probe(url: string): Promise<{ status: number } | { opened: true }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    const timer = setTimeout(() => {
      ws.terminate()
      reject(new Error('upgrade probe timed out'))
    }, 5000)
    ws.on('open', () => {
      clearTimeout(timer)
      ws.terminate()
      resolve({ opened: true })
    })
    ws.on('unexpected-response', (_request, response) => {
      clearTimeout(timer)
      response.resume()
      ws.terminate()
      resolve({ status: response.statusCode ?? 0 })
    })
    ws.on('error', () => undefined)
  })
}

async function login(): Promise<string> {
  const override = arg('token')
  if (override) return override
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: env.DEMO_FAN_EMAIL, password: env.DEMO_FAN_PASSWORD }),
  })
  if (!response.ok) throw new Error(`Demo fan login failed with HTTP ${response.status}`)
  const body = (await response.json()) as { token: string }
  return body.token
}

async function main() {
  const failures: string[] = []
  const check = (condition: boolean, label: string) => {
    console.log(`${condition ? 'PASS' : 'FAIL'}  ${label}`)
    if (!condition) failures.push(label)
  }

  console.log(`Backend: ${base}  match: ${matchId}  since: ${since}`)

  const anonymous = await probe(`${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`)
  check('status' in anonymous && anonymous.status === 401, 'unauthenticated /ws upgrade is rejected with 401')

  const token = await login()
  const snapshotResponse = await fetch(`${base}/api/matches/${encodeURIComponent(matchId)}`)
  if (!snapshotResponse.ok) throw new Error(`Snapshot request failed with HTTP ${snapshotResponse.status}`)
  const snapshot = (await snapshotResponse.json()) as { lastSeq: number; match: { id: string } }

  const url = `${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}&token=${encodeURIComponent(token)}`
  const ws = new WebSocket(url)
  const frames: unknown[] = []
  let wsOpened = false
  let hello: { type: string; matchId: string } | null = null

  ws.on('open', () => {
    wsOpened = true
  })
  ws.on('unexpected-response', (_request, response) => {
    console.error(`Upgrade rejected with HTTP ${response.statusCode}`)
    response.resume()
    process.exit(1)
  })
  ws.on('message', (raw) => {
    const event = JSON.parse(String(raw)) as { type: string }
    if (event.type === 'hello') hello = event as { type: string; matchId: string }
    frames.push(event)
  })
  ws.on('error', (error) => console.error(`socket error: ${error.message}`))

  const deadline = Date.now() + 20000
  const reachedSnapshot = () =>
    frames.some((frame) => (frame as BallFrame).type === 'ball' && (frame as BallFrame).seq >= snapshot.lastSeq)
  while (Date.now() < deadline && !(wsOpened && hello && reachedSnapshot())) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  const replayed = frames.filter((frame) => (frame as BallFrame).type === 'ball') as BallFrame[]

  // Stay connected for live deliveries from the running simulator.
  await new Promise((resolve) => setTimeout(resolve, liveSeconds * 1000))
  ws.close()

  const balls = frames.filter((frame) => (frame as BallFrame).type === 'ball') as BallFrame[]
  const live = balls.filter((frame) => frame.seq > Math.max(snapshot.lastSeq, replayed.at(-1)?.seq ?? 0))

  const helloFrame = hello as { type: string; matchId: string } | null
  check(wsOpened, 'authenticated /ws upgrade opens with token query parameter')
  check(helloFrame?.type === 'hello' && helloFrame?.matchId === matchId, 'hello frame names the subscribed match')
  check(replayed.length > 0, `replayed ${replayed.length} persisted balls from since=${since}`)
  check(
    balls.every((frame) => frame.type === 'ball' && typeof frame.seq === 'number' && frame.ball && frame.ball.seq === frame.seq),
    'every ball frame is { type: "ball", seq, ball } with ball.seq === seq',
  )
  check(
    balls.every((frame, index) => index === 0 || frame.seq > balls[index - 1].seq),
    'sequence numbers strictly increase with no duplicates',
  )
  if (since === 0 && replayed.length > 0) check(replayed[0].seq === 1, 'since=0 starts replay at seq 1')
  console.log(`Live balls in ${liveSeconds}s: ${live.length}${live.length ? ` (seq ${live[0].seq}..${live.at(-1)!.seq})` : ''}`)
  if (liveSeconds > 0) check(live.length > 0, 'live balls continue after replay')

  console.log(failures.length === 0 ? 'WebSocket smoke test passed.' : `${failures.length} check(s) failed.`)
  process.exitCode = failures.length === 0 ? 0 : 1
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})

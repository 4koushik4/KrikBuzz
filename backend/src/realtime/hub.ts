import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocketServer, WebSocket } from 'ws'
import { prisma } from '../config/prisma'
import { resolveUserFromToken, type AuthUser } from '../middleware/auth'
import { serializeBall } from '../utils/serializers'
import { logger } from '../utils/logger'
import type { WsEvent } from './events'

const REPLAY_PAGE_SIZE = 200

interface Client {
  ws: WebSocket
  matchId: string
  /** Highest seq this connection has sent. Guarantees strictly increasing, gap-free delivery. */
  lastSentSeq: number
  /** Live events that arrive while the connection is replaying from PostgreSQL. */
  pending: WsEvent[]
  replaying: boolean
  alive: boolean
  user: AuthUser
}

const rooms = new Map<string, Set<Client>>()
let wss: WebSocketServer | null = null
let heartbeatTimer: NodeJS.Timeout | null = null

function roomFor(matchId: string): Set<Client> {
  let room = rooms.get(matchId)
  if (!room) {
    room = new Set()
    rooms.set(matchId, room)
  }
  return room
}

function sendJson(client: Client, event: WsEvent) {
  if (client.ws.readyState !== WebSocket.OPEN) return
  try {
    client.ws.send(JSON.stringify(event))
  } catch (error) {
    logger.warn('ws', 'Failed to send frame', { error: (error as Error).message })
  }
}

/** Send a ball only if its seq is newer than anything already sent on this connection. */
function sendBall(client: Client, event: Extract<WsEvent, { type: 'ball' }>) {
  if (event.seq <= client.lastSentSeq) return
  client.lastSentSeq = event.seq
  sendJson(client, event)
}

/** Deliver an event to every client of one match. Called for local and Redis-relayed events. */
export function deliverLocal(matchId: string, event: WsEvent) {
  const room = rooms.get(matchId)
  if (!room || room.size === 0) return

  for (const client of room) {
    if (client.ws.readyState !== WebSocket.OPEN) continue
    // While the PostgreSQL replay is running, buffer live events so nothing that
    // happens between "snapshot read" and "go live" can be lost.
    if (client.replaying) {
      client.pending.push(event)
      continue
    }
    if (event.type === 'ball') sendBall(client, event)
    else sendJson(client, event)
  }
}

async function replayMissedBalls(client: Client) {
  let cursor = client.lastSentSeq
  for (;;) {
    if (client.ws.readyState !== WebSocket.OPEN) return
    const balls = await prisma.ball.findMany({
      where: { matchId: client.matchId, seq: { gt: cursor } },
      orderBy: { seq: 'asc' },
      take: REPLAY_PAGE_SIZE,
    })
    if (balls.length === 0) return
    for (const ball of balls) {
      sendBall(client, { type: 'ball', seq: ball.seq, ball: serializeBall(ball) })
      cursor = ball.seq
    }
    if (balls.length < REPLAY_PAGE_SIZE) return
  }
}

async function onConnection(ws: WebSocket, matchId: string, since: number, user: AuthUser) {
  const client: Client = {
    ws,
    matchId,
    lastSentSeq: since,
    pending: [],
    replaying: true,
    alive: true,
    user,
  }

  // 1. Register before reading history: live events are buffered, never missed.
  roomFor(matchId).add(client)

  ws.on('pong', () => {
    client.alive = true
  })
  ws.on('message', (raw) => {
    try {
      const message = JSON.parse(String(raw))
      if (message?.type === 'ping') sendJson(client, { type: 'pong', time: new Date().toISOString() })
    } catch {
      // Ignore malformed client frames; the stream is server -> client only.
    }
  })
  ws.on('close', () => {
    rooms.get(matchId)?.delete(client)
    if (rooms.get(matchId)?.size === 0) rooms.delete(matchId)
  })
  ws.on('error', () => {
    rooms.get(matchId)?.delete(client)
  })

  sendJson(client, {
    type: 'hello',
    matchId,
    serverTime: new Date().toISOString(),
    connections: rooms.get(matchId)?.size ?? 0,
  })

  try {
    // 2. Replay every persisted ball after `since` in ascending seq order.
    await replayMissedBalls(client)
  } catch (error) {
    logger.error('ws', 'Replay failed; closing connection so client reconnects', {
      matchId,
      error: (error as Error).message,
    })
    client.replaying = false
    ws.close(1011, 'replay_failed')
    return
  }

  // 3. Drain live events buffered during replay in arrival order. Balls already
  //    covered by the replay are skipped by sendBall's seq check.
  const buffered = client.pending
  client.pending = []
  for (const event of buffered) {
    if (event.type === 'ball') sendBall(client, event)
    else sendJson(client, event)
  }

  // 4. Go live. Any event arriving from here on is delivered directly.
  client.replaying = false
}

/**
 * Browsers cannot set headers on a WebSocket upgrade, so the JWT arrives as the
 * `token` query parameter. Non-browser clients may send `Authorization: Bearer`.
 */
function extractToken(req: IncomingMessage, url: URL): string | null {
  const fromQuery = url.searchParams.get('token')?.trim()
  if (fromQuery) return fromQuery
  const header = req.headers.authorization
  if (header?.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim()
    if (token) return token
  }
  return null
}

function rejectUpgrade(socket: Duplex, status: number, message: string, detail: string) {
  const body = JSON.stringify({ error: message, message: detail })
  const lines = [
    `HTTP/1.1 ${status} ${message}`,
    'Connection: close',
    'Content-Type: application/json; charset=utf-8',
    `Content-Length: ${Buffer.byteLength(body)}`,
    ...(status === 401 ? ['WWW-Authenticate: Bearer realm="krikbuzz"'] : []),
    '',
    body,
  ]
  try {
    socket.write(lines.join('\r\n'))
  } catch {
    // Socket may already be gone.
  }
  socket.destroy()
}

export function attachRealtimeHub(server: Server) {
  wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 })

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    let url: URL
    try {
      url = new URL(req.url ?? '/', 'http://localhost')
    } catch {
      rejectUpgrade(socket, 400, 'Bad Request', 'Malformed request URL')
      return
    }
    if (url.pathname !== '/ws') {
      rejectUpgrade(socket, 404, 'Not Found', 'The live feed is served at /ws')
      return
    }

    const matchId = url.searchParams.get('matchId')
    if (!matchId) {
      rejectUpgrade(socket, 400, 'Bad Request', 'matchId is required')
      return
    }

    const sinceRaw = url.searchParams.get('since')
    const parsedSince = sinceRaw === null || sinceRaw === '' ? 0 : Number(sinceRaw)
    const since = Number.isFinite(parsedSince) && parsedSince > 0 ? Math.floor(parsedSince) : 0

    // Every fan connection is authenticated before the upgrade completes.
    const token = extractToken(req, url)
    if (!token) {
      rejectUpgrade(socket, 401, 'Unauthorized', 'A fan JWT is required on the token query parameter or Authorization header')
      return
    }

    void (async () => {
      const user = await resolveUserFromToken(token)
      if (!user) {
        rejectUpgrade(socket, 401, 'Unauthorized', 'The supplied token is invalid or has expired')
        return
      }

      const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } })
      if (!match) {
        rejectUpgrade(socket, 404, 'Not Found', 'Match not found')
        return
      }

      wss!.handleUpgrade(req, socket, head, (ws) => {
        void onConnection(ws, matchId, since, user)
      })
    })().catch((error) => {
      logger.error('ws', 'Upgrade handling failed', { error: (error as Error).message })
      rejectUpgrade(socket, 500, 'Internal Server Error', 'Unable to open the live feed')
    })
  })

  heartbeatTimer = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room) {
        if (!client.alive) {
          client.ws.terminate()
          room.delete(client)
          continue
        }
        client.alive = false
        try {
          client.ws.ping()
        } catch {
          // terminated on next heartbeat
        }
      }
    }
  }, 30_000)
  heartbeatTimer.unref?.()

  return {
    wss,
    close: async () => {
      if (heartbeatTimer) clearInterval(heartbeatTimer)
      for (const room of rooms.values()) for (const client of room) client.ws.terminate()
      rooms.clear()
      await new Promise<void>((resolve) => wss?.close(() => resolve()))
    },
  }
}

/** Live diagnostics used by tests and the admin panel. */
export function getHubStats() {
  let connections = 0
  const perMatch: Record<string, number> = {}
  for (const [matchId, room] of rooms) {
    perMatch[matchId] = room.size
    connections += room.size
  }
  return { connections, perMatch }
}

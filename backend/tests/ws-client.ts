import WebSocket from 'ws'

export interface ReceivedFrame {
  event: any
  at: number
}

export interface SocketOptions {
  since?: number
  token?: string
  path?: string
  matchId?: string | null
  /** Extra upgrade headers, e.g. `Authorization: Bearer <JWT>` (non-browser clients). */
  headers?: Record<string, string>
}

export function wsUrl(baseHttp: string, options: SocketOptions): string {
  const url = new URL(baseHttp.replace(/^http/, 'ws'))
  url.pathname = options.path ?? '/ws'
  if (options.matchId !== null) url.searchParams.set('matchId', options.matchId ?? '')
  if (options.since !== undefined) url.searchParams.set('since', String(options.since))
  if (options.token) url.searchParams.set('token', options.token)
  return url.toString()
}

/** Minimal WebSocket client that records every frame with its arrival timestamp. */
export class TestSocket {
  readonly ws: WebSocket
  readonly frames: ReceivedFrame[] = []
  private waiters: Array<() => void> = []
  private opened = false
  private openWaiters: Array<(error?: Error) => void> = []

  constructor(url: string, options: { headers?: Record<string, string> } = {}) {
    this.ws = new WebSocket(url, options.headers ? { headers: options.headers } : undefined)
    this.ws.on('message', (raw) => {
      this.frames.push({ event: JSON.parse(String(raw)), at: performance.now() })
      const pending = this.waiters
      this.waiters = []
      for (const notify of pending) notify()
    })
    this.ws.on('open', () => {
      this.opened = true
      for (const resolve of this.openWaiters) resolve()
      this.openWaiters = []
    })
    this.ws.on('error', (error) => {
      for (const reject of this.openWaiters) reject(error)
      this.openWaiters = []
    })
  }

  waitOpen(timeoutMs = 5000): Promise<void> {
    if (this.opened) return Promise.resolve()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket open timed out')), timeoutMs)
      this.openWaiters.push((error) => {
        clearTimeout(timer)
        if (error) reject(error)
        else resolve()
      })
    })
  }

  /** Resolve as soon as a frame matches, or reject after the timeout. */
  waitFor(predicate: (frame: ReceivedFrame) => boolean, timeoutMs = 5000, label = 'frame'): Promise<ReceivedFrame> {
    const existing = this.frames.find(predicate)
    if (existing) return Promise.resolve(existing)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for ${label}; saw ${this.frames.map((frame) => frame.event.type).join(',')}`))
      }, timeoutMs)
      const check = () => {
        const match = this.frames.find(predicate)
        if (match) {
          clearTimeout(timer)
          resolve(match)
          return true
        }
        return false
      }
      const loop = () => {
        if (check()) return
        this.waiters.push(loop)
      }
      this.waiters.push(loop)
    })
  }

  waitForBalls(count: number, timeoutMs = 10000): Promise<ReceivedFrame[]> {
    return this.waitFor((frame) => ballFrames(this).length >= count, timeoutMs, `${count} ball frames`).then(() => ballFrames(this))
  }

  ballSeqs(): number[] {
    return ballFrames(this).map((frame) => frame.event.seq)
  }

  close(): void {
    try {
      this.ws.terminate()
    } catch {
      // already closed
    }
  }
}

export function ballFrames(socket: TestSocket): ReceivedFrame[] {
  return socket.frames.filter((frame) => frame.event.type === 'ball')
}

/** Attempt a WebSocket connection and report the HTTP status of a rejected upgrade. */
export function probeUpgrade(
  url: string,
  options: { headers?: Record<string, string>; timeoutMs?: number } = {},
): Promise<{ status: number } | { opened: true }> {
  const { headers, timeoutMs = 4000 } = options
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, headers ? { headers } : undefined)
    const timer = setTimeout(() => {
      ws.terminate()
      reject(new Error('upgrade probe timed out'))
    }, timeoutMs)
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
    ws.on('error', () => {
      // 'unexpected-response' already resolved; ignore socket teardown noise.
    })
  })
}

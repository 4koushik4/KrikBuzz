import type { ConnectionStatus, WsEvent } from './types'

export interface ConnectOptions {
  matchId: string
  /** Sequence number the client already holds; the server replays everything after it. */
  since: number
  getToken: () => string | null
  onEvent: (event: WsEvent) => void
  onStatus: (status: ConnectionStatus) => void
}

export interface LiveConnection {
  close: () => void
  setSince: (seq: number) => void
}

const MAX_BACKOFF_MS = 5000

/**
 * Auto-reconnecting WebSocket client for the native `/ws` stream.
 *
 * - Sends the last processed `seq` as `since` on every (re)connect, so the hub
 *   replays missed deliveries before going live: no gaps, no duplicates.
 * - Backoff: 0.5s, 1s, 2s, 4s, 5s (+ jitter); retries immediately when the
 *   browser comes back online.
 * - The hub rejects unauthenticated upgrades, so a JWT from `getToken()` is
 *   always attached as the `token` query parameter. Without a token the client
 *   reports `signed-out` and stays idle until the session changes.
 */
export function connectLiveMatch(options: ConnectOptions): LiveConnection {
  let socket: WebSocket | null = null
  let attempts = 0
  let timer: number | null = null
  let closed = false
  let since = Math.max(0, options.since)

  const buildUrl = (token: string) => {
    const configured = ((import.meta.env.VITE_WS_BASE_URL ?? import.meta.env.VITE_WS_URL) as string | undefined)?.replace(/\/$/, '')
    let url: URL
    if (configured) {
      url = new URL(configured.endsWith('/ws') ? configured : `${configured}/ws`)
    } else {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      url = new URL(`${protocol}//${window.location.host}/ws`)
    }
    url.searchParams.set('matchId', options.matchId)
    url.searchParams.set('since', String(since))
    url.searchParams.set('token', token)
    return url.toString()
  }

  const clearTimer = () => {
    if (timer !== null) {
      window.clearTimeout(timer)
      timer = null
    }
  }

  const scheduleReconnect = () => {
    if (closed) return
    options.onStatus(navigator.onLine === false ? 'offline' : 'reconnecting')
    attempts += 1
    const delay = Math.min(500 * 2 ** (attempts - 1), MAX_BACKOFF_MS) + Math.random() * 200
    clearTimer()
    timer = window.setTimeout(() => {
      timer = null
      open()
    }, delay)
  }

  const open = () => {
    if (closed) return
    clearTimer()

    const token = options.getToken()
    if (!token) {
      options.onStatus('signed-out')
      return
    }
    options.onStatus(attempts === 0 ? 'connecting' : 'reconnecting')

    let current: WebSocket
    try {
      current = new WebSocket(buildUrl(token))
    } catch {
      scheduleReconnect()
      return
    }
    socket = current
    let opened = false

    current.onopen = () => {
      opened = true
      if (closed) {
        current.close()
        return
      }
      attempts = 0
      options.onStatus('live')
    }

    current.onmessage = (message) => {
      let event: WsEvent
      try {
        event = JSON.parse(String(message.data)) as WsEvent
      } catch {
        return
      }
      // Duplicate deliveries (replay overlap, retried frames) are dropped before
      // the cursor moves, so `since` always reflects the last processed ball.
      if (event.type === 'ball' && event.seq <= since) return
      options.onEvent(event)
      if (event.type === 'ball') since = event.seq
    }

    current.onclose = () => {
      if (socket === current) socket = null
      if (closed) return
      // Signed out (or token cleared while connected): idle until the session changes.
      if (!options.getToken()) {
        clearTimer()
        options.onStatus('signed-out')
        return
      }
      // A rejected upgrade (expired token) or dropped network both retry with
      // exponential backoff and the latest processed `seq` as `since`.
      scheduleReconnect()
    }

    current.onerror = () => {
      try {
        current.close()
      } catch {
        // already closed
      }
    }
  }

  const handleOnline = () => {
    if (closed) return
    attempts = 0
    clearTimer()
    open()
  }
  const handleOffline = () => {
    if (!closed) options.onStatus('offline')
  }

  window.addEventListener('online', handleOnline)
  window.addEventListener('offline', handleOffline)
  open()

  return {
    close: () => {
      closed = true
      clearTimer()
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      const current = socket
      socket = null
      try {
        current?.close()
      } catch {
        // noop
      }
    },
    setSince: (seq: number) => {
      if (seq > since) since = seq
    },
  }
}

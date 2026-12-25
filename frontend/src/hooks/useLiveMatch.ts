import { useEffect } from 'react'
import { api } from '../lib/api'
import { connectLiveMatch, type LiveConnection } from '../lib/socket'
import type { WsEvent } from '../lib/types'
import { useAuthStore } from '../store/auth'
import { useLiveStore } from '../store/live'

/**
 * Boots the live match centre once per browser tab:
 *  1. REST snapshot (authoritative scorecard) + chat history + leaderboard
 *  2. Authenticated WebSocket stream that resumes from the snapshot's lastSeq
 *     and replays anything missed, then stays live.
 * Ball events trigger a short-debounced snapshot refresh so every stat shown
 * comes from the server-side scoring engine.
 *
 * The realtime hub rejects unauthenticated upgrades, so signed-out visitors get
 * the public REST snapshot instead: a 1s poll of the lightweight /balls delta
 * triggers a snapshot refresh as soon as a delivery lands (one ball at a time),
 * with a slow safety refresh on the side. When the session changes the effect
 * re-runs and opens or closes the stream.
 */
export function useLiveMatch(matchId = 'demo') {
  const token = useAuthStore((state) => state.token)

  useEffect(() => {
    let disposed = false
    let connection: LiveConnection | null = null
    let refreshTimer: number | null = null
    let refreshing = false

    useLiveStore.getState().reset(matchId)
    if (!token) useLiveStore.getState().setStatus('signed-out')

    const refreshSnapshot = async () => {
      if (disposed || refreshing) return
      refreshing = true
      try {
        const snapshot = await api.match(matchId)
        if (!disposed && snapshot.kind === 'demo') useLiveStore.getState().setSnapshot(snapshot)
      } catch (error) {
        if (!disposed) {
          const message = error instanceof Error ? error.message : 'Unable to refresh the match'
          useLiveStore.getState().setError(message)
        }
      } finally {
        refreshing = false
      }
    }

    const scheduleRefresh = () => {
      if (refreshTimer !== null || disposed) return
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null
        void refreshSnapshot()
      }, 150)
    }

    const handleEvent = (event: WsEvent) => {
      const live = useLiveStore.getState()
      switch (event.type) {
        case 'ball':
          live.advanceSeq(event.seq)
          scheduleRefresh()
          break
        case 'commentary':
          live.applyCommentary(event.seq, event.commentary, event.source)
          break
        case 'over_complete':
          live.applyOverComplete({
            cycle: event.cycle,
            innings: event.innings,
            over: event.over,
            totalRuns: event.totalRuns,
            actualBucket: event.actualBucket,
            scoredPredictions: event.scoredPredictions,
          })
          scheduleRefresh()
          break
        case 'leaderboard':
          live.setLeaderboard(event.entries)
          break
        case 'innings_summary':
          live.applySummary(event.summary)
          scheduleRefresh()
          break
        case 'cycle_started':
          live.applyCycleStarted(event.cycle)
          scheduleRefresh()
          break
        case 'chat':
          live.addChat(event.message)
          break
        case 'snapshot_updated':
        case 'hello':
        case 'pong':
          break
      }
    }

    const connect = (since: number) => {
      if (!token) return
      connection = connectLiveMatch({
        matchId,
        since,
        getToken: () => useAuthStore.getState().token,
        onEvent: handleEvent,
        onStatus: (status) => useLiveStore.getState().setStatus(status),
      })
    }

    const boot = async () => {
      void api
        .chatHistory(matchId)
        .then((result) => {
          if (!disposed) useLiveStore.getState().setChats(result.messages)
        })
        .catch(() => undefined)
      void api
        .leaderboard(matchId)
        .then((result) => {
          if (!disposed) useLiveStore.getState().setLeaderboard(result.entries)
        })
        .catch(() => undefined)

      try {
        const snapshot = await api.match(matchId)
        if (disposed) return
        if (snapshot.kind !== 'demo') throw new Error('The live demo feed only serves the demo match')
        useLiveStore.getState().setSnapshot(snapshot)
      } catch (error) {
        if (disposed) return
        useLiveStore.getState().setError(error instanceof Error ? error.message : 'Unable to load the match')
      }

      if (disposed) return
      if (token) {
        // The socket replays from the snapshot's cursor, so even a failed REST
        // snapshot still recovers from seq 0.
        connect(useLiveStore.getState().lastSeq)
      } else {
        useLiveStore.getState().setStatus('signed-out')
      }
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') scheduleRefresh()
    }

    // Signed-out visitors cannot open the authenticated WebSocket. Polling the
    // full snapshot on a timer batched deliveries (two or more balls appeared in
    // one update); instead poll the tiny /balls delta every second so each new
    // delivery is detected on its own and applied immediately. A slow safety
    // refresh keeps async commentary and derived stats in sync.
    let deltaInFlight = false
    const pollDelta = async () => {
      if (disposed || deltaInFlight || document.visibilityState !== 'visible') return
      deltaInFlight = true
      try {
        const { balls } = await api.balls(matchId, useLiveStore.getState().lastSeq, 20)
        if (disposed || balls.length === 0) return
        await refreshSnapshot()
        if (!disposed) useLiveStore.getState().advanceSeq(balls[balls.length - 1].seq)
      } catch {
        // Transient network errors are retried on the next tick.
      } finally {
        deltaInFlight = false
      }
    }
    const deltaTimer = token ? null : window.setInterval(() => void pollDelta(), 1000)
    const safetyTimer = token
      ? null
      : window.setInterval(() => {
          if (document.visibilityState === 'visible') scheduleRefresh()
        }, 20_000)

    void boot()
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', handleVisibility)
      if (refreshTimer !== null) window.clearTimeout(refreshTimer)
      if (deltaTimer !== null) window.clearInterval(deltaTimer)
      if (safetyTimer !== null) window.clearInterval(safetyTimer)
      connection?.close()
    }
  }, [matchId, token])
}

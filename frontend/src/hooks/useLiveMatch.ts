import { useEffect } from 'react'
import { api } from '../lib/api'
import { DEMO_MATCH_ID, DEMO_SIMULATOR_INTERVAL_MS, DemoSimulator } from '../lib/demo-sim'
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
 *
 * The permanent demo match falls back to a browser-native simulator when the
 * backend is unreachable, so its match centre always works.
 */
export function useLiveMatch(matchId = DEMO_MATCH_ID) {
  const token = useAuthStore((state) => state.token)

  useEffect(() => {
    let disposed = false
    let connection: LiveConnection | null = null
    let refreshTimer: number | null = null
    let deltaTimer: number | null = null
    let safetyTimer: number | null = null
    let localTimer: number | null = null
    let localSim: DemoSimulator | null = null
    let refreshing = false
    let deltaInFlight = false

    const store = () => useLiveStore.getState()

    store().reset(matchId)
    if (!token) store().setStatus('connecting')

    const refreshSnapshot = async () => {
      if (disposed || refreshing || localTimer !== null) return
      refreshing = true
      try {
        const snapshot = await api.match(matchId)
        if (!disposed && snapshot.kind === 'demo') store().setSnapshot(snapshot)
      } catch (error) {
        if (!disposed) {
          const message = error instanceof Error ? error.message : 'Unable to refresh the match'
          store().setError(message)
        }
      } finally {
        refreshing = false
      }
    }

    const scheduleRefresh = () => {
      if (refreshTimer !== null || disposed || localTimer !== null) return
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null
        void refreshSnapshot()
      }, 150)
    }

    const handleEvent = (event: WsEvent) => {
      const live = store()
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
        case 'chat_reaction':
          live.updateChatReactions(event.messageId, event.reactions)
          break
        case 'chat_burst':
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
        onStatus: (status) => store().setStatus(status),
      })
    }

    const startLocalDemo = () => {
      if (disposed || matchId !== DEMO_MATCH_ID || localTimer !== null) return
      localSim = new DemoSimulator()
      const push = () => {
        if (disposed || !localSim) return
        const live = store()
        live.setSnapshot(localSim.snapshot())
        live.setStatus('live')
        live.setError(null)
      }
      push()
      localTimer = window.setInterval(() => {
        if (document.visibilityState !== 'visible' || !localSim) return
        localSim.bowl()
        push()
      }, DEMO_SIMULATOR_INTERVAL_MS)
    }

    const pollDelta = async () => {
      if (disposed || deltaInFlight || localTimer !== null || document.visibilityState !== 'visible') return
      deltaInFlight = true
      try {
        const { balls } = await api.balls(matchId, store().lastSeq, 20)
        if (disposed || balls.length === 0) return
        await refreshSnapshot()
        if (!disposed) store().advanceSeq(balls[balls.length - 1].seq)
      } catch {
        // Transient network errors are retried on the next tick.
      } finally {
        deltaInFlight = false
      }
    }

    const startPolling = () => {
      if (deltaTimer !== null || token) return
      deltaTimer = window.setInterval(() => void pollDelta(), 1000)
      safetyTimer = window.setInterval(() => {
        if (document.visibilityState === 'visible' && localTimer === null) scheduleRefresh()
      }, 20_000)
    }

    const boot = async () => {
      try {
        const snapshot = await api.match(matchId)
        if (disposed) return
        if (snapshot.kind !== 'demo') throw new Error('The live demo feed only serves the demo match')
        store().setSnapshot(snapshot)

        void api
          .chatHistory(matchId)
          .then((result) => {
            if (!disposed) store().setChats(result.messages)
          })
          .catch(() => undefined)
        void api
          .leaderboard(matchId)
          .then((result) => {
            if (!disposed) store().setLeaderboard(result.entries)
          })
          .catch(() => undefined)

        if (token) {
          // The socket replays from the snapshot's cursor, so even a failed REST
          // snapshot still recovers from seq 0.
          connect(store().lastSeq)
        } else {
          store().setStatus('signed-out')
          startPolling()
        }
      } catch (error) {
        if (disposed) return
        if (matchId === DEMO_MATCH_ID) {
          // No backend reachable: run the permanent demo match in the browser.
          startLocalDemo()
          return
        }
        store().setError(error instanceof Error ? error.message : 'Unable to load the match')
      }
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && localTimer === null) scheduleRefresh()
    }

    void boot()
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', handleVisibility)
      if (refreshTimer !== null) window.clearTimeout(refreshTimer)
      if (deltaTimer !== null) window.clearInterval(deltaTimer)
      if (safetyTimer !== null) window.clearInterval(safetyTimer)
      if (localTimer !== null) window.clearInterval(localTimer)
      connection?.close()
    }
  }, [matchId, token])
}

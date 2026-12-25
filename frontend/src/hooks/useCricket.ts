import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CricketApiError, fetchAllMatches, fetchMatchUI } from '../lib/cricket-api'
import { isTerminalMatchState } from '../lib/cricket'

export const CRICKET_MATCHES_POLL_MS = 30_000
export const CRICKET_MATCH_POLL_MS = 10_000
export const WAKE_NOTICE_MS = 4_000

/** Tracks tab visibility so polling can be paused while the page is hidden. */
export function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => (typeof document === 'undefined' ? true : !document.hidden))
  useEffect(() => {
    const onChange = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return visible
}

/** Shows a "waking up" hint once a load has been pending for longer than the cold-start threshold. */
export function useSlowLoading(active: boolean, delayMs = WAKE_NOTICE_MS): boolean {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!active) {
      setSlow(false)
      return
    }
    const timer = window.setTimeout(() => setSlow(true), delayMs)
    return () => window.clearTimeout(timer)
  }, [active, delayMs])
  return slow
}

function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof CricketApiError && error.kind !== 'network' && error.kind !== 'timeout') return false
  return failureCount < 1
}

/** All live/recent/upcoming matches from the live data service. Polls every 30s only while the tab is visible. */
export function useCricketMatches() {
  const visible = usePageVisible()
  return useQuery({
    queryKey: ['cricket-api', 'matches'],
    queryFn: ({ signal }) => fetchAllMatches(signal),
    refetchInterval: visible ? CRICKET_MATCHES_POLL_MS : false,
    refetchIntervalInBackground: false,
    retry: shouldRetry,
  })
}

/**
 * Match centre detail. Polls every 10s while the tab is visible and the match is not final;
 * stops automatically once the state becomes "Complete" or "Result".
 */
export function useCricketMatchUI(matchId: string | undefined) {
  const visible = usePageVisible()
  return useQuery({
    queryKey: ['cricket-api', 'match', matchId],
    enabled: Boolean(matchId),
    queryFn: ({ signal }) => fetchMatchUI(matchId as string, signal),
    refetchInterval: (query) => {
      const data = query.state.data
      if (!data || !visible) return false
      return isTerminalMatchState(data.state) ? false : CRICKET_MATCH_POLL_MS
    },
    refetchIntervalInBackground: false,
    retry: shouldRetry,
  })
}

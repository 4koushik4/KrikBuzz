import { useContext, useEffect, useState } from 'react'
import { CricketLiveContext, CRICKET_MATCH_POLL_MS, CRICKET_MATCHES_POLL_MS } from '../context/CricketLiveProvider'

export { CRICKET_MATCH_POLL_MS, CRICKET_MATCHES_POLL_MS }
export const WAKE_NOTICE_MS = 4_000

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

const EMPTY_QUERY = {
  data: undefined as never,
  isLoading: false,
  isError: false,
  error: null as unknown,
  isFetching: false,
  dataUpdatedAt: 0,
}

/**
 * All live/recent/upcoming matches, fed by the root `CricketLiveProvider` which
 * polls every 15s regardless of the active route or tab visibility. Background
 * refreshes update in place - `isLoading` stays true only for the first load.
 */
export function useCricketMatches() {
  const context = useContext(CricketLiveContext)
  const { matches, refetchMatches } = context
  return {
    data: matches.data ?? undefined,
    isLoading: matches.isLoading,
    isError: matches.isError,
    error: matches.error as Error | null,
    isFetching: matches.isFetching,
    dataUpdatedAt: matches.dataUpdatedAt,
    refetch: refetchMatches,
  }
}

/**
 * Match centre detail for the active match. The root provider polls it every 2s
 * (also in background tabs) and stops once the state is final ("Complete" / "Result").
 */
export function useCricketMatchUI(matchId: string | undefined) {
  const context = useContext(CricketLiveContext)
  const normalized = matchId?.trim() || null
  const { matchDetail, activeMatchId, refetchMatchDetail, watchMatch } = context

  useEffect(() => {
    if (!normalized) return
    watchMatch(normalized)
    return () => watchMatch(null)
  }, [normalized, watchMatch])

  const isCurrent = Boolean(normalized) && activeMatchId === normalized
  if (!isCurrent) {
    return normalized
      ? {
          data: undefined,
          isLoading: true,
          isError: false,
          error: null,
          isFetching: false,
          dataUpdatedAt: 0,
          refetch: refetchMatchDetail,
        }
      : {
          ...EMPTY_QUERY,
          refetch: refetchMatchDetail,
        }
  }

  return {
    data: matchDetail.data ?? undefined,
    isLoading: matchDetail.isLoading,
    isError: matchDetail.isError,
    error: matchDetail.error as Error | null,
    isFetching: matchDetail.isFetching,
    dataUpdatedAt: matchDetail.dataUpdatedAt,
    refetch: refetchMatchDetail,
  }
}

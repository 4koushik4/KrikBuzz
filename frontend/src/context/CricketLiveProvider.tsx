import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { fetchAllMatches, fetchMatchUI, type CricketAllMatchesResponse, type CricketMatchUI } from '../lib/cricket-api'
import { isTerminalMatchState } from '../lib/cricket'

export const CRICKET_MATCHES_POLL_MS = 15_000
export const CRICKET_MATCH_POLL_MS = 2_000

export interface CricketQueryState<T> {
  data: T | null
  isLoading: boolean
  isError: boolean
  error: unknown
  isFetching: boolean
  dataUpdatedAt: number
}

export interface CricketLiveContextValue {
  matches: CricketQueryState<CricketAllMatchesResponse>
  matchDetail: CricketQueryState<CricketMatchUI>
  activeMatchId: string | null
  refetchMatches: () => void
  refetchMatchDetail: () => void
  watchMatch: (matchId: string | null) => void
}

const PENDING_MATCHES_STATE: CricketQueryState<CricketAllMatchesResponse> = {
  data: null,
  isLoading: true,
  isError: false,
  error: null,
  isFetching: false,
  dataUpdatedAt: 0,
}

const IDLE_MATCH_STATE: CricketQueryState<CricketMatchUI> = {
  data: null,
  isLoading: false,
  isError: false,
  error: null,
  isFetching: false,
  dataUpdatedAt: 0,
}

const DEFAULT_CONTEXT: CricketLiveContextValue = {
  matches: { ...PENDING_MATCHES_STATE, isLoading: false },
  matchDetail: IDLE_MATCH_STATE,
  activeMatchId: null,
  refetchMatches: () => undefined,
  refetchMatchDetail: () => undefined,
  watchMatch: () => undefined,
}

export const CricketLiveContext = createContext<CricketLiveContextValue>(DEFAULT_CONTEXT)

/**
 * Global live cricket poller. Mounted once at the app root so the match list and
 * the selected match centre keep updating on every route and in background tabs.
 *
 * - `/api/matches/all` every 15s
 * - `/api/match/{id}/ui` every 2s for the watched match, until state is final
 *
 * Only one request per resource is ever in flight, background failures keep the
 * last good payload, and `isLoading` is true only before the first response.
 */
export function CricketLiveProvider({ children }: { children: ReactNode }) {
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const [matches, setMatches] = useState<CricketQueryState<CricketAllMatchesResponse>>(PENDING_MATCHES_STATE)
  const matchesInFlight = useRef(false)

  const loadMatches = useCallback(async () => {
    if (matchesInFlight.current) return
    matchesInFlight.current = true
    setMatches((previous) => ({ ...previous, isFetching: true }))
    try {
      const data = await fetchAllMatches()
      if (!mountedRef.current) return
      setMatches({
        data,
        isLoading: false,
        isError: false,
        error: null,
        isFetching: false,
        dataUpdatedAt: Date.now(),
      })
    } catch (error) {
      if (!mountedRef.current) return
      setMatches((previous) => {
        // Background poll failures are silent: keep the last good list on screen.
        if (previous.data) return { ...previous, isFetching: false }
        return { ...previous, isLoading: false, isError: true, error, isFetching: false }
      })
    } finally {
      matchesInFlight.current = false
    }
  }, [])

  useEffect(() => {
    void loadMatches()
    const timer = window.setInterval(() => void loadMatches(), CRICKET_MATCHES_POLL_MS)
    return () => window.clearInterval(timer)
  }, [loadMatches])

  const [activeMatchId, setActiveMatchId] = useState<string | null>(null)
  const [matchDetail, setMatchDetail] = useState<CricketQueryState<CricketMatchUI>>(IDLE_MATCH_STATE)
  const detailTickRef = useRef<(() => void) | null>(null)

  const watchMatch = useCallback((matchId: string | null) => {
    setActiveMatchId((current) => (current === matchId ? current : matchId))
  }, [])

  const refetchMatches = useCallback(() => {
    void loadMatches()
  }, [loadMatches])

  const refetchMatchDetail = useCallback(() => {
    detailTickRef.current?.()
  }, [])

  useEffect(() => {
    if (!activeMatchId) {
      detailTickRef.current = null
      setMatchDetail(IDLE_MATCH_STATE)
      return
    }

    const matchId = activeMatchId
    let cancelled = false
    let inFlight = false
    let terminal = false
    let timer: number | null = null

    setMatchDetail({ ...IDLE_MATCH_STATE, isLoading: true })

    const run = async () => {
      if (cancelled || inFlight || terminal) return
      inFlight = true
      setMatchDetail((previous) => ({ ...previous, isFetching: true }))
      try {
        const data = await fetchMatchUI(matchId)
        if (cancelled) return
        if (isTerminalMatchState(data.state)) {
          terminal = true
          if (timer !== null) {
            window.clearInterval(timer)
            timer = null
          }
        }
        setMatchDetail({
          data,
          isLoading: false,
          isError: false,
          error: null,
          isFetching: false,
          dataUpdatedAt: Date.now(),
        })
      } catch (error) {
        if (cancelled) return
        setMatchDetail((previous) => {
          // Background poll failures are silent: keep the last good match centre.
          if (previous.data) return { ...previous, isFetching: false }
          return { ...previous, isLoading: false, isError: true, error, isFetching: false }
        })
      } finally {
        inFlight = false
      }
    }

    detailTickRef.current = () => void run()
    void run()
    timer = window.setInterval(() => void run(), CRICKET_MATCH_POLL_MS)

    return () => {
      cancelled = true
      if (timer !== null) window.clearInterval(timer)
      detailTickRef.current = null
    }
  }, [activeMatchId])

  const value = useMemo<CricketLiveContextValue>(
    () => ({
      matches,
      matchDetail,
      activeMatchId,
      refetchMatches,
      refetchMatchDetail,
      watchMatch,
    }),
    [matches, matchDetail, activeMatchId, refetchMatches, refetchMatchDetail, watchMatch],
  )

  return <CricketLiveContext.Provider value={value}>{children}</CricketLiveContext.Provider>
}

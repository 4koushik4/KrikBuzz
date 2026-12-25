import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { DEMO_MATCH_ID, localDemoSummary } from '../lib/demo-sim'
import type { MatchesResponse, ProviderMatchDetail, ProviderMeta } from '../lib/types'

const OFFLINE_PROVIDER_META: ProviderMeta = {
  name: 'unavailable',
  configured: false,
  lastAttemptAt: null,
  lastSuccessAt: null,
  lastError: 'Backend API is not reachable from this deployment.',
  lastErrorAt: null,
  stale: true,
  staleAfterMs: 0,
  scraper: {
    reachable: false,
    service: 'cricbuzz-data-service',
    version: null,
    status: 'unreachable',
    state: 'unavailable',
    limitation: null,
    syncEnabled: false,
    running: false,
    lastSyncAt: null,
    lastAttemptAt: null,
    nextSyncAt: null,
    discovered: { live: 0, upcoming: 0, completed: 0, total: 0 },
    activeMatches: 0,
    requestsMade: 0,
    cacheHits: 0,
    retries: 0,
    lastDataFreshness: null,
    rateLimitPerMinute: 0,
    lastError: null,
  },
  autoSync: {
    enabled: false,
    liveIntervalMs: 0,
    idleIntervalMs: 0,
    nextAt: null,
    scheduledDelayMs: null,
  },
}

function withLocalDemo(result: MatchesResponse): MatchesResponse {
  const hasDemo = result.matches.some((match) => match.kind === 'demo' && match.id === DEMO_MATCH_ID)
  if (hasDemo) return result
  return { ...result, matches: [localDemoSummary(), ...result.matches] }
}

/**
 * Match directory. The permanent demo match always comes from the local
 * browser simulator, so it stays present even when the backend is unreachable.
 */
export function useMatches() {
  return useQuery<MatchesResponse>({
    queryKey: ['matches'],
    queryFn: async () => {
      try {
        return withLocalDemo(await api.matches())
      } catch {
        return {
          matches: [localDemoSummary()],
          provider: OFFLINE_PROVIDER_META,
          serverTime: new Date().toISOString(),
        }
      }
    },
    refetchInterval: 15_000,
    retry: false,
  })
}

/** Provider match centre detail. Polled for signed-out viewers; signed-in viewers also get socket pushes. */
export function useProviderMatch(matchId: string | undefined) {
  return useQuery<ProviderMatchDetail>({
    queryKey: ['match', matchId],
    enabled: Boolean(matchId),
    queryFn: async ({ signal }) => {
      const result = await api.match(matchId as string, signal)
      if (result.kind !== 'provider') throw new Error('This match is not on the live data feed.')
      return result
    },
    refetchInterval: 20_000,
  })
}

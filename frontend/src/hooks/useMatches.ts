import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import type { MatchesResponse, ProviderMatchDetail } from '../lib/types'

/** Match directory (demo + live-feed matches + scraper freshness), refreshed on a modest interval. */
export function useMatches() {
  return useQuery<MatchesResponse>({
    queryKey: ['matches'],
    queryFn: () => api.matches(),
    refetchInterval: 15_000,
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

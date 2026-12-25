import type { CricketAllMatchesResponse, CricketMatchListItem } from './cricket-api'
import { toCricketCard, type CricketCardModel } from './cricket'

export interface MatchCollections {
  /** In-progress matches only - previews and results never land here. */
  live: CricketCardModel[]
  /** Scheduled/preview matches that have not started yet. */
  upcoming: CricketCardModel[]
  /** Finished matches only. */
  completed: CricketCardModel[]
  /** Completed and live matches, deduplicated by match_id, live first. */
  results: CricketCardModel[]
  counts: { all: number; live: number; upcoming: number; results: number }
}

const EMPTY_COLLECTIONS: MatchCollections = {
  live: [],
  upcoming: [],
  completed: [],
  results: [],
  counts: { all: 0, live: 0, upcoming: 0, results: 0 },
}

/**
 * Pools every list the feed returns, deduplicates by match_id and re-files each
 * match from its own category tag plus derived state. A preview or result that
 * sits in the live list is therefore shown (and counted) where it belongs, not
 * in the Live tab.
 */
export function categorizeMatches(
  data: Pick<CricketAllMatchesResponse, 'live' | 'recent' | 'upcoming'> | null | undefined,
): MatchCollections {
  if (!data) return EMPTY_COLLECTIONS

  const byId = new Map<string, CricketCardModel>()
  // The feed repeats featured ids across all three lists with a different tag on
  // each, so trust live > recent > upcoming. Terminal and preview titles still
  // override the tag inside toCricketCard, so "IND won" and "Preview" are filed
  // as results and fixtures rather than live.
  const items: CricketMatchListItem[] = [...(data.live ?? []), ...(data.recent ?? []), ...(data.upcoming ?? [])]
  for (const item of items) {
    const card = toCricketCard(item)
    if (!card.id) continue
    const existing = byId.get(card.id)
    if (existing) {
      // Only the upcoming listing carries match_start_timestamp, so keep it when
      // a repeated live/recent listing won the dedupe.
      if (existing.matchStartTimestamp == null && card.matchStartTimestamp != null) {
        byId.set(card.id, { ...existing, matchStartTimestamp: card.matchStartTimestamp })
      }
      continue
    }
    byId.set(card.id, card)
  }

  const live: CricketCardModel[] = []
  const upcoming: CricketCardModel[] = []
  const completed: CricketCardModel[] = []
  for (const card of byId.values()) {
    if (card.state === 'live') live.push(card)
    else if (card.state === 'upcoming') upcoming.push(card)
    else completed.push(card)
  }

  const results = [...live, ...completed]
  return {
    live,
    upcoming,
    completed,
    results,
    counts: {
      all: byId.size,
      live: live.length,
      upcoming: upcoming.length,
      results: results.length,
    },
  }
}

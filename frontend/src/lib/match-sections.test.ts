import { describe, expect, it } from 'vitest'
import type { CricketAllMatchesResponse, CricketCategory, CricketMatchListItem } from './cricket-api'
import { categorizeMatches } from './match-sections'

function item(match_id: string, category: CricketCategory, title: string): CricketMatchListItem {
  return { match_id, category, title, url: '' }
}

function feed(overrides: Partial<CricketAllMatchesResponse> = {}): CricketAllMatchesResponse {
  return {
    live: [],
    recent: [],
    upcoming: [],
    counts: { live: 0, recent: 0, upcoming: 0 },
    ...overrides,
  }
}

describe('categorizeMatches', () => {
  it('files matches strictly by category tag and derived state', () => {
    const result = categorizeMatches(
      feed({
        live: [
          item('1', 'live', 'IND vs SL - IND need 45 runs'),
          item('2', 'live', 'AUS vs NZ - Preview'),
          item('3', 'live', 'ENG vs PAK - ENG won by 5 wickets'),
        ],
        recent: [item('4', 'recent', 'SA vs WI - SA won')],
        upcoming: [item('5', 'upcoming', 'BAN vs AFG')],
      }),
    )

    expect(result.live.map((match) => match.id)).toEqual(['1'])
    expect(result.upcoming.map((match) => match.id)).toEqual(['2', '5'])
    expect(result.completed.map((match) => match.id)).toEqual(['3', '4'])
    expect(result.results.map((match) => match.id)).toEqual(['1', '3', '4'])
    expect(result.counts).toEqual({ all: 5, live: 1, upcoming: 2, results: 3 })
  })

  it('deduplicates repeated match ids and keeps the live listing authoritative', () => {
    const result = categorizeMatches(
      feed({
        live: [
          item('9', 'live', 'IND vs SL - IND 120/2 after 14 overs'),
          item('9', 'live', 'IND vs SL - IND 120/2 after 14 overs'),
        ],
        recent: [item('9', 'recent', 'IND vs SL - IND 120/2 after 14 overs'), item('10', 'recent', 'A vs B - A won')],
        upcoming: [item('9', 'upcoming', 'IND vs SL')],
      }),
    )

    expect(result.live.map((match) => match.id)).toEqual(['9'])
    expect(result.upcoming).toHaveLength(0)
    expect(result.completed.map((match) => match.id)).toEqual(['10'])
    expect(result.results.map((match) => match.id)).toEqual(['9', '10'])
    expect(new Set(result.results.map((match) => match.id)).size).toBe(result.results.length)
    expect(result.counts).toEqual({ all: 2, live: 1, upcoming: 0, results: 2 })
  })

  it('keeps live matches out of upcoming and results-only completed matches out of live', () => {
    const result = categorizeMatches(
      feed({
        live: [item('11', 'live', 'IND vs SL - IND 120/2 after 14 overs')],
        upcoming: [item('12', 'upcoming', 'AUS vs NZ - Starts at 7:00 PM')],
        recent: [item('13', 'recent', 'ENG vs PAK - ENG won')],
      }),
    )

    expect(result.live.map((match) => match.id)).toEqual(['11'])
    expect(result.upcoming.map((match) => match.id)).toEqual(['12'])
    expect(result.results.map((match) => match.id)).toEqual(['11', '13'])
  })

  it('handles a feed that repeats the same featured ids in every list', () => {
    const startTime = 1798241400000
    const result = categorizeMatches(
      feed({
        live: [
          item('1', 'live', 'IND vs SL - IND won'),
          item('2', 'live', 'AUS vs NZ - Preview'),
          item('3', 'live', 'Thailand vs Uzbekistan 3rd T20I'),
        ],
        recent: [
          item('1', 'recent', 'IND vs SL - IND won'),
          item('2', 'recent', 'AUS vs NZ - Preview'),
          item('3', 'recent', 'Thailand vs Uzbekistan 3rd T20I'),
          item('4', 'recent', 'England vs Pakistan - England won'),
        ],
        upcoming: [
          item('1', 'upcoming', 'IND vs SL - IND won'),
          { ...item('2', 'upcoming', 'AUS vs NZ - Preview'), match_start_timestamp: startTime },
          item('3', 'upcoming', 'Thailand vs Uzbekistan 3rd T20I'),
        ],
      }),
    )

    expect(result.live.map((match) => match.id)).toEqual(['3'])
    expect(result.upcoming.map((match) => match.id)).toEqual(['2'])
    // The upcoming listing's start timestamp survives the live-first dedupe.
    expect(result.upcoming[0]?.matchStartTimestamp).toBe(startTime)
    expect(result.completed.map((match) => match.id)).toEqual(['1', '4'])
    expect(result.results.map((match) => match.id)).toEqual(['3', '1', '4'])
    expect(result.counts).toEqual({ all: 4, live: 1, upcoming: 1, results: 3 })
  })

  it('returns empty collections when the feed has not loaded', () => {
    const empty = categorizeMatches(undefined)
    expect(empty.live).toEqual([])
    expect(empty.upcoming).toEqual([])
    expect(empty.completed).toEqual([])
    expect(empty.results).toEqual([])
    expect(empty.counts).toEqual({ all: 0, live: 0, upcoming: 0, results: 0 })
  })
})

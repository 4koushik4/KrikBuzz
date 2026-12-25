import { describe, expect, it } from 'vitest'
import { env } from '../../src/config/env'
import {
  normalizeCricbuzzDelivery,
  normalizeCricbuzzMatch,
  normalizeCricbuzzMatches,
  normalizeProviderMatchType,
  normalizeProviderTeam,
  parseProviderScore,
  providerFormatOvers,
  providerOversToBalls,
  providerScoreline,
  toInternalMatchId,
} from '../../src/services/provider/normalize'
import { computeAutoSyncDelay } from '../../src/services/provider/scheduler'
import type { WireDelivery, WireMatchSummary } from '../../src/services/provider/cricbuzz.schemas'

function summary(overrides: Partial<WireMatchSummary> = {}): WireMatchSummary {
  return {
    internal_match_id: 'cb-118727',
    source_type: 'CRICBUZZ',
    source_match_id: '118727',
    data_type: 'SCORE_SNAPSHOT',
    title: 'West Indies vs Ireland',
    competition: 'ICC World Cup Qualifier 2026',
    format: 'ODI',
    venue: 'Kensington Oval, Bridgetown',
    state: 'completed',
    status_text: 'West Indies won by 64 runs',
    start_time: '2026-12-24T09:30:00Z',
    teams: [
      { name: 'West Indies', short: 'WI', image: null },
      { name: 'Ireland', short: 'IRE', image: null },
    ],
    innings: [
      { team: 'West Indies', team_short: 'WI', runs: 276, wickets: 7, overs: '50', legal_balls: 300, run_rate: 5.52 },
      { team: 'Ireland', team_short: 'IRE', runs: 212, wickets: 10, overs: '45.2', legal_balls: 272, run_rate: 4.68 },
    ],
    scoreline: 'WI 276/7 (50) · IRE 212/10 (45.2)',
    source_url: 'https://www.cricbuzz.com/live-cricket-scores/118727/west-indies-vs-ireland-3rd-odi',
    last_synced_at: '2026-12-25T07:00:00Z',
    data_freshness: 5,
    deliveries_available: true,
    commentary_available: true,
    scorecard_available: true,
    ...overrides,
  }
}

function delivery(overrides: Partial<WireDelivery> = {}): WireDelivery {
  return {
    delivery_key: '2:16.1',
    source_match_id: '118724',
    innings: 2,
    over: 16,
    ball: 1,
    ball_label: '16.1',
    batter: 'Travis Head',
    bowler: 'Jasprit Bumrah',
    runs: 4,
    batter_runs: 4,
    extras: 0,
    extra_type: null,
    is_legal: true,
    is_wicket: false,
    wicket_type: null,
    description: 'FOUR! Head punches Bumrah through the covers.',
    source_timestamp: '2026-12-25T16:10:00Z',
    source_type: 'CRICBUZZ',
    data_type: 'DELIVERY',
    revision: 1,
    ...overrides,
  }
}

describe('Cricbuzz normalization helpers', () => {
  it('derives internal ids that are distinct from source ids', () => {
    expect(toInternalMatchId('118724')).toBe('cb-118724')
    expect(toInternalMatchId('118724')).not.toBe('118724')
  })

  it('normalizes team labels and formats', () => {
    expect(normalizeProviderTeam({ name: 'Real Challengers Bengaluru' })).toMatchObject({ short: 'RCB' })
    expect(normalizeProviderTeam({ name: 'India', short: 'ind', image: 'https://img/x.png' })).toEqual({
      name: 'India',
      short: 'IND',
      image: 'https://img/x.png',
    })
    expect(normalizeProviderMatchType('t20i')).toBe('T20I')
    expect(normalizeProviderMatchType('odi')).toBe('ODI')
    expect(providerFormatOvers('T20')).toBe(20)
    expect(providerFormatOvers('ODI')).toBe(50)
    expect(providerFormatOvers('Test')).toBe(0)
  })

  it('parses scorelines and overs notation', () => {
    expect(parseProviderScore('162/10 (49.4)')).toEqual({ runs: 162, wickets: 10, overs: '49.4' })
    expect(parseProviderScore('86/0 (6)')).toEqual({ runs: 86, wickets: 0, overs: '6' })
    expect(parseProviderScore('')).toBeNull()
    expect(providerOversToBalls('49.4')).toBe(298)
    expect(providerOversToBalls('6')).toBe(36)
    expect(providerOversToBalls('')).toBeNull()
  })
})

describe('Cricbuzz match normalization', () => {
  it('normalizes a completed match with a stable internal id', () => {
    const match = normalizeCricbuzzMatch(summary())
    expect(match).not.toBeNull()
    expect(match!.id).toBe('cb-118727')
    expect(match!.sourceMatchId).toBe('118727')
    expect(match!.state).toBe('completed')
    expect(match!.competition).toBe('ICC World Cup Qualifier 2026')
    expect(match!.formatOvers).toBe(50)
    expect(match!.startTime?.toISOString()).toBe('2026-12-24T09:30:00.000Z')
    expect(match!.snapshot.innings).toHaveLength(2)
    expect(match!.snapshot.innings[1]).toMatchObject({
      team: 'Ireland',
      teamShort: 'IRE',
      runs: 212,
      wickets: 10,
      overs: '45.2',
      legalBalls: 272,
    })
    // A chase equation is only meaningful while the match is live.
    expect(match!.snapshot.target).toBeNull()
    expect(match!.scoreline).toBe('WI 276/7 (50) · IRE 212/10 (45.2)')
    expect(match!.deliveriesAvailable).toBe(true)
    expect(match!.scorecardAvailable).toBe(true)
  })

  it('derives the chase equation for a live limited-overs match', () => {
    const match = normalizeCricbuzzMatch(
      summary({
        internal_match_id: 'cb-118724',
        source_match_id: '118724',
        title: 'India vs Australia',
        state: 'live',
        format: 'T20',
        status_text: 'Australia need 34 runs in 24 balls',
        innings: [
          { team: 'India', team_short: 'IND', runs: 162, wickets: 6, overs: '20', legal_balls: 120, run_rate: 8.1 },
          { team: 'Australia', team_short: 'AUS', runs: 129, wickets: 4, overs: '16', legal_balls: 96, run_rate: 8.06 },
        ],
      }),
      new Date('2026-12-25T16:00:00Z'),
    )
    expect(match!.state).toBe('live')
    expect(match!.snapshot).toMatchObject({ target: 163, runsNeeded: 34, ballsRemaining: 24, requiredRunRate: 8.5 })
  })

  it('marks upcoming fixtures with start times and no fabricated innings', () => {
    const match = normalizeCricbuzzMatch(
      summary({
        internal_match_id: 'cb-118726',
        source_match_id: '118726',
        title: 'Sri Lanka vs Bangladesh',
        state: 'upcoming',
        format: 'T20',
        status_text: 'Match starts at 09:00 GMT',
        start_time: '2026-12-26T09:00:00Z',
        innings: [],
      }),
    )
    expect(match!.state).toBe('upcoming')
    expect(match!.snapshot.innings).toHaveLength(0)
    expect(match!.formatOvers).toBe(20)
  })

  it('falls back to the title for teams but drops records it cannot map', () => {
    const fromTitle = normalizeCricbuzzMatch(summary({ teams: [], title: 'Alpha vs Beta' }))
    expect(fromTitle).not.toBeNull()
    expect(fromTitle!.teamA).toBe('Alpha')
    expect(fromTitle!.teamB).toBe('Beta')

    expect(normalizeCricbuzzMatch(summary({ teams: [], title: 'Unparseable title' }))).toBeNull()
    expect(normalizeCricbuzzMatch(summary({ source_match_id: 'abc' }))).toBeNull()
    expect(normalizeCricbuzzMatch(summary({ source_match_id: '' }))).toBeNull()
    expect(normalizeCricbuzzMatch(summary({ source_type: 'MANUAL' as 'CRICBUZZ' }))).toBeNull()
  })

  it('drops malformed entries and duplicate source ids', () => {
    const feed = normalizeCricbuzzMatches([
      summary({ source_match_id: '1001', internal_match_id: 'cb-1001' }),
      summary({ source_match_id: '1001', internal_match_id: 'cb-1001' }),
      summary({ source_match_id: '', internal_match_id: 'cb-' }),
    ])
    expect(feed).toHaveLength(1)
    expect(feed[0].id).toBe('cb-1001')
  })

  it('builds a readable scoreline', () => {
    const match = normalizeCricbuzzMatch(summary())!
    expect(providerScoreline(match.snapshot.innings)).toBe('WI 276/7 (50) · IRE 212/10 (45.2)')
  })
})

describe('Cricbuzz delivery normalization', () => {
  it('maps a verified delivery record', () => {
    const mapped = normalizeCricbuzzDelivery(delivery(), '118724')
    expect(mapped).toMatchObject({
      sourceRecordKey: '2:16.1',
      overNumber: 16,
      ballNumber: 1,
      batterName: 'Travis Head',
      bowlerName: 'Jasprit Bumrah',
      batterRuns: 4,
      extras: 0,
      extraType: null,
      isLegal: true,
      isWicket: false,
      sourceDescription: 'FOUR! Head punches Bumrah through the covers.',
    })
    expect(mapped!.sourceTimestamp?.toISOString()).toBe('2026-12-25T16:10:00.000Z')
  })

  it('maps wides and wickets without inventing missing names', () => {
    const wide = normalizeCricbuzzDelivery(
      delivery({
        delivery_key: '2:16.2',
        ball_label: '16.2',
        runs: 1,
        batter_runs: 0,
        extras: 1,
        extra_type: 'wide',
        is_legal: false,
      }),
    )!
    expect(wide.extraType).toBe('wide')
    expect(wide.extras).toBe(1)
    expect(wide.batterRuns).toBe(0)
    expect(wide.isLegal).toBe(false)

    const wicket = normalizeCricbuzzDelivery(
      delivery({
        delivery_key: '2:16.4',
        ball_label: '16.4',
        runs: 0,
        batter_runs: 0,
        batter: null,
        bowler: '',
        is_wicket: true,
        wicket_type: 'caught',
      }),
    )!
    expect(wicket.batterName).toBe('Unknown batter')
    expect(wicket.bowlerName).toBe('Unknown bowler')
    expect(wicket.isWicket).toBe(true)
    expect(wicket.wicketType).toBe('caught')
  })

  it('rejects records that are not verified deliveries for the expected match', () => {
    expect(normalizeCricbuzzDelivery(delivery(), '999999')).toBeNull()
    expect(normalizeCricbuzzDelivery(delivery({ data_type: 'COMMENTARY' as 'DELIVERY' }))).toBeNull()
    expect(normalizeCricbuzzDelivery(delivery({ source_type: 'MANUAL' as 'CRICBUZZ' }))).toBeNull()
    expect(normalizeCricbuzzDelivery(delivery({ delivery_key: '' }))).toBeNull()
    expect(normalizeCricbuzzDelivery(delivery({ over: -1 }))).toBeNull()
  })
})

describe('Cricbuzz sync cadence', () => {
  it('uses the fast interval while a live match exists and idles otherwise', () => {
    expect(computeAutoSyncDelay({ liveCount: 0 })).toBe(env.CRICBUZZ_IDLE_SYNC_INTERVAL_MS)
    expect(computeAutoSyncDelay({ liveCount: 2 })).toBe(env.CRICBUZZ_SYNC_INTERVAL_MS)
  })
})

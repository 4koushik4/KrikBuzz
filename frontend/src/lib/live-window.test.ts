import { describe, expect, it } from 'vitest'
import { providerBackendMatchId, type CricketMatchUI } from './cricket-api'
import { compactLiveContext, deriveLiveWindow, oversForFormat, parseCricketScore, splitCricketOvers } from './live-window'

function liveUI(overrides: Partial<CricketMatchUI> = {}): CricketMatchUI {
  return {
    match_id: '179353',
    state: 'In Progress',
    status: 'Punjab Golden Fighters opt to bat',
    format: 'T20',
    series: 'Indian Softball Cricket League 2026',
    venue: 'Acharya Stadium, Bengaluru',
    teams: {
      team1: { name: 'Maharashtra Super Strikers', short: 'MSS' },
      team2: { name: 'Punjab Golden Fighters', short: 'PGF' },
    },
    current: {
      this_over_balls: ['4', '0', '4', '2', '3'],
      recent_overs_raw: '4 0 4 2 3',
      run_rate: 7.89,
      dot_balls_recent: 7,
      at_the_crease: [{ name: 'Ravinder Kumar', on_strike: true, runs: 22, balls: 16, strike_rate: 137.5 }],
      bowler: { name: 'Anurag Mishra', wickets: 0, runs: 13, overs: 0.5, economy: 15.6 },
    },
    innings: [
      {
        innings_id: 1,
        batting_team: 'Punjab Golden Fighters',
        short_name: 'PGF',
        score: '46/2',
        overs: 5.5,
        run_rate: 7.89,
        summary_counts: { fours: 5, sixes: 2, extras: 1, wides: 1, no_balls: 0, byes: 0, leg_byes: 0 },
        batting: [],
        bowling: [],
      },
    ],
    momentum: [
      { over: 'Ov 4', runs: 4 },
      { over: 'Ov 5', runs: 3 },
      { over: 'Ov 6', runs: 17 },
    ],
    commentary: Array.from({ length: 10 }).map((_, index) => ({
      over: null,
      innings_id: 1,
      team: 'PGF',
      event: 'BALL',
      text: `Ball ${index + 1}`,
      timestamp: null,
      batter: 'Ravinder Kumar',
      bowler: 'Anurag Mishra',
    })),
    ...overrides,
  }
}

describe('live-window helpers', () => {
  it('parses overs, scores and formats', () => {
    expect(splitCricketOvers(5.5)).toEqual({ completedOvers: 5, ballsIntoOver: 5, legalBalls: 35 })
    expect(parseCricketScore('46/2')).toEqual({ runs: 46, wickets: 2 })
    expect(oversForFormat('T20')).toBe(20)
    expect(oversForFormat('ODI')).toBe(50)
    expect(providerBackendMatchId('179353')).toBe('cb-179353')
    expect(providerBackendMatchId('cb-179353')).toBe('cb-179353')
    expect(providerBackendMatchId('demo')).toBe('demo')
  })

  it('locks the current over and opens the next over while it is in progress', () => {
    const window = deriveLiveWindow(liveUI())
    expect(window).not.toBeNull()
    expect(window).toMatchObject({
      state: 'live',
      innings: 1,
      teamShort: 'PGF',
      runs: 46,
      wickets: 2,
      completedOvers: 5,
      lockedOver: 5,
      openOver: 6,
      matchComplete: false,
      inningsBreak: false,
    })
    expect([...(window?.overRuns.entries() ?? [])]).toEqual([
      [3, 4],
      [4, 3],
      [5, 17],
    ])
  })

  it('opens the next over between overs and closes when the match is complete', () => {
    const between = deriveLiveWindow(
      liveUI({
        innings: [
          {
            innings_id: 1,
            batting_team: 'Punjab Golden Fighters',
            short_name: 'PGF',
            score: '63/2',
            overs: 6,
            run_rate: 10.5,
            summary_counts: { fours: 5, sixes: 2, extras: 1, wides: 1, no_balls: 0, byes: 0, leg_byes: 0 },
            batting: [],
            bowling: [],
          },
        ],
      }),
    )
    expect(between?.lockedOver).toBeNull()
    expect(between?.openOver).toBe(6)

    const complete = deriveLiveWindow(liveUI({ state: 'Complete' }))
    expect(complete?.state).toBe('completed')
    expect(complete?.matchComplete).toBe(true)
    expect(complete?.openOver).toBeNull()
  })

  it('builds a compact live context for Ask without dumping every commentary line', () => {
    const context = compactLiveContext(liveUI(), '179353')
    expect(context?.match_id).toBe('179353')
    expect(context?.commentary).toHaveLength(8)
    expect(context?.teams.team1.short).toBe('MSS')
    expect(compactLiveContext(null, '179353')).toBeUndefined()
  })
})

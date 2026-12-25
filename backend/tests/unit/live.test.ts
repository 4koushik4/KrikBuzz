import { describe, expect, it } from 'vitest'
import {
  canonicalProviderMatchId,
  computeLiveOverWindow,
  liveStateFromString,
  momentumOverRuns,
  normalizeLiveMatchContext,
  parseScore,
  sourceIdFromMatchId,
  splitOvers,
} from '../../src/services/provider/live'

function payload(overrides: Record<string, unknown> = {}) {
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
        batting: [{ name: 'Ravinder Kumar', runs: 22, balls: 16, fours: 2, sixes: 1, strike_rate: 137.5, how_out: null }],
        bowling: [{ name: 'Anurag Mishra', overs: 0.5, runs: 13, wickets: 0, economy: 15.6, maidens: 0, wides: 0, no_balls: 0 }],
      },
    ],
    momentum: [
      { over: 'Ov 4', runs: 4 },
      { over: 'Ov 5', runs: 3 },
      { over: 'Ov 6', runs: 17 },
    ],
    commentary: [
      { over: null, innings_id: 1, team: 'PGF', event: 'BALL', text: 'Anurag Mishra to Ravinder Kumar, 3 runs', timestamp: 1798207104433, batter: 'Ravinder Kumar', bowler: 'Anurag Mishra' },
    ],
    ...overrides,
  }
}

describe('live provider context helpers', () => {
  it('normalizes the live UI payload and maps ids', () => {
    const context = normalizeLiveMatchContext(payload(), '179353')
    expect(context).not.toBeNull()
    expect(context?.matchId).toBe('179353')
    expect(context?.teams.team2.name).toBe('Punjab Golden Fighters')
    expect(context?.current.atTheCrease[0]).toMatchObject({ name: 'Ravinder Kumar', onStrike: true, runs: 22 })
    expect(context?.innings[0]).toMatchObject({ inningsId: 1, runs: 46, wickets: 2, overs: 5.5 })
    expect(context?.momentum.map((entry) => entry.over)).toEqual([4, 5, 6])
    expect(normalizeLiveMatchContext(null)).toBeNull()
    expect(canonicalProviderMatchId('179353')).toBe('cb-179353')
    expect(canonicalProviderMatchId('cb-179353')).toBe('cb-179353')
    expect(canonicalProviderMatchId('demo')).toBe('demo')
    expect(sourceIdFromMatchId('cb-179353')).toBe('179353')
    expect(sourceIdFromMatchId('179353')).toBe('179353')
  })

  it('parses scores, overs and match states', () => {
    expect(parseScore('46/2')).toEqual({ runs: 46, wickets: 2 })
    expect(parseScore('138')).toEqual({ runs: 138, wickets: 0 })
    expect(splitOvers(5.5)).toEqual({ completedOvers: 5, ballsIntoOver: 5, legalBalls: 35 })
    expect(splitOvers(20)).toEqual({ completedOvers: 20, ballsIntoOver: 0, legalBalls: 120 })
    expect(liveStateFromString('In Progress')).toBe('live')
    expect(liveStateFromString('Complete')).toBe('completed')
    expect(liveStateFromString('Result')).toBe('completed')
    expect(liveStateFromString('Preview')).toBe('upcoming')
  })

  it('locks the current over and opens the next one while an over is in progress', () => {
    const context = normalizeLiveMatchContext(payload(), '179353')!
    const window = computeLiveOverWindow(context)
    expect(window.state).toBe('live')
    expect(window.innings).toBe(1)
    expect(window.teamShort).toBe('PGF')
    expect(window.runs).toBe(46)
    expect(window.wickets).toBe(2)
    expect(window.completedOvers).toBe(5)
    expect(window.ballsIntoOver).toBe(5)
    expect(window.lockedOver).toBe(5)
    expect(window.openOver).toBe(6)
    expect(window.matchComplete).toBe(false)
    expect(window.inningsBreak).toBe(false)
    expect([...momentumOverRuns(context).entries()]).toEqual([
      [3, 4],
      [4, 3],
      [5, 17],
    ])
  })

  it('opens the upcoming over between overs and closes predictions when the match ends', () => {
    const betweenOvers = normalizeLiveMatchContext(
      payload({
        innings: [{ innings_id: 1, short_name: 'PGF', score: '63/2', overs: 6, run_rate: 10.5 }],
      }),
      '179353',
    )!
    const between = computeLiveOverWindow(betweenOvers)
    expect(between.lockedOver).toBeNull()
    expect(between.openOver).toBe(6)

    const complete = normalizeLiveMatchContext(payload({ state: 'Complete' }), '179353')!
    const done = computeLiveOverWindow(complete)
    expect(done.state).toBe('completed')
    expect(done.matchComplete).toBe(true)
    expect(done.openOver).toBeNull()
    expect(done.lockedOver).toBeNull()
  })

  it('pauses predictions at the innings break', () => {
    const breakContext = normalizeLiveMatchContext(
      payload({
        state: 'In Progress',
        innings: [{ innings_id: 1, short_name: 'PGF', score: '120/6', overs: 20 }],
      }),
      '179353',
    )!
    const window = computeLiveOverWindow(breakContext)
    expect(window.inningsBreak).toBe(true)
    expect(window.openOver).toBeNull()
    expect(window.matchComplete).toBe(false)
  })
})

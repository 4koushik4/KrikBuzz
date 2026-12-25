import { describe, expect, it } from 'vitest'
import type { CricketMatchUI } from './cricket-api'
import { answerLiveQuestionLocal } from './live-ask'

function live(overrides: Partial<CricketMatchUI> = {}): CricketMatchUI {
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
        batting: [{ name: 'Ravinder Kumar', how_out: null, runs: 22, balls: 16, fours: 2, sixes: 1, strike_rate: 137.5 }],
        bowling: [],
      },
    ],
    momentum: [
      { over: 'Ov 4', runs: 4 },
      { over: 'Ov 5', runs: 3 },
      { over: 'Ov 6', runs: 17 },
    ],
    commentary: [
      {
        over: null,
        innings_id: 1,
        team: 'PGF',
        event: 'BALL',
        text: 'Anurag Mishra to Ravinder Kumar, 3 runs',
        timestamp: null,
        batter: 'Ravinder Kumar',
        bowler: 'Anurag Mishra',
      },
    ],
    ...overrides,
  }
}

describe('answerLiveQuestionLocal', () => {
  it('answers the live quick prompts from the match feed', () => {
    const ui = live()
    expect(answerLiveQuestionLocal('Who is at the crease?', ui)).toContain('Ravinder Kumar')
    expect(answerLiveQuestionLocal('Who is at the crease?', ui)).toContain('22 off 16')
    expect(answerLiveQuestionLocal('Current run rate breakdown', ui)).toContain('7.89')
    expect(answerLiveQuestionLocal('Summary of the last over', ui)).toContain('Ov 6 went for 17 runs')
    expect(answerLiveQuestionLocal('What is the current score?', ui)).toContain('PGF 46/2 (5.5 ov)')
    expect(answerLiveQuestionLocal('Who is the top scorer?', ui)).toContain('Ravinder Kumar')
  })

  it('answers target / result / upcoming questions without guessing', () => {
    const chase = live({
      innings: [
        { ...live().innings[0], innings_id: 1, short_name: 'MSS', batting_team: 'Maharashtra Super Strikers', score: '160/6', overs: 20 },
        { ...live().innings[0], innings_id: 2, short_name: 'PGF', batting_team: 'Punjab Golden Fighters', score: '80/3', overs: 10 },
      ],
    })
    expect(answerLiveQuestionLocal('What is the target?', chase)).toContain('need 81 runs from 60 balls')
    expect(answerLiveQuestionLocal('Who won?', live({ state: 'Complete', status: 'Punjab won by 5 wkts' }))).toBe(
      'Result: Punjab won by 5 wkts.',
    )
    expect(answerLiveQuestionLocal('Who won?', live({ state: 'Preview', status: '' }))).toContain('has not started')
  })

  it('returns null for questions it cannot ground in live data', () => {
    expect(answerLiveQuestionLocal('Who is the man of the match?', live())).toBeNull()
    expect(answerLiveQuestionLocal('Who is at the crease?', null)).toBeNull()
  })
})

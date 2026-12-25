import { describe, expect, it } from 'vitest'
import { situationLine } from './Scoreboard'
import { makeCard, makeScore, makeSnapshot } from '../../test/fixtures'

describe('situationLine', () => {
  it('introduces the match before the first ball', () => {
    const line = situationLine(makeSnapshot())
    expect(line).toBe('Batting first · Mumbai Mavericks open against Chennai Chargers. T6 showdown.')
  })

  it('describes the fielding side once the first innings is underway', () => {
    const line = situationLine(makeSnapshot({ progress: { matchStarted: true, runs: 12, legalBalls: 5 } }))
    expect(line).toBe('Batting first · Chennai Chargers are waiting in the field.')
  })

  it('shows the chase equation with target, balls left and required rate', () => {
    const line = situationLine(
      makeSnapshot({
        progress: {
          innings: 2,
          matchStarted: true,
          runs: 35,
          wickets: 1,
          legalBalls: 18,
          firstInnings: makeScore({ runs: 55 }),
        },
        firstInningsCard: makeCard({ score: makeScore({ runs: 55 }) }),
        scorecard: { battingTeam: { code: 'CC', name: 'Chennai Chargers' } },
      }),
    )
    expect(line).toBe('Chasing 56 · need 21 runs from 18 balls · RRR 7.00')
  })

  it('celebrates once the chase passes the target', () => {
    const line = situationLine(
      makeSnapshot({
        progress: {
          innings: 2,
          matchStarted: true,
          runs: 60,
          wickets: 3,
          legalBalls: 30,
          firstInnings: makeScore({ runs: 55 }),
        },
        scorecard: { battingTeam: { code: 'CC', name: 'Chennai Chargers' } },
      }),
    )
    expect(line).toBe('Chennai Chargers have passed the target of 56.')
  })

  it('summarises the innings break', () => {
    const line = situationLine(
      makeSnapshot({
        progress: {
          innings: 1,
          matchStarted: true,
          runs: 55,
          wickets: 6,
          legalBalls: 36,
          overs: '6.0',
          inningsComplete: true,
          inningsBreak: true,
        },
      }),
    )
    expect(line).toBe('Innings break · Mumbai Mavericks posted 55/6 in 6.0 overs. Chennai Chargers will chase 56.')
  })

  it('reports the three cycle-complete outcomes', () => {
    const firstInnings = makeScore({ runs: 55 })
    const base = {
      matchStarted: true,
      innings: 2,
      inningsComplete: true,
      cycleComplete: true,
      legalBalls: 36,
      overs: '6.0',
      firstInnings,
    }

    const chased = situationLine(
      makeSnapshot({
        progress: { ...base, runs: 58, wickets: 3 },
        scorecard: { battingTeam: { code: 'CC', name: 'Chennai Chargers' } },
      }),
    )
    expect(chased).toBe('Match complete · Chennai Chargers chased 56 with 7 wickets in hand.')

    const defended = situationLine(makeSnapshot({ progress: { ...base, runs: 50, wickets: 8 } }))
    expect(defended).toBe('Match complete · Mumbai Mavericks won by 5 runs.')

    const tied = situationLine(makeSnapshot({ progress: { ...base, runs: 55, wickets: 9 } }))
    expect(tied).toBe('Match complete · scores are level.')
  })
})

import { describe, expect, it } from 'vitest'
import {
  ballLabel,
  bucketForRuns,
  bucketPoints,
  calcRunRate,
  computeBattingCard,
  computeBowlingCard,
  computeInningsScore,
  computePartnerships,
  deriveProgress,
  formatOvers,
  generateOutcome,
  getPredictionWindow,
  inningsStartProgress,
  isInningsComplete,
  type BallRecord,
  type MatchMeta,
} from '../../src/services/cricket'
import { DEMO_MATCH } from '../../src/fixtures/demoMatch'

const META: MatchMeta = {
  id: 'test',
  teamA: DEMO_MATCH.teamA,
  teamB: DEMO_MATCH.teamB,
  teamAShort: DEMO_MATCH.teamAShort,
  teamBShort: DEMO_MATCH.teamBShort,
  totalOvers: 6,
  currentInnings: 1,
  currentCycle: 1,
  squadA: [...DEMO_MATCH.squadA],
  squadB: [...DEMO_MATCH.squadB],
}

interface BallOverrides extends Partial<BallRecord> {
  seq: number
}

function makeBall(overrides: BallOverrides): BallRecord {
  return {
    cycle: 1,
    innings: 1,
    overNumber: 0,
    ballNumber: 1,
    batterName: 'Arjun Rathore',
    nonStrikerName: 'Vihaan Malhotra',
    bowlerName: 'Naveen Pillai',
    batterRuns: 0,
    extras: 0,
    extraType: null,
    isLegal: true,
    isWicket: false,
    wicketType: null,
    ...overrides,
  }
}

/** Build a sequence of legal balls for one over from run values (W = wicket). */
function buildOver(
  startSeq: number,
  overNumber: number,
  values: Array<number | 'W' | 'wd' | 'nb'>,
  innings = 1,
): BallRecord[] {
  const balls: BallRecord[] = []
  let legalSlot = 1
  let seq = startSeq
  for (const value of values) {
    if (value === 'wd') {
      balls.push(
        makeBall({ seq, innings, overNumber, ballNumber: legalSlot, batterRuns: 0, extras: 1, extraType: 'wide', isLegal: false }),
      )
    } else if (value === 'nb') {
      balls.push(
        makeBall({ seq, innings, overNumber, ballNumber: legalSlot, batterRuns: 0, extras: 1, extraType: 'noball', isLegal: false }),
      )
    } else if (value === 'W') {
      balls.push(makeBall({ seq, innings, overNumber, ballNumber: legalSlot, isWicket: true, wicketType: 'bowled' }))
      legalSlot += 1
    } else {
      balls.push(makeBall({ seq, innings, overNumber, ballNumber: legalSlot, batterRuns: value }))
      legalSlot += 1
    }
    seq += 1
  }
  return balls
}

describe('scoring primitives', () => {
  it('formats overs as O.B and clamps partial overs', () => {
    expect(formatOvers(0)).toBe('0.0')
    expect(formatOvers(5)).toBe('0.5')
    expect(formatOvers(6)).toBe('1.0')
    expect(formatOvers(35)).toBe('5.5')
  })

  it('calculates run rate from legal balls and guards division by zero', () => {
    expect(calcRunRate(0, 0)).toBe(0)
    expect(calcRunRate(55, 36)).toBeCloseTo(9.17, 2)
    expect(calcRunRate(12, 5)).toBeCloseTo(14.4, 2)
  })

  it('counts runs, wickets, legal balls, boundaries, dots and extras', () => {
    const balls = [
      ...buildOver(1, 0, ['wd', 4, 0, 'W', 'nb', 1, 6, 2]),
    ]
    const score = computeInningsScore(balls)
    // 1(wide) + 4 + 0 + 0 + 1(no-ball) + 1 + 6 + 2 = 15
    expect(score.runs).toBe(15)
    expect(score.wickets).toBe(1)
    expect(score.legalBalls).toBe(6)
    expect(score.overs).toBe('1.0')
    expect(score.fours).toBe(1)
    expect(score.sixes).toBe(1)
    expect(score.extras).toEqual({ total: 2, wides: 1, noballs: 1 })
    // Dots: the legal 0 and the wicket ball (not a dot: wicket) => only 1 dot
    expect(score.dotBalls).toBe(1)
  })

  it('ends an innings at 10 wickets or when the over quota is bowled', () => {
    const empty = computeInningsScore([])
    expect(isInningsComplete(empty, 6)).toBe(false)
    expect(isInningsComplete({ ...empty, wickets: 10 }, 6)).toBe(true)
    expect(isInningsComplete({ ...empty, legalBalls: 35 }, 6)).toBe(false)
    expect(isInningsComplete({ ...empty, legalBalls: 36 }, 6)).toBe(true)
  })
})

describe('deriveProgress', () => {
  it('starts a fresh innings with the openers and first bowler', () => {
    const progress = deriveProgress(META, [])
    expect(progress.innings).toBe(1)
    expect(progress.striker).toBe(DEMO_MATCH.squadA[0].name)
    expect(progress.nonStriker).toBe(DEMO_MATCH.squadA[1].name)
    expect(progress.nextBowler).toBe('Siddharth Rao')
    expect(progress.overNumber).toBe(0)
    expect(progress.ballNumber).toBe(1)
    expect(progress.matchStarted).toBe(false)
    expect(progress.inningsBreak).toBe(false)
  })

  it('keeps the strike on a dot ball and swaps it after an odd run', () => {
    const dot = deriveProgress(META, [makeBall({ seq: 1, batterRuns: 0 })])
    expect(dot.striker).toBe('Arjun Rathore')
    expect(dot.nonStriker).toBe('Vihaan Malhotra')

    const single = deriveProgress(META, [makeBall({ seq: 1, batterRuns: 1 })])
    expect(single.striker).toBe('Vihaan Malhotra')
    expect(single.nonStriker).toBe('Arjun Rathore')
    expect(single.ballNumber).toBe(2)
  })

  it('does not rotate strike on a wide and keeps the same ball slot', () => {
    const progress = deriveProgress(META, [
      makeBall({ seq: 1, batterRuns: 0, extras: 1, extraType: 'wide', isLegal: false }),
    ])
    expect(progress.legalBalls).toBe(0)
    expect(progress.runs).toBe(1)
    expect(progress.striker).toBe('Arjun Rathore')
    expect(progress.ballNumber).toBe(1)
    expect(progress.overNumber).toBe(0)
  })

  it('brings in the next batter after a wicket', () => {
    const progress = deriveProgress(META, [makeBall({ seq: 1, isWicket: true, wicketType: 'bowled' })])
    expect(progress.wickets).toBe(1)
    expect(progress.striker).toBe(DEMO_MATCH.squadA[2].name)
    expect(progress.nonStriker).toBe('Vihaan Malhotra')
  })

  it('swaps ends at the end of an over and moves to the next bowler', () => {
    const balls = buildOver(1, 0, [0, 0, 0, 0, 0, 1]) // last ball single then over ends: double swap
    const progress = deriveProgress(META, balls)
    expect(progress.overNumber).toBe(1)
    expect(progress.ballNumber).toBe(1)
    expect(progress.striker).toBe('Arjun Rathore')
    expect(progress.nonStriker).toBe('Vihaan Malhotra')
    expect(progress.nextBowler).toBe('Tejas Kamath')
  })

  it('marks the innings break after innings one is complete', () => {
    const balls: BallRecord[] = []
    for (let over = 0; over < 6; over += 1) balls.push(...buildOver(over * 6 + 1, over, [1, 1, 1, 1, 1, 1], 1))
    const progress = deriveProgress(META, balls)
    expect(progress.inningsComplete).toBe(true)
    expect(progress.inningsBreak).toBe(true)
    expect(progress.cycleComplete).toBe(false)
    expect(progress.striker).toBeNull()
    expect(progress.runs).toBe(36)
  })

  it('marks the cycle complete after both innings', () => {
    const balls: BallRecord[] = []
    let seq = 1
    for (let over = 0; over < 6; over += 1) {
      balls.push(...buildOver(seq, over, [0, 0, 0, 0, 0, 0], 1))
      seq += 6
    }
    for (let over = 0; over < 6; over += 1) {
      balls.push(...buildOver(seq, over, [2, 0, 0, 0, 0, 0], 2))
      seq += 6
    }
    const progress = deriveProgress(META, balls)
    expect(progress.cycleComplete).toBe(true)
    expect(progress.inningsBreak).toBe(false)
    expect(progress.target).toBe(1)
    expect(progress.firstInnings?.runs).toBe(0)
  })
})

describe('getPredictionWindow', () => {
  const interval = 4000

  it('opens over 0 before the first ball', () => {
    const window = getPredictionWindow(deriveProgress(META, []), 6, interval)
    expect(window).toMatchObject({ openOver: 0, lockedOver: null, inningsBreak: false, cycleComplete: false })
  })

  it('opens the next over and locks the one in progress', () => {
    const progress = deriveProgress(META, [makeBall({ seq: 1, batterRuns: 1 })])
    const window = getPredictionWindow(progress, 6, interval)
    expect(window.openOver).toBe(1)
    expect(window.lockedOver).toBe(0)
    expect(window.secondsUntilLock).toBe(5 * 4)
  })

  it('keeps the upcoming over open at the over boundary, then locks it once its first ball is bowled', () => {
    const boundary = deriveProgress(META, buildOver(1, 0, [0, 0, 0, 0, 0, 0]))
    expect(boundary.nextBallStartsOver).toBe(true)
    expect(getPredictionWindow(boundary, 6, interval)).toMatchObject({ openOver: 1, lockedOver: null, secondsUntilLock: 4 })

    const afterWide = deriveProgress(META, [
      ...buildOver(1, 0, [0, 0, 0, 0, 0, 0]),
      makeBall({ seq: 7, overNumber: 1, ballNumber: 1, extras: 1, extraType: 'wide', isLegal: false }),
    ])
    expect(afterWide.nextBallStartsOver).toBe(false)
    expect(getPredictionWindow(afterWide, 6, interval)).toMatchObject({ openOver: 2, lockedOver: 1 })
  })

  it('offers no open over after the final over of an innings', () => {
    const balls: BallRecord[] = []
    for (let over = 0; over < 5; over += 1) balls.push(...buildOver(over * 6 + 1, over, [0, 0, 0, 0, 0, 0]))
    balls.push(...buildOver(31, 5, [0, 0, 0, 0, 0, 0]))
    const window = getPredictionWindow(deriveProgress(META, balls), 6, interval)
    expect(window).toMatchObject({ inningsBreak: true, openOver: null, lockedOver: null })
  })

  it('returns a fresh window for innings two', () => {
    const balls: BallRecord[] = []
    for (let over = 0; over < 6; over += 1) balls.push(...buildOver(over * 6 + 1, over, [0, 0, 0, 0, 0, 0], 1))
    const progress = inningsStartProgress(META, 2, balls)
    const window = getPredictionWindow(progress, 6, interval)
    expect(window).toMatchObject({ innings: 2, openOver: 0, lockedOver: null, inningsBreak: false })
  })
})

describe('scorecard builders', () => {
  it('builds batting rows with statuses and dismissals', () => {
    const balls: BallRecord[] = [
      makeBall({ seq: 1, batterRuns: 4 }),
      makeBall({ seq: 2, batterName: 'Vihaan Malhotra', nonStrikerName: 'Arjun Rathore', batterRuns: 1 }),
      makeBall({ seq: 3, batterRuns: 0, isWicket: true, wicketType: 'caught', bowlerName: 'Naveen Pillai' }),
    ]
    const card = computeBattingCard(balls, META.squadA, ['Ishaan Varma', 'Pranav Nair'])
    const arjun = card.find((row) => row.name === 'Arjun Rathore')!
    const vihaan = card.find((row) => row.name === 'Vihaan Malhotra')!
    const kabir = card.find((row) => row.name === 'Kabir Deshpande')!
    expect(arjun).toMatchObject({ runs: 4, balls: 2, fours: 1, status: 'out', dismissal: 'c & b Naveen Pillai' })
    expect(vihaan).toMatchObject({ runs: 1, balls: 1, status: 'not-out', strikeRate: 100 })
    expect(card.filter((row) => row.status === 'yet-to-bat')).toHaveLength(9)
    expect(kabir.status).toBe('yet-to-bat')
  })

  it('keeps batters at the crease marked as batting even with zero balls faced', () => {
    const card = computeBattingCard([], META.squadA, ['Arjun Rathore', 'Vihaan Malhotra'])
    expect(card.find((row) => row.name === 'Arjun Rathore')!.status).toBe('batting')
    expect(card.find((row) => row.name === 'Vihaan Malhotra')!.status).toBe('batting')
    expect(card.find((row) => row.name === 'Kabir Deshpande')!.status).toBe('yet-to-bat')
  })

  it('excludes wides from balls faced and counts them against the bowler', () => {
    const card = computeBattingCard(
      [makeBall({ seq: 1, batterRuns: 0, extras: 1, extraType: 'wide', isLegal: false })],
      META.squadA,
      ['Arjun Rathore', 'Vihaan Malhotra'],
    )
    const arjun = card.find((row) => row.name === 'Arjun Rathore')!
    expect(arjun.balls).toBe(0)
    expect(arjun.runs).toBe(0)
  })

  it('builds bowling rows with overs, runs conceded, wickets and economy', () => {
    const balls: BallRecord[] = [
      ...buildOver(1, 0, [4, 0, 'wd', 1, 0, 2, 0]).map((ball) => ({ ...ball, bowlerName: 'Naveen Pillai' })),
    ]
    const card = computeBowlingCard(balls, META.squadB)
    const naveen = card.find((row) => row.name === 'Naveen Pillai')!
    // Runs: 4 + 1(wide) + 1 + 2 = 8, legal balls 6
    expect(naveen).toMatchObject({ overs: '1.0', legalBalls: 6, runsConceded: 8, wickets: 0, economy: 8, wides: 1 })
    expect(card.find((row) => row.name === 'Varun Balaji')).toBeUndefined()
  })

  it('computes partnerships split by wickets', () => {
    const balls: BallRecord[] = [
      makeBall({ seq: 1, batterRuns: 4 }),
      makeBall({ seq: 2, batterRuns: 2 }),
      makeBall({ seq: 3, batterRuns: 0, isWicket: true, wicketType: 'bowled' }),
      makeBall({ seq: 4, batterName: 'Kabir Deshpande', batterRuns: 6 }),
    ]
    const partnerships = computePartnerships(balls)
    expect(partnerships).toHaveLength(2)
    expect(partnerships[0]).toMatchObject({ runs: 6, balls: 3, unbroken: false })
    expect(partnerships[1]).toMatchObject({ runs: 6, balls: 1, unbroken: true })
  })
})

describe('prediction scoring', () => {
  it('maps over totals to buckets with inclusive boundaries', () => {
    expect(bucketForRuns(0)).toBe('0-5')
    expect(bucketForRuns(5)).toBe('0-5')
    expect(bucketForRuns(6)).toBe('6-10')
    expect(bucketForRuns(10)).toBe('6-10')
    expect(bucketForRuns(11)).toBe('11+')
    expect(bucketForRuns(36)).toBe('11+')
  })

  it('awards 10 for an exact bucket, 3 for a neighbour and 0 otherwise', () => {
    expect(bucketPoints('6-10', '6-10')).toBe(10)
    expect(bucketPoints('0-5', '6-10')).toBe(3)
    expect(bucketPoints('6-10', '11+')).toBe(3)
    expect(bucketPoints('0-5', '11+')).toBe(0)
    expect(bucketPoints('bogus', '11+')).toBe(0)
  })
})

describe('outcome labels and generation', () => {
  it('labels deliveries for the recent-overs strip', () => {
    expect(ballLabel({ batterRuns: 4, extras: 0, extraType: null, isWicket: false })).toBe('4')
    expect(ballLabel({ batterRuns: 0, extras: 0, extraType: null, isWicket: true })).toBe('W')
    expect(ballLabel({ batterRuns: 0, extras: 1, extraType: 'wide', isWicket: false })).toBe('wd')
    expect(ballLabel({ batterRuns: 0, extras: 1, extraType: 'noball', isWicket: false })).toBe('nb')
    expect(ballLabel({ batterRuns: 4, extras: 1, extraType: 'noball', isWicket: false })).toBe('nb+4')
  })

  it('produces the requested forced outcome exactly', () => {
    expect(generateOutcome('wide')).toMatchObject({ extras: 1, extraType: 'wide', isLegal: false, isWicket: false })
    expect(generateOutcome('noball-four')).toMatchObject({ batterRuns: 4, extras: 1, extraType: 'noball', isLegal: false })
    expect(generateOutcome('wicket')).toMatchObject({ isWicket: true, isLegal: true, batterRuns: 0 })
    expect(generateOutcome('six')).toMatchObject({ batterRuns: 6, isLegal: true, isWicket: false })
  })

  it('never produces illegal run values when unforced', () => {
    for (let index = 0; index < 500; index += 1) {
      const outcome = generateOutcome()
      expect([0, 1, 2, 3, 4, 6]).toContain(outcome.batterRuns)
      if (outcome.extraType === 'wide') expect(outcome.batterRuns).toBe(0)
      if (outcome.isWicket) expect(outcome.isLegal).toBe(true)
    }
  })
})

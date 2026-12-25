import type {
  InningsCard,
  InningsScore,
  LiveProgress,
  MatchSnapshot,
  PredictionWindow,
  SerializedBall,
} from '../lib/types'

export function makeBall(overrides: Partial<SerializedBall> & { seq: number }): SerializedBall {
  const runs = overrides.runs ?? overrides.batterRuns ?? 0
  return {
    id: `ball-${overrides.seq}`,
    cycle: 1,
    innings: 1,
    over: 0,
    ball: 1,
    runs,
    batterRuns: runs,
    extras: 0,
    extraType: null,
    isLegal: true,
    wicket: false,
    wicketType: null,
    type: 'normal',
    label: String(runs),
    batter: 'Arjun Rathore',
    nonStriker: 'Vihaan Malhotra',
    bowler: 'Siddharth Rao',
    commentary: null,
    commentarySource: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

export function makeScore(overrides: Partial<InningsScore> = {}): InningsScore {
  return {
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    fours: 0,
    sixes: 0,
    dotBalls: 0,
    boundaries: 0,
    extras: { total: 0, wides: 0, noballs: 0 },
    ...overrides,
  }
}

export function makeProgress(overrides: Partial<LiveProgress> = {}): LiveProgress {
  return {
    cycle: 1,
    innings: 1,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    striker: 'Arjun Rathore',
    nonStriker: 'Vihaan Malhotra',
    nextBowler: 'Siddharth Rao',
    lastBatter: null,
    lastBowler: null,
    overNumber: 0,
    ballNumber: 1,
    nextBallStartsOver: true,
    inningsComplete: false,
    inningsBreak: false,
    cycleComplete: false,
    matchStarted: false,
    target: null,
    firstInnings: null,
    ...overrides,
  }
}

export function makeCard(overrides: Partial<InningsCard> = {}): InningsCard {
  return {
    score: makeScore(),
    battingTeam: { code: 'MM', name: 'Mumbai Mavericks' },
    batting: [],
    bowling: [],
    ...overrides,
  }
}

export function makeWindow(overrides: Partial<PredictionWindow> = {}): PredictionWindow {
  return {
    innings: 1,
    openOver: 0,
    lockedOver: null,
    secondsUntilLock: 4,
    inningsBreak: false,
    cycleComplete: false,
    ...overrides,
  }
}

export function makeSnapshot(
  overrides: {
    progress?: Partial<LiveProgress>
    predictionWindow?: Partial<PredictionWindow>
    scorecard?: Partial<InningsCard>
    firstInningsCard?: InningsCard | null
    recentBalls?: SerializedBall[]
    commentary?: SerializedBall[]
    match?: Partial<MatchSnapshot['match']>
    lastSeq?: number
  } = {},
): MatchSnapshot {
  const progress = makeProgress(overrides.progress)
  return {
    kind: 'demo',
    match: {
      id: 'demo',
      internalMatchId: 'demo',
      sourceType: 'SIMULATOR',
      sourceMatchId: null,
      dataType: 'DELIVERY',
      lastSyncedAt: '2026-01-01T00:00:00.000Z',
      dataFreshness: 3,
      name: 'Krikbuzz Blast',
      teamA: 'Mumbai Mavericks',
      teamB: 'Chennai Chargers',
      teamAShort: 'MM',
      teamBShort: 'CC',
      venue: 'Wankhede Stadium, Mumbai',
      status: 'live',
      totalOvers: 6,
      currentInnings: progress.innings,
      currentCycle: progress.cycle,
      squads: { A: [], B: [] },
      ...overrides.match,
    },
    progress,
    scorecard: makeCard(overrides.scorecard),
    firstInningsCard: overrides.firstInningsCard ?? null,
    recentBalls: overrides.recentBalls ?? [],
    commentary: overrides.commentary ?? [],
    overAggregates: [],
    predictionWindow: makeWindow(overrides.predictionWindow),
    summaries: [],
    lastSeq: overrides.lastSeq ?? 0,
    serverTime: '2026-01-01T00:00:00.000Z',
  }
}

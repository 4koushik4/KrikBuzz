/**
 * Krikbuzz cricket engine.
 *
 * Pure functions only: every statistic is derived from persisted ball rows using
 * one consistent scoring model. Nothing here touches the database or network so
 * the whole engine is unit-testable and shared by the API, the simulator and
 * the AI grounding layer.
 *
 * Scoring model
 * - runs of a delivery        = batterRuns + extras
 * - wide                      = 1 extra run, illegal delivery, no ball faced
 * - no-ball                   = 1 extra run, illegal delivery, batter can also score off the bat
 * - over number               = 0-based over index the delivery belongs to
 * - ball number               = 1..6, the legal ball this delivery is / leads up to
 * - overs                     = legal deliveries / 6, shown as "O.B"
 * - run rate                  = runs / legal deliveries * 6
 * - wickets                   = count of wicket deliveries (bowled, caught, lbw, stumped)
 * - innings ends              = all out (10 wickets) or the over quota is bowled
 */

export type ExtraTypeValue = 'wide' | 'noball'
export type PlayerRole = 'batter' | 'allrounder' | 'bowler'

export interface SquadPlayer {
  name: string
  role: PlayerRole
}

export interface BallRecord {
  seq: number
  cycle: number
  innings: number
  overNumber: number
  ballNumber: number
  batterName: string
  nonStrikerName: string
  bowlerName: string
  batterRuns: number
  extras: number
  extraType: ExtraTypeValue | null
  isLegal: boolean
  isWicket: boolean
  wicketType: string | null
}

export interface MatchMeta {
  id: string
  teamA: string
  teamB: string
  teamAShort: string
  teamBShort: string
  totalOvers: number
  currentInnings: number
  currentCycle: number
  squadA: SquadPlayer[]
  squadB: SquadPlayer[]
}

export const MAX_WICKETS = 10

export const PREDICTION_BUCKETS = ['0-5', '6-10', '11+'] as const
export type PredictionBucket = (typeof PREDICTION_BUCKETS)[number]

export function round2(value: number): number {
  return Math.round(value * 100) / 100
}

export function deliveryRuns(ball: Pick<BallRecord, 'batterRuns' | 'extras'>): number {
  return ball.batterRuns + ball.extras
}

export function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`
}

export function oversNumber(legalBalls: number): number {
  return Number(formatOvers(legalBalls))
}

export function calcRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0
  return round2((runs / legalBalls) * 6)
}

export function isLegalDeliveryWicket(ball: Pick<BallRecord, 'isWicket'>): boolean {
  return ball.isWicket
}

export interface InningsScore {
  runs: number
  wickets: number
  legalBalls: number
  overs: string
  runRate: number
  fours: number
  sixes: number
  dotBalls: number
  boundaries: number
  extras: { total: number; wides: number; noballs: number }
}

export function computeInningsScore(balls: BallRecord[]): InningsScore {
  let runs = 0
  let wickets = 0
  let legalBalls = 0
  let fours = 0
  let sixes = 0
  let dotBalls = 0
  let wides = 0
  let noballs = 0
  let extras = 0

  for (const ball of balls) {
    runs += deliveryRuns(ball)
    extras += ball.extras
    if (ball.isLegal) legalBalls += 1
    if (ball.isWicket) wickets += 1
    if (ball.batterRuns === 4) fours += 1
    if (ball.batterRuns === 6) sixes += 1
    if (ball.isLegal && !ball.isWicket && deliveryRuns(ball) === 0) dotBalls += 1
    if (ball.extraType === 'wide') wides += ball.extras
    if (ball.extraType === 'noball') noballs += ball.extras
  }

  return {
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calcRunRate(runs, legalBalls),
    fours,
    sixes,
    dotBalls,
    boundaries: fours + sixes,
    extras: { total: extras, wides, noballs },
  }
}

export function isInningsComplete(score: InningsScore, totalOvers: number): boolean {
  return score.wickets >= MAX_WICKETS || score.legalBalls >= totalOvers * 6
}

export function squadForTeam(match: Pick<MatchMeta, 'squadA' | 'squadB'>, battingTeam: 'A' | 'B'): SquadPlayer[] {
  return battingTeam === 'A' ? match.squadA : match.squadB
}

export function teamForInnings(innings: number): 'A' | 'B' {
  return innings % 2 === 1 ? 'A' : 'B'
}

export function bowlingSquadForInnings(match: Pick<MatchMeta, 'squadA' | 'squadB'>, innings: number): SquadPlayer[] {
  return teamForInnings(innings) === 'A' ? match.squadB : match.squadA
}

export function pickBowler(match: Pick<MatchMeta, 'squadA' | 'squadB'>, innings: number, overIndex: number): SquadPlayer {
  const squad = bowlingSquadForInnings(match, innings)
  const bowlers = squad.filter((player) => player.role !== 'batter')
  const pool = bowlers.length > 0 ? bowlers : squad
  return pool[overIndex % pool.length]
}

export interface LiveProgress {
  cycle: number
  innings: number
  /** Runs/wickets/overs for the innings currently in progress (or just finished). */
  runs: number
  wickets: number
  legalBalls: number
  overs: string
  runRate: number
  /** Batters at the crease for the next delivery (null once the innings is over). */
  striker: string | null
  nonStriker: string | null
  /** Bowler who will bowl the next delivery. */
  nextBowler: string | null
  /** Batter/bowler of the most recent delivery. */
  lastBatter: string | null
  lastBowler: string | null
  /** 0-based over the next delivery belongs to. */
  overNumber: number
  /** 1..6 legal-ball slot of the next delivery. */
  ballNumber: number
  /** True when the next delivery is the first ball of a fresh over (none of its balls bowled yet). */
  nextBallStartsOver: boolean
  inningsComplete: boolean
  /** Innings 1 finished, innings 2 has not started yet. */
  inningsBreak: boolean
  /** Both innings finished; a new cycle will start. */
  cycleComplete: boolean
  matchStarted: boolean
  target: number | null
  firstInnings: InningsScore | null
}

export function deriveProgress(match: MatchMeta, cycleBalls: BallRecord[]): LiveProgress {
  const firstInningsBalls = cycleBalls.filter((ball) => ball.innings === 1)
  const firstInnings = firstInningsBalls.length > 0 ? computeInningsScore(firstInningsBalls) : null
  const empty: InningsScore = computeInningsScore([])

  if (cycleBalls.length === 0) {
    const batting = match.squadA
    return {
      cycle: match.currentCycle,
      innings: 1,
      ...scoreFields(empty),
      striker: batting[0]?.name ?? null,
      nonStriker: batting[1]?.name ?? null,
      nextBowler: pickBowler(match, 1, 0).name,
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
    }
  }

  const last = cycleBalls[cycleBalls.length - 1]
  const inningsBalls = cycleBalls.filter((ball) => ball.innings === last.innings)
  const score = computeInningsScore(inningsBalls)
  const complete = isInningsComplete(score, match.totalOvers)
  const battingSquad = squadForTeam(match, teamForInnings(last.innings))
  const overNumber = last.overNumber
  const legalInOver = inningsBalls.filter((ball) => ball.overNumber === overNumber && ball.isLegal).length
  const overComplete = last.isLegal && legalInOver >= 6
  const nextOver = overComplete ? overNumber + 1 : overNumber
  const legalInNextOver = overComplete ? 0 : legalInOver
  const target = last.innings === 2 && firstInnings ? firstInnings.runs + 1 : null

  if (complete) {
    const inningsOneDone = last.innings === 1
    return {
      cycle: match.currentCycle,
      innings: last.innings,
      ...scoreFields(score),
      striker: null,
      nonStriker: null,
      nextBowler: null,
      lastBatter: last.batterName,
      lastBowler: last.bowlerName,
      overNumber: nextOver,
      ballNumber: 1,
      nextBallStartsOver: true,
      inningsComplete: true,
      inningsBreak: inningsOneDone,
      cycleComplete: last.innings === 2,
      matchStarted: true,
      target,
      firstInnings,
    }
  }

  // Strike at the end of the last delivery.
  let striker = last.batterName
  let nonStriker = last.nonStrikerName
  const ran = last.extraType !== 'wide' && last.batterRuns % 2 === 1

  if (last.isWicket) {
    // Next batter in the order comes in at the striker's end.
    const nextBatter = battingSquad[score.wickets + 1]
    striker = nextBatter?.name ?? striker
  } else if (ran) {
    ;[striker, nonStriker] = [nonStriker, striker]
  }
  if (overComplete) {
    ;[striker, nonStriker] = [nonStriker, striker]
  }

  const nextBowler = overComplete ? pickBowler(match, last.innings, nextOver).name : last.bowlerName

  return {
    cycle: match.currentCycle,
    innings: last.innings,
    ...scoreFields(score),
    striker,
    nonStriker,
    nextBowler,
    lastBatter: last.batterName,
    lastBowler: last.bowlerName,
    overNumber: nextOver,
    ballNumber: legalInNextOver + 1,
    nextBallStartsOver: overComplete,
    inningsComplete: false,
    inningsBreak: false,
    cycleComplete: false,
    matchStarted: true,
    target,
    firstInnings,
  }
}

/** Progress object for the first delivery of a fresh innings (match start or start of the chase). */
export function inningsStartProgress(match: MatchMeta, innings: number, cycleBalls: BallRecord[]): LiveProgress {
  const firstInningsBalls = cycleBalls.filter((ball) => ball.innings === 1)
  const firstInnings = firstInningsBalls.length > 0 ? computeInningsScore(firstInningsBalls) : null
  const batting = squadForTeam(match, teamForInnings(innings))
  return {
    cycle: match.currentCycle,
    innings,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    striker: batting[0]?.name ?? null,
    nonStriker: batting[1]?.name ?? null,
    nextBowler: pickBowler(match, innings, 0).name,
    lastBatter: null,
    lastBowler: null,
    overNumber: 0,
    ballNumber: 1,
    nextBallStartsOver: true,
    inningsComplete: false,
    inningsBreak: false,
    cycleComplete: false,
    matchStarted: false,
    target: innings === 2 && firstInnings ? firstInnings.runs + 1 : null,
    firstInnings,
  }
}

function scoreFields(score: InningsScore) {
  return {
    runs: score.runs,
    wickets: score.wickets,
    legalBalls: score.legalBalls,
    overs: score.overs,
    runRate: score.runRate,
  }
}

export interface PredictionWindow {
  innings: number
  /** Over index whose predictions are currently accepted, null when none. */
  openOver: number | null
  /** Over currently being bowled (its predictions are locked), null if between overs. */
  lockedOver: number | null
  /** Estimate of seconds until the open prediction window closes. */
  secondsUntilLock: number | null
  inningsBreak: boolean
  cycleComplete: boolean
}

export function getPredictionWindow(progress: LiveProgress, totalOvers: number, intervalMs: number): PredictionWindow {
  if (progress.cycleComplete) {
    return { innings: progress.innings, openOver: null, lockedOver: null, secondsUntilLock: null, inningsBreak: false, cycleComplete: true }
  }
  if (progress.inningsBreak) {
    return { innings: progress.innings, openOver: null, lockedOver: null, secondsUntilLock: null, inningsBreak: true, cycleComplete: false }
  }
  const completedOvers = Math.floor(progress.legalBalls / 6)
  const inningsInProgress = progress.legalBalls > 0 || progress.lastBatter !== null
  if (!inningsInProgress) {
    // Fresh innings (or match start): over 0 is open until its first ball.
    return {
      innings: progress.innings,
      openOver: 0,
      lockedOver: null,
      secondsUntilLock: Math.round(intervalMs / 1000),
      inningsBreak: false,
      cycleComplete: false,
    }
  }
  if (progress.nextBallStartsOver) {
    // Between overs: the upcoming over is still open until its first delivery.
    const openOver = completedOvers < totalOvers ? completedOvers : null
    return {
      innings: progress.innings,
      openOver,
      lockedOver: null,
      secondsUntilLock: openOver === null ? null : Math.round(intervalMs / 1000),
      inningsBreak: false,
      cycleComplete: false,
    }
  }
  // An over is in progress: its prediction is locked and the following over is open.
  const legalInCurrentOver = progress.legalBalls % 6
  const openOver = completedOvers + 1 < totalOvers ? completedOvers + 1 : null
  return {
    innings: progress.innings,
    openOver,
    lockedOver: completedOvers,
    secondsUntilLock: openOver === null ? null : Math.max(1, (6 - legalInCurrentOver) * Math.round(intervalMs / 1000)),
    inningsBreak: false,
    cycleComplete: false,
  }
}

/* ------------------------------------------------------------------ */
/* Scorecard                                                           */
/* ------------------------------------------------------------------ */

export interface BattingRow {
  name: string
  runs: number
  balls: number
  fours: number
  sixes: number
  strikeRate: number
  out: boolean
  dismissal: string | null
  status: 'batting' | 'out' | 'not-out' | 'yet-to-bat'
}

export interface BowlingRow {
  name: string
  overs: string
  legalBalls: number
  runsConceded: number
  wickets: number
  economy: number
  wides: number
  noballs: number
}

export function dismissalText(wicketType: string | null, bowlerName: string): string {
  switch (wicketType) {
    case 'bowled':
      return `b ${bowlerName}`
    case 'caught':
      return `c & b ${bowlerName}`
    case 'lbw':
      return `lbw b ${bowlerName}`
    case 'stumped':
      return `st b ${bowlerName}`
    default:
      return `b ${bowlerName}`
  }
}

export function computeBattingCard(
  inningsBalls: BallRecord[],
  squad: SquadPlayer[],
  atCrease: Array<string | null | undefined>,
): BattingRow[] {
  const crease = new Set(atCrease.filter((name): name is string => Boolean(name)))
  return squad.map((player) => {
    const own = inningsBalls.filter((ball) => ball.batterName === player.name)
    const runs = own.reduce((sum, ball) => sum + ball.batterRuns, 0)
    const balls = own.filter((ball) => ball.extraType !== 'wide').length
    const fours = own.filter((ball) => ball.batterRuns === 4).length
    const sixes = own.filter((ball) => ball.batterRuns === 6).length
    const wicketBall = own.find((ball) => ball.isWicket)
    const out = Boolean(wicketBall)
    const batted = own.length > 0 || crease.has(player.name)

    let status: BattingRow['status'] = 'yet-to-bat'
    if (out) status = 'out'
    else if (crease.has(player.name)) status = 'batting'
    else if (batted) status = 'not-out'

    return {
      name: player.name,
      runs,
      balls,
      fours,
      sixes,
      strikeRate: balls > 0 ? round2((runs / balls) * 100) : 0,
      out,
      dismissal: wicketBall ? dismissalText(wicketBall.wicketType, wicketBall.bowlerName) : null,
      status,
    }
  })
}

export function computeBowlingCard(inningsBalls: BallRecord[], bowlingSquad: SquadPlayer[]): BowlingRow[] {
  const bowlers = bowlingSquad.filter((player) => player.role !== 'batter' || inningsBalls.some((ball) => ball.bowlerName === player.name))
  return bowlers
    .map((player) => {
      const own = inningsBalls.filter((ball) => ball.bowlerName === player.name)
      const legalBalls = own.filter((ball) => ball.isLegal).length
      const runsConceded = own.reduce((sum, ball) => sum + ball.batterRuns + (ball.extraType ? ball.extras : 0), 0)
      const wickets = own.filter((ball) => ball.isWicket).length
      return {
        name: player.name,
        overs: formatOvers(legalBalls),
        legalBalls,
        runsConceded,
        wickets,
        economy: legalBalls > 0 ? round2(runsConceded / (legalBalls / 6)) : 0,
        wides: own.filter((ball) => ball.extraType === 'wide').reduce((sum, ball) => sum + ball.extras, 0),
        noballs: own.filter((ball) => ball.extraType === 'noball').reduce((sum, ball) => sum + ball.extras, 0),
      }
    })
    .filter((row) => row.legalBalls > 0 || row.runsConceded > 0)
}

export interface Partnership {
  wicketNumber: number
  batters: [string, string]
  runs: number
  balls: number
  unbroken: boolean
}

export function computePartnerships(inningsBalls: BallRecord[]): Partnership[] {
  const partnerships: Partnership[] = []
  let runs = 0
  let balls = 0
  let batters: [string, string] = [inningsBalls[0]?.batterName ?? '', inningsBalls[0]?.nonStrikerName ?? '']

  for (const ball of inningsBalls) {
    runs += deliveryRuns(ball)
    if (ball.isLegal) balls += 1
    if (ball.isWicket) {
      partnerships.push({ wicketNumber: partnerships.length + 1, batters, runs, balls, unbroken: false })
      runs = 0
      balls = 0
      batters = [ball.batterName, ball.nonStrikerName]
    }
  }
  if (inningsBalls.length > 0) {
    partnerships.push({ wicketNumber: partnerships.length + 1, batters, runs, balls, unbroken: true })
  }
  return partnerships
}

/* ------------------------------------------------------------------ */
/* Outcomes & labels                                                   */
/* ------------------------------------------------------------------ */

export interface DeliveryOutcome {
  batterRuns: number
  extras: number
  extraType: ExtraTypeValue | null
  isLegal: boolean
  isWicket: boolean
  wicketType: string | null
}

export const WICKET_TYPES = ['bowled', 'caught', 'lbw', 'stumped'] as const

const WEIGHTED_OUTCOMES: Array<{ weight: number; outcome: DeliveryOutcome }> = [
  { weight: 33, outcome: { batterRuns: 0, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null } },
  { weight: 28, outcome: { batterRuns: 1, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null } },
  { weight: 9, outcome: { batterRuns: 2, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null } },
  { weight: 1, outcome: { batterRuns: 3, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null } },
  { weight: 13, outcome: { batterRuns: 4, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null } },
  { weight: 6, outcome: { batterRuns: 6, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null } },
  { weight: 5, outcome: { batterRuns: 0, extras: 0, extraType: null, isLegal: true, isWicket: true, wicketType: 'bowled' } },
  { weight: 3, outcome: { batterRuns: 0, extras: 1, extraType: 'wide', isLegal: false, isWicket: false, wicketType: null } },
  { weight: 2, outcome: { batterRuns: 0, extras: 1, extraType: 'noball', isLegal: false, isWicket: false, wicketType: null } },
]

export type ForcedOutcome = 'dot' | 'single' | 'double' | 'triple' | 'four' | 'six' | 'wicket' | 'wide' | 'noball' | 'noball-four'

function randomInt(maxExclusive: number): number {
  return Math.floor(Math.random() * maxExclusive)
}

function pickWicketType(): string {
  const roll = randomInt(100)
  if (roll < 30) return 'bowled'
  if (roll < 76) return 'caught'
  if (roll < 96) return 'lbw'
  return 'stumped'
}

export function generateOutcome(forced?: ForcedOutcome): DeliveryOutcome {
  if (forced === 'wide') return { batterRuns: 0, extras: 1, extraType: 'wide', isLegal: false, isWicket: false, wicketType: null }
  if (forced === 'noball') return { batterRuns: 0, extras: 1, extraType: 'noball', isLegal: false, isWicket: false, wicketType: null }
  if (forced === 'noball-four') return { batterRuns: 4, extras: 1, extraType: 'noball', isLegal: false, isWicket: false, wicketType: null }

  const simple: Record<Exclude<ForcedOutcome, 'wide' | 'noball' | 'noball-four'>, DeliveryOutcome> = {
    dot: { batterRuns: 0, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null },
    single: { batterRuns: 1, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null },
    double: { batterRuns: 2, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null },
    triple: { batterRuns: 3, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null },
    four: { batterRuns: 4, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null },
    six: { batterRuns: 6, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null },
    wicket: { batterRuns: 0, extras: 0, extraType: null, isLegal: true, isWicket: true, wicketType: pickWicketType() },
  }
  if (forced) return simple[forced]

  const totalWeight = WEIGHTED_OUTCOMES.reduce((sum, item) => sum + item.weight, 0)
  let ticket = randomInt(totalWeight)
  for (const item of WEIGHTED_OUTCOMES) {
    ticket -= item.weight
    if (ticket < 0) {
      const outcome = { ...item.outcome }
      if (outcome.isWicket) outcome.wicketType = pickWicketType()
      return outcome
    }
  }
  return { ...WEIGHTED_OUTCOMES[0].outcome }
}

/** Short label for the "recent deliveries" strip, e.g. 4, 1, W, wd, nb+4. */
export function ballLabel(ball: Pick<BallRecord, 'batterRuns' | 'extras' | 'extraType' | 'isWicket'>): string {
  if (ball.extraType === 'wide') return ball.extras > 1 ? `wd+${ball.extras - 1}` : 'wd'
  if (ball.extraType === 'noball') return ball.batterRuns > 0 ? `nb+${ball.batterRuns}` : 'nb'
  if (ball.isWicket) return 'W'
  return String(ball.batterRuns)
}

export function bucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5'
  if (runs <= 10) return '6-10'
  return '11+'
}

export function bucketPoints(predicted: string, actual: PredictionBucket): number {
  const predictedIndex = PREDICTION_BUCKETS.indexOf(predicted as PredictionBucket)
  const actualIndex = PREDICTION_BUCKETS.indexOf(actual)
  if (predictedIndex < 0) return 0
  const distance = Math.abs(predictedIndex - actualIndex)
  if (distance === 0) return 10
  if (distance === 1) return 3
  return 0
}

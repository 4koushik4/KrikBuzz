import type {
  BattingRow,
  BowlingRow,
  InningsCard,
  InningsScore,
  InningsSummary,
  LiveProgress,
  MatchSnapshot,
  MatchSummary,
  PredictionWindow,
  SerializedBall,
  TeamInfo,
} from './types'

export const DEMO_MATCH_ID = 'demo'
export const DEMO_SIMULATOR_INTERVAL_MS = 3_000
const MAX_WICKETS = 10

/** Static definition of the demo T6 match (mirrors backend/src/fixtures/demoMatch.ts). */
export const DEMO_MATCH = {
  id: DEMO_MATCH_ID,
  name: 'Krikbuzz Blast · Mumbai Mavericks vs Chennai Chargers',
  teamA: 'Mumbai Mavericks',
  teamB: 'Chennai Chargers',
  teamAShort: 'MM',
  teamBShort: 'CC',
  venue: 'Wankhede Stadium, Mumbai',
  totalOvers: 6,
  squadA: [
    { name: 'Arjun Rathore', role: 'batter' },
    { name: 'Vihaan Malhotra', role: 'batter' },
    { name: 'Kabir Deshpande', role: 'batter' },
    { name: 'Rohan Iyer', role: 'batter' },
    { name: 'Aditya Kulkarni', role: 'batter' },
    { name: 'Neel Chauhan', role: 'allrounder' },
    { name: 'Sameer Qureshi', role: 'allrounder' },
    { name: 'Yash Bhosale', role: 'bowler' },
    { name: 'Devansh Pillai', role: 'bowler' },
    { name: 'Manav Sethi', role: 'bowler' },
    { name: 'Ritwik Jadhav', role: 'bowler' },
  ],
  squadB: [
    { name: 'Karthik Subramanian', role: 'batter' },
    { name: 'Ishaan Varma', role: 'batter' },
    { name: 'Pranav Nair', role: 'batter' },
    { name: 'Dhruv Menon', role: 'batter' },
    { name: 'Aravind Reddy', role: 'batter' },
    { name: 'Siddharth Rao', role: 'allrounder' },
    { name: 'Tejas Kamath', role: 'allrounder' },
    { name: 'Naveen Pillai', role: 'bowler' },
    { name: 'Varun Balaji', role: 'bowler' },
    { name: 'Akash Krishnan', role: 'bowler' },
    { name: 'Harish Iyengar', role: 'bowler' },
  ],
} as const

type ExtraTypeValue = 'wide' | 'noball'

interface SquadPlayer {
  name: string
  role: string
}

interface BallRecord {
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

interface StoredBall extends BallRecord {
  id: string
  commentary: string
  commentarySource: 'ai' | 'fallback'
  createdAt: string
}

interface MatchMeta {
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

interface DeliveryOutcome {
  batterRuns: number
  extras: number
  extraType: ExtraTypeValue | null
  isLegal: boolean
  isWicket: boolean
  wicketType: string | null
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function deliveryRuns(ball: Pick<BallRecord, 'batterRuns' | 'extras'>): number {
  return ball.batterRuns + ball.extras
}

function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`
}

function calcRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0
  return round2((runs / legalBalls) * 6)
}

function computeInningsScore(balls: BallRecord[]): InningsScore {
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

function isInningsComplete(score: InningsScore, totalOvers: number): boolean {
  return score.wickets >= MAX_WICKETS || score.legalBalls >= totalOvers * 6
}

function teamForInnings(innings: number): 'A' | 'B' {
  return innings % 2 === 1 ? 'A' : 'B'
}

function squadForTeam(match: Pick<MatchMeta, 'squadA' | 'squadB'>, side: 'A' | 'B'): SquadPlayer[] {
  return side === 'A' ? match.squadA : match.squadB
}

function bowlingSquadForInnings(match: Pick<MatchMeta, 'squadA' | 'squadB'>, innings: number): SquadPlayer[] {
  return teamForInnings(innings) === 'A' ? match.squadB : match.squadA
}

function pickBowler(match: Pick<MatchMeta, 'squadA' | 'squadB'>, innings: number, overIndex: number): SquadPlayer {
  const squad = bowlingSquadForInnings(match, innings)
  const bowlers = squad.filter((player) => player.role !== 'batter')
  const pool = bowlers.length > 0 ? bowlers : squad
  return pool[overIndex % pool.length]
}

function teamInfo(meta: MatchMeta, side: 'A' | 'B'): TeamInfo {
  return side === 'A'
    ? { code: meta.teamAShort, name: meta.teamA }
    : { code: meta.teamBShort, name: meta.teamB }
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

function inningsStartProgress(match: MatchMeta, innings: number, cycleBalls: BallRecord[]): LiveProgress {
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

function deriveProgress(match: MatchMeta, cycleBalls: BallRecord[]): LiveProgress {
  const firstInningsBalls = cycleBalls.filter((ball) => ball.innings === 1)
  const firstInnings = firstInningsBalls.length > 0 ? computeInningsScore(firstInningsBalls) : null

  if (cycleBalls.length === 0) {
    return inningsStartProgress(match, 1, [])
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

  let striker: string | null = last.batterName
  let nonStriker: string | null = last.nonStrikerName
  const ran = last.extraType !== 'wide' && last.batterRuns % 2 === 1

  if (last.isWicket) {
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

function getPredictionWindow(progress: LiveProgress, totalOvers: number, intervalMs: number): PredictionWindow {
  if (progress.cycleComplete) {
    return { innings: progress.innings, openOver: null, lockedOver: null, secondsUntilLock: null, inningsBreak: false, cycleComplete: true }
  }
  if (progress.inningsBreak) {
    return { innings: progress.innings, openOver: null, lockedOver: null, secondsUntilLock: null, inningsBreak: true, cycleComplete: false }
  }
  const completedOvers = Math.floor(progress.legalBalls / 6)
  const inningsInProgress = progress.legalBalls > 0 || progress.lastBatter !== null
  if (!inningsInProgress) {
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

function dismissalText(wicketType: string | null, bowlerName: string): string {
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

function computeBattingCard(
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

function computeBowlingCard(inningsBalls: BallRecord[], bowlingSquad: SquadPlayer[]): BowlingRow[] {
  const bowlers = bowlingSquad.filter(
    (player) => player.role !== 'batter' || inningsBalls.some((ball) => ball.bowlerName === player.name),
  )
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

function pickWicketType(): string {
  const roll = Math.floor(Math.random() * 100)
  if (roll < 30) return 'bowled'
  if (roll < 76) return 'caught'
  if (roll < 96) return 'lbw'
  return 'stumped'
}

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

function generateOutcome(): DeliveryOutcome {
  const totalWeight = WEIGHTED_OUTCOMES.reduce((sum, item) => sum + item.weight, 0)
  let ticket = Math.floor(Math.random() * totalWeight)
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

function ballLabel(ball: Pick<BallRecord, 'batterRuns' | 'extras' | 'extraType' | 'isWicket'>): string {
  if (ball.extraType === 'wide') return ball.extras > 1 ? `wd+${ball.extras - 1}` : 'wd'
  if (ball.extraType === 'noball') return ball.batterRuns > 0 ? `nb+${ball.batterRuns}` : 'nb'
  if (ball.isWicket) return 'W'
  return String(ball.batterRuns)
}

function serializeBall(ball: StoredBall): SerializedBall {
  return {
    id: ball.id,
    seq: ball.seq,
    cycle: ball.cycle,
    innings: ball.innings,
    over: ball.overNumber,
    ball: ball.ballNumber,
    runs: ball.batterRuns + ball.extras,
    batterRuns: ball.batterRuns,
    extras: ball.extras,
    extraType: ball.extraType,
    isLegal: ball.isLegal,
    wicket: ball.isWicket,
    wicketType: ball.wicketType,
    type: ball.extraType ?? (ball.isWicket ? 'wicket' : 'normal'),
    label: ballLabel(ball),
    overLabel: `${ball.overNumber}.${ball.ballNumber}`,
    batter: ball.batterName,
    nonStriker: ball.nonStrikerName,
    bowler: ball.bowlerName,
    commentary: ball.commentary,
    commentarySource: ball.commentarySource,
    description: null,
    dataType: 'DELIVERY',
    createdAt: ball.createdAt,
  }
}

/** Deterministic, always-truthful commentary used in the browser demo simulator. */
function fallbackCommentary(ball: StoredBall): string {
  const { batterName: batter, bowlerName: bowler, batterRuns, wicketType } = ball
  if (ball.isWicket) {
    switch (wicketType) {
      case 'bowled':
        return `Bowled him! ${bowler} knocks over ${batter} for ${batterRuns}.`
      case 'caught':
        return `Caught! ${batter} picks out the fielder and ${bowler} strikes.`
      case 'lbw':
        return `Trapped in front! ${bowler} wins the lbw shout against ${batter}.`
      case 'stumped':
        return `Stumped! ${batter} is beaten in the flight by ${bowler}.`
      default:
        return `Wicket! ${batter} departs to ${bowler}.`
    }
  }
  if (ball.extraType === 'wide') return `${bowler} sprays one down the leg side, wide called.`
  if (ball.extraType === 'noball') {
    return batterRuns > 0
      ? `${bowler} oversteps, no-ball, and ${batter} accepts the gift for ${batterRuns}.`
      : `${bowler} oversteps and the umpire signals no-ball.`
  }
  switch (batterRuns) {
    case 6:
      return `Maximum! ${batter} launches ${bowler} high over the ropes for six.`
    case 4:
      return `Four! ${batter} times ${bowler} beautifully through the gap.`
    case 3:
      return `Hard running from ${batter}, three runs taken off ${bowler}.`
    case 2:
      return `${batter} works ${bowler} into the gap for a comfortable couple.`
    case 1:
      return `Nudged away by ${batter} for a single off ${bowler}.`
    default:
      return `Dot ball. ${bowler} keeps ${batter} quiet with a tight line.`
  }
}

function summarizeOvers(balls: BallRecord[]) {
  const map = new Map<number, { over: number; runs: number; balls: string[] }>()
  for (const ball of balls) {
    let bucket = map.get(ball.overNumber)
    if (!bucket) {
      bucket = { over: ball.overNumber, runs: 0, balls: [] }
      map.set(ball.overNumber, bucket)
    }
    bucket.runs += deliveryRuns(ball)
    bucket.balls.push(ballLabel(ball))
  }
  return [...map.values()].sort((a, b) => a.over - b.over)
}

/**
 * Browser-native demo match engine. It mirrors the backend's T6 simulator so the
 * permanent demo match and its match centre keep working even when no backend
 * is reachable (the deployed app is frontend-only for match data).
 */
export class DemoSimulator {
  private cycle: number
  private currentInnings: number
  private cycleBalls: StoredBall[] = []
  private seq = 0
  private summaries: InningsSummary[] = []

  constructor(startCycle = 1) {
    this.cycle = startCycle
    this.currentInnings = 1
  }

  private meta(): MatchMeta {
    return {
      id: DEMO_MATCH.id,
      teamA: DEMO_MATCH.teamA,
      teamB: DEMO_MATCH.teamB,
      teamAShort: DEMO_MATCH.teamAShort,
      teamBShort: DEMO_MATCH.teamBShort,
      totalOvers: DEMO_MATCH.totalOvers,
      currentInnings: this.currentInnings,
      currentCycle: this.cycle,
      squadA: DEMO_MATCH.squadA.map((player) => ({ ...player })),
      squadB: DEMO_MATCH.squadB.map((player) => ({ ...player })),
    }
  }

  get progress(): LiveProgress {
    return deriveProgress(this.meta(), this.cycleBalls)
  }

  /** Bowls the next delivery, rolling into the next innings/cycle automatically. */
  bowl(): void {
    let meta = this.meta()
    let progress = this.progress

    if (progress.cycleComplete) {
      this.cycle += 1
      this.currentInnings = 1
      this.cycleBalls = []
      meta = this.meta()
      progress = inningsStartProgress(meta, 1, [])
    } else if (progress.inningsBreak) {
      this.currentInnings = 2
      meta = this.meta()
      progress = inningsStartProgress(meta, 2, this.cycleBalls)
    }

    const outcome = generateOutcome()
    this.seq += 1
    const ball: StoredBall = {
      id: `demo-${this.cycle}-${this.seq}`,
      seq: this.seq,
      cycle: progress.cycle,
      innings: progress.innings,
      overNumber: progress.overNumber,
      ballNumber: progress.ballNumber,
      batterName: progress.striker ?? '',
      nonStrikerName: progress.nonStriker ?? '',
      bowlerName: progress.nextBowler ?? '',
      ...outcome,
      commentary: '',
      commentarySource: 'fallback',
      createdAt: new Date().toISOString(),
    }
    ball.commentary = fallbackCommentary(ball)
    this.cycleBalls.push(ball)
    if (this.currentInnings !== ball.innings) this.currentInnings = ball.innings
    this.recordSummary(meta, ball)
  }

  private recordSummary(meta: MatchMeta, ball: StoredBall): void {
    const inningsBalls = this.cycleBalls.filter((entry) => entry.innings === ball.innings)
    const score = computeInningsScore(inningsBalls)
    if (!isInningsComplete(score, meta.totalOvers)) return
    const id = `demo-${ball.cycle}-${ball.innings}`
    if (this.summaries.some((summary) => summary.id === id)) return
    const side = teamForInnings(ball.innings)
    const team = teamInfo(meta, side)
    this.summaries.push({
      id,
      innings: ball.innings,
      cycle: ball.cycle,
      summary: `${team.name} finished on ${score.runs}/${score.wickets} in ${score.overs} overs at ${score.runRate.toFixed(2)} an over.`,
      highlights: [
        `${score.fours} fours · ${score.sixes} sixes · ${score.dotBalls} dot balls`,
        `${score.extras.total} extras conceded`,
      ],
      source: 'fallback',
      createdAt: new Date().toISOString(),
    })
  }

  private buildCard(
    meta: MatchMeta,
    innings: number,
    balls: BallRecord[],
    atCrease: Array<string | null | undefined>,
  ): InningsCard {
    const side = teamForInnings(innings)
    return {
      score: computeInningsScore(balls),
      battingTeam: teamInfo(meta, side),
      batting: computeBattingCard(balls, squadForTeam(meta, side), atCrease),
      bowling: computeBowlingCard(balls, bowlingSquadForInnings(meta, innings)),
    }
  }

  snapshot(): MatchSnapshot {
    const meta = this.meta()
    const progress = deriveProgress(meta, this.cycleBalls)
    const predictionWindow = getPredictionWindow(progress, meta.totalOvers, DEMO_SIMULATOR_INTERVAL_MS)
    const innings = progress.innings
    const inningsBalls = this.cycleBalls.filter((ball) => ball.innings === innings)
    const atCrease = progress.inningsComplete ? [] : [progress.striker, progress.nonStriker]
    const scorecard = this.buildCard(meta, innings, inningsBalls, atCrease)
    const firstInningsCard =
      innings === 2 ? this.buildCard(meta, 1, this.cycleBalls.filter((ball) => ball.innings === 1), []) : null
    const recentBalls = inningsBalls.slice(-18).reverse().map(serializeBall)
    const commentary = this.cycleBalls.slice(-40).reverse().map(serializeBall)
    const last = this.cycleBalls[this.cycleBalls.length - 1]

    return {
      kind: 'demo',
      match: {
        id: meta.id,
        internalMatchId: meta.id,
        sourceType: 'SIMULATOR',
        sourceMatchId: null,
        dataType: 'DELIVERY',
        lastSyncedAt: last?.createdAt ?? null,
        dataFreshness: 0,
        name: DEMO_MATCH.name,
        teamA: meta.teamA,
        teamB: meta.teamB,
        teamAShort: meta.teamAShort,
        teamBShort: meta.teamBShort,
        venue: DEMO_MATCH.venue,
        status: 'live',
        totalOvers: meta.totalOvers,
        currentInnings: this.currentInnings,
        currentCycle: this.cycle,
        squads: { A: meta.squadA, B: meta.squadB },
      },
      progress,
      scorecard,
      firstInningsCard,
      recentBalls,
      commentary,
      overAggregates: summarizeOvers(inningsBalls),
      predictionWindow,
      summaries: [...this.summaries],
      lastSeq: this.seq,
      serverTime: new Date().toISOString(),
    }
  }

  summary(): MatchSummary {
    const meta = this.meta()
    const progress = deriveProgress(meta, this.cycleBalls)
    const last = this.cycleBalls[this.cycleBalls.length - 1]
    return {
      kind: 'demo',
      id: meta.id,
      internalMatchId: meta.id,
      sourceType: 'SIMULATOR',
      sourceMatchId: null,
      dataType: 'DELIVERY',
      lastSyncedAt: last?.createdAt ?? null,
      dataFreshness: 0,
      name: DEMO_MATCH.name,
      teamA: meta.teamA,
      teamB: meta.teamB,
      teamAShort: meta.teamAShort,
      teamBShort: meta.teamBShort,
      venue: DEMO_MATCH.venue,
      status: 'live',
      totalOvers: meta.totalOvers,
      currentInnings: this.currentInnings,
      currentCycle: this.cycle,
      progress,
      battingTeam: teamInfo(meta, teamForInnings(progress.innings)),
      predictionWindow: getPredictionWindow(progress, meta.totalOvers, DEMO_SIMULATOR_INTERVAL_MS),
      lastBall: last ? serializeBall(last) : null,
    }
  }
}

/** A fresh summary of the permanent demo match - always available, no network needed. */
export function localDemoSummary(): MatchSummary {
  return new DemoSimulator().summary()
}

/** Card summary derived from the live snapshot currently in the store (ticking score). */
export function summaryFromSnapshot(snapshot: MatchSnapshot): MatchSummary {
  return {
    kind: 'demo',
    id: snapshot.match.id,
    internalMatchId: snapshot.match.internalMatchId,
    sourceType: snapshot.match.sourceType,
    sourceMatchId: snapshot.match.sourceMatchId,
    dataType: snapshot.match.dataType,
    lastSyncedAt: snapshot.match.lastSyncedAt,
    dataFreshness: snapshot.match.dataFreshness,
    name: snapshot.match.name,
    teamA: snapshot.match.teamA,
    teamB: snapshot.match.teamB,
    teamAShort: snapshot.match.teamAShort,
    teamBShort: snapshot.match.teamBShort,
    venue: snapshot.match.venue,
    status: snapshot.match.status,
    totalOvers: snapshot.match.totalOvers,
    currentInnings: snapshot.match.currentInnings,
    currentCycle: snapshot.match.currentCycle,
    progress: snapshot.progress,
    battingTeam: snapshot.scorecard.battingTeam,
    predictionWindow: snapshot.predictionWindow,
    lastBall: snapshot.commentary[0] ?? null,
  }
}

import { env } from '../config/env'
import { prisma } from '../config/prisma'
import { notFound } from '../utils/errors'
import {
  ballLabel,
  computeBattingCard,
  computeBowlingCard,
  computeInningsScore,
  computePartnerships,
  deliveryRuns,
  deriveProgress,
  getPredictionWindow,
  isInningsComplete,
  squadForTeam,
  teamForInnings,
  bowlingSquadForInnings,
  type BallRecord,
  type InningsScore,
  type PredictionWindow,
} from './cricket'
import { getCycleBallRows, teamInfo, toBallRecord, toMatchMeta } from './match.service'

export interface OverAggregate {
  over: number
  runs: number
  balls: string[]
}

export interface BatterFact {
  name: string
  runs: number
  balls: number
  fours: number
  sixes: number
  strikeRate: number
  status: string
  dismissal: string | null
  out: boolean
}

export interface BowlerFact {
  name: string
  overs: string
  legalBalls: number
  runsConceded: number
  wickets: number
  economy: number
}

export interface MatchFacts {
  match: {
    id: string
    name: string
    teamA: string
    teamB: string
    teamAShort: string
    teamBShort: string
    venue: string
    totalOvers: number
  }
  cycle: number
  stage: 'not_started' | 'in_progress' | 'innings_break' | 'cycle_complete'
  innings: number
  battingTeam: { code: string; name: string }
  bowlingTeam: { code: string; name: string }
  score: {
    runs: number
    wickets: number
    overs: string
    legalBalls: number
    runRate: number
    target: number | null
    firstInnings: { team: string; runs: number; wickets: number; overs: string } | null
  }
  batters: BatterFact[]
  bowlers: BowlerFact[]
  topScorer: BatterFact | null
  mostSixes: { name: string; sixes: number } | null
  mostWickets: { name: string; wickets: number; runsConceded: number } | null
  extras: { total: number; wides: number; noballs: number }
  boundaries: { fours: number; sixes: number }
  partnerships: Array<{ batters: string[]; runs: number; balls: number; unbroken: boolean }>
  oversBowled: OverAggregate[]
  lastOver: OverAggregate | null
  thisOver: OverAggregate | null
  lastBall: { label: string; batter: string; bowler: string; runs: number; wicket: boolean; wicketType: string | null; over: number; ball: number } | null
  lastWicket: { batter: string; bowler: string; wicketType: string | null; over: number; ball: number } | null
  atCrease: { striker: string | null; nonStriker: string | null; bowler: string | null }
  predictionWindow: PredictionWindow
  summaries: Array<{ innings: number; summary: string; highlights: string[] }>
  lastBallSeq: number
}

export function aggregateOvers(inningsBalls: BallRecord[]): OverAggregate[] {
  const map = new Map<number, OverAggregate>()
  for (const ball of inningsBalls) {
    let aggregate = map.get(ball.overNumber)
    if (!aggregate) {
      aggregate = { over: ball.overNumber, runs: 0, balls: [] }
      map.set(ball.overNumber, aggregate)
    }
    aggregate.runs += deliveryRuns(ball)
    aggregate.balls.push(ballLabel(ball))
  }
  return [...map.values()].sort((a, b) => a.over - b.over)
}

function pickTopScorer(batters: BatterFact[]): BatterFact | null {
  const batted = batters.filter((batter) => batter.balls > 0 || batter.runs > 0)
  if (batted.length === 0) return null
  return batted.reduce((best, batter) => (batter.runs > best.runs ? batter : best), batted[0])
}

export async function getMatchFacts(matchId: string): Promise<MatchFacts> {
  const matchRow = await prisma.match.findUnique({ where: { id: matchId } })
  if (!matchRow) throw notFound('Match not found')

  const meta = toMatchMeta(matchRow)
  const [cycleRows, summaryRows] = await Promise.all([
    getCycleBallRows(matchId, matchRow.currentCycle),
    prisma.inningsSummary.findMany({ where: { matchId, cycle: matchRow.currentCycle }, orderBy: { innings: 'asc' } }),
  ])

  const cycleBalls = cycleRows.map(toBallRecord)
  const progress = deriveProgress(meta, cycleBalls)
  const window = getPredictionWindow(progress, meta.totalOvers, env.SIMULATOR_INTERVAL_MS)

  const innings = progress.innings
  const inningsBalls = cycleBalls.filter((ball) => ball.innings === innings)
  const inningsRows = cycleRows.filter((row) => row.innings === innings)
  const score = computeInningsScore(inningsBalls)
  const battingSide = teamForInnings(innings)
  const bowlingSide = battingSide === 'A' ? 'B' : 'A'
  const atCreaseNames = progress.inningsComplete ? [] : [progress.striker, progress.nonStriker]

  const batters: BatterFact[] = computeBattingCard(inningsBalls, squadForTeam(meta, battingSide), atCreaseNames).map(
    (row) => ({
      name: row.name,
      runs: row.runs,
      balls: row.balls,
      fours: row.fours,
      sixes: row.sixes,
      strikeRate: row.strikeRate,
      status: row.status,
      dismissal: row.dismissal,
      out: row.out,
    }),
  )
  const bowlers: BowlerFact[] = computeBowlingCard(inningsBalls, bowlingSquadForInnings(meta, innings)).map((row) => ({
    name: row.name,
    overs: row.overs,
    legalBalls: row.legalBalls,
    runsConceded: row.runsConceded,
    wickets: row.wickets,
    economy: row.economy,
  }))

  const oversBowled = aggregateOvers(inningsBalls)
  const lastBallRow = inningsRows[inningsRows.length - 1] ?? null
  const lastWicketRow = [...inningsRows].reverse().find((row) => row.isWicket) ?? null

  let stage: MatchFacts['stage'] = 'in_progress'
  if (progress.cycleComplete) stage = 'cycle_complete'
  else if (progress.inningsBreak) stage = 'innings_break'
  else if (cycleBalls.length === 0) stage = 'not_started'

  const completedOvers = Math.floor(score.legalBalls / 6)
  let lastOver: OverAggregate | null = null
  if (progress.inningsComplete) {
    lastOver = oversBowled[oversBowled.length - 1] ?? null
  } else if (progress.overNumber > 0) {
    lastOver = oversBowled.find((over) => over.over === progress.overNumber - 1) ?? null
  }
  const thisOver =
    !progress.inningsComplete && progress.overNumber === completedOvers
      ? (oversBowled.find((over) => over.over === progress.overNumber) ?? null)
      : null

  const mostSixesBatter = batters.filter((batter) => batter.sixes > 0).sort((a, b) => b.sixes - a.sixes)[0] ?? null
  const mostWicketsBowler = [...bowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0] ?? null

  const firstInningsBalls = cycleBalls.filter((ball) => ball.innings === 1)
  const firstInningsScore = innings === 2 ? computeInningsScore(firstInningsBalls) : null

  return {
    match: {
      id: matchRow.id,
      name: matchRow.name,
      teamA: matchRow.teamA,
      teamB: matchRow.teamB,
      teamAShort: matchRow.teamAShort,
      teamBShort: matchRow.teamBShort,
      venue: matchRow.venue,
      totalOvers: matchRow.totalOvers,
    },
    cycle: matchRow.currentCycle,
    stage,
    innings,
    battingTeam: teamInfo(meta, battingSide),
    bowlingTeam: teamInfo(meta, bowlingSide),
    score: {
      runs: score.runs,
      wickets: score.wickets,
      overs: score.overs,
      legalBalls: score.legalBalls,
      runRate: score.runRate,
      target: progress.target,
      firstInnings:
        firstInningsScore && innings === 2
          ? {
              team: meta.teamA,
              runs: firstInningsScore.runs,
              wickets: firstInningsScore.wickets,
              overs: firstInningsScore.overs,
            }
          : null,
    },
    batters,
    bowlers,
    topScorer: pickTopScorer(batters),
    mostSixes: mostSixesBatter ? { name: mostSixesBatter.name, sixes: mostSixesBatter.sixes } : null,
    mostWickets: mostWicketsBowler
      ? { name: mostWicketsBowler.name, wickets: mostWicketsBowler.wickets, runsConceded: mostWicketsBowler.runsConceded }
      : null,
    extras: score.extras,
    boundaries: { fours: score.fours, sixes: score.sixes },
    partnerships: computePartnerships(inningsBalls).map((partnership) => ({
      batters: partnership.batters,
      runs: partnership.runs,
      balls: partnership.balls,
      unbroken: partnership.unbroken,
    })),
    oversBowled,
    lastOver,
    thisOver,
    lastBall: lastBallRow
      ? {
          label: ballLabel(lastBallRow),
          batter: lastBallRow.batterName,
          bowler: lastBallRow.bowlerName,
          runs: lastBallRow.batterRuns + lastBallRow.extras,
          wicket: lastBallRow.isWicket,
          wicketType: lastBallRow.wicketType,
          over: lastBallRow.overNumber,
          ball: lastBallRow.ballNumber,
        }
      : null,
    lastWicket: lastWicketRow
      ? {
          batter: lastWicketRow.batterName,
          bowler: lastWicketRow.bowlerName,
          wicketType: lastWicketRow.wicketType,
          over: lastWicketRow.overNumber,
          ball: lastWicketRow.ballNumber,
        }
      : null,
    atCrease: {
      striker: progress.striker,
      nonStriker: progress.nonStriker,
      bowler: progress.nextBowler,
    },
    predictionWindow: window,
    summaries: summaryRows.map((row) => ({
      innings: row.innings,
      summary: row.summary,
      highlights: (row.highlights as string[]) ?? [],
    })),
    lastBallSeq: cycleRows.length > 0 ? cycleRows[cycleRows.length - 1].seq : 0,
  }
}

export interface InningsFacts {
  match: { teamA: string; teamB: string; teamAShort: string; teamBShort: string; venue: string; totalOvers: number }
  cycle: number
  innings: number
  battingTeam: { code: string; name: string }
  bowlingTeam: { code: string; name: string }
  score: InningsScore
  batters: BatterFact[]
  bowlers: BowlerFact[]
  topScorer: BatterFact | null
  bestBowler: BowlerFact | null
  partnerships: Array<{ batters: string[]; runs: number; balls: number; unbroken: boolean; wicketNumber: number }>
  overs: OverAggregate[]
  completed: boolean
}

/** Facts for one specific innings of one cycle (used by the innings summary generator). */
export async function getInningsFacts(matchId: string, cycle: number, innings: number): Promise<InningsFacts> {
  const matchRow = await prisma.match.findUnique({ where: { id: matchId } })
  if (!matchRow) throw notFound('Match not found')
  const meta = toMatchMeta(matchRow)
  const rows = await prisma.ball.findMany({ where: { matchId, cycle, innings }, orderBy: { seq: 'asc' } })
  const balls = rows.map(toBallRecord)
  const score = computeInningsScore(balls)
  const side = teamForInnings(innings)
  const bowlingSide = side === 'A' ? 'B' : 'A'
  const batters: BatterFact[] = computeBattingCard(balls, squadForTeam(meta, side), []).map((row) => ({
    name: row.name,
    runs: row.runs,
    balls: row.balls,
    fours: row.fours,
    sixes: row.sixes,
    strikeRate: row.strikeRate,
    status: row.status,
    dismissal: row.dismissal,
    out: row.out,
  }))
  const bowlers: BowlerFact[] = computeBowlingCard(balls, bowlingSquadForInnings(meta, innings)).map((row) => ({
    name: row.name,
    overs: row.overs,
    legalBalls: row.legalBalls,
    runsConceded: row.runsConceded,
    wickets: row.wickets,
    economy: row.economy,
  }))
  return {
    match: {
      teamA: meta.teamA,
      teamB: meta.teamB,
      teamAShort: meta.teamAShort,
      teamBShort: meta.teamBShort,
      venue: matchRow.venue,
      totalOvers: meta.totalOvers,
    },
    cycle,
    innings,
    battingTeam: teamInfo(meta, side),
    bowlingTeam: teamInfo(meta, bowlingSide),
    score,
    batters,
    bowlers,
    topScorer: pickTopScorer(batters),
    bestBowler: [...bowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0] ?? null,
    partnerships: computePartnerships(balls).map((p) => ({ ...p, batters: [...p.batters] })),
    overs: aggregateOvers(balls),
    completed: isInningsComplete(score, meta.totalOvers),
  }
}

/** Numbers that are safe to mention in an AI answer built from these facts. */
export function collectFactNumbers(value: unknown, into: Set<string> = new Set()): Set<string> {
  if (typeof value === 'number' && Number.isFinite(value)) {
    into.add(String(value))
    if (Number.isInteger(value)) into.add(value.toFixed(2))
  } else if (typeof value === 'string') {
    for (const match of value.match(/\d+(?:\.\d+)?/g) ?? []) into.add(match)
  } else if (Array.isArray(value)) {
    for (const item of value) collectFactNumbers(item, into)
  } else if (value && typeof value === 'object') {
    for (const nested of Object.values(value)) collectFactNumbers(nested, into)
  }
  return into
}

/** Every number token in an answer must exist in the facts it was built from. */
export function answerMatchesFacts(answer: string, facts: unknown): boolean {
  const allowed = collectFactNumbers(facts)
  for (const token of answer.match(/\d+(?:\.\d+)?/g) ?? []) {
    const normalized = token.includes('.') ? token.replace(/0+$/, '').replace(/\.$/, '') : token
    const variants = [token, normalized]
    if (token.includes('.')) variants.push(Number(token).toFixed(2), String(Number(token)))
    if (!variants.some((variant) => allowed.has(variant))) return false
  }
  return true
}


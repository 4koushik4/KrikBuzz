import type { Ball, Match } from '@prisma/client'
import { env } from '../config/env'
import { prisma } from '../config/prisma'
import { notFound } from '../utils/errors'
import { serializeBall, type SerializedBall } from '../utils/serializers'
import {
  dataFreshness as computeDataFreshness,
  getProviderMatchDetail,
  sortProviderSummaries,
  toProviderMatchSummary,
  type ProviderMatchDetail,
  type ProviderMatchSummary,
} from './provider/views'
import {
  ballLabel,
  computeBattingCard,
  computeBowlingCard,
  computeInningsScore,
  deliveryRuns,
  deriveProgress,
  getPredictionWindow,
  inningsStartProgress,
  pickBowler,
  squadForTeam,
  teamForInnings,
  bowlingSquadForInnings,
  type BallRecord,
  type BattingRow,
  type BowlingRow,
  type ExtraTypeValue,
  type InningsScore,
  type LiveProgress,
  type MatchMeta,
  type PredictionWindow,
  type SquadPlayer,
} from './cricket'

export function toMatchMeta(match: Match): MatchMeta {
  return {
    id: match.id,
    teamA: match.teamA,
    teamB: match.teamB,
    teamAShort: match.teamAShort,
    teamBShort: match.teamBShort,
    totalOvers: match.totalOvers,
    currentInnings: match.currentInnings,
    currentCycle: match.currentCycle,
    squadA: match.squadA as unknown as SquadPlayer[],
    squadB: match.squadB as unknown as SquadPlayer[],
  }
}

export function toBallRecord(ball: Ball): BallRecord {
  return {
    seq: ball.seq,
    cycle: ball.cycle,
    innings: ball.innings,
    overNumber: ball.overNumber,
    ballNumber: ball.ballNumber,
    batterName: ball.batterName,
    nonStrikerName: ball.nonStrikerName,
    bowlerName: ball.bowlerName,
    batterRuns: ball.batterRuns,
    extras: ball.extras,
    extraType: (ball.extraType as ExtraTypeValue | null) ?? null,
    isLegal: ball.isLegal,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
  }
}

export async function getMatchOrThrow(matchId: string): Promise<Match> {
  const match = await prisma.match.findUnique({ where: { id: matchId } })
  // Hidden provider matches are treated as if they do not exist for public routes.
  if (!match || (match.kind === 'provider' && !match.visible)) throw notFound('Match not found')
  return match
}

export async function getCycleBallRows(matchId: string, cycle: number): Promise<Ball[]> {
  return prisma.ball.findMany({ where: { matchId, cycle }, orderBy: { seq: 'asc' } })
}

export function teamInfo(meta: MatchMeta, side: 'A' | 'B') {
  return side === 'A'
    ? { code: meta.teamAShort, name: meta.teamA }
    : { code: meta.teamBShort, name: meta.teamB }
}

export interface InningsCard {
  score: InningsScore
  battingTeam: { code: string; name: string }
  batting: BattingRow[]
  bowling: BowlingRow[]
}

export interface MatchSnapshot {
  kind: 'demo'
  match: {
    id: string
    internalMatchId: string
    sourceType: string
    sourceMatchId: string | null
    dataType: string
    lastSyncedAt: string | null
    dataFreshness: number | null
    name: string
    teamA: string
    teamB: string
    teamAShort: string
    teamBShort: string
    venue: string
    status: string
    totalOvers: number
    currentInnings: number
    currentCycle: number
    squads: { A: SquadPlayer[]; B: SquadPlayer[] }
  }
  progress: LiveProgress
  scorecard: InningsCard
  firstInningsCard: InningsCard | null
  recentBalls: SerializedBall[]
  commentary: SerializedBall[]
  overAggregates: Array<{ over: number; runs: number; balls: string[] }>
  predictionWindow: PredictionWindow
  summaries: Array<{
    id: string
    innings: number
    cycle: number
    summary: string
    highlights: string[]
    source: string
    createdAt: string
  }>
  /** Highest delivery seq included in this snapshot - the cursor for WebSocket replay. */
  lastSeq: number
  serverTime: string
}

function buildCard(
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

export async function getMatchSnapshot(matchId: string): Promise<MatchSnapshot | ProviderMatchDetail> {
  const matchRow = await getMatchOrThrow(matchId)
  if (matchRow.kind === 'provider') return getProviderMatchDetail(matchRow)
  const meta = toMatchMeta(matchRow)

  const [cycleBallRows, summaryRows] = await Promise.all([
    getCycleBallRows(matchId, matchRow.currentCycle),
    prisma.inningsSummary.findMany({
      where: { matchId, cycle: matchRow.currentCycle },
      orderBy: { innings: 'asc' },
    }),
  ])

  const cycleBalls = cycleBallRows.map(toBallRecord)
  const progress = deriveProgress(meta, cycleBalls)
  const predictionWindow = getPredictionWindow(progress, meta.totalOvers, env.SIMULATOR_INTERVAL_MS)

  const innings = progress.innings
  const inningsBalls = cycleBalls.filter((ball) => ball.innings === innings)
  const atCrease = progress.inningsComplete ? [] : [progress.striker, progress.nonStriker]
  const scorecard = buildCard(meta, innings, inningsBalls, atCrease)

  const firstInningsCard =
    innings === 2 ? buildCard(meta, 1, cycleBalls.filter((ball) => ball.innings === 1), []) : null

  const recentBalls = cycleBallRows
    .filter((ball) => ball.innings === innings)
    .slice(-18)
    .reverse()
    .map(serializeBall)

  const commentary = cycleBallRows
    .slice(-40)
    .reverse()
    .map(serializeBall)

  const demoLastSyncedAt =
    matchRow.lastSyncedAt ??
    (cycleBallRows.length > 0 ? cycleBallRows[cycleBallRows.length - 1].createdAt : null)

  return {
    kind: 'demo',
    match: {
      id: matchRow.id,
      internalMatchId: matchRow.id,
      sourceType: matchRow.sourceType ?? 'SIMULATOR',
      sourceMatchId: matchRow.sourceMatchId,
      dataType: matchRow.dataType ?? 'DELIVERY',
      lastSyncedAt: demoLastSyncedAt?.toISOString() ?? null,
      dataFreshness: computeDataFreshness(demoLastSyncedAt),
      name: matchRow.name,
      teamA: matchRow.teamA,
      teamB: matchRow.teamB,
      teamAShort: matchRow.teamAShort,
      teamBShort: matchRow.teamBShort,
      venue: matchRow.venue,
      status: matchRow.status,
      totalOvers: matchRow.totalOvers,
      currentInnings: matchRow.currentInnings,
      currentCycle: matchRow.currentCycle,
      squads: { A: meta.squadA, B: meta.squadB },
    },
    progress,
    scorecard,
    firstInningsCard,
    recentBalls,
    commentary,
    overAggregates: summarizeOvers(inningsBalls),
    predictionWindow,
    summaries: summaryRows.map((row) => ({
      id: row.id,
      innings: row.innings,
      cycle: row.cycle,
      summary: row.summary,
      highlights: (row.highlights as string[]) ?? [],
      source: row.source,
      createdAt: row.createdAt.toISOString(),
    })),
    lastSeq: cycleBallRows.length > 0 ? cycleBallRows[cycleBallRows.length - 1].seq : 0,
    serverTime: new Date().toISOString(),
  }
}

export interface MatchSummary {
  kind: 'demo'
  id: string
  internalMatchId: string
  sourceType: string
  sourceMatchId: string | null
  dataType: string
  lastSyncedAt: string | null
  dataFreshness: number | null
  name: string
  teamA: string
  teamB: string
  teamAShort: string
  teamBShort: string
  venue: string
  status: string
  totalOvers: number
  currentInnings: number
  currentCycle: number
  progress: LiveProgress
  battingTeam: { code: string; name: string }
  predictionWindow: PredictionWindow
  lastBall: SerializedBall | null
}

export type MatchListItem = MatchSummary | ProviderMatchSummary

export async function listMatchSummaries(): Promise<MatchListItem[]> {
  const matches = await prisma.match.findMany({ orderBy: { createdAt: 'asc' } })
  const summaries: MatchSummary[] = []

  for (const matchRow of matches.filter((row) => row.kind !== 'provider')) {
    const meta = toMatchMeta(matchRow)
    const rows = await prisma.ball.findMany({
      where: { matchId: matchRow.id, cycle: matchRow.currentCycle },
      orderBy: { seq: 'asc' },
    })
    const cycleBalls = rows.map(toBallRecord)
    const progress = deriveProgress(meta, cycleBalls)
    const lastRow = rows.length > 0 ? rows[rows.length - 1] : null
    const lastSyncedAt = matchRow.lastSyncedAt ?? lastRow?.createdAt ?? null
    summaries.push({
      kind: 'demo',
      id: matchRow.id,
      internalMatchId: matchRow.id,
      sourceType: matchRow.sourceType ?? 'SIMULATOR',
      sourceMatchId: matchRow.sourceMatchId,
      dataType: matchRow.dataType ?? 'DELIVERY',
      lastSyncedAt: lastSyncedAt?.toISOString() ?? null,
      dataFreshness: computeDataFreshness(lastSyncedAt),
      name: matchRow.name,
      teamA: matchRow.teamA,
      teamB: matchRow.teamB,
      teamAShort: matchRow.teamAShort,
      teamBShort: matchRow.teamBShort,
      venue: matchRow.venue,
      status: matchRow.status,
      totalOvers: matchRow.totalOvers,
      currentInnings: matchRow.currentInnings,
      currentCycle: matchRow.currentCycle,
      progress,
      battingTeam: teamInfo(meta, teamForInnings(progress.innings)),
      predictionWindow: getPredictionWindow(progress, matchRow.totalOvers, env.SIMULATOR_INTERVAL_MS),
      lastBall: lastRow ? serializeBall(lastRow) : null,
    })
  }

  const providerSummaries = sortProviderSummaries(
    matches
      .filter((row) => row.kind === 'provider' && row.visible)
      .map((row) => toProviderMatchSummary(row)),
  )

  return [...summaries, ...providerSummaries]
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

/** Used by tests/seed helpers to prepare a clean match state. */
export function freshProgressFor(matchRow: Match): LiveProgress {
  return matchRow.currentCycle > 0
    ? inningsStartProgress(toMatchMeta(matchRow), 1, [])
    : deriveProgress(toMatchMeta(matchRow), [])
}

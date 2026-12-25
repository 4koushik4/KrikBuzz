import type { Match } from '@prisma/client'
import { prisma } from '../../config/prisma'
import { scorecardSchema, type WireScorecard } from './cricbuzz.schemas'
import { getProviderMeta, type ProviderMeta } from './scheduler'
import {
  isProviderSnapshot,
  providerScoreline,
  type ProviderInnings,
  type ProviderSnapshot,
  type ProviderState,
} from './normalize'

export function dataFreshness(lastSyncedAt: Date | null, now = new Date()): number | null {
  if (!lastSyncedAt) return null
  return Math.max(0, Math.floor((now.getTime() - lastSyncedAt.getTime()) / 1000))
}

export function snapshotFromRow(row: Match): ProviderSnapshot {
  if (isProviderSnapshot(row.providerSnapshot)) return row.providerSnapshot
  return {
    state: (row.status as ProviderState) ?? 'upcoming',
    statusText: row.statusText ?? '',
    innings: [],
    target: null,
    runsNeeded: null,
    ballsRemaining: null,
    requiredRunRate: null,
  }
}

/** The stored scorecard is validated again before it leaves the backend. */
export function scorecardFromRow(row: Match): WireScorecard | null {
  if (!row.providerScorecard) return null
  const parsed = scorecardSchema.safeParse(row.providerScorecard)
  return parsed.success && parsed.data.innings.length > 0 ? parsed.data : null
}

export interface ProviderMatchSummary {
  kind: 'provider'
  id: string
  internalMatchId: string
  sourceType: string
  sourceMatchId: string | null
  dataType: string
  dataFreshness: number | null
  name: string
  teamA: string
  teamB: string
  teamAShort: string
  teamBShort: string
  teamAImage: string | null
  teamBImage: string | null
  venue: string
  status: ProviderState
  statusText: string
  competition: string | null
  matchType: string | null
  startTime: string | null
  totalOvers: number
  innings: ProviderInnings[]
  scoreline: string
  lastSyncedAt: string | null
  scorecardAvailable: boolean
}

export function toProviderMatchSummary(row: Match, now = new Date()): ProviderMatchSummary {
  const snapshot = snapshotFromRow(row)
  return {
    kind: 'provider',
    id: row.id,
    internalMatchId: row.id,
    sourceType: row.sourceType ?? 'CRICBUZZ',
    sourceMatchId: row.sourceMatchId,
    dataType: row.dataType ?? 'SCORE_SNAPSHOT',
    dataFreshness: dataFreshness(row.lastSyncedAt, now),
    name: row.name,
    teamA: row.teamA,
    teamB: row.teamB,
    teamAShort: row.teamAShort,
    teamBShort: row.teamBShort,
    teamAImage: row.teamAImage,
    teamBImage: row.teamBImage,
    venue: row.venue,
    status: snapshot.state,
    statusText: row.statusText ?? snapshot.statusText,
    competition: row.competition,
    matchType: row.matchType,
    startTime: row.startTime?.toISOString() ?? null,
    totalOvers: row.totalOvers,
    innings: snapshot.innings,
    scoreline: providerScoreline(snapshot.innings) || row.statusText || 'Fixture',
    lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
    scorecardAvailable: scorecardFromRow(row) !== null,
  }
}

const STATE_WEIGHT: Record<ProviderState, number> = { live: 0, upcoming: 1, completed: 2 }

/** Live first, then upcoming by start time, then most recent results. */
export function sortProviderSummaries(list: ProviderMatchSummary[]): ProviderMatchSummary[] {
  return [...list].sort((a, b) => {
    if (STATE_WEIGHT[a.status] !== STATE_WEIGHT[b.status]) return STATE_WEIGHT[a.status] - STATE_WEIGHT[b.status]
    const aTime = a.startTime ? Date.parse(a.startTime) : 0
    const bTime = b.startTime ? Date.parse(b.startTime) : 0
    return a.status === 'upcoming' ? aTime - bTime : bTime - aTime
  })
}

export interface ProviderUpdateView {
  id: string
  at: string
  state: ProviderState
  statusText: string
  scoreline: string
}

export interface ProviderMatchDetail {
  kind: 'provider'
  match: {
    id: string
    internalMatchId: string
    name: string
    kind: 'provider'
    sourceType: string
    sourceMatchId: string | null
    dataType: string
    dataFreshness: number | null
    competition: string | null
    matchType: string | null
    status: ProviderState
    statusText: string
    venue: string
    startTime: string | null
    teamA: string
    teamB: string
    teamAShort: string
    teamBShort: string
    teamAImage: string | null
    teamBImage: string | null
    totalOvers: number
  }
  snapshot: ProviderSnapshot
  scorecard: WireScorecard | null
  updates: ProviderUpdateView[]
  provider: ProviderMeta
  lastSyncedAt: string | null
  /** Highest stored delivery seq (0 when the match has no verified deliveries). */
  lastSeq: number
  deliveryCount: number
  serverTime: string
}

export async function getProviderMatchDetail(row: Match): Promise<ProviderMatchDetail> {
  const [updates, provider, ballStats] = await Promise.all([
    prisma.providerUpdate.findMany({ where: { matchId: row.id }, orderBy: { at: 'desc' }, take: 30 }),
    getProviderMeta(),
    prisma.ball.aggregate({ where: { matchId: row.id }, _max: { seq: true }, _count: { _all: true } }),
  ])
  const snapshot = snapshotFromRow(row)
  const scorecard = scorecardFromRow(row)

  return {
    kind: 'provider',
    match: {
      id: row.id,
      internalMatchId: row.id,
      name: row.name,
      kind: 'provider',
      sourceType: row.sourceType ?? 'CRICBUZZ',
      sourceMatchId: row.sourceMatchId,
      dataType: row.dataType ?? 'SCORE_SNAPSHOT',
      dataFreshness: dataFreshness(row.lastSyncedAt),
      competition: row.competition,
      matchType: row.matchType,
      status: snapshot.state,
      statusText: row.statusText ?? snapshot.statusText,
      venue: row.venue,
      startTime: row.startTime?.toISOString() ?? null,
      teamA: row.teamA,
      teamB: row.teamB,
      teamAShort: row.teamAShort,
      teamBShort: row.teamBShort,
      teamAImage: row.teamAImage,
      teamBImage: row.teamBImage,
      totalOvers: row.totalOvers,
    },
    snapshot,
    scorecard,
    updates: updates.map((update) => ({
      id: update.id,
      at: update.at.toISOString(),
      state: update.state as ProviderState,
      statusText: update.statusText,
      scoreline: update.scoreline,
    })),
    provider,
    lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
    lastSeq: ballStats._max.seq ?? 0,
    deliveryCount: ballStats._count._all,
    serverTime: new Date().toISOString(),
  }
}

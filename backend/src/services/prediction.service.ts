import { Prisma } from '@prisma/client'
import { env } from '../config/env'
import { acquireAdvisoryLock, prisma, type Tx } from '../config/prisma'
import { badRequest, conflict, notFound } from '../utils/errors'
import {
  PREDICTION_BUCKETS,
  bucketForRuns,
  bucketPoints,
  deliveryRuns,
  deriveProgress,
  getPredictionWindow,
  type PredictionBucket,
  type PredictionWindow,
} from './cricket'
import { getCycleBallRows, toBallRecord, toMatchMeta } from './match.service'
import type { LeaderboardEntry } from '../realtime/events'

export interface SubmittedPrediction {
  id: string
  matchId: string
  cycle: number
  innings: number
  over: number
  bucket: string
  points: number
  status: 'pending' | 'scored'
  createdAt: string
  scoredAt: string | null
}

export function serializePrediction(prediction: {
  id: string
  matchId: string
  cycle: number
  innings: number
  over: number
  bucket: string
  points: number
  status: 'pending' | 'scored'
  createdAt: Date
  scoredAt: Date | null
}): SubmittedPrediction {
  return {
    id: prediction.id,
    matchId: prediction.matchId,
    cycle: prediction.cycle,
    innings: prediction.innings,
    over: prediction.over,
    bucket: prediction.bucket,
    points: prediction.points,
    status: prediction.status,
    createdAt: prediction.createdAt.toISOString(),
    scoredAt: prediction.scoredAt ? prediction.scoredAt.toISOString() : null,
  }
}

/**
 * Submit a prediction for an over that has not started yet.
 *
 * Rules (all enforced server-side inside one transaction under an advisory lock
 * so concurrent submissions cannot race the simulator):
 *  - only the current innings can be predicted
 *  - only the next over is open; the over in progress is locked
 *  - one prediction per fan per over (enforced by a unique index as well)
 *  - the cycle, innings and over are stamped from server state, never trusted from the client
 */
export async function submitPrediction(input: {
  userId: string
  matchId: string
  innings: number
  over: number
  bucket: string
}): Promise<{ prediction: SubmittedPrediction; window: PredictionWindow }> {
  const { userId, matchId, innings, over, bucket } = input
  if (!PREDICTION_BUCKETS.includes(bucket as PredictionBucket)) {
    throw badRequest(`Bucket must be one of ${PREDICTION_BUCKETS.join(', ')}`, 'INVALID_BUCKET')
  }
  if (!Number.isInteger(innings) || innings < 1 || innings > 2) {
    throw badRequest('Innings must be 1 or 2', 'INVALID_INNINGS')
  }

  return prisma.$transaction(async (tx) => {
    await acquireAdvisoryLock(tx, `pred:${matchId}`)
    const matchRow = await tx.match.findUnique({ where: { id: matchId } })
    if (!matchRow || (matchRow.kind === 'provider' && !matchRow.visible)) throw notFound('Match not found')
    if (matchRow.kind !== 'demo') {
      throw conflict(
        'Over predictions are played on the ball-by-ball demo match. Provider matches only carry score snapshots.',
        'PREDICTIONS_UNAVAILABLE',
      )
    }

    const meta = toMatchMeta(matchRow)
    if (!Number.isInteger(over) || over < 0 || over >= meta.totalOvers) {
      throw badRequest(`Over must be between 0 and ${meta.totalOvers - 1}`, 'INVALID_OVER')
    }

    const rows = await tx.ball.findMany({ where: { matchId, cycle: matchRow.currentCycle }, orderBy: { seq: 'asc' } })
    const cycleBalls = rows.map(toBallRecord)
    const progress = deriveProgress(meta, cycleBalls)
    const window = getPredictionWindow(progress, meta.totalOvers, env.SIMULATOR_INTERVAL_MS)

    if (window.cycleComplete) {
      throw conflict('This match cycle has finished. Predictions reopen with the next cycle.', 'PREDICTION_LOCKED')
    }
    if (window.inningsBreak) {
      throw conflict('Innings break: predictions are paused until the chase begins.', 'PREDICTION_LOCKED')
    }
    if (innings !== window.innings) {
      throw conflict(`Predictions are open for innings ${window.innings} only.`, 'PREDICTION_LOCKED')
    }
    if (window.lockedOver !== null && over <= window.lockedOver) {
      throw conflict(
        `Over ${window.lockedOver + 1} has already started, so it is locked. Predict over ${(window.openOver ?? window.lockedOver) + 1} instead.`,
        'PREDICTION_LOCKED',
      )
    }
    if (window.openOver === null || over < window.openOver) {
      throw conflict(`Over ${over + 1} has already been bowled.`, 'PREDICTION_LOCKED')
    }
    if (over > window.openOver) {
      throw conflict(`Over ${over + 1} is not open yet. You can predict over ${window.openOver + 1}.`, 'PREDICTION_NOT_OPEN')
    }

    const existing = await tx.prediction.findUnique({
      where: {
        userId_matchId_cycle_innings_over: {
          userId,
          matchId,
          cycle: matchRow.currentCycle,
          innings,
          over,
        },
      },
    })
    if (existing) {
      throw conflict(`You already predicted over ${over + 1} of this innings.`, 'DUPLICATE_PREDICTION')
    }

    try {
      const prediction = await tx.prediction.create({
        data: {
          userId,
          matchId,
          cycle: matchRow.currentCycle,
          innings,
          over,
          bucket,
          status: 'pending',
        },
      })
      await tx.leaderboard.upsert({
        where: { userId_matchId: { userId, matchId } },
        create: { userId, matchId, points: 0, correctPredictions: 0, predictionCount: 1 },
        update: { predictionCount: { increment: 1 } },
      })
      return { prediction: serializePrediction(prediction), window }
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw conflict(`You already predicted over ${over + 1} of this innings.`, 'DUPLICATE_PREDICTION')
      }
      throw error
    }
  })
}

export interface SettledOver {
  matchId: string
  cycle: number
  innings: number
  over: number
  runs: number
  actualBucket: PredictionBucket
  predictionsScored: number
}

/**
 * Score every pending prediction for a completed over and update the leaderboard.
 * Runs inside the ball-insert transaction; the `status: pending` guard makes it
 * idempotent so an over can never be paid out twice.
 */
export async function settleOverPredictions(
  tx: Tx,
  params: { matchId: string; cycle: number; innings: number; over: number; runs: number },
): Promise<SettledOver> {
  const actualBucket = bucketForRuns(params.runs)
  const pending = await tx.prediction.findMany({
    where: {
      matchId: params.matchId,
      cycle: params.cycle,
      innings: params.innings,
      over: params.over,
      status: 'pending',
    },
  })

  let scored = 0
  for (const prediction of pending) {
    const points = bucketPoints(prediction.bucket, actualBucket)
    const claimed = await tx.prediction.updateMany({
      where: { id: prediction.id, status: 'pending' },
      data: { status: 'scored', points, scoredAt: new Date() },
    })
    if (claimed.count === 0) continue
    scored += 1
    await tx.leaderboard.upsert({
      where: { userId_matchId: { userId: prediction.userId, matchId: params.matchId } },
      create: {
        userId: prediction.userId,
        matchId: params.matchId,
        points,
        correctPredictions: points === 10 ? 1 : 0,
        predictionCount: 0,
      },
      update: {
        points: { increment: points },
        correctPredictions: { increment: points === 10 ? 1 : 0 },
      },
    })
  }

  return { ...params, actualBucket, predictionsScored: scored }
}

export async function getLeaderboard(matchId: string, limit = 100): Promise<LeaderboardEntry[]> {
  const rows = await prisma.leaderboard.findMany({
    where: { matchId, predictionCount: { gt: 0 } },
    orderBy: [{ points: 'desc' }, { correctPredictions: 'desc' }, { updatedAt: 'asc' }],
    take: limit,
    include: { user: { select: { id: true, name: true } } },
  })
  return rows.map((row, index) => ({
    rank: index + 1,
    userId: row.userId,
    name: row.user.name,
    points: row.points,
    correctPredictions: row.correctPredictions,
    predictionCount: row.predictionCount,
  }))
}

export interface MyPredictionView extends SubmittedPrediction {
  actualRuns: number | null
  actualBucket: string | null
}

/** The signed-in fan's predictions for the current cycle, with settled over results. */
export async function getMyPredictions(userId: string, matchId: string): Promise<{
  window: PredictionWindow
  predictions: MyPredictionView[]
}> {
  const matchRow = await prisma.match.findUnique({ where: { id: matchId } })
  if (!matchRow || (matchRow.kind === 'provider' && !matchRow.visible)) throw notFound('Match not found')
  if (matchRow.kind !== 'demo') {
    return {
      window: { innings: 1, openOver: null, lockedOver: null, secondsUntilLock: null, inningsBreak: false, cycleComplete: true },
      predictions: [],
    }
  }
  const meta = toMatchMeta(matchRow)
  const ballRows = await getCycleBallRows(matchId, matchRow.currentCycle)
  const cycleBalls = ballRows.map(toBallRecord)
  const progress = deriveProgress(meta, cycleBalls)
  const window = getPredictionWindow(progress, meta.totalOvers, env.SIMULATOR_INTERVAL_MS)

  const predictions = await prisma.prediction.findMany({
    where: { userId, matchId, cycle: matchRow.currentCycle },
    orderBy: [{ innings: 'asc' }, { over: 'asc' }],
  })

  // Runs per over, derived from persisted balls only.
  const overRuns = new Map<string, number>()
  for (const ball of cycleBalls) {
    const key = `${ball.innings}:${ball.overNumber}`
    overRuns.set(key, (overRuns.get(key) ?? 0) + deliveryRuns(ball))
  }

  return {
    window,
    predictions: predictions.map((prediction) => {
      const key = `${prediction.innings}:${prediction.over}`
      const actualRuns = prediction.status === 'scored' ? (overRuns.get(key) ?? null) : null
      return {
        ...serializePrediction(prediction),
        actualRuns,
        actualBucket: actualRuns === null ? null : bucketForRuns(actualRuns),
      }
    }),
  }
}

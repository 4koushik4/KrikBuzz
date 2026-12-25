import { Prisma } from '@prisma/client'
import { acquireAdvisoryLock, prisma } from '../config/prisma'
import { badRequest, conflict } from '../utils/errors'
import {
  PREDICTION_BUCKETS,
  bucketForRuns,
  bucketPoints,
  type PredictionBucket,
  type PredictionWindow,
} from './cricket'
import {
  computeLiveOverWindow,
  resolveProviderMatch,
  type LiveOverWindow,
} from './provider/live'
import { serializePrediction, type MyPredictionView, type SubmittedPrediction } from './prediction.service'

/** Provider matches do not have simulator cycles; every provider prediction uses cycle 1. */
export const PROVIDER_PREDICTION_CYCLE = 1

function toPredictionWindow(window: LiveOverWindow): PredictionWindow {
  const cycleComplete = window.state === 'completed' || window.matchComplete
  return {
    innings: window.innings,
    openOver: cycleComplete || window.inningsBreak ? null : window.openOver,
    lockedOver: cycleComplete || window.inningsBreak ? null : window.lockedOver,
    secondsUntilLock: null,
    inningsBreak: !cycleComplete && window.inningsBreak,
    cycleComplete,
  }
}

/**
 * Scores pending provider predictions for overs that have definitely finished.
 * The live feed's momentum list carries recent completed-over totals; we only
 * settle the current innings so stale momentum from another innings is never used.
 */
export async function settleProviderPredictions(matchId: string, window: LiveOverWindow): Promise<number> {
  if (window.state === 'upcoming') return 0
  const pending = await prisma.prediction.findMany({
    where: { matchId, cycle: PROVIDER_PREDICTION_CYCLE, status: 'pending' },
  })

  let settled = 0
  for (const prediction of pending) {
    if (prediction.innings !== window.innings) continue
    const overFinished = window.matchComplete || prediction.over < window.completedOvers
    if (!overFinished) continue
    const runs = window.overRuns.get(prediction.over)
    if (runs === undefined) continue

    const actualBucket = bucketForRuns(runs)
    const points = bucketPoints(prediction.bucket, actualBucket)
    const claimed = await prisma.prediction.updateMany({
      where: { id: prediction.id, status: 'pending' },
      data: { status: 'scored', points, scoredAt: new Date(), actualRuns: runs },
    })
    if (claimed.count === 0) continue
    settled += 1
    await prisma.leaderboard.upsert({
      where: { userId_matchId: { userId: prediction.userId, matchId } },
      create: {
        userId: prediction.userId,
        matchId,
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
  return settled
}

function viewPrediction(prediction: {
  id: string
  matchId: string
  cycle: number
  innings: number
  over: number
  bucket: string
  points: number
  status: 'pending' | 'scored'
  actualRuns: number | null
  createdAt: Date
  scoredAt: Date | null
}): MyPredictionView {
  const actualRuns = prediction.status === 'scored' ? (prediction.actualRuns ?? null) : null
  return {
    ...serializePrediction(prediction),
    actualRuns,
    actualBucket: actualRuns === null ? null : bucketForRuns(actualRuns),
  }
}

/** The signed-in fan's predictions for a live provider match, scoped to this match_id. */
export async function getProviderPredictions(
  userId: string,
  matchIdInput: string,
): Promise<{ window: PredictionWindow; predictions: MyPredictionView[] }> {
  const { row, context } = await resolveProviderMatch(matchIdInput, { fetchContext: true })

  if (!context) {
    const predictions = await prisma.prediction.findMany({
      where: { userId, matchId: row.id, cycle: PROVIDER_PREDICTION_CYCLE },
      orderBy: [{ innings: 'asc' }, { over: 'asc' }],
    })
    return {
      window: {
        innings: 1,
        openOver: null,
        lockedOver: null,
        secondsUntilLock: null,
        inningsBreak: false,
        cycleComplete: true,
      },
      predictions: predictions.map(viewPrediction),
    }
  }

  const window = computeLiveOverWindow(context)
  await settleProviderPredictions(row.id, window)
  const predictions = await prisma.prediction.findMany({
    where: { userId, matchId: row.id, cycle: PROVIDER_PREDICTION_CYCLE },
    orderBy: [{ innings: 'asc' }, { over: 'asc' }],
  })
  return { window: toPredictionWindow(window), predictions: predictions.map(viewPrediction) }
}

/** Submit one prediction for the currently open over of a live provider match. */
export async function submitProviderPrediction(input: {
  userId: string
  matchId: string
  innings: number
  over: number
  bucket: string
}): Promise<{ prediction: SubmittedPrediction; window: PredictionWindow }> {
  const { userId, matchId: matchIdInput, innings, over, bucket } = input
  if (!PREDICTION_BUCKETS.includes(bucket as PredictionBucket)) {
    throw badRequest(`Bucket must be one of ${PREDICTION_BUCKETS.join(', ')}`, 'INVALID_BUCKET')
  }
  if (!Number.isInteger(innings) || innings < 1 || innings > 2) {
    throw badRequest('Innings must be 1 or 2', 'INVALID_INNINGS')
  }

  const { row, context } = await resolveProviderMatch(matchIdInput, { fetchContext: true })
  if (!context) {
    throw conflict(
      'Live over predictions are unavailable until the live match feed responds.',
      'PREDICTIONS_UNAVAILABLE',
    )
  }

  const window = computeLiveOverWindow(context)
  const predictionWindow = toPredictionWindow(window)

  if (window.state === 'upcoming') {
    throw conflict('This match has not started yet. Predictions open before the first over.', 'PREDICTION_NOT_OPEN')
  }
  if (window.state === 'completed' || window.matchComplete) {
    throw conflict('This match is complete. Predictions are closed.', 'PREDICTION_LOCKED')
  }
  if (window.inningsBreak) {
    throw conflict('Innings break: predictions are paused until the chase begins.', 'PREDICTION_LOCKED')
  }
  if (window.openOver === null) {
    throw conflict('No over is open for predictions right now.', 'PREDICTION_LOCKED')
  }
  if (innings !== window.innings) {
    throw conflict(`Predictions are open for innings ${window.innings} only.`, 'PREDICTION_LOCKED')
  }
  if (!Number.isInteger(over) || over < 0) {
    throw badRequest(`Over must be between 0 and ${window.totalOvers - 1}`, 'INVALID_OVER')
  }
  if (window.lockedOver !== null && over <= window.lockedOver) {
    throw conflict(
      `Over ${over + 1} has already started, so it is locked. Predict over ${window.openOver + 1} instead.`,
      'PREDICTION_LOCKED',
    )
  }
  if (over < window.openOver) {
    throw conflict(`Over ${over + 1} has already been bowled.`, 'PREDICTION_LOCKED')
  }
  if (over > window.openOver) {
    throw conflict(`Over ${over + 1} is not open yet. You can predict over ${window.openOver + 1}.`, 'PREDICTION_NOT_OPEN')
  }

  const canonicalMatchId = row.id
  // Opportunistically settle earlier overs before recording the new pick.
  await settleProviderPredictions(canonicalMatchId, window)

  const created = await prisma.$transaction(async (tx) => {
    await acquireAdvisoryLock(tx, `pred:${canonicalMatchId}`)
    const existing = await tx.prediction.findUnique({
      where: {
        userId_matchId_cycle_innings_over: {
          userId,
          matchId: canonicalMatchId,
          cycle: PROVIDER_PREDICTION_CYCLE,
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
          matchId: canonicalMatchId,
          cycle: PROVIDER_PREDICTION_CYCLE,
          innings,
          over,
          bucket,
          status: 'pending',
        },
      })
      await tx.leaderboard.upsert({
        where: { userId_matchId: { userId, matchId: canonicalMatchId } },
        create: { userId, matchId: canonicalMatchId, points: 0, correctPredictions: 0, predictionCount: 1 },
        update: { predictionCount: { increment: 1 } },
      })
      return prediction
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw conflict(`You already predicted over ${over + 1} of this innings.`, 'DUPLICATE_PREDICTION')
      }
      throw error
    }
  })

  return { prediction: serializePrediction(created), window: predictionWindow }
}

/** Settle any finished overs for a provider match (used by the leaderboard endpoint). */
export async function settleProviderMatchPredictions(matchIdInput: string): Promise<void> {
  const { row, context } = await resolveProviderMatch(matchIdInput, { fetchContext: true })
  if (!context || row.kind !== 'provider') return
  await settleProviderPredictions(row.id, computeLiveOverWindow(context))
}

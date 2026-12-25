import { acquireAdvisoryLock, prisma } from '../config/prisma'
import { notFound } from '../utils/errors'
import { logger } from '../utils/logger'
import { serializeBall, type SerializedBall } from '../utils/serializers'
import { publishEvent } from '../realtime/bus'
import { enqueueCommentary } from '../jobs/commentaryQueue'
import {
  deliveryRuns,
  deriveProgress,
  generateOutcome,
  inningsStartProgress,
  type ForcedOutcome,
} from './cricket'
import { toBallRecord, toMatchMeta } from './match.service'
import { getLeaderboard, settleOverPredictions, type SettledOver } from './prediction.service'
import { ensureInningsSummary } from './summary.service'

export interface PersistBallResult {
  serialized: SerializedBall
  newCycleStarted: boolean
  inningsCompleted: { cycle: number; innings: number } | null
  overCompleted: SettledOver | null
}

/**
 * Generate and persist the next delivery of a match, then broadcast it.
 *
 * Ordering guarantees:
 *  1. One transaction under a PostgreSQL advisory lock per match - works across
 *     any number of backend instances; seq is strictly increasing with no gaps.
 *  2. Over settlement (prediction scoring + leaderboard) commits atomically
 *     with the ball that completes the over.
 *  3. The ball is PERSISTED before anything is broadcast.
 *  4. Exactly one `ball` event is published per delivery; commentary is queued
 *     separately and broadcast when ready.
 */
export async function persistNextBall(matchId: string, forced?: ForcedOutcome): Promise<PersistBallResult> {
  const committed = await prisma.$transaction(
    async (tx) => {
      await acquireAdvisoryLock(tx, `balls:${matchId}`)

      let matchRow = await tx.match.findUnique({ where: { id: matchId } })
      if (!matchRow) throw notFound('Match not found')
      let meta = toMatchMeta(matchRow)

      const last = await tx.ball.findFirst({
        where: { matchId },
        orderBy: { seq: 'desc' },
        select: { seq: true },
      })
      const seq = (last?.seq ?? 0) + 1

      const cycleRows = await tx.ball.findMany({
        where: { matchId, cycle: matchRow.currentCycle },
        orderBy: { seq: 'asc' },
      })
      let cycleBalls = cycleRows.map(toBallRecord)
      let progress = deriveProgress(meta, cycleBalls)
      let newCycleStarted = false

      if (progress.cycleComplete) {
        // Both innings done: start the next T6 cycle so the demo never goes dark.
        newCycleStarted = true
        matchRow = await tx.match.update({
          where: { id: matchId },
          data: { currentCycle: matchRow.currentCycle + 1, currentInnings: 1 },
        })
        meta = toMatchMeta(matchRow)
        cycleBalls = []
        progress = inningsStartProgress(meta, 1, [])
      } else if (progress.inningsBreak) {
        matchRow = await tx.match.update({ where: { id: matchId }, data: { currentInnings: 2 } })
        meta = toMatchMeta(matchRow)
        progress = inningsStartProgress(meta, 2, cycleBalls)
      }

      const outcome = generateOutcome(forced)
      const created = await tx.ball.create({
        data: {
          matchId,
          seq,
          cycle: progress.cycle,
          innings: progress.innings,
          overNumber: progress.overNumber,
          ballNumber: progress.ballNumber,
          batterName: progress.striker ?? '',
          nonStrikerName: progress.nonStriker ?? '',
          bowlerName: progress.nextBowler ?? '',
          batterRuns: outcome.batterRuns,
          extras: outcome.extras,
          extraType: outcome.extraType,
          isLegal: outcome.isLegal,
          isWicket: outcome.isWicket,
          wicketType: outcome.wicketType,
        },
      })

      if (matchRow.currentInnings !== created.innings) {
        matchRow = await tx.match.update({ where: { id: matchId }, data: { currentInnings: created.innings } })
        meta = toMatchMeta(matchRow)
      }

      // The demo match always reports itself as SIMULATOR data with a fresh sync timestamp.
      await tx.match.update({
        where: { id: matchId },
        data: { lastSyncedAt: created.createdAt, sourceType: 'SIMULATOR', dataType: 'DELIVERY' },
      })

      const updatedBalls = [...cycleBalls, toBallRecord(created)].sort((a, b) => a.seq - b.seq)
      const after = deriveProgress(meta, updatedBalls)

      let overCompleted: SettledOver | null = null
      const overEndedByQuota = created.isLegal && created.ballNumber === 6
      if (overEndedByQuota || after.inningsComplete) {
        const overBalls = updatedBalls.filter(
          (ball) => ball.innings === created.innings && ball.overNumber === created.overNumber,
        )
        const runs = overBalls.reduce((sum, ball) => sum + deliveryRuns(ball), 0)
        overCompleted = await settleOverPredictions(tx, {
          matchId,
          cycle: created.cycle,
          innings: created.innings,
          over: created.overNumber,
          runs,
        })
      }

      return {
        created,
        newCycleStarted,
        inningsCompleted: after.inningsComplete ? { cycle: created.cycle, innings: created.innings } : null,
        overCompleted,
      }
    },
    { maxWait: 10_000, timeout: 15_000 },
  )

  const serialized = serializeBall(committed.created)

  // Persisted first, then broadcast.
  if (committed.newCycleStarted) {
    await publishEvent(matchId, {
      type: 'cycle_started',
      cycle: serialized.cycle,
      startedAt: new Date().toISOString(),
    })
  }
  await publishEvent(matchId, { type: 'ball', seq: serialized.seq, ball: serialized })
  enqueueCommentary(matchId, serialized.seq)

  if (committed.overCompleted) {
    const settled = committed.overCompleted
    await publishEvent(matchId, {
      type: 'over_complete',
      cycle: settled.cycle,
      innings: settled.innings,
      over: settled.over,
      totalRuns: settled.runs,
      actualBucket: settled.actualBucket,
      scoredPredictions: settled.predictionsScored,
    })
    const entries = await getLeaderboard(matchId)
    await publishEvent(matchId, { type: 'leaderboard', entries })
  }

  if (committed.inningsCompleted) {
    void ensureInningsSummary(matchId, committed.inningsCompleted.cycle, committed.inningsCompleted.innings).catch(
      (error) => {
        logger.error('summary', 'Innings summary generation failed', { error: (error as Error).message })
      },
    )
  }

  return {
    serialized,
    newCycleStarted: committed.newCycleStarted,
    inningsCompleted: committed.inningsCompleted,
    overCompleted: committed.overCompleted,
  }
}

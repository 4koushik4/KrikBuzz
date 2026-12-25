import { prisma } from '../config/prisma'
import { deliveryFactsFromBall, generateBallCommentary } from '../ai/commentary'
import { publishEvent } from '../realtime/bus'
import { logger } from '../utils/logger'

interface CommentaryJob {
  matchId: string
  seq: number
}

const MAX_CONCURRENCY = 2
const queue: CommentaryJob[] = []
const queued = new Set<string>()
let active = 0

export function getCommentaryQueueStats() {
  return { pending: queue.length, active }
}

/**
 * Commentary is generated asynchronously after a ball is persisted and
 * broadcast, so slow LLM calls never delay the live score. Jobs are processed
 * with bounded concurrency and are idempotent per ball.
 */
export function enqueueCommentary(matchId: string, seq: number) {
  const key = `${matchId}:${seq}`
  if (queued.has(key)) return
  queued.add(key)
  queue.push({ matchId, seq })
  pump()
}

function pump() {
  while (active < MAX_CONCURRENCY && queue.length > 0) {
    const job = queue.shift() as CommentaryJob
    active += 1
    void processJob(job)
      .catch((error) => {
        logger.error('commentary', 'Job failed', { matchId: job.matchId, seq: job.seq, error: (error as Error).message })
      })
      .finally(() => {
        active -= 1
        queued.delete(`${job.matchId}:${job.seq}`)
        pump()
      })
  }
}

async function processJob(job: CommentaryJob) {
  const ball = await prisma.ball.findUnique({
    where: { matchId_seq: { matchId: job.matchId, seq: job.seq } },
  })
  if (!ball || ball.commentary) return

  const startedAt = Date.now()
  const { commentary, source } = await generateBallCommentary(deliveryFactsFromBall(ball))

  // Claim the ball only if commentary is still missing so two workers can never double-write.
  const claimed = await prisma.ball.updateMany({
    where: { id: ball.id, commentary: null },
    data: { commentary, commentarySource: source },
  })
  if (claimed.count === 0) return

  await publishEvent(job.matchId, { type: 'commentary', seq: ball.seq, commentary, source })
  logger.debug('commentary', 'Ball commentary ready', { seq: ball.seq, source, ms: Date.now() - startedAt })
}

/** Re-queue balls that lost their commentary to a crash or restart. */
export async function recoverPendingCommentary(maxAgeMinutes = 20): Promise<number> {
  const since = new Date(Date.now() - maxAgeMinutes * 60_000)
  const rows = await prisma.ball.findMany({
    where: { commentary: null, createdAt: { gte: since } },
    orderBy: { seq: 'asc' },
    take: 300,
    select: { matchId: true, seq: true },
  })
  for (const row of rows) enqueueCommentary(row.matchId, row.seq)
  return rows.length
}

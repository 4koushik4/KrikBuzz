import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { Prisma, type Ball, type ProviderStatus, type ProviderSyncRun } from '@prisma/client'
import { env } from '../../config/env'
import { acquireAdvisoryLock, prisma } from '../../config/prisma'
import { enqueueCommentary } from '../../jobs/commentaryQueue'
import { publishEvent } from '../../realtime/bus'
import { logger } from '../../utils/logger'
import { serializeBall } from '../../utils/serializers'
import {
  fetchCricbuzzDeliveries,
  fetchCricbuzzMatches,
  fetchCricbuzzScorecard,
  isProviderConfigured,
  ProviderError,
  triggerCricbuzzSync,
} from './cricbuzz.client'
import type { WireScorecard } from './cricbuzz.schemas'
import {
  isProviderSnapshot,
  normalizeCricbuzzDelivery,
  normalizeCricbuzzMatches,
  providerScoreline,
  type NormalizedCricbuzzDelivery,
  type NormalizedProviderMatch,
  type ProviderSnapshot,
  type ProviderState,
} from './normalize'

export const PROVIDER_NAME = 'cricbuzz'

const LOCK_TTL_MS = 60_000
const LOCK_OWNER = `${os.hostname()}-${process.pid}-${randomUUID().slice(0, 8)}`
const UPDATE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000

export class ProviderSyncBusyError extends Error {
  constructor(message = 'A live sync is already running. Try again in a moment.') {
    super(message)
    this.name = 'ProviderSyncBusyError'
  }
}

export async function getProviderStatusRow() {
  return prisma.providerStatus.findUnique({ where: { provider: PROVIDER_NAME } })
}

export interface ProviderStatusView {
  name: string
  configured: boolean
  lastAttemptAt: string | null
  lastSuccessAt: string | null
  lastError: string | null
  lastErrorAt: string | null
  scraperState: string | null
  scraperLimitation: string | null
  discoveredActive: number | null
  requestsMade: number | null
  cacheHits: number | null
}

export async function getProviderStatusView(): Promise<ProviderStatusView> {
  const row = await getProviderStatusRow()
  return {
    name: PROVIDER_NAME,
    configured: isProviderConfigured(),
    lastAttemptAt: row?.lastAttemptAt?.toISOString() ?? null,
    lastSuccessAt: row?.lastSuccessAt?.toISOString() ?? null,
    lastError: row?.lastError ?? null,
    lastErrorAt: row?.lastErrorAt?.toISOString() ?? null,
    scraperState: row?.scraperState ?? null,
    scraperLimitation: row?.scraperLimitation ?? null,
    discoveredActive: row?.discoveredActive ?? null,
    requestsMade: row?.requestsMade ?? null,
    cacheHits: row?.cacheHits ?? null,
  }
}

export interface SyncRunView {
  id: string
  provider: string
  trigger: string
  status: string
  startedAt: string
  finishedAt: string | null
  durationMs: number | null
  matchesSeen: number
  matchesCreated: number
  matchesUpdated: number
  deliveriesNew: number
  deliveriesSkipped: number
  requestsMade: number | null
  cacheHits: number | null
  error: string | null
}

export function serializeSyncRun(run: ProviderSyncRun): SyncRunView {
  return {
    id: run.id,
    provider: run.provider,
    trigger: run.trigger,
    status: run.status,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    durationMs: run.durationMs,
    matchesSeen: run.matchesSeen,
    matchesCreated: run.matchesCreated,
    matchesUpdated: run.matchesUpdated,
    deliveriesNew: run.deliveriesNew,
    deliveriesSkipped: run.deliveriesSkipped,
    requestsMade: run.requestsMade,
    cacheHits: run.cacheHits,
    error: run.error,
  }
}

/** Runs stuck in "running" after a crash or restart are closed out as failed. */
async function sweepStaleRuns(): Promise<void> {
  await prisma.providerSyncRun
    .updateMany({
      where: { status: 'running', startedAt: { lt: new Date(Date.now() - 5 * 60_000) } },
      data: {
        status: 'failed',
        finishedAt: new Date(),
        error: 'Interrupted before completion (the server restarted or the sync timed out).',
      },
    })
    .catch(() => undefined)
}

export async function getProviderSyncRuns(limit = 12): Promise<{ runs: SyncRunView[]; failures: SyncRunView[] }> {
  await sweepStaleRuns()
  const [runs, failures] = await Promise.all([
    prisma.providerSyncRun.findMany({ orderBy: { startedAt: 'desc' }, take: limit }),
    prisma.providerSyncRun.findMany({ where: { status: 'failed' }, orderBy: { startedAt: 'desc' }, take: 6 }),
  ])
  return { runs: runs.map(serializeSyncRun), failures: failures.map(serializeSyncRun) }
}

async function acquireLock(): Promise<boolean> {
  const now = new Date()
  const expiresAt = new Date(now.getTime() + LOCK_TTL_MS)
  const rows = await prisma.$queryRaw<Array<{ provider: string }>>`
    INSERT INTO provider_status (provider, "updatedAt", "lockOwner", "lockExpiresAt")
    VALUES (${PROVIDER_NAME}, ${now}, ${LOCK_OWNER}, ${expiresAt})
    ON CONFLICT (provider) DO UPDATE
      SET "lockOwner" = EXCLUDED."lockOwner",
          "lockExpiresAt" = EXCLUDED."lockExpiresAt",
          "updatedAt" = EXCLUDED."updatedAt"
      WHERE provider_status."lockExpiresAt" IS NULL
         OR provider_status."lockExpiresAt" < ${now}
         OR provider_status."lockOwner" = ${LOCK_OWNER}
    RETURNING provider
  `
  return rows.length > 0
}

async function releaseLock(): Promise<void> {
  await prisma.providerStatus
    .updateMany({ where: { provider: PROVIDER_NAME, lockOwner: LOCK_OWNER }, data: { lockOwner: null, lockExpiresAt: null } })
    .catch(() => undefined)
}

export interface SyncOutcome {
  trigger: 'auto' | 'manual'
  status: 'success' | 'skipped'
  skipped?: 'locked' | 'not-configured'
  runId: string | null
  matchesSeen: number
  matchesCreated: number
  matchesUpdated: number
  deliveriesNew: number
  deliveriesSkipped: number
  changedMatchIds: string[]
  requestsMade: number | null
  cacheHits: number | null
  durationMs: number
}

function skippedOutcome(
  trigger: 'auto' | 'manual',
  skipped: NonNullable<SyncOutcome['skipped']>,
  extra: Partial<SyncOutcome> = {},
): SyncOutcome {
  return {
    trigger,
    status: 'skipped',
    skipped,
    runId: null,
    matchesSeen: 0,
    matchesCreated: 0,
    matchesUpdated: 0,
    deliveriesNew: 0,
    deliveriesSkipped: 0,
    changedMatchIds: [],
    requestsMade: null,
    cacheHits: null,
    durationMs: 0,
    ...extra,
  }
}

type ExistingMatch = {
  id: string
  sourceMatchId: string | null
  status: string
  statusText: string | null
  providerSnapshot: Prisma.JsonValue | null
  providerScorecard: Prisma.JsonValue | null
}

// JSONB reorders object keys, so compare the snapshot fields explicitly instead of by JSON string.
function snapshotsEqual(previous: ProviderSnapshot | null, next: ProviderSnapshot): boolean {
  if (!previous) return false
  if (
    previous.state !== next.state ||
    previous.statusText !== next.statusText ||
    previous.target !== next.target ||
    previous.runsNeeded !== next.runsNeeded ||
    previous.ballsRemaining !== next.ballsRemaining ||
    previous.requiredRunRate !== next.requiredRunRate ||
    previous.innings.length !== next.innings.length
  ) {
    return false
  }
  return previous.innings.every((innings, index) => {
    const other = next.innings[index]
    return (
      innings.team === other.team &&
      innings.teamShort === other.teamShort &&
      innings.teamImage === other.teamImage &&
      innings.runs === other.runs &&
      innings.wickets === other.wickets &&
      innings.overs === other.overs &&
      innings.legalBalls === other.legalBalls &&
      innings.runRate === other.runRate
    )
  })
}

function matchPayload(match: NormalizedProviderMatch, syncedAt: Date) {
  return {
    name: match.name,
    teamA: match.teamA,
    teamB: match.teamB,
    teamAShort: match.teamAShort,
    teamBShort: match.teamBShort,
    totalOvers: match.formatOvers,
    status: match.state,
    competition: match.competition,
    matchType: match.matchType,
    startTime: match.startTime,
    statusText: match.statusText,
    venue: match.venue,
    teamAImage: match.teamAImage,
    teamBImage: match.teamBImage,
    sourceType: 'CRICBUZZ' as const,
    sourceMatchId: match.sourceMatchId,
    dataType: 'SCORE_SNAPSHOT' as const,
    providerSnapshot: match.snapshot as unknown as Prisma.InputJsonValue,
    lastSyncedAt: syncedAt,
  }
}

interface DeliveryIngestResult {
  created: Ball[]
  newCount: number
  skipped: number
  corrections: number
}

/**
 * Persist verified deliveries for one match.
 *
 *  - One transaction under a per-match advisory lock assigns strictly increasing
 *    internal sequence numbers to genuine new deliveries.
 *  - `sourceRecordKey` is unique per match, so repeated syncs skip duplicates.
 *  - A changed repeat for the same delivery updates the stored row (correction)
 *    without burning a new sequence number.
 */
async function ingestDeliveries(
  matchId: string,
  incoming: NormalizedCricbuzzDelivery[],
): Promise<DeliveryIngestResult> {
  const byKey = new Map<string, NormalizedCricbuzzDelivery>()
  for (const delivery of incoming) byKey.set(delivery.sourceRecordKey, delivery)
  const deliveries = [...byKey.values()]
  if (deliveries.length === 0) return { created: [], newCount: 0, skipped: 0, corrections: 0 }

  return prisma.$transaction(
    async (tx) => {
      await acquireAdvisoryLock(tx, `balls:${matchId}`)

      const existingRows = await tx.ball.findMany({
        where: { matchId, sourceRecordKey: { in: deliveries.map((delivery) => delivery.sourceRecordKey) } },
        select: {
          id: true,
          sourceRecordKey: true,
          batterRuns: true,
          extras: true,
          isWicket: true,
          isLegal: true,
          sourceDescription: true,
          wicketType: true,
        },
      })
      const existingByKey = new Map(existingRows.map((row) => [row.sourceRecordKey as string, row]))

      const last = await tx.ball.findFirst({
        where: { matchId },
        orderBy: { seq: 'desc' },
        select: { seq: true },
      })
      let seq = last?.seq ?? 0

      const created: Ball[] = []
      let skipped = 0
      let corrections = 0

      for (const delivery of deliveries) {
        const existing = existingByKey.get(delivery.sourceRecordKey)
        if (existing) {
          const changed =
            existing.batterRuns !== delivery.batterRuns ||
            existing.extras !== delivery.extras ||
            existing.isWicket !== delivery.isWicket ||
            existing.isLegal !== delivery.isLegal ||
            (existing.wicketType ?? null) !== delivery.wicketType ||
            (existing.sourceDescription ?? '') !== delivery.sourceDescription
          if (changed) {
            await tx.ball.update({
              where: { id: existing.id },
              data: {
                batterRuns: delivery.batterRuns,
                extras: delivery.extras,
                extraType: delivery.extraType,
                isLegal: delivery.isLegal,
                isWicket: delivery.isWicket,
                wicketType: delivery.wicketType,
                sourceDescription: delivery.sourceDescription,
                sourceTimestamp: delivery.sourceTimestamp,
              },
            })
            corrections += 1
          } else {
            skipped += 1
          }
          continue
        }

        seq += 1
        const row = await tx.ball.create({
          data: {
            matchId,
            seq,
            cycle: 1,
            innings: delivery.innings,
            overNumber: delivery.overNumber,
            ballNumber: delivery.ballNumber,
            batterName: delivery.batterName,
            nonStrikerName: '',
            bowlerName: delivery.bowlerName,
            batterRuns: delivery.batterRuns,
            extras: delivery.extras,
            extraType: delivery.extraType,
            isLegal: delivery.isLegal,
            isWicket: delivery.isWicket,
            wicketType: delivery.wicketType,
            sourceRecordKey: delivery.sourceRecordKey,
            sourceDescription: delivery.sourceDescription,
            sourceTimestamp: delivery.sourceTimestamp,
            dataType: 'DELIVERY',
          },
        })
        created.push(row)
      }

      return { created, newCount: created.length, skipped, corrections }
    },
    { maxWait: 10_000, timeout: 15_000 },
  )
}

async function ingestScorecard(match: NormalizedProviderMatch, syncedAt: Date): Promise<boolean> {
  let scorecard: WireScorecard | null = null
  try {
    const response = await fetchCricbuzzScorecard(match.sourceMatchId)
    if (response.available && response.scorecard) scorecard = response.scorecard
  } catch (error) {
    if (error instanceof ProviderError && error.status === 404) return false
    throw error
  }
  if (!scorecard) return false

  const existing = await prisma.match.findUnique({
    where: { id: match.id },
    select: { providerScorecard: true },
  })
  const changed =
    !existing?.providerScorecard ||
    JSON.stringify(existing.providerScorecard) !== JSON.stringify(scorecard)
  if (changed) {
    await prisma.match.update({
      where: { id: match.id },
      data: { providerScorecard: scorecard as unknown as Prisma.InputJsonValue, lastSyncedAt: syncedAt },
    })
  }
  return changed
}

/**
 * Pull normalized Cricbuzz data from the internal Python service and persist it.
 *
 * The Python service performs the polite scraping; this backend validates its
 * payloads, maps source ids to internal ids, deduplicates deliveries, assigns
 * sequence numbers, stores everything in PostgreSQL and broadcasts through the
 * native WebSocket bus. If the service is unavailable the stored matches and the
 * permanent demo simulator keep working.
 */
export async function runProviderSync(trigger: 'auto' | 'manual'): Promise<SyncOutcome> {
  if (!isProviderConfigured()) {
    if (trigger === 'auto') return skippedOutcome(trigger, 'not-configured')
    throw new ProviderError(
      'NOT_CONFIGURED',
      'The live data service is not configured. Add the service credentials to sync real matches.',
    )
  }

  const acquired = await acquireLock()
  if (!acquired) {
    if (trigger === 'auto') return skippedOutcome(trigger, 'locked')
    throw new ProviderSyncBusyError()
  }

  const startedAt = Date.now()
  let runId: string | null = null

  try {
    await sweepStaleRuns()
    const run = await prisma.providerSyncRun.create({
      data: { provider: PROVIDER_NAME, trigger, status: 'running' },
    })
    runId = run.id

    // A manual admin sync asks the Python service to refresh its source data first.
    if (trigger === 'manual') {
      await triggerCricbuzzSync()
    }

    const feed = await fetchCricbuzzMatches()
    const normalized = normalizeCricbuzzMatches(feed.matches)
    const syncedAt = new Date()

    const existingRows = await prisma.match.findMany({
      where: { sourceType: 'CRICBUZZ' },
      select: {
        id: true,
        sourceMatchId: true,
        status: true,
        statusText: true,
        providerSnapshot: true,
        providerScorecard: true,
      },
    })
    const existingBySourceId = new Map<string, ExistingMatch>(
      existingRows.filter((row) => row.sourceMatchId).map((row) => [row.sourceMatchId as string, row]),
    )

    let created = 0
    let updated = 0
    let deliveriesNew = 0
    let deliveriesSkipped = 0
    const changed: Array<{ id: string; state: ProviderState; statusText: string; scoreline: string }> = []
    const unchangedIds: string[] = []

    for (const match of normalized) {
      const existing = existingBySourceId.get(match.sourceMatchId) ?? null
      const scoreline = providerScoreline(match.snapshot.innings)
      const payload = matchPayload(match, syncedAt)

      if (!existing) {
        try {
          await prisma.match.create({
            data: {
              id: match.id,
              kind: 'provider',
              squadA: [],
              squadB: [],
              visible: true,
              ...payload,
            },
          })
          created += 1
          changed.push({ id: match.id, state: match.state, statusText: match.statusText, scoreline })
          await prisma.providerUpdate.create({
            data: { matchId: match.id, state: match.state, statusText: match.statusText, scoreline, at: syncedAt },
          })
        } catch (error) {
          // Another instance inserted the same source match between read and write: update it instead.
          if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error
          await prisma.match.update({ where: { id: match.id }, data: payload })
          updated += 1
        }
      } else {
        const prevSnapshot =
          existing.providerSnapshot !== null && isProviderSnapshot(existing.providerSnapshot)
            ? existing.providerSnapshot
            : null
        const prevLine = prevSnapshot ? providerScoreline(prevSnapshot.innings) : ''
        const sameSnapshot = snapshotsEqual(prevSnapshot, match.snapshot)
        const sameStatus =
          existing.status === match.state && (existing.statusText ?? '') === match.statusText
        const sameLine = prevLine === scoreline

        if (sameSnapshot && sameStatus && sameLine) {
          unchangedIds.push(match.id)
        } else {
          await prisma.match.update({ where: { id: match.id }, data: payload })
          updated += 1
          if (!sameStatus || !sameLine) {
            changed.push({ id: match.id, state: match.state, statusText: match.statusText, scoreline })
            await prisma.providerUpdate.create({
              data: { matchId: match.id, state: match.state, statusText: match.statusText, scoreline, at: syncedAt },
            })
          }
        }
      }

      // Verified deliveries + scorecard from the service, if this match has them.
      const shouldFetchDeliveries =
        match.deliveriesAvailable || match.state === 'live' || match.state === 'completed'
      if (shouldFetchDeliveries) {
        try {
          const deliveriesResponse = await fetchCricbuzzDeliveries(match.sourceMatchId)
          const normalizedDeliveries = deliveriesResponse.deliveries
            .map((delivery) => normalizeCricbuzzDelivery(delivery, match.sourceMatchId))
            .filter((delivery): delivery is NormalizedCricbuzzDelivery => delivery !== null)
          const result = await ingestDeliveries(match.id, normalizedDeliveries)
          deliveriesNew += result.newCount
          deliveriesSkipped += result.skipped
          for (const ball of result.created) {
            const serialized = serializeBall(ball)
            await publishEvent(match.id, { type: 'ball', seq: serialized.seq, ball: serialized })
            enqueueCommentary(match.id, serialized.seq)
          }
        } catch (error) {
          if (!(error instanceof ProviderError) || error.status !== 404) {
            logger.warn('provider', 'Delivery ingestion failed for match', {
              matchId: match.id,
              error: (error as Error).message,
            })
          }
        }
      }

      if (match.scorecardAvailable || match.state === 'completed') {
        try {
          await ingestScorecard(match, syncedAt)
        } catch (error) {
          logger.warn('provider', 'Scorecard ingestion failed for match', {
            matchId: match.id,
            error: (error as Error).message,
          })
        }
      }
    }

    if (unchangedIds.length > 0) {
      await prisma.match.updateMany({ where: { id: { in: unchangedIds } }, data: { lastSyncedAt: syncedAt } })
    }
    await prisma.providerUpdate.deleteMany({ where: { at: { lt: new Date(syncedAt.getTime() - UPDATE_RETENTION_MS) } } })

    const durationMs = Date.now() - startedAt
    const scraperError = feed.sync.limitation ?? feed.sync.last_error ?? null

    await prisma.providerStatus.update({
      where: { provider: PROVIDER_NAME },
      data: {
        lastAttemptAt: syncedAt,
        // A blocked or limited scraper has not completed a sync; keep the last real success time.
        lastSuccessAt: scraperError ? undefined : syncedAt,
        lastError: scraperError,
        lastErrorAt: scraperError ? syncedAt : null,
        scraperState: feed.sync.scraper_state,
        scraperLimitation: feed.sync.limitation,
        discoveredActive: feed.sync.active_matches,
        requestsMade: feed.sync.requests_made,
        cacheHits: feed.sync.cache_hits,
        lockOwner: null,
        lockExpiresAt: null,
      },
    })
    await prisma.providerSyncRun.update({
      where: { id: run.id },
      data: {
        status: 'success',
        finishedAt: new Date(),
        durationMs,
        matchesSeen: normalized.length,
        matchesCreated: created,
        matchesUpdated: updated,
        deliveriesNew,
        deliveriesSkipped,
        requestsMade: feed.sync.requests_made,
        cacheHits: feed.sync.cache_hits,
      },
    })

    for (const item of changed) {
      await publishEvent(item.id, {
        type: 'snapshot_updated',
        matchId: item.id,
        state: item.state,
        statusText: item.statusText,
        scoreline: item.scoreline,
        at: syncedAt.toISOString(),
      }).catch(() => undefined)
    }

    logger.info('provider', 'Cricbuzz sync complete', {
      trigger,
      seen: normalized.length,
      created,
      updated,
      changed: changed.length,
      deliveriesNew,
      deliveriesSkipped,
      scraperState: feed.sync.scraper_state,
      durationMs,
    })

    return {
      trigger,
      status: 'success',
      runId: run.id,
      matchesSeen: normalized.length,
      matchesCreated: created,
      matchesUpdated: updated,
      deliveriesNew,
      deliveriesSkipped,
      changedMatchIds: changed.map((item) => item.id),
      requestsMade: feed.sync.requests_made,
      cacheHits: feed.sync.cache_hits,
      durationMs,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Live sync failed'
    const failedAt = new Date()
    const durationMs = Date.now() - startedAt

    await prisma.providerStatus
      .update({
        where: { provider: PROVIDER_NAME },
        data: {
          lastAttemptAt: failedAt,
          lastError: message.slice(0, 500),
          lastErrorAt: failedAt,
          scraperState:
            error instanceof ProviderError
              ? error.code === 'UNAUTHORIZED'
                ? 'blocked'
                : 'unavailable'
              : undefined,
          scraperLimitation: error instanceof ProviderError ? message.slice(0, 500) : undefined,
          lockOwner: null,
          lockExpiresAt: null,
        },
      })
      .catch(() => undefined)

    if (runId) {
      await prisma.providerSyncRun
        .update({
          where: { id: runId },
          data: {
            status: 'failed',
            finishedAt: failedAt,
            durationMs,
            error: message.slice(0, 500),
          },
        })
        .catch(() => undefined)
    }

    throw error
  }
}

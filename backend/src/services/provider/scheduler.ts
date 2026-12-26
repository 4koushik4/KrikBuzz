import { env } from '../../config/env'
import { prisma } from '../../config/prisma'
import { logger } from '../../utils/logger'
import { fetchCricbuzzHealth, fetchCricbuzzSyncStatus, isProviderConfigured, ProviderError } from './cricbuzz.client'
import { getProviderStatusRow, getProviderStatusView, runProviderSync } from './sync.service'

export interface ScraperProbe {
  reachable: boolean
  service: string
  version: string | null
  /** ok | degraded | blocked | error | idle | syncing | unreachable */
  status: string
  /** ok | blocked | robots_disallowed | rate_limited | unavailable | unknown */
  state: string
  limitation: string | null
  syncEnabled: boolean
  running: boolean
  lastSyncAt: string | null
  lastAttemptAt: string | null
  nextSyncAt: string | null
  discovered: { live: number; upcoming: number; completed: number; total: number }
  activeMatches: number
  requestsMade: number
  cacheHits: number
  retries: number
  lastDataFreshness: number | null
  rateLimitPerMinute: number
  lastError: string | null
}

export interface ProviderMeta {
  name: string
  configured: boolean
  lastAttemptAt: string | null
  lastSuccessAt: string | null
  lastError: string | null
  lastErrorAt: string | null
  stale: boolean
  staleAfterMs: number
  scraper: ScraperProbe
  autoSync: {
    enabled: boolean
    liveIntervalMs: number
    idleIntervalMs: number
    nextAt: string | null
    scheduledDelayMs: number | null
  }
}

const PROBE_TTL_MS = 5_000

let timer: NodeJS.Timeout | null = null
let active = false
let authPaused = false
let scheduledDelayMs: number | null = null
let nextAutoSyncAt: number | null = null
let probeCache: { at: number; value: ScraperProbe } | null = null

function unavailableProbe(limitation: string | null): ScraperProbe {
  return {
    reachable: false,
    service: 'cricbuzz-data-service',
    version: null,
    status: 'unreachable',
    state: 'unavailable',
    limitation,
    syncEnabled: false,
    running: false,
    lastSyncAt: null,
    lastAttemptAt: null,
    nextSyncAt: null,
    discovered: { live: 0, upcoming: 0, completed: 0, total: 0 },
    activeMatches: 0,
    requestsMade: 0,
    cacheHits: 0,
    retries: 0,
    lastDataFreshness: null,
    rateLimitPerMinute: 0,
    lastError: limitation,
  }
}

/** Probes the Python data service for scraper health, cached briefly to keep meta cheap. */
export async function probeScraper(force = false): Promise<ScraperProbe> {
  if (!isProviderConfigured()) {
    return unavailableProbe('Live data service is not configured (service credentials missing).')
  }
  if (!force && probeCache && Date.now() - probeCache.at < PROBE_TTL_MS) return probeCache.value

  try {
    const [health, status] = await Promise.all([fetchCricbuzzHealth(), fetchCricbuzzSyncStatus()])
    const value: ScraperProbe = {
      reachable: true,
      service: health.service,
      version: health.version,
      status: status.status,
      state: status.scraper_state,
      limitation: status.limitation ?? health.limitation ?? null,
      syncEnabled: status.enabled,
      running: status.running,
      lastSyncAt: status.last_success_at,
      lastAttemptAt: status.last_attempt_at,
      nextSyncAt: status.next_sync_at,
      discovered: {
        live: status.discovered.live ?? 0,
        upcoming: status.discovered.upcoming ?? 0,
        completed: status.discovered.completed ?? 0,
        total: status.discovered.total ?? 0,
      },
      activeMatches: status.active_matches,
      requestsMade: status.requests_made,
      cacheHits: status.cache_hits,
      retries: status.retries,
      lastDataFreshness: status.last_data_freshness,
      rateLimitPerMinute: status.rate_limit_per_minute,
      lastError: status.last_error,
    }
    probeCache = { at: Date.now(), value }
    return value
  } catch (error) {
    const value = unavailableProbe((error as Error).message)
    probeCache = { at: Date.now(), value }
    return value
  }
}

export function invalidateScraperProbe(): void {
  probeCache = null
}

export function computeAutoSyncDelay(input: { liveCount: number }): number {
  return input.liveCount > 0 ? env.CRICBUZZ_SYNC_INTERVAL_MS : env.CRICBUZZ_IDLE_SYNC_INTERVAL_MS
}

async function countLiveProviderMatches(): Promise<number> {
  return prisma.match.count({ where: { sourceType: 'CRICBUZZ', status: 'live', visible: true } })
}

async function scheduleNext(): Promise<void> {
  if (!active || authPaused) return
  const [row, liveCount] = await Promise.all([getProviderStatusRow(), countLiveProviderMatches()])
  let delay = computeAutoSyncDelay({ liveCount })
  // First run after boot should populate matches promptly rather than wait a full idle interval.
  if (!row?.lastSuccessAt) delay = Math.min(delay, 5_000)
  scheduledDelayMs = delay
  nextAutoSyncAt = Date.now() + delay
  timer = setTimeout(() => void tick(), delay)
  timer.unref?.()
}

async function tick(): Promise<void> {
  timer = null
  nextAutoSyncAt = null
  try {
    await runProviderSync('auto')
    authPaused = false
  } catch (error) {
    if (error instanceof ProviderError && (error.code === 'UNAUTHORIZED' || error.code === 'NOT_CONFIGURED')) {
      authPaused = true
      scheduledDelayMs = null
      logger.info('provider', 'Automatic Cricbuzz sync paused (credentials rejected or missing)')
      return
    }
    logger.warn('provider', 'Automatic Cricbuzz sync failed', { error: (error as Error).message })
  } finally {
    invalidateScraperProbe()
    if (!authPaused) {
      await scheduleNext().catch((error) => {
        logger.error('provider', 'Failed to schedule next sync', { error: (error as Error).message })
      })
    }
  }
}

export function startProviderScheduler(): boolean {
  if (active) return true
  if (env.NODE_ENV === 'test' || !env.CRICBUZZ_SYNC_ENABLED || !isProviderConfigured()) return false
  active = true
  void scheduleNext().catch((error) => {
    logger.error('provider', 'Cricbuzz sync scheduler failed to start', { error: (error as Error).message })
  })
  logger.info('provider', 'Cricbuzz sync scheduler started', {
    liveIntervalMs: env.CRICBUZZ_SYNC_INTERVAL_MS,
    idleIntervalMs: env.CRICBUZZ_IDLE_SYNC_INTERVAL_MS,
  })
  return true
}

export function stopProviderScheduler(): void {
  active = false
  authPaused = false
  if (timer) clearTimeout(timer)
  timer = null
  nextAutoSyncAt = null
  scheduledDelayMs = null
}

/** Recompute the next automatic run (called after a manual sync so cadence stays consistent). */
export function rescheduleProviderSync(): void {
  invalidateScraperProbe()
  authPaused = false
  if (!active) return
  if (timer) clearTimeout(timer)
  timer = null
  nextAutoSyncAt = null
  void scheduleNext().catch(() => undefined)
}

export function getSchedulerState() {
  return {
    enabled: env.CRICBUZZ_SYNC_ENABLED && isProviderConfigured(),
    active,
    liveIntervalMs: env.CRICBUZZ_SYNC_INTERVAL_MS,
    idleIntervalMs: env.CRICBUZZ_IDLE_SYNC_INTERVAL_MS,
    scheduledDelayMs,
    nextAutoSyncAt: nextAutoSyncAt ? new Date(nextAutoSyncAt).toISOString() : null,
  }
}

export async function getProviderMeta(): Promise<ProviderMeta> {
  const [view, probe] = await Promise.all([getProviderStatusView(), probeScraper()])
  const scheduler = getSchedulerState()
  const staleAfterMs = Math.max(2 * (scheduledDelayMs ?? env.CRICBUZZ_SYNC_INTERVAL_MS), 60_000)
  const lastSuccess = view.lastSuccessAt ? Date.parse(view.lastSuccessAt) : null
  const scraperTrouble = probe.state !== 'ok' && probe.state !== 'unknown'
  const stale =
    view.configured && (scraperTrouble || lastSuccess === null || Date.now() - lastSuccess > staleAfterMs)
  return {
    name: view.name,
    configured: view.configured,
    lastAttemptAt: view.lastAttemptAt,
    lastSuccessAt: view.lastSuccessAt,
    lastError: probe.limitation ?? view.lastError,
    lastErrorAt: view.lastErrorAt,
    stale,
    staleAfterMs,
    scraper: probe,
    autoSync: {
      enabled: scheduler.enabled,
      liveIntervalMs: scheduler.liveIntervalMs,
      idleIntervalMs: scheduler.idleIntervalMs,
      nextAt: probe.nextSyncAt ?? scheduler.nextAutoSyncAt,
      scheduledDelayMs: scheduler.scheduledDelayMs,
    },
  }
}

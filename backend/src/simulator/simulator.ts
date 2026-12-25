import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { env } from '../config/env'
import { prisma } from '../config/prisma'
import { persistNextBall } from '../services/ball.service'
import { logger } from '../utils/logger'
import type { ForcedOutcome } from '../services/cricket'

const LOCK_ID = 'sim:demo'
const LOCK_TTL_MS = 15_000

/**
 * Demo match simulator.
 *
 * Runs one delivery every SIMULATOR_INTERVAL_MS for the `demo` match. Leadership
 * is leased in PostgreSQL (`simulator_locks`): only the instance holding a
 * non-expired lease generates balls, so running several backend instances never
 * produces duplicate deliveries. If the leader dies, another instance takes
 * over within LOCK_TTL_MS.
 *
 * `persistNextBall` additionally serializes every delivery with an advisory
 * lock, so even a brief split-brain cannot create conflicting balls.
 */
export class DemoSimulator {
  readonly ownerId = `${os.hostname()}-${process.pid}-${randomUUID().slice(0, 8)}`
  readonly matchId = 'demo'
  private timer: NodeJS.Timeout | null = null
  private tickInFlight = false
  private leader = false
  private lastErrorLogAt = 0

  get isLeader(): boolean {
    return this.leader
  }

  get isRunning(): boolean {
    return this.timer !== null
  }

  start() {
    if (this.timer) return
    this.timer = setInterval(() => void this.tick(), env.SIMULATOR_INTERVAL_MS)
    void this.tick()
    logger.info('simulator', 'Simulator loop started', {
      ownerId: this.ownerId,
      intervalMs: env.SIMULATOR_INTERVAL_MS,
      enabled: env.SIMULATOR_ENABLED,
    })
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  /** Called once per interval: lease leadership, then bowl one delivery. */
  async tick(forced?: ForcedOutcome) {
    if (this.tickInFlight) return
    this.tickInFlight = true
    try {
      if (!env.SIMULATOR_ENABLED) return
      const leading = await this.renewLease()
      if (!leading) return
      const match = await prisma.match.findUnique({ where: { id: this.matchId }, select: { status: true } })
      if (!match || match.status !== 'live') return
      await persistNextBall(this.matchId, forced)
    } catch (error) {
      const now = Date.now()
      if (now - this.lastErrorLogAt > 10_000) {
        this.lastErrorLogAt = now
        logger.error('simulator', 'Tick failed', { error: (error as Error).message })
      }
    } finally {
      this.tickInFlight = false
    }
  }

  private async renewLease(): Promise<boolean> {
    const now = new Date()
    const expiresAt = new Date(now.getTime() + LOCK_TTL_MS)
    const rows = await prisma.$queryRaw<Array<{ ownerId: string }>>`
      INSERT INTO simulator_locks (id, "ownerId", "expiresAt", "updatedAt")
      VALUES (${LOCK_ID}, ${this.ownerId}, ${expiresAt}, ${now})
      ON CONFLICT (id) DO UPDATE
        SET "ownerId" = EXCLUDED."ownerId",
            "expiresAt" = EXCLUDED."expiresAt",
            "updatedAt" = EXCLUDED."updatedAt"
        WHERE simulator_locks."expiresAt" < ${now}
           OR simulator_locks."ownerId" = ${this.ownerId}
      RETURNING "ownerId"
    `
    const acquired = rows.length > 0 && rows[0].ownerId === this.ownerId
    if (acquired && !this.leader) {
      logger.info('simulator', 'Acquired simulator leadership', { ownerId: this.ownerId })
    } else if (!acquired && this.leader) {
      logger.warn('simulator', 'Lost simulator leadership', { ownerId: this.ownerId })
    }
    this.leader = acquired
    return acquired
  }
}

export const demoSimulator = new DemoSimulator()

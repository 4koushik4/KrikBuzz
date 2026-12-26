import type { Request, Response } from 'express'
import { z } from 'zod'
import { moderationFlagReason } from '../ai/moderation'
import { getAiStatus } from '../ai/provider'
import { env } from '../config/env'
import { prisma } from '../config/prisma'
import { getCommentaryQueueStats } from '../jobs/commentaryQueue'
import { getHubStats } from '../realtime/hub'
import { ProviderError } from '../services/provider/cricbuzz.client'
import { getProviderMeta, probeScraper, rescheduleProviderSync } from '../services/provider/scheduler'
import {
  getProviderStatusView,
  getProviderSyncRuns,
  ProviderSyncBusyError,
  runProviderSync,
} from '../services/provider/sync.service'
import {
  buildPublicProfile,
  getUserStorageStatus,
  setProfileMeta,
  syncUserToSupabase,
} from '../services/userStorage.service'
import { demoSimulator } from '../simulator/simulator'
import { recentSystemErrors } from '../utils/errorLog'
import { AppError, notFound } from '../utils/errors'

/** GET /api/admin/overview - provider health, sync logs, matches, simulator, users. */
export async function overview(_req: Request, res: Response) {
  const [provider, status, scraperProbe, syncRuns, matches, usersCount, demoMatch, providerByState, hubStats] =
    await Promise.all([
      getProviderMeta(),
      getProviderStatusView(),
      probeScraper(true),
      getProviderSyncRuns(12),
      prisma.match.findMany({
        orderBy: [{ kind: 'asc' }, { startTime: 'desc' }],
        take: 400,
        select: {
          id: true,
          kind: true,
          sourceType: true,
          sourceMatchId: true,
          dataType: true,
          name: true,
          teamA: true,
          teamB: true,
          teamAShort: true,
          teamBShort: true,
          status: true,
          statusText: true,
          competition: true,
          matchType: true,
          startTime: true,
          lastSyncedAt: true,
          visible: true,
        },
      }),
      prisma.user.count(),
      prisma.match.findUnique({
        where: { id: 'demo' },
        select: {
          id: true,
          status: true,
          sourceType: true,
          sourceMatchId: true,
          dataType: true,
          currentCycle: true,
          currentInnings: true,
          totalOvers: true,
          _count: { select: { balls: true } },
        },
      }),
      prisma.match.groupBy({ by: ['status'], where: { sourceType: 'CRICBUZZ' }, _count: { _all: true } }),
      Promise.resolve(getHubStats()),
    ])

  // Compact system monitoring snapshot (backend, database, websocket, AI, recent errors).
  const dbStart = Date.now()
  let databaseConnected = true
  let databaseError: string | null = null
  try {
    await prisma.$queryRaw`SELECT 1`
  } catch (error) {
    databaseConnected = false
    databaseError = error instanceof Error ? error.message.slice(0, 200) : 'Database check failed'
  }
  const databaseLatencyMs = databaseConnected ? Date.now() - dbStart : null
  const aiStatus = getAiStatus()
  const recentErrors = [
    ...recentSystemErrors(10),
    ...syncRuns.failures.slice(0, 5).map((run) => ({
      at: run.startedAt,
      source: 'provider-sync',
      message: run.error ?? 'Sync run failed',
    })),
    ...(provider.lastError
      ? [
          {
            at: provider.lastErrorAt ?? provider.lastAttemptAt ?? new Date().toISOString(),
            source: 'live-data-service',
            message: provider.lastError,
          },
        ]
      : []),
  ]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 8)

  res.json({
    provider: { ...provider, status, scraper: scraperProbe },
    syncRuns: syncRuns.runs,
    failedRuns: syncRuns.failures,
    matches: matches.map((match) => ({
      id: match.id,
      kind: match.kind,
      sourceType: match.sourceType,
      sourceMatchId: match.sourceMatchId,
      dataType: match.dataType,
      name: match.name,
      teamA: match.teamA,
      teamB: match.teamB,
      teamAShort: match.teamAShort,
      teamBShort: match.teamBShort,
      status: match.status,
      statusText: match.statusText,
      competition: match.competition,
      matchType: match.matchType,
      startTime: match.startTime?.toISOString() ?? null,
      lastSyncedAt: match.lastSyncedAt?.toISOString() ?? null,
      visible: match.visible,
    })),
    summary: {
      users: usersCount,
      providerMatches: providerByState.reduce<Record<string, number>>((acc, row) => {
        acc[row.status] = row._count._all
        return acc
      }, {}),
    },
    simulator: {
      enabled: env.SIMULATOR_ENABLED,
      running: demoSimulator.isRunning,
      active: env.SIMULATOR_ENABLED && demoSimulator.isRunning && demoMatch?.status === 'live',
      leader: demoSimulator.isLeader,
      intervalMs: env.SIMULATOR_INTERVAL_MS,
      match: demoMatch
        ? {
            id: demoMatch.id,
            status: demoMatch.status,
            currentCycle: demoMatch.currentCycle,
            currentInnings: demoMatch.currentInnings,
            totalOvers: demoMatch.totalOvers,
            balls: demoMatch._count.balls,
          }
        : null,
    },
    realtime: {
      connections: hubStats.connections,
      perMatch: hubStats.perMatch,
      commentaryQueue: getCommentaryQueueStats(),
    },
    ai: aiStatus,
    system: {
      backend: {
        status: 'ok',
        uptimeSeconds: Math.round(process.uptime()),
        nodeEnv: env.NODE_ENV,
      },
      database: {
        connected: databaseConnected,
        latencyMs: databaseLatencyMs,
        error: databaseError,
      },
      websocket: {
        status: 'ok',
        connections: hubStats.connections,
        rooms: Object.keys(hubStats.perMatch).length,
      },
      ai: aiStatus,
      errors: recentErrors,
    },
    serverTime: new Date().toISOString(),
  })
}

/** POST /api/admin/sync - manual provider synchronization trigger. */
export async function syncNow(_req: Request, res: Response) {
  try {
    const outcome = await runProviderSync('manual')
    rescheduleProviderSync()
    const [provider, syncRuns] = await Promise.all([getProviderMeta(), getProviderSyncRuns(12)])
    res.json({ outcome, provider, syncRuns: syncRuns.runs, failedRuns: syncRuns.failures })
  } catch (error) {
    if (error instanceof ProviderSyncBusyError) throw new AppError(409, 'SYNC_IN_PROGRESS', error.message)
    if (error instanceof ProviderError) {
      if (error.code === 'NOT_CONFIGURED') throw new AppError(503, 'PROVIDER_NOT_CONFIGURED', error.message)
      if (error.code === 'UNAUTHORIZED') throw new AppError(502, 'PROVIDER_UNAUTHORIZED', error.message)
      if (error.code === 'UNAVAILABLE') throw new AppError(503, 'SCRAPER_UNAVAILABLE', error.message)
      if (error.code === 'INVALID_RESPONSE') throw new AppError(502, 'PROVIDER_INVALID_RESPONSE', error.message)
      throw new AppError(502, 'PROVIDER_UPSTREAM', error.message)
    }
    throw error
  }
}

const visibilitySchema = z.object({ visible: z.boolean() })

/** PATCH /api/admin/matches/:matchId/visibility - hide or show a provider match. */
export async function setMatchVisibility(req: Request, res: Response) {
  const { visible } = visibilitySchema.parse(req.body)
  const id = String(req.params.matchId)
  const match = await prisma.match.findUnique({ where: { id }, select: { id: true, kind: true } })
  if (!match) throw notFound('Match not found')
  if (match.kind !== 'provider') {
    throw new AppError(400, 'DEMO_ALWAYS_VISIBLE', 'The demo match is permanently available and cannot be hidden.')
  }
  const updated = await prisma.match.update({ where: { id }, data: { visible }, select: { id: true, visible: true } })
  res.json({ match: updated })
}

/** GET /api/admin/users?search= - user management list with profile info & storage status. */
export async function listUsers(req: Request, res: Response) {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : ''
  const users = await prisma.user.findMany({
    where: search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
          ],
        }
      : undefined,
    orderBy: [{ role: 'desc' }, { createdAt: 'desc' }],
    take: 100,
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      active: true,
      createdAt: true,
      _count: { select: { predictions: true, chatMessages: true } },
    },
  })
  res.json({
    users: users.map((user) => ({
      ...buildPublicProfile(user),
      predictions: user._count.predictions,
      chatMessages: user._count.chatMessages,
    })),
    storage: getUserStorageStatus(),
  })
}

const adminUpdateUserSchema = z.object({
  name: z
    .string()
    .max(40)
    .transform((v) => v.trim())
    .pipe(z.string().min(2).max(40))
    .optional(),
  favoriteTeam: z
    .string()
    .max(40)
    .transform((v) => v.replace(/[\u0000-\u001F\u007F]/g, '').trim())
    .optional(),
  city: z
    .string()
    .max(40)
    .transform((v) => v.replace(/[\u0000-\u001F\u007F]/g, '').trim())
    .optional(),
  bio: z
    .string()
    .max(160)
    .transform((v) => v.replace(/[\u0000-\u001F\u007F]/g, '').trim())
    .optional(),
  role: z.enum(['fan', 'admin']).optional(),
  active: z.boolean().optional(),
})

/** PATCH /api/admin/users/:userId - update a user's stored profile, role, or status. */
export async function updateUser(req: Request, res: Response) {
  const patch = adminUpdateUserSchema.parse(req.body)
  const id = String(req.params.userId)
  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, name: true, email: true, role: true, active: true, createdAt: true },
  })
  if (!user) throw notFound('User not found')

  if (patch.role === 'fan' && user.role === 'admin') {
    const otherAdmins = await prisma.user.count({ where: { role: 'admin', id: { not: id } } })
    if (otherAdmins === 0) {
      throw new AppError(409, 'LAST_ADMIN', 'At least one admin must remain on the platform.')
    }
  }

  if (patch.active === false) {
    if (req.user?.id === id) {
      throw new AppError(400, 'SELF_DEACTIVATION', 'You cannot deactivate your own admin account.')
    }
    if ((patch.role ?? user.role) === 'admin') {
      const otherActiveAdmins = await prisma.user.count({
        where: { role: 'admin', active: true, id: { not: id } },
      })
      if (otherActiveAdmins === 0) {
        throw new AppError(409, 'LAST_ADMIN', 'At least one active admin must remain on the platform.')
      }
    }
  }

  const dbData: { name?: string; role?: 'fan' | 'admin'; active?: boolean } = {}
  if (patch.name !== undefined) dbData.name = patch.name
  if (patch.role !== undefined) dbData.role = patch.role
  if (patch.active !== undefined) dbData.active = patch.active

  const updated =
    Object.keys(dbData).length > 0
      ? await prisma.user.update({
          where: { id },
          data: dbData,
          select: { id: true, name: true, email: true, role: true, active: true, createdAt: true },
        })
      : user

  setProfileMeta(
    id,
    {
      favoriteTeam: patch.favoriteTeam,
      city: patch.city,
      bio: patch.bio,
    },
    updated.createdAt,
  )

  const synced = await syncUserToSupabase(id)
  res.json({
    user: buildPublicProfile(updated),
    synced,
    storage: getUserStorageStatus(),
  })
}

const roleSchema = z.object({ role: z.enum(['fan', 'admin']) })

/** PATCH /api/admin/users/:userId/role - promote/demote a fan, never removing the last admin. */
export async function updateUserRole(req: Request, res: Response) {
  const { role } = roleSchema.parse(req.body)
  const id = String(req.params.userId)
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true } })
  if (!user) throw notFound('User not found')

  if (user.role === 'admin' && role === 'fan') {
    const otherAdmins = await prisma.user.count({ where: { role: 'admin', id: { not: id } } })
    if (otherAdmins === 0) {
      throw new AppError(409, 'LAST_ADMIN', 'At least one admin must remain on the platform.')
    }
  }

  const updated = await prisma.user.update({
    where: { id },
    data: { role },
    select: { id: true, name: true, email: true, role: true, active: true, createdAt: true },
  })
  setProfileMeta(id, {}, updated.createdAt)
  void syncUserToSupabase(id)
  res.json({ user: buildPublicProfile(updated) })
}

const statusSchema = z.object({ active: z.boolean() })

/** PATCH /api/admin/users/:userId/status - activate or deactivate (ban) an account. */
export async function setUserStatus(req: Request, res: Response) {
  const { active } = statusSchema.parse(req.body)
  const id = String(req.params.userId)
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true } })
  if (!user) throw notFound('User not found')

  if (!active) {
    if (req.user?.id === id) {
      throw new AppError(400, 'SELF_DEACTIVATION', 'You cannot deactivate your own admin account.')
    }
    if (user.role === 'admin') {
      const otherActiveAdmins = await prisma.user.count({
        where: { role: 'admin', active: true, id: { not: id } },
      })
      if (otherActiveAdmins === 0) {
        throw new AppError(409, 'LAST_ADMIN', 'At least one active admin must remain on the platform.')
      }
    }
  }

  const updated = await prisma.user.update({
    where: { id },
    data: { active },
    select: { id: true, name: true, email: true, role: true, active: true, createdAt: true },
  })
  setProfileMeta(id, {}, updated.createdAt)
  void syncUserToSupabase(id)
  res.json({ user: buildPublicProfile(updated) })
}

const chatQuerySchema = z.object({
  matchId: z.string().trim().max(80).optional(),
  flagged: z
    .string()
    .optional()
    .transform((value) => value === '1' || value === 'true'),
  limit: z.coerce.number().int().min(1).max(200).default(100),
})

/** GET /api/admin/chat?matchId=&flagged=&limit= - recent fan chat messages for moderation. */
export async function listChatMessages(req: Request, res: Response) {
  const { matchId, flagged, limit } = chatQuerySchema.parse(req.query)
  const rows = await prisma.chatMessage.findMany({
    where: matchId ? { matchId } : undefined,
    orderBy: { createdAt: 'desc' },
    take: flagged ? 500 : limit,
    include: {
      user: { select: { id: true, name: true, email: true, active: true } },
      match: { select: { id: true, name: true } },
    },
  })

  const messages = rows
    .map((row) => {
      const reason = row.flagReason ?? moderationFlagReason(row.text)
      const isFlagged = row.flagged || Boolean(reason)
      return {
        id: row.id,
        matchId: row.matchId,
        matchName: row.match?.name ?? row.matchId,
        userId: row.userId,
        userName: row.user.name,
        userEmail: row.user.email,
        userActive: row.user.active,
        text: row.text,
        flagged: isFlagged,
        flagReason: isFlagged ? (reason ?? 'Flagged for review') : null,
        createdAt: row.createdAt.toISOString(),
      }
    })
    .filter((message) => !flagged || message.flagged)
    .slice(0, limit)

  res.json({ messages })
}

/** DELETE /api/admin/chat/:messageId - remove an inappropriate chat message. */
export async function deleteChatMessage(req: Request, res: Response) {
  const id = String(req.params.messageId)
  const message = await prisma.chatMessage.findUnique({ where: { id }, select: { id: true } })
  if (!message) throw notFound('Chat message not found')
  await prisma.chatMessage.delete({ where: { id } })
  res.json({ ok: true, id })
}

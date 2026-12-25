import type { Request, Response } from 'express'
import { z } from 'zod'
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
import { demoSimulator } from '../simulator/simulator'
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
    ai: getAiStatus(),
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

/** GET /api/admin/users?search= - user management list. */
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
      createdAt: true,
      _count: { select: { predictions: true, chatMessages: true } },
    },
  })
  res.json({
    users: users.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt.toISOString(),
      predictions: user._count.predictions,
      chatMessages: user._count.chatMessages,
    })),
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
    select: { id: true, name: true, email: true, role: true, createdAt: true },
  })
  res.json({ user: { ...updated, createdAt: updated.createdAt.toISOString() } })
}

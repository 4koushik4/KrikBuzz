import type { Request, Response } from 'express'
import { z } from 'zod'
import { prisma } from '../config/prisma'
import { notFound } from '../utils/errors'
import { serializeBall } from '../utils/serializers'
import { getMatchSnapshot, listMatchSummaries } from '../services/match.service'
import { getProviderMeta } from '../services/provider/scheduler'

/** GET /api/matches - the permanent demo match plus every visible Cricbuzz match. */
export async function listMatches(_req: Request, res: Response) {
  const [matches, provider] = await Promise.all([listMatchSummaries(), getProviderMeta()])
  res.json({ matches, provider, serverTime: new Date().toISOString() })
}

/** GET /api/matches/:matchId - demo match snapshot or provider match detail. */
export async function getMatch(req: Request, res: Response) {
  res.json(await getMatchSnapshot(String(req.params.matchId)))
}

const ballsQuerySchema = z.object({
  since: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(2000).default(500),
})

/** GET /api/matches/:matchId/balls?since=&limit= - ascending seq, used for replay + polling. */
export async function getBalls(req: Request, res: Response) {
  const matchId = String(req.params.matchId)
  const { since, limit } = ballsQuerySchema.parse(req.query)

  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true, kind: true, visible: true } })
  if (!match || (match.kind === 'provider' && !match.visible)) throw notFound('Match not found')

  // Cricbuzz matches keep their verified deliveries in the same table with
  // increasing seq numbers. If none were ever published, say so explicitly
  // instead of fabricating a ball stream from a score snapshot.
  if (match.kind === 'provider') {
    const stored = await prisma.ball.count({ where: { matchId } })
    if (stored === 0) {
      res.json({ balls: [], snapshotOnly: true, dataType: 'SCORE_SNAPSHOT' })
      return
    }
    const rows = await prisma.ball.findMany({
      where: { matchId, seq: { gt: since } },
      orderBy: { seq: 'asc' },
      take: limit,
    })
    res.json({ balls: rows.map(serializeBall), dataType: 'DELIVERY' })
    return
  }

  const rows = await prisma.ball.findMany({
    where: { matchId, seq: { gt: since } },
    orderBy: { seq: 'asc' },
    take: limit,
  })
  res.json({ balls: rows.map(serializeBall) })
}

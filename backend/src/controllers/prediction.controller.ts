import type { Request, Response } from 'express'
import { z } from 'zod'
import { prisma } from '../config/prisma'
import { getProviderPredictions, settleProviderMatchPredictions, submitProviderPrediction } from '../services/livePrediction.service'
import { getLeaderboard, getMyPredictions, submitPrediction } from '../services/prediction.service'
import { resolveProviderMatch } from '../services/provider/live'

export const predictBodySchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(0).max(50),
  bucket: z.string().trim().min(1).max(10),
})

/** Demo/test matches keep the simulator prediction flow; everything else uses the live feed. */
async function isSimulatorMatch(matchId: string): Promise<boolean> {
  const row = await prisma.match.findUnique({ where: { id: matchId }, select: { kind: true } })
  return row?.kind === 'demo'
}

/** POST /api/matches/:matchId/predictions (auth required) */
export async function makePrediction(req: Request, res: Response) {
  const { innings, over, bucket } = req.body as z.infer<typeof predictBodySchema>
  const matchId = String(req.params.matchId)
  if (!(await isSimulatorMatch(matchId))) {
    const result = await submitProviderPrediction({
      userId: req.user!.id,
      matchId,
      innings,
      over,
      bucket,
    })
    res.status(201).json(result)
    return
  }
  const result = await submitPrediction({
    userId: req.user!.id,
    matchId,
    innings,
    over,
    bucket,
  })
  res.status(201).json(result)
}

/** GET /api/matches/:matchId/predictions (auth required) - my predictions for this match. */
export async function myPredictions(req: Request, res: Response) {
  const matchId = String(req.params.matchId)
  if (!(await isSimulatorMatch(matchId))) {
    res.json(await getProviderPredictions(req.user!.id, matchId))
    return
  }
  res.json(await getMyPredictions(req.user!.id, matchId))
}

/** GET /api/matches/:matchId/leaderboard */
export async function leaderboard(req: Request, res: Response) {
  const matchId = String(req.params.matchId)
  const { row } = await resolveProviderMatch(matchId)
  if (row.kind === 'provider') {
    await settleProviderMatchPredictions(row.id).catch(() => undefined)
  }
  res.json({ entries: await getLeaderboard(row.id) })
}

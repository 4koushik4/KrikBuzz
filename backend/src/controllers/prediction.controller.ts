import type { Request, Response } from 'express'
import { z } from 'zod'
import { getMatchOrThrow } from '../services/match.service'
import { getLeaderboard, getMyPredictions, submitPrediction } from '../services/prediction.service'

export const predictBodySchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(0).max(50),
  bucket: z.string().trim().min(1).max(10),
})

/** POST /api/matches/:matchId/predictions (auth required) */
export async function makePrediction(req: Request, res: Response) {
  const { innings, over, bucket } = req.body as z.infer<typeof predictBodySchema>
  const result = await submitPrediction({
    userId: req.user!.id,
    matchId: String(req.params.matchId),
    innings,
    over,
    bucket,
  })
  res.status(201).json(result)
}

/** GET /api/matches/:matchId/predictions (auth required) - my predictions for the current cycle. */
export async function myPredictions(req: Request, res: Response) {
  res.json(await getMyPredictions(req.user!.id, String(req.params.matchId)))
}

/** GET /api/matches/:matchId/leaderboard */
export async function leaderboard(req: Request, res: Response) {
  const matchId = String(req.params.matchId)
  await getMatchOrThrow(matchId)
  res.json({ entries: await getLeaderboard(matchId) })
}

import type { Request, Response } from 'express'
import { z } from 'zod'
import { prisma } from '../config/prisma'
import { persistNextBall } from '../services/ball.service'
import { getMatchOrThrow } from '../services/match.service'

export const simulateBodySchema = z.object({
  action: z.enum(['tick', 'start', 'stop']).default('tick'),
  outcome: z
    .enum(['dot', 'single', 'double', 'triple', 'four', 'six', 'wicket', 'wide', 'noball', 'noball-four'])
    .optional(),
})

/**
 * POST /api/matches/:matchId/simulate (admin only, idempotent)
 *   { action: "tick" }            -> bowl one delivery now (optional forced outcome for demos/tests)
 *   { action: "start" }           -> resume the simulator loop for this match
 *   { action: "stop" }            -> pause the simulator loop for this match
 */
export async function simulate(req: Request, res: Response) {
  const matchId = String(req.params.matchId)
  const { action, outcome } = req.body as z.infer<typeof simulateBodySchema>
  await getMatchOrThrow(matchId)

  if (action === 'start' || action === 'stop') {
    const status = action === 'start' ? 'live' : 'paused'
    await prisma.match.update({ where: { id: matchId }, data: { status } })
    res.json({ ok: true, action, status })
    return
  }

  const result = await persistNextBall(matchId, outcome)
  res.status(201).json({
    ok: true,
    action: 'tick',
    ball: result.serialized,
    overCompleted: result.overCompleted
      ? {
          over: result.overCompleted.over,
          innings: result.overCompleted.innings,
          runs: result.overCompleted.runs,
          actualBucket: result.overCompleted.actualBucket,
          scoredPredictions: result.overCompleted.predictionsScored,
        }
      : null,
    inningsCompleted: result.inningsCompleted,
    newCycleStarted: result.newCycleStarted,
  })
}

import type { Request, Response } from 'express'
import { z } from 'zod'
import { answerMatchQuestion } from '../ai/ask'

export const askBodySchema = z.object({
  question: z
    .string()
    .max(600)
    .transform((value) => value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(2, 'Ask a question about the match').max(300, 'Keep questions under 300 characters')),
  // Optional live match JSON from /api/match/{match_id}/ui for real live matches.
  live_context: z.unknown().optional(),
})

/** POST /api/matches/:matchId/ask */
export async function ask(req: Request, res: Response) {
  const { question, live_context } = req.body as z.infer<typeof askBodySchema>
  const result = await answerMatchQuestion(question, String(req.params.matchId), live_context)
  res.json(result)
}

import type { Request, Response } from 'express'
import { z } from 'zod'
import { getChatHistory, postChatMessage } from '../services/chat.service'

export const chatBodySchema = z.object({
  text: z
    .string()
    .max(600)
    .transform((value) => value.replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200D\uFEFF]/g, '').trim())
    .pipe(z.string().min(1, 'Message cannot be empty').max(280, 'Message must be 280 characters or fewer')),
})

/** GET /api/matches/:matchId/chat - most recent messages, oldest first. */
export async function history(req: Request, res: Response) {
  res.json({ messages: await getChatHistory(String(req.params.matchId)) })
}

/** POST /api/matches/:matchId/chat (auth required) */
export async function postChat(req: Request, res: Response) {
  const { text } = req.body as z.infer<typeof chatBodySchema>
  const message = await postChatMessage(req.user!.id, String(req.params.matchId), text)
  res.status(201).json({ message })
}

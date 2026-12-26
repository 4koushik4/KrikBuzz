import type { Request, Response } from 'express'
import { z } from 'zod'
import {
  ALLOWED_CHAT_BURSTS,
  broadcastChatBurst,
  getChatHistory,
  postChatMessage,
  toggleChatReaction,
} from '../services/chat.service'
import { CHAT_REACTION_KEYS } from '../utils/serializers'

export const chatBodySchema = z.object({
  text: z
    .string()
    .max(600)
    .transform((value) => value.replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200D\uFEFF]/g, '').trim())
    .pipe(z.string().min(1, 'Message cannot be empty').max(280, 'Message must be 280 characters or fewer')),
})

export const reactionBodySchema = z.object({
  reaction: z.enum(CHAT_REACTION_KEYS),
})

export const burstBodySchema = z.object({
  emoji: z.enum(ALLOWED_CHAT_BURSTS),
  label: z.string().trim().min(1).max(24).default('Reaction'),
  id: z.string().trim().max(64).optional(),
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

/** POST /api/matches/:matchId/chat/burst - ephemeral JioHotstar-style floating reaction */
export async function postBurst(req: Request, res: Response) {
  const { emoji, label, id } = req.body as z.infer<typeof burstBodySchema>
  const burst = await broadcastChatBurst(String(req.params.matchId), emoji, label, id)
  res.status(202).json({ ok: true, burst })
}

/** POST /api/matches/:matchId/chat/:messageId/reactions (auth required) */
export async function reactToChat(req: Request, res: Response) {
  const { reaction } = req.body as z.infer<typeof reactionBodySchema>
  const result = await toggleChatReaction(
    req.user!.id,
    String(req.params.matchId),
    String(req.params.messageId),
    reaction,
  )
  res.json(result)
}

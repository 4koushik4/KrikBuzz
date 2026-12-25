import { env } from '../config/env'
import { acquireAdvisoryLock, prisma } from '../config/prisma'
import { moderateMessage } from '../ai/moderation'
import { publishEvent } from '../realtime/bus'
import { AppError, notFound } from '../utils/errors'
import { serializeChatMessage, type SerializedChatMessage } from '../utils/serializers'

/**
 * Post a fan chat message.
 *  1. AI moderation (with deterministic filter backstop) - blocked messages are
 *     never stored or broadcast.
 *  2. Rate limit: 5 messages per 10 seconds per fan per match, checked and
 *     inserted inside one transaction under a per-user advisory lock so bursts
 *     cannot slip past the limit.
 *  3. Persist, then broadcast to every connected fan via the realtime bus.
 */
async function assertPublicMatch(matchId: string): Promise<void> {
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true, kind: true, visible: true } })
  // Hidden provider matches are invisible to the public API, chat included.
  if (!match || (match.kind === 'provider' && !match.visible)) throw notFound('Match not found')
}

export async function postChatMessage(userId: string, matchId: string, text: string): Promise<SerializedChatMessage> {
  await assertPublicMatch(matchId)

  const moderation = await moderateMessage(text)
  if (!moderation.allowed) {
    throw new AppError(422, 'MESSAGE_BLOCKED', moderation.reason ?? 'This message was blocked by moderation.', {
      reason: moderation.reason,
      source: moderation.source,
    })
  }

  const windowSeconds = Math.round(env.CHAT_WINDOW_MS / 1000)

  const created = await prisma.$transaction(
    async (tx) => {
      await acquireAdvisoryLock(tx, `chat:${userId}:${matchId}`)
      const since = new Date(Date.now() - env.CHAT_WINDOW_MS)
      const recent = await tx.chatMessage.count({ where: { userId, matchId, createdAt: { gte: since } } })
      if (recent >= env.CHAT_MAX_MESSAGES) {
        throw new AppError(
          429,
          'CHAT_RATE_LIMITED',
          `You are sending messages too fast. Limit: ${env.CHAT_MAX_MESSAGES} messages every ${windowSeconds} seconds.`,
        )
      }
      return tx.chatMessage.create({
        data: { userId, matchId, text },
        include: { user: { select: { name: true } } },
      })
    },
    { maxWait: 5_000, timeout: 10_000 },
  )

  const message = serializeChatMessage(created)
  await publishEvent(matchId, { type: 'chat', message })
  return message
}

export async function getChatHistory(matchId: string, limit = 60): Promise<SerializedChatMessage[]> {
  await assertPublicMatch(matchId)
  const rows = await prisma.chatMessage.findMany({
    where: { matchId },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: { user: { select: { name: true } } },
  })
  return rows.reverse().map(serializeChatMessage)
}

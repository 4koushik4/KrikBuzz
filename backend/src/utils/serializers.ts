import type { Ball, ChatMessage } from '@prisma/client'
import { ballLabel } from '../services/cricket'

/** Wire format for a delivery. Used by REST and WebSocket responses. */
export interface SerializedBall {
  id: string
  seq: number
  cycle: number
  innings: number
  over: number
  ball: number
  runs: number
  batterRuns: number
  extras: number
  extraType: 'wide' | 'noball' | null
  isLegal: boolean
  wicket: boolean
  wicketType: string | null
  type: 'normal' | 'wicket' | 'wide' | 'noball'
  label: string
  /** Over.ball position as supplied by the source (e.g. "16.2"). */
  overLabel: string
  batter: string
  nonStriker: string
  bowler: string
  commentary: string | null
  commentarySource: string | null
  /** Original description from the source page (verified deliveries only). */
  description: string | null
  /** DELIVERY for stored deliveries (the default); matches are marked SCORE_SNAPSHOT separately. */
  dataType: string
  createdAt: string
}

export function serializeBall(ball: Ball): SerializedBall {
  return {
    id: ball.id,
    seq: ball.seq,
    cycle: ball.cycle,
    innings: ball.innings,
    over: ball.overNumber,
    ball: ball.ballNumber,
    runs: ball.batterRuns + ball.extras,
    batterRuns: ball.batterRuns,
    extras: ball.extras,
    extraType: ball.extraType,
    isLegal: ball.isLegal,
    wicket: ball.isWicket,
    wicketType: ball.wicketType,
    type: ball.extraType ?? (ball.isWicket ? 'wicket' : 'normal'),
    label: ballLabel(ball),
    overLabel: `${ball.overNumber}.${ball.ballNumber}`,
    batter: ball.batterName,
    nonStriker: ball.nonStrikerName,
    bowler: ball.bowlerName,
    commentary: ball.commentary,
    commentarySource: ball.commentarySource,
    description: ball.sourceDescription ?? null,
    dataType: ball.dataType ?? 'DELIVERY',
    createdAt: ball.createdAt.toISOString(),
  }
}

export const CHAT_REACTION_KEYS = ['fire', 'clap', 'six', 'four', 'wicket', 'laugh'] as const
export type ChatReactionKey = (typeof CHAT_REACTION_KEYS)[number]

export interface ChatReactionSummary {
  key: ChatReactionKey
  count: number
  userIds: string[]
}

export interface SerializedChatMessage {
  id: string
  userId: string
  name: string
  text: string
  createdAt: string
  reactions?: ChatReactionSummary[]
}

export function serializeChatMessage(
  message: ChatMessage & { user: { name: string } },
  reactions: ChatReactionSummary[] = [],
): SerializedChatMessage {
  return {
    id: message.id,
    userId: message.userId,
    name: message.user.name,
    text: message.text,
    createdAt: message.createdAt.toISOString(),
    reactions,
  }
}

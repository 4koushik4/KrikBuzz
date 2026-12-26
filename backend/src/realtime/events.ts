import type { ChatReactionSummary, SerializedBall, SerializedChatMessage } from '../utils/serializers'
import type { PredictionBucket } from '../services/cricket'

export interface LeaderboardEntry {
  rank: number
  userId: string
  name: string
  points: number
  correctPredictions: number
  predictionCount: number
}

export interface InningsSummaryPayload {
  id: string
  innings: number
  cycle: number
  summary: string
  highlights: string[]
  source: string
  createdAt: string
}

export type WsEvent =
  | { type: 'hello'; matchId: string; serverTime: string; connections: number }
  | { type: 'ball'; seq: number; ball: SerializedBall }
  | { type: 'commentary'; seq: number; commentary: string; source: 'ai' | 'fallback' }
  | {
      type: 'over_complete'
      cycle: number
      innings: number
      over: number
      totalRuns: number
      actualBucket: PredictionBucket
      scoredPredictions: number
    }
  | { type: 'leaderboard'; entries: LeaderboardEntry[] }
  | { type: 'innings_summary'; summary: InningsSummaryPayload }
  | { type: 'cycle_started'; cycle: number; startedAt: string }
  | { type: 'chat'; message: SerializedChatMessage }
  | { type: 'chat_reaction'; messageId: string; reactions: ChatReactionSummary[] }
  | { type: 'chat_burst'; id: string; emoji: string; label: string; at: string }
  // Provider-synced matches have no ball stream; clients refetch their snapshot when this arrives.
  | { type: 'snapshot_updated'; matchId: string; state: string; statusText: string; scoreline: string; at: string }
  | { type: 'pong'; time: string }

export interface BusEnvelope {
  matchId: string
  event: WsEvent
  origin?: string
}

import { create } from 'zustand'
import type {
  ChatMessage,
  ChatReactionSummary,
  ConnectionStatus,
  InningsSummary,
  LeaderboardEntry,
  MatchSnapshot,
  SerializedBall,
} from '../lib/types'

export interface OverResult {
  over: number
  innings: number
  cycle: number
  totalRuns: number
  actualBucket: string
  scoredPredictions: number
  at: number
}

interface LiveState {
  matchId: string
  status: ConnectionStatus
  snapshot: MatchSnapshot | null
  error: string | null
  /** Highest delivery seq received over WebSocket (also used as the replay cursor). */
  lastSeq: number
  /** Client timestamp of the last applied snapshot, for countdown estimates. */
  snapshotAt: number
  commentaryPatches: Record<number, { commentary: string; source: string }>
  leaderboard: LeaderboardEntry[]
  chats: ChatMessage[]
  overResult: OverResult | null
  /** Bumped whenever an over is settled so predictions/leaderboard views refetch. */
  settlementTick: number
  summaryTick: number
  cycleTick: number

  reset: (matchId: string) => void
  setStatus: (status: ConnectionStatus) => void
  setError: (message: string | null) => void
  setSnapshot: (snapshot: MatchSnapshot) => void
  advanceSeq: (seq: number) => void
  applyCommentary: (seq: number, commentary: string, source: string) => void
  setLeaderboard: (entries: LeaderboardEntry[]) => void
  applyOverComplete: (payload: Omit<OverResult, 'at'>) => void
  applySummary: (summary: InningsSummary) => void
  applyCycleStarted: (cycle: number) => void
  setChats: (messages: ChatMessage[]) => void
  addChat: (message: ChatMessage) => void
  updateChatReactions: (messageId: string, reactions: ChatReactionSummary[]) => void
}

function patchBall(ball: SerializedBall, patches: Record<number, { commentary: string; source: string }>): SerializedBall {
  const patch = patches[ball.seq]
  if (!patch || ball.commentary === patch.commentary) return ball
  return { ...ball, commentary: patch.commentary, commentarySource: patch.source }
}

export const useLiveStore = create<LiveState>((set) => ({
  matchId: 'demo',
  status: 'idle',
  snapshot: null,
  error: null,
  lastSeq: 0,
  snapshotAt: 0,
  commentaryPatches: {},
  leaderboard: [],
  chats: [],
  overResult: null,
  settlementTick: 0,
  summaryTick: 0,
  cycleTick: 0,

  reset: (matchId) =>
    set({
      matchId,
      snapshot: null,
      error: null,
      lastSeq: 0,
      snapshotAt: 0,
      commentaryPatches: {},
      leaderboard: [],
      chats: [],
      overResult: null,
      settlementTick: 0,
      summaryTick: 0,
      cycleTick: 0,
      status: 'connecting',
    }),

  setStatus: (status) => set({ status }),

  setError: (error) => set({ error }),

  setSnapshot: (snapshot) =>
    set((state) => {
      const patches = state.commentaryPatches
      const applyPatches = (ball: SerializedBall) => patchBall(ball, patches)
      return {
        snapshot: {
          ...snapshot,
          recentBalls: snapshot.recentBalls.map(applyPatches),
          commentary: snapshot.commentary.map(applyPatches),
        },
        snapshotAt: Date.now(),
        lastSeq: Math.max(state.lastSeq, snapshot.lastSeq),
        error: null,
      }
    }),

  advanceSeq: (seq) =>
    set((state) => (seq > state.lastSeq ? { lastSeq: seq } : state)),

  applyCommentary: (seq, commentary, source) =>
    set((state) => {
      const nextPatches: Record<number, { commentary: string; source: string }> = {
        ...state.commentaryPatches,
        [seq]: { commentary, source },
      }
      const keys = Object.keys(nextPatches)
      if (keys.length > 300) delete nextPatches[Number(keys[0])]
      const current = state.snapshot
      if (!current) return { commentaryPatches: nextPatches }
      const patch = (ball: SerializedBall) =>
        ball.seq === seq ? { ...ball, commentary, commentarySource: source } : ball
      return {
        commentaryPatches: nextPatches,
        snapshot: {
          ...current,
          recentBalls: current.recentBalls.map(patch),
          commentary: current.commentary.map(patch),
        },
      }
    }),

  setLeaderboard: (entries) => set({ leaderboard: entries }),

  applyOverComplete: (payload) =>
    set((state) => ({
      overResult: { ...payload, at: Date.now() },
      settlementTick: state.settlementTick + 1,
    })),

  applySummary: (summary) =>
    set((state) => {
      const current = state.snapshot
      if (!current) return { summaryTick: state.summaryTick + 1 }
      const exists = current.summaries.some((item) => item.id === summary.id)
      const summaries = exists
        ? current.summaries.map((item) => (item.id === summary.id ? summary : item))
        : [...current.summaries, summary].sort((a, b) => a.innings - b.innings)
      return { snapshot: { ...current, summaries }, summaryTick: state.summaryTick + 1 }
    }),

  applyCycleStarted: (cycle) =>
    set((state) => ({
      cycleTick: state.cycleTick + 1,
      commentaryPatches: {},
      overResult: state.snapshot?.match.currentCycle === cycle ? state.overResult : null,
    })),

  setChats: (messages) => set({ chats: messages }),

  addChat: (message) =>
    set((state) =>
      state.chats.some((existing) => existing.id === message.id)
        ? state
        : { chats: [...state.chats, message].slice(-120) },
    ),

  updateChatReactions: (messageId, reactions) =>
    set((state) => ({
      chats: state.chats.map((message) =>
        message.id === messageId ? { ...message, reactions } : message,
      ),
    })),
}))

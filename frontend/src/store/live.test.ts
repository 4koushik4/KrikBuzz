import { beforeEach, describe, expect, it } from 'vitest'
import { useLiveStore } from './live'
import { makeBall, makeSnapshot } from '../test/fixtures'
import type { ChatMessage, LeaderboardEntry } from '../lib/types'

const store = () => useLiveStore.getState()

beforeEach(() => {
  store().reset('demo')
})

function chatMessage(id: string): ChatMessage {
  return { id, userId: 'u1', name: 'Meera Fan', text: `msg ${id}`, createdAt: '2026-01-01T00:00:00.000Z' }
}

describe('useLiveStore', () => {
  it('reset clears everything and marks the connection as connecting', () => {
    store().setLeaderboard([{ rank: 1, userId: 'u1', name: 'A', points: 10, correctPredictions: 1, predictionCount: 1 }])
    store().addChat(chatMessage('c1'))
    store().reset('match-2')
    expect(store()).toMatchObject({
      matchId: 'match-2',
      status: 'connecting',
      snapshot: null,
      leaderboard: [],
      chats: [],
      lastSeq: 0,
      settlementTick: 0,
      summaryTick: 0,
      cycleTick: 0,
    })
  })

  it('setSnapshot keeps the highest seq cursor and applies cached commentary patches', () => {
    store().setSnapshot(makeSnapshot({ recentBalls: [makeBall({ seq: 3 })], commentary: [makeBall({ seq: 3 })] }))
    expect(store().lastSeq).toBe(0)
    store().advanceSeq(7)
    store().applyCommentary(3, 'Four! Arjun Rathore drives.', 'ai')
    store().setSnapshot(
      makeSnapshot({
        recentBalls: [makeBall({ seq: 3 }), makeBall({ seq: 4 })],
        commentary: [makeBall({ seq: 3 })],
        lastSeq: 5,
      }),
    )
    expect(store().lastSeq).toBe(7)
    expect(store().snapshot?.recentBalls[0]).toMatchObject({ commentary: 'Four! Arjun Rathore drives.', commentarySource: 'ai' })
    expect(store().snapshot?.commentary[0].commentary).toBe('Four! Arjun Rathore drives.')
    expect(store().snapshot?.recentBalls[1].commentary).toBeNull()
  })

  it('advanceSeq is monotonic', () => {
    store().advanceSeq(5)
    store().advanceSeq(2)
    expect(store().lastSeq).toBe(5)
    store().advanceSeq(6)
    expect(store().lastSeq).toBe(6)
  })

  it('applyCommentary patches matching balls in the snapshot without touching others', () => {
    store().setSnapshot(makeSnapshot({ recentBalls: [makeBall({ seq: 1 }), makeBall({ seq: 2 })] }))
    store().applyCommentary(2, 'Nudged away for a single.', 'fallback')
    const [first, second] = store().snapshot!.recentBalls
    expect(first.commentary).toBeNull()
    expect(second).toMatchObject({ commentary: 'Nudged away for a single.', commentarySource: 'fallback' })
    expect(store().commentaryPatches[2]).toEqual({ commentary: 'Nudged away for a single.', source: 'fallback' })
  })

  it('bounds cached commentary patches to the 300 most recent seqs', () => {
    for (let seq = 1; seq <= 305; seq += 1) store().applyCommentary(seq, `line ${seq}`, 'fallback')
    const keys = Object.keys(store().commentaryPatches).map(Number)
    expect(keys).toHaveLength(300)
    expect(keys).not.toContain(1)
    expect(keys).toContain(305)
  })

  it('applyOverComplete stores the result and bumps the settlement tick', () => {
    store().applyOverComplete({ over: 0, innings: 1, cycle: 1, totalRuns: 12, actualBucket: '11+', scoredPredictions: 3 })
    expect(store().overResult).toMatchObject({ over: 0, totalRuns: 12, actualBucket: '11+', scoredPredictions: 3 })
    expect(store().settlementTick).toBe(1)
    expect(store().overResult?.at).toBeTypeOf('number')
  })

  it('applySummary upserts by id and keeps summaries ordered by innings', () => {
    store().setSnapshot(makeSnapshot())
    const second = { id: 's2', innings: 2, cycle: 1, summary: 'Chase recap.', highlights: [], source: 'fallback', createdAt: '2026-01-01T00:00:02.000Z' }
    const first = { id: 's1', innings: 1, cycle: 1, summary: 'First innings recap.', highlights: [], source: 'fallback', createdAt: '2026-01-01T00:00:01.000Z' }
    store().applySummary(second)
    store().applySummary(first)
    expect(store().snapshot?.summaries.map((summary) => summary.innings)).toEqual([1, 2])
    store().applySummary({ ...first, summary: 'Updated recap.' })
    expect(store().snapshot?.summaries).toHaveLength(2)
    expect(store().snapshot?.summaries[0].summary).toBe('Updated recap.')
    expect(store().summaryTick).toBe(3)
  })

  it('applyCycleStarted clears commentary patches and stale over results', () => {
    store().setSnapshot(makeSnapshot({ match: { currentCycle: 1 } }))
    store().applyCommentary(1, 'line', 'fallback')
    store().applyOverComplete({ over: 5, innings: 2, cycle: 1, totalRuns: 8, actualBucket: '6-10', scoredPredictions: 0 })
    store().applyCycleStarted(2)
    expect(store().commentaryPatches).toEqual({})
    expect(store().overResult).toBeNull()
    expect(store().cycleTick).toBe(1)
  })

  it('addChat ignores duplicate ids and keeps the latest 120 messages in order', () => {
    store().addChat(chatMessage('a'))
    store().addChat(chatMessage('b'))
    store().addChat(chatMessage('a'))
    expect(store().chats.map((message) => message.id)).toEqual(['a', 'b'])
    for (let index = 0; index < 130; index += 1) store().addChat(chatMessage(`m${index}`))
    expect(store().chats).toHaveLength(120)
    expect(store().chats.at(-1)?.id).toBe('m129')
    expect(store().chats[0].id).toBe('m10')
  })

  it('setLeaderboard replaces entries', () => {
    const entries: LeaderboardEntry[] = [
      { rank: 1, userId: 'u1', name: 'A', points: 10, correctPredictions: 1, predictionCount: 1 },
      { rank: 2, userId: 'u2', name: 'B', points: 3, correctPredictions: 0, predictionCount: 1 },
    ]
    store().setLeaderboard(entries)
    expect(store().leaderboard).toEqual(entries)
  })
})

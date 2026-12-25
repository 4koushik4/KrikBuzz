import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCricketMatches, useCricketMatchUI } from '../hooks/useCricket'
import {
  fetchAllMatches,
  fetchMatchUI,
  type CricketAllMatchesResponse,
  type CricketMatchUI,
} from '../lib/cricket-api'
import { CricketLiveProvider } from './CricketLiveProvider'

vi.mock('../lib/cricket-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/cricket-api')>()
  return { ...actual, fetchAllMatches: vi.fn(), fetchMatchUI: vi.fn() }
})

const mockedFetchAll = vi.mocked(fetchAllMatches)
const mockedFetchUI = vi.mocked(fetchMatchUI)

function matchesResponse(liveIds: string[]): CricketAllMatchesResponse {
  const live = liveIds.map((id) => ({
    match_id: id,
    category: 'live' as const,
    title: `${id} vs Opponent`,
    url: '',
  }))
  return { live, recent: [], upcoming: [], counts: { live: live.length, recent: 0, upcoming: 0 } }
}

function matchUI(state: string): CricketMatchUI {
  return { match_id: '151657', state, status: '' } as CricketMatchUI
}

function setDocumentHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })
  document.dispatchEvent(new Event('visibilitychange'))
}

function MatchesProbe() {
  const { data, isLoading, isError, isFetching } = useCricketMatches()
  return (
    <div data-testid="matches">
      {JSON.stringify({
        live: data?.live.map((match) => match.match_id) ?? null,
        isLoading,
        isError,
        isFetching,
      })}
    </div>
  )
}

function DetailProbe({ matchId }: { matchId: string }) {
  const { data, isLoading, isError } = useCricketMatchUI(matchId)
  return (
    <div data-testid="detail">
      {JSON.stringify({ state: data?.state ?? null, isLoading, isError })}
    </div>
  )
}

function readMatches() {
  return JSON.parse(screen.getByTestId('matches').textContent ?? '{}') as {
    live: string[] | null
    isLoading: boolean
    isError: boolean
    isFetching: boolean
  }
}

function readDetail() {
  return JSON.parse(screen.getByTestId('detail').textContent ?? '{}') as {
    state: string | null
    isLoading: boolean
    isError: boolean
  }
}

async function flush() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
  await flush()
}

beforeEach(() => {
  vi.useFakeTimers()
  mockedFetchAll.mockReset()
  mockedFetchUI.mockReset()
  setDocumentHidden(false)
})

afterEach(() => {
  setDocumentHidden(false)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('CricketLiveProvider', () => {
  it('polls the match list every 15s even while the tab is hidden and keeps data on failures', async () => {
    setDocumentHidden(true)
    mockedFetchAll
      .mockResolvedValueOnce(matchesResponse(['a']))
      .mockResolvedValueOnce(matchesResponse(['a', 'b']))
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(matchesResponse(['a', 'b', 'c']))

    render(
      <CricketLiveProvider>
        <MatchesProbe />
      </CricketLiveProvider>,
    )
    await flush()
    expect(mockedFetchAll).toHaveBeenCalledTimes(1)
    expect(readMatches()).toMatchObject({ live: ['a'], isLoading: false, isError: false })

    await advance(14_999)
    expect(mockedFetchAll).toHaveBeenCalledTimes(1)

    await advance(1)
    expect(mockedFetchAll).toHaveBeenCalledTimes(2)
    expect(readMatches()).toMatchObject({ live: ['a', 'b'], isLoading: false, isError: false })

    await advance(15_000)
    expect(mockedFetchAll).toHaveBeenCalledTimes(3)
    // The failed background poll is silent: last good data stays on screen.
    expect(readMatches()).toMatchObject({ live: ['a', 'b'], isLoading: false, isError: false, isFetching: false })

    await advance(15_000)
    expect(mockedFetchAll).toHaveBeenCalledTimes(4)
    expect(readMatches()).toMatchObject({ live: ['a', 'b', 'c'], isLoading: false })
  })

  it('surfaces an initial load error and keeps the previous payload out of the error state', async () => {
    mockedFetchAll.mockRejectedValueOnce(new Error('cold start failed')).mockResolvedValueOnce(matchesResponse(['a']))

    render(
      <CricketLiveProvider>
        <MatchesProbe />
      </CricketLiveProvider>,
    )
    await flush()
    expect(readMatches()).toMatchObject({ live: null, isLoading: false, isError: true })

    await advance(15_000)
    expect(readMatches()).toMatchObject({ live: ['a'], isLoading: false, isError: false })
  })

  it('skips a tick while the previous match-list request is still in flight', async () => {
    let resolveSecond: ((value: CricketAllMatchesResponse) => void) | null = null
    mockedFetchAll
      .mockResolvedValueOnce(matchesResponse(['a']))
      .mockImplementationOnce(
        () =>
          new Promise<CricketAllMatchesResponse>((resolve) => {
            resolveSecond = resolve
          }),
      )
      .mockResolvedValueOnce(matchesResponse(['a', 'b']))

    render(
      <CricketLiveProvider>
        <MatchesProbe />
      </CricketLiveProvider>,
    )
    await flush()
    expect(mockedFetchAll).toHaveBeenCalledTimes(1)

    await advance(15_000)
    expect(mockedFetchAll).toHaveBeenCalledTimes(2)

    // The second request is still pending, so the next tick is skipped.
    await advance(15_000)
    expect(mockedFetchAll).toHaveBeenCalledTimes(2)
    expect(readMatches()).toMatchObject({ live: ['a'], isLoading: false, isFetching: true })

    await act(async () => {
      resolveSecond?.(matchesResponse(['a', 'b']))
      await Promise.resolve()
    })
    await flush()
    expect(readMatches()).toMatchObject({ live: ['a', 'b'], isFetching: false })

    await advance(15_000)
    expect(mockedFetchAll).toHaveBeenCalledTimes(3)
  })

  it('polls the watched match every 2s in the background and stops at Complete', async () => {
    setDocumentHidden(true)
    mockedFetchAll.mockResolvedValue(matchesResponse([]))
    mockedFetchUI
      .mockResolvedValueOnce(matchUI('In Progress'))
      .mockResolvedValueOnce(matchUI('In Progress'))
      .mockResolvedValueOnce(matchUI('Complete'))

    render(
      <CricketLiveProvider>
        <DetailProbe matchId="151657" />
      </CricketLiveProvider>,
    )
    await flush()
    expect(mockedFetchUI).toHaveBeenCalledTimes(1)
    expect(mockedFetchUI).toHaveBeenLastCalledWith('151657')
    expect(readDetail()).toEqual({ state: 'In Progress', isLoading: false, isError: false })

    await advance(2_000)
    expect(mockedFetchUI).toHaveBeenCalledTimes(2)
    expect(readDetail()).toEqual({ state: 'In Progress', isLoading: false, isError: false })

    await advance(2_000)
    expect(mockedFetchUI).toHaveBeenCalledTimes(3)
    expect(readDetail()).toEqual({ state: 'Complete', isLoading: false, isError: false })

    await advance(10_000)
    expect(mockedFetchUI).toHaveBeenCalledTimes(3)
    expect(readDetail()).toEqual({ state: 'Complete', isLoading: false, isError: false })
  })

  it('stops polling when the match state is Result', async () => {
    mockedFetchAll.mockResolvedValue(matchesResponse([]))
    mockedFetchUI.mockResolvedValueOnce(matchUI('Result'))

    render(
      <CricketLiveProvider>
        <DetailProbe matchId="151657" />
      </CricketLiveProvider>,
    )
    await flush()
    expect(mockedFetchUI).toHaveBeenCalledTimes(1)
    expect(readDetail()).toEqual({ state: 'Result', isLoading: false, isError: false })

    await advance(6_000)
    expect(mockedFetchUI).toHaveBeenCalledTimes(1)
  })

  it('keeps the last match centre data when a background poll fails', async () => {
    mockedFetchAll.mockResolvedValue(matchesResponse([]))
    mockedFetchUI.mockResolvedValueOnce(matchUI('In Progress')).mockRejectedValueOnce(new Error('offline'))

    render(
      <CricketLiveProvider>
        <DetailProbe matchId="151657" />
      </CricketLiveProvider>,
    )
    await flush()
    await advance(2_000)
    expect(mockedFetchUI).toHaveBeenCalledTimes(2)
    expect(readDetail()).toEqual({ state: 'In Progress', isLoading: false, isError: false })
  })

  it('stops polling a match once its watcher leaves the page', async () => {
    mockedFetchAll.mockResolvedValue(matchesResponse([]))
    mockedFetchUI.mockResolvedValue(matchUI('In Progress'))

    const view = render(
      <CricketLiveProvider>
        <DetailProbe matchId="151657" />
      </CricketLiveProvider>,
    )
    await flush()
    await advance(2_000)
    expect(mockedFetchUI).toHaveBeenCalledTimes(2)

    view.unmount()
    await advance(10_000)
    expect(mockedFetchUI).toHaveBeenCalledTimes(2)
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../lib/api'
import type { CricketMatchUI } from '../../lib/cricket-api'
import { useAuthStore } from '../../store/auth'
import { ProviderPredictionsPanel } from './ProviderPredictionsPanel'

vi.mock('../../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api')>()
  return {
    ...actual,
    api: { ...actual.api, myPredictions: vi.fn(), submitPrediction: vi.fn() },
  }
})

function liveAt(overs: number): CricketMatchUI {
  return {
    match_id: '179353',
    state: 'In Progress',
    status: 'Punjab Golden Fighters opt to bat',
    format: 'T20',
    series: 'League',
    venue: 'Ground',
    teams: { team1: { name: 'MSS', short: 'MSS' }, team2: { name: 'PGF', short: 'PGF' } },
    current: {
      this_over_balls: [], recent_overs_raw: null, run_rate: 8, dot_balls_recent: 0, at_the_crease: [], bowler: null,
    },
    innings: [
      {
        innings_id: 1,
        batting_team: 'Punjab Golden Fighters',
        short_name: 'PGF',
        score: '56/5',
        overs,
        run_rate: 8,
        summary_counts: { fours: 5, sixes: 2, extras: 1, wides: 1, no_balls: 0, byes: 0, leg_byes: 0 },
        batting: [],
        bowling: [],
      },
    ],
    momentum: [],
    commentary: [],
  }
}

function renderPanel(live: CricketMatchUI) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ProviderPredictionsPanel matchId="179353" live={live} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return {
    view,
    rerenderLive: (next: CricketMatchUI) =>
      view.rerender(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <ProviderPredictionsPanel matchId="179353" live={next} />
          </MemoryRouter>
        </QueryClientProvider>,
      ),
  }
}

beforeEach(() => {
  useAuthStore.setState({
    token: 'test-token',
    user: { id: 'user-1', email: 'fan@test.local', name: 'Test Fan', role: 'fan' },
  })
  vi.mocked(api.myPredictions).mockResolvedValue({
    window: { innings: 1, openOver: 6, lockedOver: 5, secondsUntilLock: null, inningsBreak: false, cycleComplete: false },
    predictions: [],
  })
  vi.mocked(api.submitPrediction).mockResolvedValue({
    prediction: {
      id: 'p1', matchId: 'cb-179353', cycle: 1, innings: 1, over: 6, bucket: '6-10', points: 0, status: 'pending', createdAt: '', scoredAt: null,
    },
    window: { innings: 1, openOver: 6, lockedOver: 5, secondsUntilLock: null, inningsBreak: false, cycleComplete: false },
  })
})

afterEach(() => {
  useAuthStore.setState({ token: null, user: null })
  vi.clearAllMocks()
})

describe('ProviderPredictionsPanel', () => {
  it('keeps the chosen bucket across live score refresh and submits scoped to the match id', async () => {
    const { rerenderLive } = renderPanel(liveAt(5.5))

    expect(screen.getByText(/Over 7/)).toBeInTheDocument()
    const bucket = screen.getByRole('button', { name: /6-10 runs/ })
    fireEvent.click(bucket)
    expect(bucket).toHaveAttribute('aria-pressed', 'true')

    // Next 2s live update inside the same over keeps the selection.
    rerenderLive(liveAt(5.3))
    expect(screen.getByRole('button', { name: /6-10 runs/ })).toHaveAttribute('aria-pressed', 'true')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Lock prediction for over 7/ }))
    })
    await waitFor(() =>
      expect(api.submitPrediction).toHaveBeenCalledWith('cb-179353', { innings: 1, over: 6, bucket: '6-10' }),
    )
  })

  it('moves to the next over when the current over begins and clears the old choice', async () => {
    const { rerenderLive } = renderPanel(liveAt(5.5))
    fireEvent.click(screen.getByRole('button', { name: /0-5 runs/ }))
    expect(screen.getByRole('button', { name: /0-5 runs/ })).toHaveAttribute('aria-pressed', 'true')

    // 6.1 overs: over index 6 is in progress, next open over is index 7.
    rerenderLive(liveAt(6.1))
    expect(screen.getByText(/Over 8/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /0-5 runs/ })).toHaveAttribute('aria-pressed', 'false')
  })
})

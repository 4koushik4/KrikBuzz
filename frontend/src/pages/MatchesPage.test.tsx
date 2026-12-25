import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useCricketMatches } from '../hooks/useCricket'
import type { CricketAllMatchesResponse } from '../lib/cricket-api'
import { MatchesPage } from './MatchesPage'

vi.mock('../hooks/useCricket', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks/useCricket')>()
  return { ...actual, useCricketMatches: vi.fn() }
})

vi.mock('../hooks/useMatches', () => ({
  useMatches: () => ({ data: undefined }),
}))

const mockedUseCricketMatches = vi.mocked(useCricketMatches)

const FEED: CricketAllMatchesResponse = {
  live: [
    { match_id: '101', category: 'live', title: 'India vs Sri Lanka - India need 45 runs', url: '' },
    { match_id: '102', category: 'live', title: 'Australia vs New Zealand - Preview', url: '' },
    { match_id: '103', category: 'live', title: 'England vs Pakistan - England won by 5 wickets', url: '' },
  ],
  recent: [
    { match_id: '103', category: 'recent', title: 'England vs Pakistan - England won by 5 wickets', url: '' },
    { match_id: '201', category: 'recent', title: 'South Africa vs West Indies - South Africa won', url: '' },
  ],
  upcoming: [{ match_id: '301', category: 'upcoming', title: 'Bangladesh vs Afghanistan', url: '' }],
  counts: { live: 3, recent: 2, upcoming: 1 },
}

function mockFeed(data: CricketAllMatchesResponse = FEED) {
  mockedUseCricketMatches.mockReturnValue({
    data,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    isFetching: false,
    dataUpdatedAt: Date.now(),
  } as unknown as ReturnType<typeof useCricketMatches>)
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/matches" element={<MatchesPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  mockFeed()
})

describe('MatchesPage strict tabs', () => {
  it('counts the strict, deduplicated arrays on the tabs', () => {
    renderAt('/matches')
    expect(screen.getByRole('button', { name: 'All 5' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Live 1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Upcoming 2' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Results 3' })).toBeInTheDocument()
  })

  it('shows only live matches in the Live tab', () => {
    renderAt('/matches?status=live')

    expect(screen.getByRole('link', { name: /India vs Sri Lanka/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Australia vs New Zealand/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /England vs Pakistan/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Bangladesh vs Afghanistan/ })).not.toBeInTheDocument()
  })

  it('shows only upcoming matches in the Upcoming tab, including previews listed under live', () => {
    renderAt('/matches?status=upcoming')

    expect(screen.getByRole('link', { name: /Australia vs New Zealand/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Bangladesh vs Afghanistan/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /India vs Sri Lanka/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /England vs Pakistan/ })).not.toBeInTheDocument()
  })

  it('shows live and completed matches in Results with clear badges and no duplicates', () => {
    renderAt('/matches?status=results')

    const liveCard = screen.getByRole('link', { name: /India vs Sri Lanka/ })
    expect(within(liveCard).getByText('Live')).toBeInTheDocument()

    const completedCard = screen.getByRole('link', { name: /South Africa vs West Indies/ })
    expect(within(completedCard).getByText('Completed')).toBeInTheDocument()

    expect(screen.getAllByRole('link', { name: /England vs Pakistan/ })).toHaveLength(1)
    expect(screen.queryByRole('link', { name: /Australia vs New Zealand/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Bangladesh vs Afghanistan/ })).not.toBeInTheDocument()
  })

  it('switches to the Results tab from the All tab', async () => {
    const user = userEvent.setup()
    renderAt('/matches')

    await user.click(screen.getByRole('button', { name: 'Results 3' }))

    expect(screen.getByRole('region', { name: 'Match results' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /India vs Sri Lanka/ })).toBeInTheDocument()
    expect(within(screen.getByRole('link', { name: /South Africa vs West Indies/ })).getByText('Completed')).toBeInTheDocument()
  })
})

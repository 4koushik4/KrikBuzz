import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../../lib/api'
import type { CricketMatchUI } from '../../lib/cricket-api'
import { useAskHistoryStore } from '../../store/ask'
import { MatchAskPanel } from './MatchAskPanel'

vi.mock('../../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api')>()
  return { ...actual, api: { ...actual.api, ask: vi.fn() } }
})

const SUGGESTIONS = ['Who is at the crease?', 'Current run rate breakdown', 'Summary of the last over']

function liveWithMatch(matchId: string, status = 'In Progress'): CricketMatchUI {
  return {
    match_id: matchId,
    state: status,
    status: '',
    format: 'T20',
    series: 'League',
    venue: 'Ground',
    teams: { team1: { name: 'A', short: 'A' }, team2: { name: 'B', short: 'B' } },
    current: { this_over_balls: [], recent_overs_raw: null, run_rate: 7.5, dot_balls_recent: 0, at_the_crease: [], bowler: null },
    innings: [],
    momentum: [],
    commentary: [],
  }
}

function renderAsk(matchId: string, scopeKey: string, live: CricketMatchUI | null) {
  const ui = (nextMatchId: string, nextScope: string, nextLive: CricketMatchUI | null) => (
    <MatchAskPanel matchId={nextMatchId} suggestions={SUGGESTIONS} scopeKey={nextScope} liveContext={nextLive} />
  )
  const view = render(ui(matchId, scopeKey, live))
  return { view, rerenderAsk: (m: string, s: string, l: CricketMatchUI | null) => view.rerender(ui(m, s, l)) }
}

beforeEach(() => {
  useAskHistoryStore.setState({ histories: {} })
  vi.mocked(api.ask).mockResolvedValue({
    answer: 'Ravinder Kumar is at the crease.',
    grounded: true,
    source: 'database+ai',
    lastBallSeq: 0,
    suggestions: SUGGESTIONS,
  })
})

describe('MatchAskPanel scoping', () => {
  it('sends live context with match_id and keeps history isolated per match', async () => {
    const { rerenderAsk } = renderAsk('179353', 'match:cb-179353', liveWithMatch('179353'))

    const input = screen.getByLabelText('Ask a question about this match')
    fireEvent.change(input, { target: { value: 'Who is at the crease?' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Ask/ }))
    })
    await waitFor(() => expect(api.ask).toHaveBeenCalledTimes(1))
    expect(api.ask).toHaveBeenCalledWith(
      '179353',
      'Who is at the crease?',
      expect.objectContaining({ match_id: '179353' }),
    )
    expect(await screen.findByText('Ravinder Kumar is at the crease.')).toBeInTheDocument()

    // Switching matches shows a clean conversation for the new match id.
    rerenderAsk('179999', 'match:cb-179999', liveWithMatch('179999'))
    expect(screen.queryByText('Ravinder Kumar is at the crease.')).not.toBeInTheDocument()
    expect(screen.getByText('Ask about this match')).toBeInTheDocument()

    // Coming back restores only this match's own history.
    rerenderAsk('179353', 'match:cb-179353', liveWithMatch('179353'))
    expect(screen.getByText('Ravinder Kumar is at the crease.')).toBeInTheDocument()
  })

  it('preserves typed input when the 2s live context refreshes', () => {
    const { rerenderAsk } = renderAsk('179353', 'match:cb-179353', liveWithMatch('179353'))
    const input = screen.getByLabelText('Ask a question about this match') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'Current run rate breakdown' } })
    rerenderAsk('179353', 'match:cb-179353', liveWithMatch('179353', 'In Progress'))
    expect(input.value).toBe('Current run rate breakdown')
  })

  it('falls back to a live-grounded answer when the backend is unreachable', async () => {
    vi.mocked(api.ask).mockRejectedValueOnce(new ApiError(500, 'REQUEST_FAILED', 'Something went wrong. Please try again.'))
    const ui = liveWithMatch('179353')
    ui.current.at_the_crease = [{ name: 'Ravinder Kumar', on_strike: true, runs: 22, balls: 16, strike_rate: 137.5 }]
    ui.current.bowler = { name: 'Anurag Mishra', wickets: 0, runs: 13, overs: 0.5, economy: 15.6 }
    renderAsk('179353', 'match:cb-179353', ui)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Who is at the crease?' }))
    })
    await waitFor(() => expect(screen.getByText(/At the crease: Ravinder Kumar/)).toBeInTheDocument())
    expect(screen.queryByText('Something went wrong. Please try again.')).not.toBeInTheDocument()
  })
})

import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { formatMatchStart, type CricketCardModel } from '../../lib/cricket'
import { CricketMatchCard } from './CricketMatchCard'

function makeCard(overrides: Partial<CricketCardModel> = {}): CricketCardModel {
  return {
    id: '151239',
    title: 'AUS vs NZ - Preview',
    category: 'upcoming',
    teamA: 'AUS',
    teamB: 'NZ',
    teamAShort: 'AUS',
    teamBShort: 'NZ',
    statusText: 'Preview',
    descriptor: null,
    state: 'upcoming',
    url: null,
    matchStartTimestamp: null,
    ...overrides,
  }
}

function renderCard(match: CricketCardModel) {
  return render(
    <MemoryRouter>
      <CricketMatchCard match={match} />
    </MemoryRouter>,
  )
}

describe('CricketMatchCard upcoming start time', () => {
  it('shows the formatted local start date and time instead of Scheduled / Fixture preview', () => {
    const timestamp = Date.UTC(2026, 11, 26, 14, 30)
    const expected = formatMatchStart(timestamp) as string

    renderCard(makeCard({ matchStartTimestamp: timestamp }))

    expect(screen.getAllByText(expected).length).toBeGreaterThan(0)
    expect(screen.queryByText('Scheduled')).not.toBeInTheDocument()
    expect(screen.queryByText('Fixture preview')).not.toBeInTheDocument()
    expect(screen.queryByText('Time TBA')).not.toBeInTheDocument()
  })

  it('falls back to Time TBA when the timestamp is missing', () => {
    renderCard(makeCard({ matchStartTimestamp: null }))

    expect(screen.getAllByText('Time TBA').length).toBeGreaterThan(0)
    expect(screen.queryByText('Scheduled')).not.toBeInTheDocument()
    expect(screen.queryByText('Fixture preview')).not.toBeInTheDocument()
  })

  it('keeps the descriptor in the header when one exists', () => {
    const timestamp = Date.UTC(2026, 11, 26, 14, 30)
    const expected = formatMatchStart(timestamp) as string

    renderCard(makeCard({ descriptor: '3rd T20I', matchStartTimestamp: timestamp }))

    expect(screen.getByText('3rd T20I')).toBeInTheDocument()
    expect(screen.getByText(expected)).toBeInTheDocument()
  })

  it('leaves live and completed cards untouched', () => {
    renderCard(
      makeCard({
        state: 'live',
        category: 'live',
        statusText: null,
        matchStartTimestamp: null,
      }),
    )

    expect(screen.queryByText('Time TBA')).not.toBeInTheDocument()
    expect(screen.getByText('Live feed')).toBeInTheDocument()
  })
})

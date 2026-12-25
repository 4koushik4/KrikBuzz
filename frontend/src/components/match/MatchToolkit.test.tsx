import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { MatchToolkit, matchFeaturePath } from './MatchToolkit'

function renderToolkit(kind: 'demo' | 'provider') {
  const matchId = kind === 'demo' ? 'demo' : 'cd-live-42'
  render(
    <MemoryRouter>
      <MatchToolkit matchId={matchId} kind={kind} />
    </MemoryRouter>,
  )
  return matchId
}

describe('matchFeaturePath', () => {
  it('keeps each feature inside its own match path', () => {
    expect(matchFeaturePath('demo', 'chat')).toBe('/matches/demo/chat')
    expect(matchFeaturePath('cd-live-42', 'predictions')).toBe('/matches/cd-live-42/predictions')
  })
})

describe('MatchToolkit', () => {
  it('opens all six options inside the demo match', () => {
    renderToolkit('demo')
    expect(screen.getByRole('link', { name: 'AI commentary for the demo match' })).toHaveAttribute(
      'href',
      '/matches/demo/commentary',
    )
    expect(screen.getByRole('link', { name: 'Over predictions for the demo match' })).toHaveAttribute(
      'href',
      '/matches/demo/predictions',
    )
    expect(screen.getByRole('link', { name: 'How points work for the demo match' })).toHaveAttribute(
      'href',
      '/matches/demo/points',
    )
    expect(screen.queryByText('Demo only')).not.toBeInTheDocument()
  })

  it('keeps live match options on that match id with predictions enabled for live matches', () => {
    renderToolkit('provider')
    expect(screen.getByRole('link', { name: 'Fan leaderboard for this match' })).toHaveAttribute(
      'href',
      '/matches/cd-live-42/leaderboard',
    )
    expect(screen.getByRole('link', { name: 'Fan chat for this match' })).toHaveAttribute(
      'href',
      '/matches/cd-live-42/chat',
    )
    expect(screen.getByRole('link', { name: 'Over predictions for this match' })).toHaveAttribute(
      'href',
      '/matches/cd-live-42/predictions',
    )
    expect(screen.getByRole('link', { name: 'Ask Krikbuzz AI for this match' })).toHaveAttribute(
      'href',
      '/matches/cd-live-42/ask',
    )
    expect(screen.queryByText('Demo only')).not.toBeInTheDocument()
  })
})

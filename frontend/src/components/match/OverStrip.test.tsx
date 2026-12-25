import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BallChip, OverStrip, describeBall, overNotation } from './OverStrip'
import { makeBall } from '../../test/fixtures'

describe('ball helpers', () => {
  it('formats over.ball notation with a 1-based over number', () => {
    expect(overNotation(makeBall({ seq: 1, over: 0, ball: 1 }))).toBe('1.1')
    expect(overNotation(makeBall({ seq: 14, over: 2, ball: 5 }))).toBe('3.5')
  })

  it('suffixes wides and no-balls so illegal deliveries never look like a repeated ball', () => {
    expect(
      overNotation(makeBall({ seq: 7, over: 4, ball: 2, extras: 1, extraType: 'wide', isLegal: false, type: 'wide', label: 'wd' })),
    ).toBe('5.2wd')
    expect(
      overNotation(makeBall({ seq: 8, over: 4, ball: 3, extras: 1, extraType: 'noball', isLegal: false, type: 'noball', label: 'nb' })),
    ).toBe('5.3nb')
    expect(overNotation(makeBall({ seq: 9, over: 4, ball: 2, runs: 1 }))).toBe('5.2')
  })

  it('describes each delivery type for screen readers', () => {
    expect(describeBall(makeBall({ seq: 1, runs: 0, label: '0' }))).toBe('0 runs')
    expect(describeBall(makeBall({ seq: 2, runs: 1, label: '1' }))).toBe('1 run')
    expect(describeBall(makeBall({ seq: 3, runs: 4, label: '4' }))).toBe('4 runs')
    expect(describeBall(makeBall({ seq: 4, runs: 0, wicket: true, wicketType: 'caught', label: 'W' }))).toBe('Wicket, caught')
    expect(describeBall(makeBall({ seq: 5, runs: 1, extras: 1, extraType: 'wide', isLegal: false, type: 'wide', label: 'wd' }))).toBe(
      'Wide, 1 run',
    )
    expect(describeBall(makeBall({ seq: 6, runs: 5, extras: 1, extraType: 'noball', isLegal: false, type: 'noball', label: 'nb+4' }))).toBe(
      'No-ball, 5 runs',
    )
  })
})

describe('BallChip', () => {
  it('exposes an accessible label, a tooltip and the delivery label text', () => {
    render(<BallChip ball={makeBall({ seq: 1, runs: 6, label: '6' })} />)
    const chip = screen.getByRole('img', { name: '6 runs' })
    expect(chip).toHaveAttribute('title', '6 runs')
    expect(chip).toHaveTextContent('6')
  })
})

describe('OverStrip', () => {
  // Snapshot delivers newest-first; the component filters to one over and re-sorts ascending.
  const balls = [
    makeBall({ seq: 4, over: 1, ball: 1, runs: 1, label: '1' }),
    makeBall({ seq: 3, over: 0, ball: 2, runs: 0, wicket: true, wicketType: 'bowled', label: 'W' }),
    makeBall({ seq: 2, over: 0, ball: 1, runs: 1, extras: 1, extraType: 'wide', isLegal: false, type: 'wide', label: 'wd' }),
    makeBall({ seq: 1, over: 0, ball: 1, runs: 4, label: '4' }),
  ]

  it('shows only the selected over, oldest first, with a run and wicket summary', () => {
    render(<OverStrip balls={balls} overNumber={0} label="Over 1" />)
    expect(screen.getByText('Over 1')).toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'Deliveries in over 1' })
    const labels = within(list)
      .getAllByRole('listitem')
      .map((item) => within(item).getByRole('img').textContent)
    expect(labels).toEqual(['4', 'wd', 'W'])
    expect(screen.getByText('5 runs · 1 wkt')).toBeInTheDocument()
  })

  it('uses singular forms and omits the wicket suffix when none fell', () => {
    render(<OverStrip balls={balls} overNumber={1} />)
    expect(screen.getByRole('list', { name: 'Deliveries in over 2' })).toBeInTheDocument()
    expect(screen.getByText('1 run')).toBeInTheDocument()
    expect(screen.queryByText(/wkt/)).not.toBeInTheDocument()
  })

  it('shows a placeholder when the over has not started', () => {
    render(<OverStrip balls={balls} overNumber={4} />)
    expect(screen.getByText('Yet to bowl')).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })
})

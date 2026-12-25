import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { PredictionTeaser, predictionTeaserCopy } from './PredictionTeaser'
import { makeWindow } from '../../test/fixtures'

describe('predictionTeaserCopy', () => {
  it('names the open over and the lock countdown', () => {
    expect(predictionTeaserCopy(makeWindow({ openOver: 1 }), 4)).toEqual({
      title: 'Predict over 2',
      subtitle: 'Locks in ~4s when the over starts',
    })
  })

  it('drops the countdown when no estimate is available', () => {
    expect(predictionTeaserCopy(makeWindow({ openOver: 0 }), null)).toEqual({
      title: 'Predict over 1',
      subtitle: 'Locks when the next over starts',
    })
    expect(predictionTeaserCopy(makeWindow({ openOver: 0 }), 0).subtitle).toBe('Locks when the next over starts')
  })

  it('explains pauses and completed cycles', () => {
    expect(predictionTeaserCopy(makeWindow({ inningsBreak: true, openOver: null }), null)).toEqual({
      title: 'Innings break',
      subtitle: 'Predictions pause until the chase begins.',
    })
    expect(predictionTeaserCopy(makeWindow({ cycleComplete: true, openOver: null }), null)).toEqual({
      title: 'New cycle starting soon',
      subtitle: 'Predictions reopen when the next T6 gets underway.',
    })
    expect(predictionTeaserCopy(makeWindow({ openOver: null }), null)).toEqual({
      title: 'Predictions locked',
      subtitle: 'No open over to predict right now.',
    })
  })
})

describe('PredictionTeaser', () => {
  function renderTeaser(window: ReturnType<typeof makeWindow>, secondsLeft: number | null) {
    render(
      <MemoryRouter>
        <PredictionTeaser window={window} secondsLeft={secondsLeft} />
      </MemoryRouter>,
    )
  }

  it('links to the predictions page with a primary action while a window is open', () => {
    renderTeaser(makeWindow({ openOver: 2 }), 4)
    expect(screen.getByRole('region', { name: 'Over predictions' })).toBeInTheDocument()
    expect(screen.getByText('Predict over 3')).toBeInTheDocument()
    expect(screen.getByText('Locks in ~4s when the over starts')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /Predict/ })
    expect(link).toHaveAttribute('href', '/predict')
  })

  it('switches to a view action when predictions are paused', () => {
    renderTeaser(makeWindow({ inningsBreak: true, openOver: null }), null)
    expect(screen.getByText('Innings break')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /View/ })
    expect(link).toHaveAttribute('href', '/predict')
  })
})

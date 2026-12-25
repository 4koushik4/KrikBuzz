import { Link } from 'react-router-dom'
import { ArrowRight, Target } from 'lucide-react'
import type { PredictionWindow } from '../../lib/types'
import { buttonStyles } from '../ui/Button'

export function predictionTeaserCopy(window: PredictionWindow, secondsLeft: number | null): { title: string; subtitle: string } {
  if (window.cycleComplete) {
    return { title: 'New cycle starting soon', subtitle: 'Predictions reopen when the next T6 gets underway.' }
  }
  if (window.inningsBreak) {
    return { title: 'Innings break', subtitle: 'Predictions pause until the chase begins.' }
  }
  if (window.openOver === null) {
    return { title: 'Predictions locked', subtitle: 'No open over to predict right now.' }
  }
  return {
    title: `Predict over ${window.openOver + 1}`,
    subtitle:
      secondsLeft !== null && secondsLeft > 0
        ? `Locks in ~${secondsLeft}s when the over starts`
        : 'Locks when the next over starts',
  }
}

interface PredictionTeaserProps {
  window: PredictionWindow
  secondsLeft: number | null
  href?: string
}

export function PredictionTeaser({ window, secondsLeft, href = '/predict' }: PredictionTeaserProps) {
  const copy = predictionTeaserCopy(window, secondsLeft)
  const open = window.openOver !== null && !window.inningsBreak && !window.cycleComplete

  return (
    <section className="panel flex items-center gap-4 p-4" aria-label="Over predictions">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary" aria-hidden="true">
        <Target className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-display text-xl font-bold uppercase leading-tight tracking-wide">{copy.title}</p>
        <p className="text-xs text-muted">{copy.subtitle}</p>
      </div>
      <Link to={href} className={buttonStyles(open ? 'primary' : 'outline', 'sm', 'shrink-0')}>
        {open ? 'Predict' : 'View'}
        <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  )
}

import { cn } from '../../lib/utils'
import type { SerializedBall } from '../../lib/types'

/**
 * Over.ball notation for a delivery. Wides and no-balls do not consume a legal
 * ball, so they share the slot of the next legal delivery - the wd/nb suffix
 * keeps two consecutive rows from looking like the same ball bowled twice.
 */
export function overNotation(ball: Pick<SerializedBall, 'over' | 'ball' | 'extraType'>): string {
  const base = `${ball.over + 1}.${ball.ball}`
  if (ball.extraType === 'wide') return `${base}wd`
  if (ball.extraType === 'noball') return `${base}nb`
  return base
}

export function describeBall(ball: Pick<SerializedBall, 'label' | 'wicket' | 'wicketType' | 'extraType' | 'runs'>): string {
  if (ball.wicket) return `Wicket, ${ball.wicketType ?? 'out'}`
  if (ball.extraType === 'wide') return `Wide, ${ball.runs} run${ball.runs === 1 ? '' : 's'}`
  if (ball.extraType === 'noball') return `No-ball, ${ball.runs} run${ball.runs === 1 ? '' : 's'}`
  return `${ball.runs} run${ball.runs === 1 ? '' : 's'}`
}

export function BallChip({ ball, size = 'md' }: { ball: SerializedBall; size?: 'sm' | 'md' }) {
  const tone = ball.wicket
    ? 'bg-accent text-accent-foreground'
    : ball.extraType
      ? 'border border-accent/60 text-accent'
      : ball.runs >= 4
        ? 'bg-primary text-primary-foreground'
        : ball.runs === 0
          ? 'border border-border text-muted'
          : 'bg-surface-2 text-foreground'

  return (
    <span
      role="img"
      aria-label={describeBall(ball)}
      title={describeBall(ball)}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-lg font-display font-bold leading-none tabular-nums',
        size === 'md' ? 'size-8 text-sm' : 'size-7 text-xs',
        tone,
      )}
    >
      {ball.label}
    </span>
  )
}

interface OverStripProps {
  /** Deliveries newest-first (snapshot.recentBalls). */
  balls: SerializedBall[]
  overNumber: number
  label?: string
  className?: string
}

export function OverStrip({ balls, overNumber, label = 'This over', className }: OverStripProps) {
  const deliveries = balls
    .filter((ball) => ball.over === overNumber)
    .sort((a, b) => a.seq - b.seq)
  const runs = deliveries.reduce((sum, ball) => sum + ball.runs, 0)
  const wickets = deliveries.filter((ball) => ball.wicket).length

  return (
    <div className={cn('flex items-center gap-3 overflow-x-auto px-4 py-3 sm:px-6', className)}>
      <span className="eyebrow shrink-0">{label}</span>
      {deliveries.length === 0 ? (
        <span className="text-xs text-muted">Yet to bowl</span>
      ) : (
        <ol className="flex items-center gap-1.5" aria-label={`Deliveries in over ${overNumber + 1}`}>
          {deliveries.map((ball) => (
            <li key={ball.seq}>
              <BallChip ball={ball} />
            </li>
          ))}
        </ol>
      )}
      {deliveries.length > 0 ? (
        <span className="ml-auto shrink-0 text-xs text-muted tabular-nums">
          {runs} run{runs === 1 ? '' : 's'}
          {wickets > 0 ? ` · ${wickets} wkt${wickets === 1 ? '' : 's'}` : ''}
        </span>
      ) : null}
    </div>
  )
}

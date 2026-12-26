import { cn } from '../../lib/utils'
import type { SerializedBall } from '../../lib/types'
import { BallChip, overNotation } from './OverStrip'

export function CommentaryFeed({ balls }: { balls: SerializedBall[] }) {
  if (balls.length === 0) {
    return (
      <p className="px-4 py-6 text-sm text-muted sm:px-5">
        Commentary appears as soon as the first ball is bowled.
      </p>
    )
  }

  return (
    <ol className="divide-y divide-border/70" aria-label="Ball-by-ball commentary">
      {balls.map((ball, index) => (
        <li key={ball.seq} className={cn('flex gap-3 px-4 py-3 sm:px-5', index === 0 && 'animate-rise')}>
          <BallChip ball={ball} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs text-muted">
              <span className="font-bold text-foreground tabular-nums">{overNotation(ball)}</span>
              <span className="min-w-0 truncate">
                {ball.batter} vs {ball.bowler}
              </span>
              {ball.commentary && ball.commentarySource === 'ai' ? (
                <span className="ml-auto shrink-0 font-semibold text-primary">AI</span>
              ) : null}
            </div>
            <p className={cn('mt-1 text-sm leading-snug text-pretty', !ball.commentary && 'text-muted')}>
              {ball.commentary ?? 'Updating…'}
            </p>
          </div>
        </li>
      ))}
    </ol>
  )
}

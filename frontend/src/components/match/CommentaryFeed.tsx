import { Sparkles } from 'lucide-react'
import { cn } from '../../lib/utils'
import type { SerializedBall } from '../../lib/types'
import { Badge } from '../ui/Badge'
import { BallChip, overNotation } from './OverStrip'

export function CommentaryFeed({ balls }: { balls: SerializedBall[] }) {
  if (balls.length === 0) {
    return (
      <p className="px-4 py-6 text-sm text-muted sm:px-5">
        Commentary will appear here as soon as the first ball is bowled.
      </p>
    )
  }

  return (
    <ol className="divide-y divide-border/60" aria-label="Ball-by-ball commentary">
      {balls.map((ball, index) => (
        <li key={ball.seq} className={cn('flex gap-3 px-4 py-3.5 sm:px-5', index === 0 && 'animate-rise')}>
          <BallChip ball={ball} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
              <span className="font-bold text-foreground/90 tabular-nums">{overNotation(ball)}</span>
              <span className="truncate">
                {ball.batter} <span className="text-muted/60">vs</span> {ball.bowler}
              </span>
              {ball.commentary ? (
                ball.commentarySource === 'ai' ? (
                  <Badge tone="primary" className="ml-auto">
                    <Sparkles className="size-3" aria-hidden="true" />
                    AI
                  </Badge>
                ) : (
                  <Badge tone="outline" className="ml-auto">
                    Live
                  </Badge>
                )
              ) : (
                <span className="ml-auto animate-pulse">writing...</span>
              )}
            </div>
            <p className={cn('mt-1 text-sm leading-relaxed text-pretty', !ball.commentary && 'text-muted')}>
              {ball.commentary ?? 'Commentary incoming...'}
            </p>
          </div>
        </li>
      ))}
    </ol>
  )
}

import { sanitizeCommentaryHtml } from '../../lib/cricket'
import type { CricketMatchUI } from '../../lib/cricket-api'
import { cn, relativeTime } from '../../lib/utils'
import { Badge } from '../ui/Badge'

function ballTone(label: string): string {
  const value = label.trim().toUpperCase()
  if (value.startsWith('W')) return 'border-danger/30 bg-danger/15 text-danger'
  if (value.includes('WD') || value.includes('NB')) return 'border-accent/30 bg-accent/15 text-accent'
  if (value === '4' || value === '6') return 'border-primary/30 bg-primary/15 text-primary'
  return 'border-border bg-surface-2 text-foreground'
}

/** Live ball-by-ball commentary from the public live feed (works without the backend). */
export function LiveProviderCommentary({ match }: { match: CricketMatchUI }) {
  const commentary = match.commentary
  const thisOver = match.current.this_over_balls

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-4 py-3 sm:px-5">
        <p className="text-xs leading-relaxed text-muted">
          Live ball-by-ball updates for this match straight from the live feed.
        </p>
        <Badge tone="outline">{commentary.length} recent</Badge>
      </div>

      {thisOver.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-3 sm:px-5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">This over</span>
          {thisOver.map((label, index) => (
            <span
              key={`${label}-${index}`}
              className={cn(
                'inline-flex h-7 min-w-8 items-center justify-center rounded-lg border px-2 font-display text-sm font-extrabold tabular-nums',
                ballTone(label),
              )}
            >
              {label}
            </span>
          ))}
        </div>
      ) : null}

      {commentary.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted sm:px-5">
          Live commentary will appear here as soon as the feed publishes a delivery.
        </p>
      ) : (
        <ol className="max-h-[620px] divide-y divide-border/60 overflow-y-auto" aria-label="Ball-by-ball commentary">
          {commentary.slice(0, 40).map((entry, index) => (
            <li key={`${entry.timestamp ?? 'entry'}-${index}`} className={cn('flex gap-3 px-4 py-3.5 sm:px-5', index === 0 && 'animate-rise')}>
              <span className="mt-0.5 flex h-7 min-w-12 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-2 px-2 text-[10px] font-bold uppercase tracking-wide text-muted">
                {entry.event}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted">
                  {entry.team ? <span className="font-semibold text-foreground/80">{entry.team}</span> : null}
                  {entry.timestamp ? <span>{relativeTime(new Date(entry.timestamp).toISOString())}</span> : null}
                </p>
                <div
                  className="mt-1 text-sm leading-relaxed text-pretty"
                  dangerouslySetInnerHTML={{ __html: sanitizeCommentaryHtml(entry.text) }}
                />
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

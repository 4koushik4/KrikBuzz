import { Link } from 'react-router-dom'
import { ArrowRight, CalendarClock } from 'lucide-react'
import { formatMatchStart, type CricketCardModel } from '../../lib/cricket'
import { cn } from '../../lib/utils'
import { TeamRow } from './MatchCard'

const STATE_LABELS: Record<CricketCardModel['state'], string> = {
  live: 'Live',
  upcoming: 'Upcoming',
  completed: 'Result',
}

/** Match directory card for a live-feed fixture. Clean unboxed metadata and mobile-friendly touch layout. */
export function CricketMatchCard({ match, showOutcome = false }: { match: CricketCardModel; showOutcome?: boolean }) {
  const isLive = match.state === 'live'
  const isLiveStatus = isLive && Boolean(match.statusText && match.statusText.toLowerCase() !== 'live')
  const startLabel = match.state === 'upcoming' ? (formatMatchStart(match.matchStartTimestamp) ?? 'Time TBA') : null
  const label = showOutcome ? (isLive ? 'Live' : 'Completed') : STATE_LABELS[match.state]
  const ariaLabel = `${match.teamA} vs ${match.teamB}${match.descriptor ? `, ${match.descriptor}` : ''}, ${match.statusText ?? label}`

  return (
    <Link
      to={`/matches/${encodeURIComponent(match.id)}`}
      className={cn(
        'panel group flex min-h-36 w-full min-w-0 max-w-full flex-col gap-3 overflow-hidden p-4 transition-all duration-150 hover:border-primary focus-visible:border-primary',
        isLive && 'border-primary/45',
      )}
      aria-label={ariaLabel}
    >
      <header className="flex min-w-0 items-center gap-2 text-xs">
        <span className={cn('inline-flex shrink-0 items-center gap-1.5 font-bold uppercase tracking-wider', isLive ? 'text-primary' : 'text-muted')}>
          {isLive ? <span className="size-1.5 animate-pulse-live rounded-full bg-primary" aria-hidden="true" /> : null}
          {label}
        </span>
        {match.descriptor ? (
          <>
            <span className="shrink-0 text-border" aria-hidden="true">·</span>
            <span className="min-w-0 truncate text-muted">{match.descriptor}</span>
          </>
        ) : null}
      </header>

      <div className="min-w-0 space-y-2.5">
        <TeamRow
          name={match.teamA}
          short={match.teamAShort}
          image={null}
          innings={null}
          showScore={false}
          scoreLabel={match.scoreA ?? null}
          hideShort
        />
        <TeamRow
          name={match.teamB}
          short={match.teamBShort}
          image={null}
          innings={null}
          showScore={false}
          scoreLabel={match.scoreB ?? null}
          hideShort
        />
      </div>

      <footer className="mt-auto flex min-w-0 items-center justify-between gap-3 border-t border-border/70 pt-2.5 text-xs">
        {match.state === 'upcoming' ? (
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-medium text-muted">
            <CalendarClock className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span className="truncate text-foreground">{startLabel}</span>
          </span>
        ) : isLiveStatus ? (
          <span className="min-w-0 truncate font-semibold text-primary">{match.statusText}</span>
        ) : (
          <span className="min-w-0 truncate text-muted">
            {match.statusText || (isLive ? 'In progress' : 'Match complete')}
          </span>
        )}
        <ArrowRight className="size-4 shrink-0 text-muted transition-all group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden="true" />
      </footer>
    </Link>
  )
}

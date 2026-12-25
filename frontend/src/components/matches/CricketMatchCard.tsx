import { Link } from 'react-router-dom'
import { ArrowRight, CalendarClock } from 'lucide-react'
import { formatMatchStart, type CricketCardModel } from '../../lib/cricket'
import { Badge } from '../ui/Badge'
import { ProviderStatusPill, TeamRow } from './MatchCard'

const STATE_LABELS: Record<CricketCardModel['state'], string> = {
  live: 'Live feed',
  upcoming: 'Upcoming fixture',
  completed: 'Recent result',
}

/** Match directory card for a live-feed fixture. Mirrors the existing provider card styling. */
export function CricketMatchCard({ match, showOutcome = false }: { match: CricketCardModel; showOutcome?: boolean }) {
  const isLive = match.state === 'live'
  const isLiveStatus = isLive && Boolean(match.statusText && match.statusText.toLowerCase() !== 'live')
  const startLabel = match.state === 'upcoming' ? (formatMatchStart(match.matchStartTimestamp) ?? 'Time TBA') : null
  const headerLabel = match.descriptor ?? startLabel ?? STATE_LABELS[match.state]
  const statusLabel =
    match.statusText ?? (isLive ? 'In progress' : match.state === 'upcoming' ? 'Upcoming' : 'Match complete')
  const outcomeLabel = isLive ? 'Live' : 'Completed'
  const ariaLabel = `${match.teamA} vs ${match.teamB}${match.descriptor ? `, ${match.descriptor}` : ''}, ${showOutcome ? outcomeLabel : statusLabel}`

  return (
    <Link
      to={`/matches/${encodeURIComponent(match.id)}`}
      className="panel group flex flex-col gap-4 p-4 transition-colors hover:border-primary/45 focus-visible:border-primary sm:p-5"
      aria-label={ariaLabel}
    >
      <header className="flex flex-wrap items-center gap-2">
        {showOutcome ? (
          <Badge tone={isLive ? 'primary' : 'outline'}>
            {isLive ? (
              <span className="relative flex size-1.5" aria-hidden="true">
                <span className="absolute inline-flex size-full animate-pulse-live rounded-full bg-primary" />
                <span className="relative inline-flex size-1.5 rounded-full bg-primary" />
              </span>
            ) : null}
            {outcomeLabel}
          </Badge>
        ) : (
          <>
            <ProviderStatusPill state={match.state} />
            <Badge tone={isLive ? 'primary' : 'outline'}>
              {isLive ? 'Live scores' : match.state === 'completed' ? 'Match complete' : 'Upcoming fixture'}
            </Badge>
          </>
        )}
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-wider text-muted">
          {headerLabel}
        </span>
      </header>

      <div className="space-y-3">
        <TeamRow
          name={match.teamA}
          short={match.teamAShort}
          image={null}
          innings={null}
          showScore={false}
          hideShort={match.teamAShort === match.teamA}
        />
        <TeamRow
          name={match.teamB}
          short={match.teamBShort}
          image={null}
          innings={null}
          showScore={false}
          hideShort={match.teamBShort === match.teamB}
        />
      </div>

      {isLiveStatus ? (
        <p className="rounded-xl border border-primary/25 bg-primary/8 px-3 py-2 text-xs font-semibold text-primary">
          {match.statusText}
        </p>
      ) : null}

      {match.state === 'upcoming' ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <CalendarClock className="size-4 shrink-0 text-accent" aria-hidden="true" />
          <span className="font-semibold text-foreground">{startLabel}</span>
        </p>
      ) : null}

      {match.state === 'completed' ? (
        <p className="line-clamp-2 text-sm leading-relaxed text-muted text-pretty">
          {match.statusText || 'Match complete'}
        </p>
      ) : null}

      {match.state === 'live' && !isLiveStatus ? (
        <p className="text-sm leading-relaxed text-muted text-pretty">Match in progress</p>
      ) : null}

      <footer className="mt-auto flex items-center justify-between gap-3 border-t border-border/60 pt-3 text-[11px] text-muted">
        <span className="inline-flex items-center gap-1.5 font-mono uppercase tracking-wide">ID {match.id}</span>
        <span className="inline-flex items-center gap-1 font-semibold text-primary">
          Match centre
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </span>
      </footer>
    </Link>
  )
}

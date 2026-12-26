import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CalendarClock } from 'lucide-react'
import type { MatchSummary, ProviderInnings, ProviderMatchSummary, ProviderState } from '../../lib/types'
import { chaseFromSummary, formatMatchTime, inningsForTeam, isDataDelayed, timeUntil } from '../../lib/provider'
import { cn, initials, relativeTime } from '../../lib/utils'

export function TeamLogo({
  name,
  image,
  className,
}: {
  name: string
  image?: string | null
  className?: string
}) {
  const [failed, setFailed] = useState(false)
  if (!image || failed) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          'flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-[11px] font-bold text-foreground/80',
          className,
        )}
      >
        {initials(name)}
      </span>
    )
  }
  return (
    <img
      src={image}
      alt=""
      width={32}
      height={32}
      loading="lazy"
      className={cn('size-8 shrink-0 rounded-lg bg-surface-2 object-contain', className)}
      onError={() => setFailed(true)}
    />
  )
}

export function ProviderStatusPill({ state }: { state: ProviderState }) {
  if (state === 'live') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-bold uppercase tracking-wider text-primary">
        <span className="size-1.5 animate-pulse-live rounded-full bg-primary" aria-hidden="true" />
        Live
      </span>
    )
  }
  if (state === 'upcoming') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-bold uppercase tracking-wider text-accent">
        <CalendarClock className="size-3.5" aria-hidden="true" />
        Upcoming
      </span>
    )
  }
  return <span className="shrink-0 whitespace-nowrap text-xs font-bold uppercase tracking-wider text-muted">Result</span>
}

function scoreText(innings: ProviderInnings | null): string {
  if (!innings) return '—'
  return `${innings.runs}/${innings.wickets}${innings.overs ? ` (${innings.overs})` : ''}`
}

export function TeamRow({
  name,
  short,
  image,
  innings,
  showScore = true,
  scoreLabel = null,
  dimmed,
  hideShort = false,
}: {
  name: string
  short: string
  image: string | null
  innings: ProviderInnings | null
  showScore?: boolean
  scoreLabel?: string | null
  dimmed?: boolean
  hideShort?: boolean
}) {
  const badgeLabel = short && short !== '?' ? short.slice(0, 4) : initials(name)
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      {image ? (
        <TeamLogo name={name} image={image} />
      ) : (
        <span
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-[10px] font-bold uppercase text-foreground/80"
        >
          {badgeLabel}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className={cn('truncate text-sm font-semibold text-foreground', dimmed && 'text-muted')}>{name}</p>
        {hideShort ? null : (
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted">{short}</p>
        )}
      </div>
      {scoreLabel ? (
        <p className={cn('max-w-[46%] shrink-0 truncate text-right font-display text-sm font-bold leading-none tabular-nums text-foreground sm:text-base', dimmed && 'text-muted')}>
          {scoreLabel}
        </p>
      ) : showScore ? (
        <p className={cn('shrink-0 font-display text-xl font-bold leading-none tabular-nums text-foreground', dimmed && 'text-muted')}>
          {scoreText(innings)}
        </p>
      ) : null}
    </div>
  )
}

export function ProviderMatchCard({ match, now }: { match: ProviderMatchSummary; now: number }) {
  const chase = chaseFromSummary(match)
  const hasScore = match.innings.length > 0

  return (
    <Link
      to={`/matches/${encodeURIComponent(match.id)}`}
      className={cn(
        'panel group flex w-full min-w-0 max-w-full flex-col gap-3 overflow-hidden p-4 transition-all duration-150 hover:border-primary focus-visible:border-primary',
        match.status === 'live' && 'border-primary/45',
      )}
      aria-label={`${match.name}, ${match.statusText || match.status}`}
    >
      <header className="flex items-center gap-2 text-xs">
        <ProviderStatusPill state={match.status} />
        {match.competition ? (
          <>
            <span className="text-border" aria-hidden="true">·</span>
            <span className="min-w-0 flex-1 truncate text-muted">{match.competition}</span>
          </>
        ) : null}
        {isDataDelayed(match.dataFreshness) ? <span className="shrink-0 font-semibold text-accent">Delayed</span> : null}
      </header>

      <div className="space-y-2.5">
        <TeamRow
          name={match.teamA}
          short={match.teamAShort}
          image={match.teamAImage}
          innings={inningsForTeam(match, match.teamAShort)}
          showScore={match.status !== 'upcoming'}
          hideShort
        />
        <TeamRow
          name={match.teamB}
          short={match.teamBShort}
          image={match.teamBImage}
          innings={inningsForTeam(match, match.teamBShort)}
          showScore={match.status !== 'upcoming'}
          hideShort
        />
      </div>

      {match.status === 'live' && chase ? (
        <p className="text-xs font-semibold text-primary">
          {chase.completed
            ? `${chase.chasingTeam} passed ${chase.target}`
            : `${chase.chasingTeam} need ${chase.runsNeeded}${chase.ballsRemaining !== null ? ` from ${chase.ballsRemaining}b` : ''}`}
        </p>
      ) : match.status === 'upcoming' ? (
        <p className="flex items-center gap-1.5 text-xs text-muted">
          <CalendarClock className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span className="font-semibold text-foreground">{formatMatchTime(match.startTime, now)}</span>
          {match.startTime ? <span>· {timeUntil(match.startTime, now)}</span> : null}
        </p>
      ) : hasScore || match.statusText ? (
        <p className="line-clamp-1 text-xs text-muted">{match.statusText || match.scoreline}</p>
      ) : null}

      <footer className="mt-auto flex items-center justify-between gap-2 border-t border-border/70 pt-2.5 text-xs text-muted">
        <span>{match.lastSyncedAt ? relativeTime(match.lastSyncedAt, now) : 'Awaiting update'}</span>
        <ArrowRight className="size-4 shrink-0 text-muted transition-all group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden="true" />
      </footer>
    </Link>
  )
}

export function DemoMatchCard({ match }: { match: MatchSummary | undefined }) {
  const progress = match?.progress
  const target = match?.progress.target
  const first = progress?.firstInnings ?? null

  function teamInnings(team: 'A' | 'B'): ProviderInnings | null {
    if (!match || !progress) return null
    const stats =
      team === 'A'
        ? progress.innings === 2 && first
          ? { runs: first.runs, wickets: first.wickets, overs: first.overs }
          : { runs: progress.runs, wickets: progress.wickets, overs: progress.overs }
        : progress.innings === 2
          ? { runs: progress.runs, wickets: progress.wickets, overs: progress.overs }
          : null
    if (!stats) return null
    const name = team === 'A' ? match.teamA : match.teamB
    const short = team === 'A' ? match.teamAShort : match.teamBShort
    return {
      team: name,
      teamShort: short,
      teamImage: null,
      runs: stats.runs,
      wickets: stats.wickets,
      overs: stats.overs,
      legalBalls: null,
      runRate: 0,
    }
  }

  return (
    <Link
      to="/live"
      className="neon-card group flex min-h-36 w-full min-w-0 max-w-full flex-col gap-3 overflow-hidden p-4 transition-all duration-150 hover:border-primary focus-visible:border-primary"
      aria-label="Krikbuzz demo match - always live simulator"
    >
      <header className="flex items-center gap-2 text-xs">
        <span className="inline-flex shrink-0 items-center gap-1.5 font-bold uppercase tracking-wider text-primary">
          <span className="size-1.5 animate-pulse-live rounded-full bg-primary" aria-hidden="true" />
          Live demo
        </span>
        <span className="text-border" aria-hidden="true">·</span>
        <span className="text-muted">T6 simulator</span>
      </header>

      <div className="space-y-2.5">
        <TeamRow
          name={match?.teamA ?? 'Mumbai Mavericks'}
          short={match?.teamAShort ?? 'MM'}
          image={null}
          innings={teamInnings('A')}
          showScore={Boolean(teamInnings('A'))}
          hideShort
        />
        <TeamRow
          name={match?.teamB ?? 'Chennai Chargers'}
          short={match?.teamBShort ?? 'CC'}
          image={null}
          innings={teamInnings('B')}
          showScore={Boolean(teamInnings('B'))}
          hideShort
        />
      </div>

      <footer className="mt-auto flex items-center justify-between gap-3 border-t border-border/70 pt-2.5 text-xs">
        <span className="min-w-0 truncate text-muted tabular-nums">
          {match && progress
            ? target !== null
              ? `Target ${target} · ${progress.runs}/${progress.wickets} (${progress.overs})`
              : `RR ${progress.runRate.toFixed(2)} · Ball-by-ball`
            : 'Ball-by-ball · live 24/7'}
        </span>
        <ArrowRight className="size-4 shrink-0 text-primary transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </footer>
    </Link>
  )
}

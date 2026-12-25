import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CalendarClock, Radio, RefreshCw } from 'lucide-react'
import type { MatchSummary, ProviderInnings, ProviderMatchSummary, ProviderState } from '../../lib/types'
import { chaseFromSummary, formatMatchTime, inningsForTeam, isDataDelayed, timeUntil } from '../../lib/provider'
import { cn, initials, relativeTime } from '../../lib/utils'
import { Badge } from '../ui/Badge'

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
          'flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[10px] font-bold text-muted',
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
      className={cn('size-8 shrink-0 rounded-full bg-surface-2 object-contain', className)}
      onError={() => setFailed(true)}
    />
  )
}

export function ProviderStatusPill({ state }: { state: ProviderState }) {
  if (state === 'live') {
    return (
      <Badge tone="primary">
        <span className="relative flex size-1.5" aria-hidden="true">
          <span className="absolute inline-flex size-full animate-pulse-live rounded-full bg-primary" />
          <span className="relative inline-flex size-1.5 rounded-full bg-primary" />
        </span>
        Live
      </Badge>
    )
  }
  if (state === 'upcoming') {
    return (
      <Badge tone="accent">
        <CalendarClock className="size-3" aria-hidden="true" />
        Upcoming
      </Badge>
    )
  }
  return <Badge tone="outline">Result</Badge>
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
  dimmed,
  hideShort = false,
}: {
  name: string
  short: string
  image: string | null
  innings: ProviderInnings | null
  showScore?: boolean
  dimmed?: boolean
  hideShort?: boolean
}) {
  return (
    <div className="flex items-center gap-3">
      <TeamLogo name={name} image={image} />
      <div className="min-w-0 flex-1">
        <p className={cn('truncate text-sm font-semibold', dimmed && 'text-muted')}>{name}</p>
        {hideShort ? null : (
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{short}</p>
        )}
      </div>
      {showScore ? (
        <p className={cn('shrink-0 font-display text-xl font-bold leading-none tabular-nums', dimmed && 'text-muted')}>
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
      className="panel group flex flex-col gap-4 p-4 transition-colors hover:border-primary/45 focus-visible:border-primary sm:p-5"
      aria-label={`${match.name}, ${match.statusText || match.status}`}
    >
      <header className="flex flex-wrap items-center gap-2">
        <ProviderStatusPill state={match.status} />
        <Badge tone={match.status === 'live' ? 'primary' : 'outline'}>
          {match.status === 'live'
            ? 'Live scores'
            : match.status === 'completed'
              ? 'Historical match'
              : 'Upcoming fixture'}
        </Badge>
        {isDataDelayed(match.dataFreshness) ? <Badge tone="accent">Data delayed</Badge> : null}
        {match.matchType ? <Badge tone="outline">{match.matchType}</Badge> : null}
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-wider text-muted">
          {match.competition ?? 'Cricket fixture'}
        </span>
      </header>

      <div className="space-y-3">
        <TeamRow
          name={match.teamA}
          short={match.teamAShort}
          image={match.teamAImage}
          innings={inningsForTeam(match, match.teamAShort)}
          showScore={match.status !== 'upcoming'}
        />
        <TeamRow
          name={match.teamB}
          short={match.teamBShort}
          image={match.teamBImage}
          innings={inningsForTeam(match, match.teamBShort)}
          showScore={match.status !== 'upcoming'}
        />
      </div>

      {match.status === 'live' && chase ? (
        <p className="rounded-xl border border-primary/25 bg-primary/8 px-3 py-2 text-xs font-semibold text-primary">
          {chase.completed
            ? `${chase.chasingTeam} have passed the target of ${chase.target}.`
            : `${chase.chasingTeam} need ${chase.runsNeeded} run${chase.runsNeeded === 1 ? '' : 's'}${
                chase.ballsRemaining !== null ? ` from ${chase.ballsRemaining} balls` : ''
              }${chase.requiredRunRate !== null ? ` · RRR ${chase.requiredRunRate.toFixed(2)}` : ''}`}
        </p>
      ) : null}

      {match.status === 'upcoming' ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <CalendarClock className="size-4 shrink-0 text-accent" aria-hidden="true" />
          <span className="font-semibold text-foreground">{formatMatchTime(match.startTime, now)}</span>
          {match.startTime ? <span>· {timeUntil(match.startTime, now)}</span> : null}
        </p>
      ) : null}

      {hasScore || match.statusText ? (
        <p className="line-clamp-2 text-sm leading-relaxed text-muted text-pretty">
          {match.statusText || match.scoreline}
        </p>
      ) : null}

      <footer className="mt-auto flex items-center justify-between gap-3 border-t border-border/60 pt-3 text-[11px] text-muted">
        <span className="inline-flex items-center gap-1.5 uppercase tracking-wide">
          <RefreshCw className="size-3" aria-hidden="true" />
          {match.lastSyncedAt ? `Last updated ${relativeTime(match.lastSyncedAt, now)}` : 'Awaiting sync'}
        </span>
        <span className="inline-flex items-center gap-1 font-semibold text-primary">
          Match centre
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </span>
      </footer>
    </Link>
  )
}

export function DemoMatchCard({ match }: { match: MatchSummary | undefined }) {
  const progress = match?.progress
  const target = match?.progress.target
  const first = progress?.firstInnings ?? null

  function teamInnings(
    team: 'A' | 'B',
  ): ProviderInnings | null {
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
      className="panel group flex flex-col gap-4 border-primary/35 bg-primary/5 p-4 transition-colors hover:border-primary/70 focus-visible:border-primary sm:p-5"
      aria-label="Krikbuzz demo match - always live simulator"
    >
      <header className="flex flex-wrap items-center gap-2">
        <Badge tone="primary">
          <span className="relative flex size-1.5" aria-hidden="true">
            <span className="absolute inline-flex size-full animate-pulse-live rounded-full bg-primary" />
            <span className="relative inline-flex size-1.5 rounded-full bg-primary" />
          </span>
          Demo live
        </Badge>
        <Badge tone="outline">T6 simulator</Badge>
        <Badge tone="outline">24/7</Badge>
      </header>

      <div className="space-y-3">
        <TeamRow
          name={match?.teamA ?? 'Mumbai Mavericks'}
          short={match?.teamAShort ?? 'MM'}
          image={null}
          innings={teamInnings('A')}
          showScore={Boolean(teamInnings('A'))}
        />
        <TeamRow
          name={match?.teamB ?? 'Chennai Chargers'}
          short={match?.teamBShort ?? 'CC'}
          image={null}
          innings={teamInnings('B')}
          showScore={Boolean(teamInnings('B'))}
        />
      </div>

      <p className="text-sm leading-relaxed text-muted text-pretty">
        {match && progress
          ? target !== null
            ? `${progress.striker ?? 'The batting side'} are chasing ${target} - ${progress.runs}/${progress.wickets} after ${progress.overs} overs.`
            : `${match.battingTeam.name} are ${progress.runs}/${progress.wickets} after ${progress.overs} overs · run rate ${progress.runRate.toFixed(2)}.`
          : 'Simulated ball-by-ball cricket, a delivery every three seconds with AI commentary, predictions and fan chat.'}
      </p>

      <footer className="mt-auto flex items-center justify-between gap-3 border-t border-primary/20 pt-3 text-[11px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <Radio className="size-3" aria-hidden="true" />
          Ball-by-ball · predictions · AI commentary
        </span>
        <span className="inline-flex items-center gap-1 font-semibold text-primary">
          Open match centre
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </span>
      </footer>
    </Link>
  )
}

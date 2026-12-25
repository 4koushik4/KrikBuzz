import { MapPin } from 'lucide-react'
import type { CricketInnings, CricketMatchUI } from '../../lib/cricket-api'
import { findInningsForTeam, formatDecimal, oversLabel } from '../../lib/cricket'
import { cn } from '../../lib/utils'
import { TeamLogo } from '../matches/MatchCard'

function ballTone(ball: string): string {
  const value = ball.trim()
  const upper = value.toUpperCase()
  if (upper === 'W' || (upper.startsWith('W') && !upper.startsWith('WD'))) {
    return 'bg-danger text-background'
  }
  if (upper.startsWith('WD') || upper === 'NB' || upper.startsWith('L') || upper === 'B') {
    return 'border border-accent/60 text-accent'
  }
  if (upper === '6' || upper === '4') return 'bg-primary text-primary-foreground'
  if (upper === '0' || value === '.') return 'border border-border text-muted'
  return 'bg-surface-2 text-foreground'
}

function describeBall(ball: string): string {
  const value = ball.trim()
  const upper = value.toUpperCase()
  if (upper === 'W' || (upper.startsWith('W') && !upper.startsWith('WD'))) return 'Wicket'
  if (upper.startsWith('WD')) return 'Wide'
  if (upper === 'NB') return 'No-ball'
  if (upper.startsWith('L') || upper === 'B') return `Leg bye ${value}`
  if (upper === '6') return 'Six'
  if (upper === '4') return 'Four'
  if (upper === '0' || value === '.') return 'Dot ball'
  return `${value} run${value === '1' ? '' : 's'}`
}

function BallPill({ ball }: { ball: string }) {
  return (
    <span
      role="img"
      aria-label={describeBall(ball)}
      title={describeBall(ball)}
      className={cn(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-lg font-display text-sm font-bold leading-none tabular-nums',
        ballTone(ball),
      )}
    >
      {ball}
    </span>
  )
}

function ScoreValue({ innings }: { innings: CricketInnings | null }) {
  if (!innings || !innings.score) {
    return <p className="shrink-0 text-sm font-semibold text-muted">Yet to bat</p>
  }
  const [runs, wickets] = innings.score.split('/')
  return (
    <p className="shrink-0 font-display text-4xl font-extrabold leading-none tabular-nums sm:text-5xl">
      {runs}
      {wickets !== undefined ? (
        <>
          <span className="mx-0.5 text-2xl text-muted/70">/</span>
          {wickets}
        </>
      ) : null}
    </p>
  )
}

/** Header scoreboard for a live-feed match: teams, "this over" pills, status and run rate. */
export function CricketScoreboard({ match }: { match: CricketMatchUI }) {
  const { teams, innings, current, state, status, format, series, venue } = match
  const teamList = [teams.team1, teams.team2]
  const lastInnings = innings.length > 0 ? innings[innings.length - 1] : null
  const runRate = current.run_rate ?? lastInnings?.run_rate ?? null
  const hasBalls = current.this_over_balls.length > 0

  return (
    <section className="panel overflow-hidden" aria-label="Scoreboard">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 px-4 py-2.5 sm:px-5">
        <span className="eyebrow text-primary">
          {format ? `${format} · ` : ''}
          {series || 'Cricket fixture'}
        </span>
        <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-muted">
          <MapPin className="size-3 shrink-0" aria-hidden="true" />
          {venue || 'Venue to be confirmed'}
        </span>
      </header>

      <div className="divide-y divide-border/60">
        {teamList.map((team, index) => {
          const teamInnings = findInningsForTeam(innings, team)
          return (
            <div key={`${team.short}-${index}`} className="flex items-center gap-3.5 px-4 py-4 sm:px-5">
              <TeamLogo name={team.name} image={null} className="size-11 rounded-xl" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-2xl font-bold uppercase leading-none tracking-wide">
                  {team.name}
                </p>
                <p className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                  {team.short}
                  {teamInnings
                    ? ` · ${oversLabel(teamInnings.overs)} overs · RR ${formatDecimal(teamInnings.run_rate)}`
                    : state.toLowerCase().includes('preview')
                      ? ' · awaiting toss'
                      : ' · yet to bat'}
                </p>
              </div>
              <ScoreValue innings={teamInnings} />
            </div>
          )
        })}
      </div>

      {hasBalls ? (
        <div className="flex items-center gap-3 overflow-x-auto border-t border-border/60 px-4 py-3 sm:px-6">
          <span className="eyebrow shrink-0">This over</span>
          <ol className="flex items-center gap-1.5" aria-label="Deliveries in the current over">
            {current.this_over_balls.map((ball, index) => (
              <li key={`${index}-${ball}`}>
                <BallPill ball={ball} />
              </li>
            ))}
          </ol>
          <span className="ml-auto shrink-0 text-xs text-muted tabular-nums">
            {current.this_over_balls.length} ball{current.this_over_balls.length === 1 ? '' : 's'} shown
          </span>
        </div>
      ) : null}

      <footer className="space-y-2 border-t border-border/80 bg-surface-2/40 px-4 py-3.5 sm:px-5">
        <p className="text-sm font-semibold text-foreground">{status || state || 'Match update pending'}</p>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] uppercase tracking-wide text-muted">
          {runRate !== null ? (
            <span>
              Run rate <span className="text-foreground tabular-nums">{formatDecimal(runRate)}</span>
            </span>
          ) : null}
          {current.dot_balls_recent > 0 ? (
            <span>
              {current.dot_balls_recent} dot ball{current.dot_balls_recent === 1 ? '' : 's'} in recent overs
            </span>
          ) : null}
          {innings.length > 0 ? (
            <span>
              {innings.length} innings{lastInnings ? ` · last ${oversLabel(lastInnings.overs)} ov` : ''}
            </span>
          ) : null}
        </p>
      </footer>
    </section>
  )
}

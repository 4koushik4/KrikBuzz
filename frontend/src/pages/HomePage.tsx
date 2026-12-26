import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, RefreshCw, TriangleAlert } from 'lucide-react'
import { WakingUpNotice } from '../components/cricket/CricketStates'
import { CricketMatchCard } from '../components/matches/CricketMatchCard'
import { OverStrip } from '../components/match/OverStrip'
import { situationLine } from '../components/match/Scoreboard'
import { Button, buttonStyles } from '../components/ui/Button'
import { useCricketMatches, useSlowLoading } from '../hooks/useCricket'
import { useTitle } from '../hooks/useTitle'
import { categorizeMatches } from '../lib/match-sections'
import type { MatchSnapshot } from '../lib/types'
import { useAuth } from '../store/auth'
import { useLiveStore } from '../store/live'

function HeroLiveCard({ snapshot }: { snapshot: MatchSnapshot | null }) {
  if (!snapshot) {
    return (
      <div className="neon-card p-5" aria-busy="true">
        <div className="h-3.5 w-24 animate-pulse rounded bg-surface-2" />
        <div className="mt-4 h-14 w-40 animate-pulse rounded-xl bg-surface-2" />
        <div className="mt-3 h-4 w-52 animate-pulse rounded bg-surface-2" />
        <div className="mt-5 flex gap-1.5">
          {Array.from({ length: 6 }).map((_, index) => (
            <span key={index} className="size-8 animate-pulse rounded-lg bg-surface-2" />
          ))}
        </div>
      </div>
    )
  }

  const { match, progress, scorecard, predictionWindow } = snapshot
  return (
    <div className="neon-card overflow-hidden">
      <header className="flex items-center justify-between gap-2 border-b border-border/80 px-4 py-2.5 sm:px-5">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary">
          <span className="relative flex size-2" aria-hidden="true">
            <span className="absolute inline-flex size-full animate-pulse-live rounded-full bg-primary" />
            <span className="relative inline-flex size-2 rounded-full bg-primary" />
          </span>
          Live demo
        </span>
        <span className="text-xs text-muted tabular-nums">
          T{match.totalOvers} · {progress.innings === 1 ? '1st inn' : '2nd inn'}
        </span>
      </header>

      <div className="px-4 pb-4 pt-5 sm:px-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">{scorecard.battingTeam.name}</p>
        <div className="mt-1.5 flex items-end gap-4">
          <p className="font-display text-6xl font-extrabold leading-[0.88] tracking-tight text-foreground tabular-nums sm:text-7xl">
            {scorecard.score.runs}
            <span className="mx-0.5 text-3xl text-muted/60 sm:text-4xl">/</span>
            {scorecard.score.wickets}
          </p>
          <p className="pb-1 text-sm text-muted tabular-nums">
            <span className="font-semibold text-foreground">{scorecard.score.overs}</span> ov
            <br />
            RR {scorecard.score.runRate.toFixed(2)}
          </p>
        </div>
        <p className="mt-3 text-sm text-muted text-pretty">{situationLine(snapshot)}</p>
      </div>

      {!progress.inningsComplete ? (
        <OverStrip balls={snapshot.recentBalls} overNumber={progress.overNumber} className="border-t border-border/80 bg-surface-2/40" />
      ) : (
        <div className="border-t border-border/80 bg-surface-2/40 px-4 py-3 text-xs text-muted sm:px-5">
          {progress.cycleComplete ? 'Match complete — next cycle starting soon.' : 'Innings break — chase starting next.'}
        </div>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 px-4 py-3 sm:px-5">
        <span className="text-xs font-medium text-muted">
          {predictionWindow.openOver !== null && !predictionWindow.inningsBreak
            ? `Over ${predictionWindow.openOver + 1} prediction open`
            : 'Predictions reopen next over'}
        </span>
        <Link to="/matches/demo" className={buttonStyles('primary', 'sm')}>
          Match centre
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </footer>
    </div>
  )
}

function SectionHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="font-display text-3xl font-extrabold uppercase leading-none tracking-tight text-foreground sm:text-4xl">
        {title}
      </h2>
      {children}
    </div>
  )
}

export function HomePage() {
  useTitle('Every ball, live and intelligent')
  const snapshot = useLiveStore((state) => state.snapshot)
  const { isAuthenticated } = useAuth()

  const { data: cricketData, isLoading, isError, error, refetch, isFetching } = useCricketMatches()
  const wakeNotice = useSlowLoading(isLoading || (isError && isFetching))

  const collections = categorizeMatches(cricketData)
  const liveMatches = collections.live.slice(0, 6)
  const upcoming = collections.upcoming.slice(0, 3)
  const results = collections.completed.slice(0, 3)

  return (
    <div className="space-y-10 sm:space-y-14">
      <section className="grid gap-6 pt-1 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-center lg:gap-10 lg:pt-6">
        <div>
          <h1 className="font-display text-5xl font-extrabold uppercase leading-[0.9] tracking-tight text-balance text-foreground sm:text-6xl lg:text-7xl">
            Every ball. <span className="text-primary">Live</span> and fast.
          </h1>
          <p className="mt-4 max-w-lg text-base leading-relaxed text-muted text-pretty">
            Track live cricket scores, call the next over, and join match-day chat in one clean hub.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to="/matches" className={buttonStyles('primary', 'lg', 'flex-1 sm:flex-none')}>
              Live matches
            </Link>
            <Link to="/predict" className={buttonStyles('outline', 'lg', 'flex-1 sm:flex-none')}>
              Predict overs
            </Link>
          </div>
          {!isAuthenticated ? (
            <p className="mt-3 text-xs text-muted">Free to follow. Sign in to predict and chat.</p>
          ) : null}
        </div>
        <HeroLiveCard snapshot={snapshot} />
      </section>

      <section className="space-y-4" aria-label="Live matches">
        <SectionHeading title="Live now">
          <Link to="/matches" className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-semibold text-primary hover:underline">
            View all
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </SectionHeading>

        {isLoading ? (
          <div className="space-y-3">
            {wakeNotice ? <WakingUpNotice /> : null}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
              {Array.from({ length: 3 }).map((_, index) => (
                <div key={index} className="panel h-40 animate-pulse" />
              ))}
            </div>
          </div>
        ) : isError && !cricketData ? (
          <div className="panel flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5" role="alert">
            <div className="flex items-start gap-3">
              <TriangleAlert className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-foreground">Live feed unavailable</p>
                <p className="mt-0.5 text-xs text-muted">
                  {error instanceof Error ? error.message : 'Please try again shortly.'}
                </p>
              </div>
            </div>
            <Button variant="outline" size="sm" loading={isFetching} onClick={() => void refetch()}>
              <RefreshCw className="size-4" aria-hidden="true" />
              Retry
            </Button>
          </div>
        ) : liveMatches.length > 0 ? (
          <div className="grid min-w-0 grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {liveMatches.map((match) => (
              <CricketMatchCard key={match.id} match={match} />
            ))}
          </div>
        ) : (
          <div className="panel flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
            <p className="text-sm text-muted">No real-world match is live right now. The demo match above is live 24/7.</p>
            <Link to="/matches?status=upcoming" className={buttonStyles('outline', 'sm')}>
              Upcoming fixtures
            </Link>
          </div>
        )}
      </section>

      {upcoming.length > 0 ? (
        <section className="space-y-4" aria-label="Upcoming fixtures">
          <SectionHeading title="Upcoming">
            <Link to="/matches?status=upcoming" className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-semibold text-primary hover:underline">
              All fixtures
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </SectionHeading>
          <div className="grid min-w-0 grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {upcoming.map((match) => (
              <CricketMatchCard key={match.id} match={match} />
            ))}
          </div>
        </section>
      ) : null}

      {results.length > 0 ? (
        <section className="space-y-4" aria-label="Recent results">
          <SectionHeading title="Results">
            <Link to="/matches?status=completed" className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-semibold text-primary hover:underline">
              All results
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </SectionHeading>
          <div className="grid min-w-0 grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {results.map((match) => (
              <CricketMatchCard key={match.id} match={match} showOutcome />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}

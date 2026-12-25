import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Activity, ArrowRight, MessagesSquare, PlayCircle, Radio, RefreshCw, Target, TriangleAlert, Trophy } from 'lucide-react'
import { WakingUpNotice } from '../components/cricket/CricketStates'
import { CricketMatchCard } from '../components/matches/CricketMatchCard'
import { LiveDataStatus } from '../components/matches/LiveDataStatus'
import { DemoMatchCard } from '../components/matches/MatchCard'
import { MATCH_FEATURES, type MatchFeature } from '../components/match/MatchToolkit'
import { OverStrip } from '../components/match/OverStrip'
import { situationLine } from '../components/match/Scoreboard'
import { Badge } from '../components/ui/Badge'
import { Button, buttonStyles } from '../components/ui/Button'
import { useCricketMatches, useSlowLoading } from '../hooks/useCricket'
import { useMatches } from '../hooks/useMatches'
import { useTitle } from '../hooks/useTitle'
import { localDemoSummary, summaryFromSnapshot } from '../lib/demo-sim'
import { categorizeMatches } from '../lib/match-sections'
import type { MatchSnapshot, MatchSummary } from '../lib/types'
import { useAuth } from '../store/auth'
import { useLiveStore } from '../store/live'

function FeatureCard({ feature }: { feature: MatchFeature }) {
  const Icon = feature.icon
  return (
    <article className="panel flex flex-col gap-3 p-5">
      <span className="flex size-10 items-center justify-center rounded-xl bg-primary/12 text-primary" aria-hidden="true">
        <Icon className="size-5" />
      </span>
      <h3 className="font-display text-2xl font-bold uppercase leading-none tracking-wide">{feature.title}</h3>
      <p className="text-sm leading-relaxed text-muted text-pretty">{feature.overview ?? feature.copy}</p>
    </article>
  )
}

function HeroLiveCard({ snapshot }: { snapshot: MatchSnapshot | null }) {
  if (!snapshot) {
    return (
      <div className="panel p-5" aria-busy="true">
        <div className="h-4 w-24 animate-pulse rounded bg-surface-2" />
        <div className="mt-5 h-16 w-44 animate-pulse rounded-xl bg-surface-2" />
        <div className="mt-4 h-4 w-56 animate-pulse rounded bg-surface-2" />
        <div className="mt-6 flex gap-1.5">
          {Array.from({ length: 6 }).map((_, index) => (
            <span key={index} className="size-8 animate-pulse rounded-lg bg-surface-2" />
          ))}
        </div>
        <p className="mt-5 text-xs text-muted">Connecting to the live match centre...</p>
      </div>
    )
  }

  const { match, progress, scorecard, predictionWindow } = snapshot
  return (
    <div className="panel overflow-hidden">
      <header className="flex items-center justify-between gap-2 border-b border-border/80 px-4 py-2.5">
        <Badge tone="primary">
          <span className="relative flex size-1.5" aria-hidden="true">
            <span className="absolute inline-flex size-full animate-pulse-live rounded-full bg-primary" />
            <span className="relative inline-flex size-1.5 rounded-full bg-primary" />
          </span>
          Demo live
        </Badge>
        <span className="text-[11px] text-muted">
          T{match.totalOvers} simulator · {progress.innings === 1 ? '1st innings' : '2nd innings'}
        </span>
      </header>
      <div className="px-4 pb-4 pt-5 sm:px-5">
        <p className="eyebrow">{scorecard.battingTeam.name}</p>
        <div className="mt-1.5 flex items-end gap-4">
          <p className="font-display text-7xl font-extrabold leading-[0.85] tracking-tight tabular-nums">
            {scorecard.score.runs}
            <span className="mx-0.5 text-4xl text-muted/70">/</span>
            {scorecard.score.wickets}
          </p>
          <p className="pb-1 text-sm text-muted tabular-nums">
            {scorecard.score.overs} ov
            <br />
            RR {scorecard.score.runRate.toFixed(2)}
          </p>
        </div>
        <p className="mt-3 text-sm text-muted text-pretty">{situationLine(snapshot)}</p>
      </div>
      {!progress.inningsComplete ? (
        <OverStrip balls={snapshot.recentBalls} overNumber={progress.overNumber} className="border-t border-border/80" />
      ) : (
        <div className="border-t border-border/80 px-4 py-3 text-xs text-muted sm:px-5">
          {progress.cycleComplete ? 'Match complete - a fresh T6 cycle is about to start.' : 'Innings break - the chase is next.'}
        </div>
      )}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 bg-surface-2/40 px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2 text-xs text-muted">
          {predictionWindow.openOver !== null && !predictionWindow.inningsBreak ? (
            <>
              <Badge tone="primary">Predict over {predictionWindow.openOver + 1}</Badge>
              <span>open now</span>
            </>
          ) : (
            <span>Predictions reopen with the next over.</span>
          )}
        </div>
        <Link to="/matches/demo" className={buttonStyles('primary', 'sm')}>
          Match centre
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </footer>
    </div>
  )
}

function RuleRow({ points, label, detail }: { points: string; label: string; detail: string }) {
  return (
    <li className="flex items-center gap-4 rounded-xl border border-border bg-surface-2/50 px-4 py-3">
      <span className="w-12 shrink-0 font-display text-3xl font-extrabold leading-none text-primary tabular-nums">{points}</span>
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-xs text-muted">{detail}</span>
      </span>
    </li>
  )
}

function SectionHeading({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="eyebrow text-primary">{eyebrow}</p>
        <h2 className="mt-1 font-display text-4xl font-extrabold uppercase leading-none tracking-tight sm:text-5xl">{title}</h2>
      </div>
      {children}
    </div>
  )
}

export function HomePage() {
  useTitle('Every ball, live and intelligent')
  const snapshot = useLiveStore((state) => state.snapshot)
  const { isAuthenticated, user } = useAuth()
  // The permanent demo match updates from the ticking live snapshot when present.
  const { data: legacyData } = useMatches()
  const demo = useMemo(() => {
    if (snapshot && snapshot.match.id === 'demo') return summaryFromSnapshot(snapshot)
    return legacyData?.matches.find((match): match is MatchSummary => match.kind === 'demo') ?? localDemoSummary()
  }, [snapshot, legacyData])

  const {
    data: cricketData,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
    dataUpdatedAt,
  } = useCricketMatches()
  const wakeNotice = useSlowLoading(isLoading || (isError && isFetching))

  const collections = categorizeMatches(cricketData)
  const liveMatches = collections.live
  const upcoming = collections.upcoming.slice(0, 3)
  const results = collections.completed.slice(0, 3)

  return (
    <div className="space-y-14">
      <section className="grid gap-8 pt-2 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-center lg:pt-8">
        <div>
          <p className="eyebrow text-primary">Live cricket match centre</p>
          <h1 className="mt-3 font-display text-6xl font-extrabold uppercase leading-[0.88] tracking-tight sm:text-7xl lg:text-8xl">
            Every ball. <span className="text-primary">Live</span> and intelligent.
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-muted text-pretty">
            Real-world matches synced through our live data service alongside our permanent ball-by-ball demo
            match: live scores, AI commentary, over predictions, a fan leaderboard and a chat full of cricket banter.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link to="/matches" className={buttonStyles('primary', 'lg')}>
              <Activity className="size-5" aria-hidden="true" />
              Explore live matches
            </Link>
            <Link to="/matches/demo" className={buttonStyles('outline', 'lg')}>
              <PlayCircle className="size-5" aria-hidden="true" />
              Watch demo match
            </Link>
          </div>
          <p className="mt-3 text-xs text-muted">
            {isAuthenticated
              ? `Signed in as ${user?.name}. Predict the next over, join the fan chat or climb the leaderboard.`
              : 'Free to follow. Create an account to predict, chat and climb the leaderboard.'}
          </p>
        </div>
        <HeroLiveCard snapshot={snapshot} />
      </section>

      <section className="space-y-5" aria-label="Live matches">
        <SectionHeading eyebrow="From the live feed" title="Live matches">
          <Link to="/matches" className={buttonStyles('outline', 'sm')}>
            All matches
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </SectionHeading>
        {cricketData ? <LiveDataStatus updatedAt={dataUpdatedAt} /> : null}
        {isLoading ? (
          <div className="space-y-4">
            {wakeNotice ? <WakingUpNotice /> : null}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
              {Array.from({ length: 3 }).map((_, index) => (
                <div key={index} className="panel h-52 animate-pulse" />
              ))}
            </div>
          </div>
        ) : isError && !cricketData ? (
          <div className="panel flex items-start gap-3 border-danger/40 p-5" role="alert">
            <TriangleAlert className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
            <div>
              <p className="font-semibold">We couldn&apos;t load the live feed</p>
              <p className="mt-0.5 text-sm text-muted">
                {error instanceof Error ? error.message : 'Please try again in a moment.'}
              </p>
              <Button variant="outline" size="sm" className="mt-3" loading={isFetching} onClick={() => void refetch()}>
                <RefreshCw className="size-4" aria-hidden="true" />
                Retry
              </Button>
            </div>
          </div>
        ) : liveMatches.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {liveMatches.slice(0, 6).map((match) => (
              <CricketMatchCard key={match.id} match={match} />
            ))}
          </div>
        ) : (
          <div className="panel flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-muted" aria-hidden="true">
                <Radio className="size-5" />
              </span>
              <div>
                <p className="font-semibold">No live match at this moment</p>
                <p className="mt-0.5 max-w-xl text-sm leading-relaxed text-muted">
                  Real fixtures appear here the moment the live data service reports them live. The permanent demo
                  match below never stops.
                </p>
              </div>
            </div>
            <Link to="/matches?status=upcoming" className={buttonStyles('outline', 'sm')}>
              See upcoming fixtures
            </Link>
          </div>
        )}
      </section>

      <section className="space-y-5" aria-label="Always-available demo match">
        <SectionHeading eyebrow="Permanent · match ID &quot;demo&quot;" title="Always-available demo match" />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
          <DemoMatchCard match={demo} />
          <div className="panel flex flex-col gap-3 p-5">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary/12 text-primary" aria-hidden="true">
              <Radio className="size-5" />
            </span>
            <h3 className="font-display text-2xl font-bold uppercase leading-none tracking-wide">Never goes dark</h3>
            <p className="text-sm leading-relaxed text-muted text-pretty">
              Our independent simulator bowls a delivery every three seconds, with persistent history, increasing
              sequence numbers, automatic innings transitions and AI commentary - completely independent of the
              live data service.
            </p>
            <ul className="mt-auto grid gap-2 text-xs text-muted">
              <li className="rounded-xl border border-border bg-surface-2/50 px-3.5 py-2.5">Native WebSocket ball-by-ball feed</li>
              <li className="rounded-xl border border-border bg-surface-2/50 px-3.5 py-2.5">Over predictions, leaderboard and fan chat</li>
              <li className="rounded-xl border border-border bg-surface-2/50 px-3.5 py-2.5">AI commentary and Ask the Match</li>
            </ul>
            <div className="flex flex-wrap gap-2 pt-1">
              <Link to="/matches/demo" className={buttonStyles('primary', 'sm')}>
                Watch demo match
              </Link>
              <Link to="/matches/demo/predictions" className={buttonStyles('outline', 'sm')}>
                Predict next over
              </Link>
            </div>
          </div>
        </div>
      </section>

      {upcoming.length > 0 ? (
        <section className="space-y-5" aria-label="Upcoming fixtures">
          <SectionHeading eyebrow="Next up" title="Upcoming fixtures">
            <Link to="/matches?status=upcoming" className={buttonStyles('outline', 'sm')}>
              All fixtures
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </SectionHeading>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {upcoming.map((match) => (
              <CricketMatchCard key={match.id} match={match} />
            ))}
          </div>
        </section>
      ) : null}

      {results.length > 0 ? (
        <section className="space-y-5" aria-label="Recent results">
          <SectionHeading eyebrow="Fresh off the pitch" title="Recent results">
            <Link to="/matches?status=completed" className={buttonStyles('outline', 'sm')}>
              All results
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </SectionHeading>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {results.map((match) => (
              <CricketMatchCard key={match.id} match={match} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="space-y-5">
        <SectionHeading eyebrow="Inside every match centre" title="Built for the whole innings">
          <p className="max-w-sm text-sm leading-relaxed text-muted">
            Each option opens separately inside the demo match or live match you choose.
          </p>
        </SectionHeading>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {MATCH_FEATURES.filter((feature) => feature.slug !== 'points').map((feature) => (
          <FeatureCard key={feature.slug} feature={feature} />
        ))}
          <div className="panel flex flex-col gap-3 p-5">
            <span className="flex size-10 items-center justify-center rounded-xl bg-accent/12 text-accent" aria-hidden="true">
              <Trophy className="size-5" />
            </span>
            <h3 className="font-display text-2xl font-bold uppercase leading-none tracking-wide">How points work</h3>
            <p className="text-sm leading-relaxed text-muted">
              Predict the runs in the next over before it starts. Every completed over is settled against the stored
              deliveries - never against estimates.
            </p>
            <ul className="mt-auto grid gap-2 pt-1">
              <RuleRow points="+10" label="Exact bucket" detail="0-5, 6-10 or 11+ called correctly" />
              <RuleRow points="+3" label="One bucket away" detail="Right direction, wrong band" />
            </ul>
          </div>
        </div>
      </section>

      {isAuthenticated ? (
        <section className="panel flex flex-col items-start justify-between gap-5 p-6 lg:flex-row lg:items-center lg:p-8">
          <div>
            <p className="eyebrow text-primary">Terrace access</p>
            <h2 className="mt-1 font-display text-4xl font-extrabold uppercase leading-none tracking-tight text-balance">
              Your seat is locked in
            </h2>
            <p className="mt-2 max-w-xl text-sm text-muted">
              Signed in as {user?.name}. Call the next over, jump into the fan chat or see where you stand on the live
              leaderboard.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-3">
            <Link to="/matches/demo/predictions" className={buttonStyles('primary', 'lg')}>
              <Target className="size-5" aria-hidden="true" />
              Predict next over
            </Link>
            <Link to="/matches/demo/chat" className={buttonStyles('outline', 'lg')}>
              <MessagesSquare className="size-5" aria-hidden="true" />
              Open fan chat
            </Link>
          </div>
        </section>
      ) : (
        <section className="panel flex flex-col items-start justify-between gap-5 p-6 lg:flex-row lg:items-center lg:p-8">
          <div>
            <p className="eyebrow text-primary">Join the crowd</p>
            <h2 className="mt-1 font-display text-4xl font-extrabold uppercase leading-none tracking-tight text-balance">
              Your seat on the terrace is free
            </h2>
            <p className="mt-2 max-w-xl text-sm text-muted">
              Sign up in seconds to predict overs, send fan chat messages and track your points on the live leaderboard.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-3">
            <Link to="/signup" className={buttonStyles('primary', 'lg')}>
              Create fan account
            </Link>
            <Link to="/matches/demo/leaderboard" className={buttonStyles('outline', 'lg')}>
              View leaderboard
            </Link>
          </div>
        </section>
      )}
    </div>
  )
}

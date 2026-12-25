import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, MapPin, RefreshCw, TriangleAlert } from 'lucide-react'
import { CricketAtTheCrease } from '../components/cricket/CricketAtTheCrease'
import { CricketCommentary } from '../components/cricket/CricketCommentary'
import { CricketInningsPanel } from '../components/cricket/CricketInningsPanel'
import { CricketMomentumChart } from '../components/cricket/CricketMomentumChart'
import { CricketScoreboard } from '../components/cricket/CricketScoreboard'
import { WakingUpNotice } from '../components/cricket/CricketStates'
import { MatchFeatureTabs, MatchToolkit } from '../components/match/MatchToolkit'
import { ProviderStatusPill } from '../components/matches/MatchCard'
import { Badge } from '../components/ui/Badge'
import { Button, buttonStyles } from '../components/ui/Button'
import { useCricketMatchUI, useSlowLoading } from '../hooks/useCricket'
import { useTitle } from '../hooks/useTitle'
import { CricketApiError } from '../lib/cricket-api'
import { isTerminalMatchState, phaseFromState } from '../lib/cricket'

function BackLink() {
  return (
    <Link
      to="/matches"
      className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted transition-colors hover:text-primary"
    >
      <ArrowLeft className="size-3.5" aria-hidden="true" />
      All matches
    </Link>
  )
}

function MatchCentreSkeleton({ wake }: { wake: boolean }) {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading match centre">
      <div className="space-y-3">
        <div className="h-3 w-28 animate-pulse rounded bg-surface-2" />
        <div className="h-10 w-2/3 max-w-md animate-pulse rounded-xl bg-surface-2" />
        <div className="h-4 w-56 animate-pulse rounded bg-surface-2" />
      </div>

      {wake ? <WakingUpNotice /> : null}

      <div className="panel space-y-4 p-4 sm:p-5">
        <div className="h-4 w-40 animate-pulse rounded bg-surface-2" />
        {[0, 1].map((row) => (
          <div key={row} className="flex items-center gap-3">
            <div className="size-11 shrink-0 animate-pulse rounded-xl bg-surface-2" />
            <div className="flex-1 space-y-2">
              <div className="h-5 w-36 animate-pulse rounded bg-surface-2" />
              <div className="h-3 w-24 animate-pulse rounded bg-surface-2" />
            </div>
            <div className="h-10 w-24 animate-pulse rounded-lg bg-surface-2" />
          </div>
        ))}
        <div className="h-10 w-full animate-pulse rounded-xl bg-surface-2" />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="panel h-64 animate-pulse" />
        <div className="panel h-96 animate-pulse" />
      </div>
    </div>
  )
}

export function ProviderMatchPage() {
  const { matchId } = useParams<{ matchId: string }>()
  // Legacy links use "cb-<source id>"; the live data service expects the bare source id.
  const apiMatchId = matchId?.replace(/^cb-/, '')
  const { data, isLoading, isError, error, refetch, isFetching } = useCricketMatchUI(apiMatchId)
  const wakeNotice = useSlowLoading(isLoading || (isError && isFetching))

  const matchTitle = data ? `${data.teams.team1.name} vs ${data.teams.team2.name}` : 'Match centre'
  useTitle(data ? matchTitle : 'Match centre')

  if (!matchId) return null

  if (!data && !isError) {
    return (
      <div className="space-y-5">
        <BackLink />
        <MatchCentreSkeleton wake={wakeNotice} />
      </div>
    )
  }

  if (!data) {
    const notFound = error instanceof CricketApiError && error.kind === 'not-found'
    return (
      <div className="space-y-5">
        <BackLink />
        <div className="panel flex flex-col items-start gap-3 p-6" role="alert">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-danger/15 text-danger" aria-hidden="true">
            <TriangleAlert className="size-5" />
          </span>
          <h1 className="font-display text-3xl font-extrabold uppercase tracking-tight">
            {notFound ? 'Match not found' : 'We couldn\u2019t load this match'}
          </h1>
          <p className="max-w-xl text-sm text-muted">
            {notFound
              ? 'This match is not available on the live data service. It may have been removed from the feed.'
              : error instanceof Error
                ? error.message
                : 'Please try again in a moment.'}
          </p>
          {wakeNotice && isFetching ? <WakingUpNotice className="w-full" /> : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" loading={isFetching} onClick={() => void refetch()}>
              <RefreshCw className="size-4" aria-hidden="true" />
              Retry
            </Button>
            <Link to="/matches" className={buttonStyles('primary', 'sm')}>
              All matches
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const phase = phaseFromState(data.state)
  const isFinal = isTerminalMatchState(data.state)
  const heading = `${data.teams.team1.name} vs ${data.teams.team2.name}`

  return (
    <div className="space-y-5">
      <BackLink />

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow text-primary">
            {data.format ? `${data.format} · ` : ''}
            {data.series || 'Live match centre'}
          </p>
          <h1 className="mt-1 font-display text-4xl font-extrabold uppercase leading-[0.95] tracking-tight text-balance sm:text-5xl">
            {heading}
          </h1>
          {data.venue || data.status ? (
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
              {data.venue ? (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                  {data.venue}
                </span>
              ) : null}
              {data.venue && data.status ? <span aria-hidden="true">·</span> : null}
              {data.status ? <span className="font-semibold text-foreground/90">{data.status}</span> : null}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ProviderStatusPill state={phase} />
          {data.state ? <Badge tone="outline">{data.state}</Badge> : null}
          {data.format ? <Badge tone="outline">{data.format}</Badge> : null}
          <span className="max-w-full truncate rounded-full border border-border px-2.5 py-0.5 font-mono text-[11px] text-muted">
            ID {data.match_id}
          </span>
        </div>
      </header>

      <p className="inline-flex items-center gap-1.5 text-xs text-muted">
        <RefreshCw className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
        {isFinal
          ? 'Final - live polling has stopped for this match.'
          : 'Auto-refreshes every 2s, even in the background · stops automatically when the match completes.'}
      </p>

      <section className="space-y-2" aria-label="Fan zone for this match">
        <p className="eyebrow text-primary">Fan zone · scoped to this match</p>
        <MatchFeatureTabs matchId={matchId} />
      </section>

      <CricketScoreboard match={data} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          <CricketAtTheCrease current={data.current} state={data.state} />
          <CricketInningsPanel key={data.match_id} innings={data.innings} />
          <CricketMomentumChart momentum={data.momentum} />
        </div>

        <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start">
          <CricketCommentary commentary={data.commentary} />
        </aside>
      </div>

      <MatchToolkit matchId={matchId} kind="provider" />
    </div>
  )
}

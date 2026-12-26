import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, CalendarClock, MapPin, RefreshCw, TriangleAlert } from 'lucide-react'
import { CricketAtTheCrease } from '../components/cricket/CricketAtTheCrease'
import { CricketCommentary } from '../components/cricket/CricketCommentary'
import { CricketInningsPanel } from '../components/cricket/CricketInningsPanel'
import { CricketMomentumChart } from '../components/cricket/CricketMomentumChart'
import { CricketScoreboard } from '../components/cricket/CricketScoreboard'
import { WakingUpNotice } from '../components/cricket/CricketStates'
import { MatchEventBanger, type BangerEvent, type BangerKind } from '../components/match/MatchEventBanger'
import { MatchFeatureTabs } from '../components/match/MatchToolkit'
import { ProviderStatusPill } from '../components/matches/MatchCard'
import { WagonWheelReplay } from '../components/replay/WagonWheelReplay'
import { extractProviderShots } from '../components/replay/shot-data'
import { Button, buttonStyles } from '../components/ui/Button'
import { useCricketMatchUI, useSlowLoading } from '../hooks/useCricket'
import { useTitle } from '../hooks/useTitle'
import { CricketApiError, type CricketCommentaryItem } from '../lib/cricket-api'
import { isTerminalMatchState, phaseFromState } from '../lib/cricket'

function bangerKindFromCommentary(item: CricketCommentaryItem): BangerKind | null {
  const eventUpper = (item.event ?? '').toUpperCase()
  if (eventUpper === 'WICKET' || eventUpper === 'W') return 'wicket'
  if (eventUpper === 'SIX' || eventUpper === '6') return 'six'
  if (eventUpper === 'FOUR' || eventUpper === '4') return 'four'
  const lower = item.text.toLowerCase()
  if (/\b(?:is out|out!|run\s*out|wicket|bowled|lbw|caught|stumped)\b/.test(lower) && !/\bnot\s+out\b/.test(lower)) {
    return 'wicket'
  }
  if (/\bsix\b|,\s*six\b|6\s+runs?\b/.test(lower)) return 'six'
  if (/\bfour\b|,\s*four\b|4\s+runs?\b/.test(lower)) return 'four'
  return null
}

function commentaryKey(item: CricketCommentaryItem): string {
  return `${item.timestamp ?? ''}:${item.over ?? ''}:${item.batter ?? ''}:${item.text.slice(0, 32)}`
}

function BackLink() {
  return (
    <Link
      to="/matches"
      className="inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold text-muted transition-colors hover:text-primary"
    >
      <ArrowLeft className="size-3.5" aria-hidden="true" />
      All matches
    </Link>
  )
}

function MatchCentreSkeleton({ wake }: { wake: boolean }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading match centre">
      <div className="space-y-2.5">
        <div className="h-3 w-28 animate-pulse rounded bg-surface-2" />
        <div className="h-9 w-2/3 max-w-md animate-pulse rounded-xl bg-surface-2" />
      </div>
      {wake ? <WakingUpNotice /> : null}
      <div className="panel space-y-4 p-4 sm:p-5">
        <div className="h-4 w-36 animate-pulse rounded bg-surface-2" />
        {[0, 1].map((row) => (
          <div key={row} className="flex items-center gap-3">
            <div className="size-10 shrink-0 animate-pulse rounded-xl bg-surface-2" />
            <div className="flex-1 space-y-2">
              <div className="h-5 w-32 animate-pulse rounded bg-surface-2" />
            </div>
            <div className="h-8 w-20 animate-pulse rounded-lg bg-surface-2" />
          </div>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_350px]">
        <div className="panel h-60 animate-pulse" />
        <div className="panel h-80 animate-pulse" />
      </div>
    </div>
  )
}

export function ProviderMatchPage() {
  const { matchId } = useParams<{ matchId: string }>()
  const apiMatchId = matchId?.replace(/^cb-/, '')
  const { data, isLoading, isError, error, refetch, isFetching } = useCricketMatchUI(apiMatchId)
  const wakeNotice = useSlowLoading(isLoading || (isError && isFetching))

  const matchTitle = data ? `${data.teams.team1.name} vs ${data.teams.team2.name}` : 'Match centre'
  useTitle(matchTitle)

  const shots = useMemo(() => extractProviderShots(data ?? null), [data])
  const [banger, setBanger] = useState<BangerEvent | null>(null)
  const dismissBanger = useCallback(() => setBanger(null), [])
  const lastMatchIdRef = useRef<string | null>(null)
  const seenTopCommentRef = useRef<string | null>(null)

  useEffect(() => {
    if (!data) return
    const currentId = String(data.match_id)
    if (lastMatchIdRef.current !== currentId) {
      lastMatchIdRef.current = currentId
      seenTopCommentRef.current = data.commentary[0] ? commentaryKey(data.commentary[0]) : null
      setBanger(null)
      return
    }
    if (isTerminalMatchState(data.state)) return
    const top = data.commentary[0]
    if (!top) return
    const key = commentaryKey(top)
    if (!seenTopCommentRef.current) {
      // Seed baseline without firing on initial commentary arrival.
      seenTopCommentRef.current = key
      return
    }
    if (key === seenTopCommentRef.current) return
    seenTopCommentRef.current = key
    const kind = bangerKindFromCommentary(top)
    if (!kind) return
    const subtitleParts = [
      top.over != null ? `Over ${top.over}` : null,
      top.batter || null,
      top.bowler ? `b ${top.bowler}` : null,
    ].filter(Boolean)
    setBanger({
      id: `${currentId}:${key}:${Date.now()}`,
      kind,
      subtitle: subtitleParts.join(' · ') || top.text.slice(0, 90),
    })
  }, [data])

  if (!matchId) return null

  if (!data && !isError) {
    return (
      <div className="space-y-4">
        <BackLink />
        <MatchCentreSkeleton wake={wakeNotice} />
      </div>
    )
  }

  if (!data) {
    const notFound = error instanceof CricketApiError && error.kind === 'not-found'
    return (
      <div className="space-y-4">
        <BackLink />
        <div className="panel flex flex-col items-start gap-3 p-5 sm:p-6" role="alert">
          <span className="flex size-10 items-center justify-center rounded-xl bg-danger/10 text-danger" aria-hidden="true">
            <TriangleAlert className="size-5" />
          </span>
          <h1 className="font-display text-3xl font-extrabold uppercase tracking-tight">
            {notFound ? 'Match not found' : 'Couldn\u2019t load match'}
          </h1>
          <p className="max-w-lg text-sm text-muted">
            {notFound
              ? 'This match is no longer available on the live feed.'
              : error instanceof Error
                ? error.message
                : 'Please try again shortly.'}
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
  const hasDetailData = data.innings.length > 0 || data.commentary.length > 0
  const formattedStart =
    data.matchStartTimestamp && Number.isFinite(data.matchStartTimestamp)
      ? new Date(data.matchStartTimestamp).toLocaleString(undefined, {
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      : null

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <BackLink />
        <div className="flex items-center gap-2 text-xs text-muted">
          <ProviderStatusPill state={phase} />
          {!isFinal ? <span>· Auto-updating</span> : null}
        </div>
      </div>

      <header>
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">
          {[data.format, data.series].filter(Boolean).join(' · ') || 'Live match'}
        </p>
        <h1 className="mt-1 font-display text-3xl font-extrabold uppercase leading-[0.95] tracking-tight text-balance text-foreground sm:text-5xl">
          {heading}
        </h1>
        {data.venue || data.status ? (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted">
            {data.venue ? (
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                {data.venue}
              </span>
            ) : null}
            {data.venue && data.status ? <span aria-hidden="true">·</span> : null}
            {data.status ? <span className="font-semibold text-foreground">{data.status}</span> : null}
          </p>
        ) : null}
      </header>

      <MatchFeatureTabs matchId={matchId} />

      {data.isFallback && !hasDetailData ? (
        <div className="panel flex flex-col gap-2 border-primary/30 bg-primary/5 p-4 text-sm sm:flex-row sm:items-center sm:justify-between sm:p-5" role="status">
          <div className="space-y-1">
            <p className="font-semibold text-foreground">Match preview</p>
            <p className="text-muted">
              Detailed scorecard updates aren&apos;t available from the live feed yet. Check back closer to play, or jump into Fan Chat, Predictions, or AI Chat above.
            </p>
            {formattedStart ? (
              <p className="inline-flex items-center gap-1.5 pt-0.5 text-xs font-semibold text-primary">
                <CalendarClock className="size-3.5 shrink-0" aria-hidden="true" />
                Scheduled {formattedStart}
              </p>
            ) : null}
          </div>
          <Button variant="outline" size="sm" loading={isFetching} onClick={() => void refetch()} className="shrink-0 self-start sm:self-center">
            <RefreshCw className="size-4" aria-hidden="true" />
            Refresh
          </Button>
        </div>
      ) : null}

      <CricketScoreboard match={data} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_350px]">
        <div className="min-w-0 space-y-5">
          <WagonWheelReplay shots={shots} matchLabel={heading} />
          {hasDetailData ? (
            <>
              <CricketAtTheCrease current={data.current} state={data.state} />
              <CricketInningsPanel key={data.match_id} innings={data.innings} />
              <CricketMomentumChart momentum={data.momentum} />
            </>
          ) : null}
        </div>

        <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start">
          <CricketCommentary commentary={data.commentary} />
        </aside>
      </div>

      <MatchEventBanger event={banger} onDismiss={dismissBanger} />
    </div>
  )
}

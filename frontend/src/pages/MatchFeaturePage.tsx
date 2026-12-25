import { Link, Navigate, useParams } from 'react-router-dom'
import { ArrowLeft, RefreshCw, TriangleAlert } from 'lucide-react'
import { CommentaryFeed } from '../components/match/CommentaryFeed'
import { LiveProviderCommentary } from '../components/match/LiveProviderCommentary'
import { MatchAskPanel } from '../components/match/MatchAskPanel'
import { MatchChatPanel } from '../components/match/MatchChatPanel'
import { MatchLeaderboardPanel } from '../components/match/MatchLeaderboardPanel'
import { MATCH_FEATURES, MatchFeatureTabs, isMatchFeatureSlug, matchFeaturePath } from '../components/match/MatchToolkit'
import { OverStrip } from '../components/match/OverStrip'
import { ProviderPredictionsPanel } from '../components/match/ProviderPredictionsPanel'
import { ProviderStatusPill } from '../components/matches/MatchCard'
import { Badge } from '../components/ui/Badge'
import { Button, buttonStyles } from '../components/ui/Button'
import { useCricketMatchUI } from '../hooks/useCricket'
import { useTitle } from '../hooks/useTitle'
import { phaseFromState } from '../lib/cricket'
import { providerBackendMatchId } from '../lib/cricket-api'
import { oversForFormat } from '../lib/live-window'
import type { MatchSnapshot, ProviderState } from '../lib/types'
import { cn } from '../lib/utils'
import { useLiveStore } from '../store/live'
import { PredictionsBoard } from './PredictionsPage'

const DEMO_ASK_SUGGESTIONS = [
  'What is the current score?',
  'Who is the top scorer?',
  'What happened in the last over?',
  'How many sixes have been hit?',
  'Who took the last wicket?',
  'What is the required run rate?',
]

const PROVIDER_ASK_SUGGESTIONS = [
  'Who is at the crease?',
  'Current run rate breakdown',
  'Summary of the last over',
  'What is the target?',
  'Who won?',
  'When does the match start?',
]

const POINTS_RULES = [
  { points: '+10', label: 'Exact bucket', detail: '0-5, 6-10 or 11+ called correctly' },
  { points: '+3', label: 'One bucket away', detail: 'Right direction, wrong band' },
  { points: '0', label: 'Missed bucket', detail: 'No points for this over' },
]

function BackLink({ to, label }: { to: string; label: string }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted transition-colors hover:text-primary"
    >
      <ArrowLeft className="size-3.5" aria-hidden="true" />
      {label}
    </Link>
  )
}

function DemoCommentary({ snapshot }: { snapshot: MatchSnapshot }) {
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-4 py-3 sm:px-5">
        <p className="text-xs leading-relaxed text-muted">
          One AI line for every delivery in {snapshot.match.name} — generated from the ball that was actually bowled.
        </p>
        <Badge tone="outline">{snapshot.commentary.length} recent</Badge>
      </div>
      {!snapshot.progress.inningsComplete ? (
        <OverStrip
          balls={snapshot.recentBalls}
          overNumber={snapshot.progress.overNumber}
          className="border-b border-border/60"
        />
      ) : null}
      <div className="max-h-[620px] overflow-y-auto">
        <CommentaryFeed balls={snapshot.commentary} />
      </div>
    </div>
  )
}

function MatchPointsPanel({ kind, matchId }: { kind: 'demo' | 'provider'; matchId: string }) {
  return (
    <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div>
        <p className="eyebrow text-primary">Scoring rules</p>
        <h3 className="mt-1 font-display text-2xl font-extrabold uppercase leading-tight tracking-tight">
          Call the next over before it starts
        </h3>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted text-pretty">
          Predict the runs in the upcoming over - 0-5, 6-10 or 11+. One pick per fan, per over. Every completed over is
          settled against the stored deliveries - never against estimates.
        </p>
        <ul className="mt-4 grid gap-2">
          {POINTS_RULES.map((rule) => (
            <li
              key={rule.label}
              className="flex items-center gap-4 rounded-xl border border-border bg-surface-2/50 px-4 py-3"
            >
              <span
                className={cn(
                  'w-12 shrink-0 font-display text-3xl font-extrabold leading-none tabular-nums',
                  rule.points === '+10' ? 'text-primary' : rule.points === '+3' ? 'text-accent' : 'text-muted',
                )}
              >
                {rule.points}
              </span>
              <span>
                <span className="block text-sm font-semibold">{rule.label}</span>
                <span className="block text-xs text-muted">{rule.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <aside className="rounded-2xl border border-border bg-surface-2/50 p-4">
        <p className="eyebrow">{kind === 'demo' ? 'On this demo match' : 'On this live match'}</p>
        <p className="mt-2 text-sm leading-relaxed text-muted text-pretty">
          {kind === 'demo'
            ? 'Every over in this demo match is settled automatically. Your points here belong to this match alone.'
            : 'Predict over totals straight from the live match feed. Points and standings on this page belong to this match alone.'}
        </p>
        <Link to={matchFeaturePath(matchId, 'predictions')} className={buttonStyles('primary', 'sm', 'mt-4')}>
          Open this match&apos;s predictions
        </Link>
      </aside>
    </div>
  )
}

function LoadingState() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-4 w-28 animate-pulse rounded bg-surface-2" />
      <div className="panel space-y-4 p-5">
        <div className="h-4 w-40 animate-pulse rounded bg-surface-2" />
        <div className="h-12 w-full animate-pulse rounded-xl bg-surface-2" />
        <div className="h-12 w-2/3 animate-pulse rounded-xl bg-surface-2" />
      </div>
    </div>
  )
}

interface ProviderHeaderView {
  name: string
  state: ProviderState
  matchType: string | null
  totalOvers: number
}

export function MatchFeaturePage() {
  const { matchId, feature: featureParam } = useParams<{ matchId: string; feature: string }>()
  const liveSnapshot = useLiveStore((state) => state.snapshot)
  const feature = isMatchFeatureSlug(featureParam)
    ? MATCH_FEATURES.find((item) => item.slug === featureParam)
    : undefined
  const isDemoMatch = matchId === 'demo'
  const backendMatchId = matchId ? (isDemoMatch ? matchId : providerBackendMatchId(matchId)) : undefined
  const liveSourceId = matchId && !isDemoMatch ? matchId.replace(/^cb-/, '') : undefined

  // Every provider toolkit page (commentary, predictions, leaderboard, chat, ask)
  // is driven by the same 2s live-feed context as the match centre.
  const {
    data: liveContext,
    isError: liveError,
    error: liveErrorObject,
    refetch: refetchLive,
  } = useCricketMatchUI(liveSourceId)

  const providerHeader: ProviderHeaderView | null =
    !isDemoMatch && liveContext
      ? {
          name: `${liveContext.teams.team1.name} vs ${liveContext.teams.team2.name}`,
          state: phaseFromState(liveContext.state),
          matchType: liveContext.format || null,
          totalOvers: oversForFormat(liveContext.format),
        }
      : null

  const headingName = isDemoMatch ? liveSnapshot?.match.name : providerHeader?.name
  useTitle(feature && headingName ? `${feature.title} · ${headingName}` : 'Match options')

  if (!matchId) return null
  if (!feature) return <Navigate to={`/matches/${encodeURIComponent(matchId)}`} replace />

  const backToMatch = `/matches/${encodeURIComponent(matchId)}`

  const isLoading = isDemoMatch ? !liveSnapshot : !liveContext && !liveError

  if (isLoading) {
    return (
      <div className="space-y-5">
        <BackLink to={backToMatch} label="Back to match centre" />
        <LoadingState />
      </div>
    )
  }

  if (!isDemoMatch && !liveContext) {
    return (
      <div className="space-y-5">
        <BackLink to="/matches" label="All matches" />
        <div className="panel flex flex-col items-start gap-3 p-6" role="alert">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-danger/15 text-danger" aria-hidden="true">
            <TriangleAlert className="size-5" />
          </span>
          <h1 className="font-display text-3xl font-extrabold uppercase tracking-tight">
            We couldn’t load this match
          </h1>
          <p className="max-w-xl text-sm text-muted">
            {liveErrorObject instanceof Error
              ? liveErrorObject.message
              : 'The live match feed is unavailable right now. Please try again in a moment.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => void refetchLive()}>
              <RefreshCw className="size-4" aria-hidden="true" />
              Try again
            </Button>
            <Link to="/matches" className={buttonStyles('primary', 'sm')}>
              All matches
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const isDemo = isDemoMatch
  const demoLive = isDemo ? liveSnapshot : null
  const Icon = feature.icon
  const matchName = isDemo ? (demoLive as MatchSnapshot).match.name : (providerHeader as ProviderHeaderView).name
  const matchTotalOvers = isDemo ? (demoLive as MatchSnapshot).match.totalOvers : (providerHeader as ProviderHeaderView).totalOvers

  return (
    <div className="space-y-5">
      <BackLink to={backToMatch} label="Back to match centre" />

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow text-primary">Match toolkit · {isDemo ? 'Demo match' : 'Live match'}</p>
          <h1 className="mt-1 font-display text-4xl font-extrabold uppercase leading-[0.95] tracking-tight text-balance sm:text-5xl">
            {matchName}
          </h1>
          <p className="mt-2 text-xs text-muted">These options belong to this match only.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isDemo ? (
            <Badge tone="primary">
              <span className="relative flex size-1.5" aria-hidden="true">
                <span className="absolute inline-flex size-full animate-pulse-live rounded-full bg-primary" />
                <span className="relative inline-flex size-1.5 rounded-full bg-primary" />
              </span>
              Demo live
            </Badge>
          ) : (
            <ProviderStatusPill state={providerHeader?.state ?? 'live'} />
          )}
          {!isDemo && providerHeader?.matchType ? <Badge tone="outline">{providerHeader.matchType}</Badge> : null}
          {isDemo ? <Badge tone="outline">T{matchTotalOvers} simulator</Badge> : null}
          <span className="max-w-full truncate rounded-full border border-border px-2.5 py-0.5 font-mono text-[11px] text-muted">
            ID {matchId}
          </span>
        </div>
      </header>

      <MatchFeatureTabs matchId={matchId} active={feature.slug} />

      <section className="panel overflow-hidden" aria-labelledby="match-feature-title">
        <header className="flex flex-col gap-3 border-b border-border/70 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
          <div className="flex items-start gap-3">
            <span
              className={cn(
                'flex size-10 shrink-0 items-center justify-center rounded-xl',
                feature.accent ? 'bg-accent/12 text-accent' : 'bg-primary/12 text-primary',
              )}
              aria-hidden="true"
            >
              <Icon className="size-5" />
            </span>
            <div>
              <h2
                id="match-feature-title"
                className="font-display text-3xl font-extrabold uppercase leading-none tracking-tight"
              >
                {feature.title}
              </h2>
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted text-pretty">{feature.copy}</p>
            </div>
          </div>
        </header>

        {feature.slug === 'commentary' && isDemo && demoLive ? <DemoCommentary snapshot={demoLive} /> : null}
        {feature.slug === 'commentary' && !isDemo && liveContext ? (
          <LiveProviderCommentary match={liveContext} />
        ) : null}

        {feature.slug === 'predictions' && isDemo ? (
          <div className="p-4 sm:p-5">
            <PredictionsBoard
              showHeader={false}
              matchId="demo"
              leaderboardHref={matchFeaturePath('demo', 'leaderboard')}
              loginNext={matchFeaturePath('demo', 'predictions')}
            />
          </div>
        ) : null}
        {feature.slug === 'predictions' && !isDemo ? (
          <ProviderPredictionsPanel
            matchId={matchId}
            live={liveContext ?? null}
            loginNext={matchFeaturePath(matchId, 'predictions')}
          />
        ) : null}

        {feature.slug === 'leaderboard' ? (
          <MatchLeaderboardPanel matchId={matchId} kind={isDemo ? 'demo' : 'provider'} />
        ) : null}

        {feature.slug === 'chat' ? (
          <MatchChatPanel matchId={matchId} loginNext={matchFeaturePath(matchId, 'chat')} />
        ) : null}

        {feature.slug === 'ask' ? (
          <MatchAskPanel
            matchId={matchId}
            suggestions={isDemo ? DEMO_ASK_SUGGESTIONS : PROVIDER_ASK_SUGGESTIONS}
            intro={
              isDemo
                ? 'Answers come only from this demo match’s live scorecard and stored deliveries.'
                : 'Answers use this live match’s score, batters, bowler and recent overs, scoped strictly to this match.'
            }
            scopeKey={isDemo ? undefined : `match:${backendMatchId}`}
            liveContext={isDemo ? undefined : liveContext}
          />
        ) : null}

        {feature.slug === 'points' ? <MatchPointsPanel kind={isDemo ? 'demo' : 'provider'} matchId={matchId} /> : null}
      </section>
    </div>
  )
}

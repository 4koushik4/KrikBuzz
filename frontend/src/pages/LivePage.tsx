import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { TriangleAlert } from 'lucide-react'
import { CommentaryFeed } from '../components/match/CommentaryFeed'
import { InningsSummaryCard } from '../components/match/InningsSummaryCard'
import { MatchToolkit, matchFeaturePath } from '../components/match/MatchToolkit'
import { PredictionTeaser } from '../components/match/PredictionTeaser'
import { RunsPerOverChart } from '../components/match/RunsPerOverChart'
import { Scoreboard } from '../components/match/Scoreboard'
import { BattingCard, BowlingCard } from '../components/match/ScorecardTables'
import { Badge } from '../components/ui/Badge'
import { buttonStyles } from '../components/ui/Button'
import { useTitle } from '../hooks/useTitle'
import type { ConnectionStatus, MatchSnapshot } from '../lib/types'
import { useLiveStore } from '../store/live'

function StatusNote({ status }: { status: ConnectionStatus }) {
  if (status === 'live') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
        <span className="size-1.5 animate-pulse-live rounded-full bg-primary" aria-hidden="true" />
        Real-time feed connected
      </span>
    )
  }
  if (status === 'connecting' || status === 'reconnecting') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
        <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
        {status === 'connecting' ? 'Connecting to the live feed...' : 'Reconnecting...'}
      </span>
    )
  }
  if (status === 'offline') return <span className="text-xs font-semibold text-accent">Offline - showing saved scorecard</span>
  if (status === 'signed-out') {
    return (
      <Link to="/login?next=%2Flive" className="text-xs font-semibold text-accent underline-offset-4 hover:underline">
        Sign in to unlock the real-time ball-by-ball feed
      </Link>
    )
  }
  return null
}

function LoadingState({ error }: { error: string | null }) {
  return (
    <div className="space-y-4">
      <div className="panel p-5" aria-busy="true">
        <div className="h-4 w-28 animate-pulse rounded bg-surface-2" />
        <div className="mt-5 h-20 w-56 animate-pulse rounded-xl bg-surface-2" />
        <div className="mt-4 h-4 w-72 animate-pulse rounded bg-surface-2" />
      </div>
      {error ? (
        <div className="panel flex items-start gap-3 border-danger/40 p-4" role="alert">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold">We couldn&apos;t load the match centre</p>
            <p className="mt-0.5 text-sm text-muted">{error}</p>
            <a href="/live" className={buttonStyles('outline', 'sm', 'mt-3')}>
              Try again
            </a>
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted">Connecting to the live match centre...</p>
      )}
    </div>
  )
}

function MatchBanner({ snapshot }: { snapshot: MatchSnapshot }) {
  const { progress, match } = snapshot
  if (progress.inningsBreak) {
    return (
      <div className="panel border-accent/35 bg-accent/8 flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5" role="status">
        <p className="text-sm font-semibold text-accent">Innings break</p>
        <p className="text-sm text-muted">
          {match.teamB} need <strong className="text-foreground">{progress.runs + 1}</strong> runs to win from {match.totalOvers} overs.
        </p>
      </div>
    )
  }
  if (progress.cycleComplete) {
    return (
      <div className="panel border-primary/35 bg-primary/8 flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5" role="status">
        <p className="text-sm font-semibold text-primary">Match complete</p>
        <p className="text-sm text-muted">A fresh T6 cycle starts automatically - recaps are saved below.</p>
      </div>
    )
  }
  return null
}

export function LivePage() {
  useTitle('Live match')
  const snapshot = useLiveStore((state) => state.snapshot)
  const error = useLiveStore((state) => state.error)
  const status = useLiveStore((state) => state.status)
  const snapshotAt = useLiveStore((state) => state.snapshotAt)

  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])

  if (!snapshot) {
    return (
      <div className="space-y-5">
        <h1 className="font-display text-4xl font-extrabold uppercase tracking-tight">Match centre</h1>
        <LoadingState error={error} />
      </div>
    )
  }

  const { progress, predictionWindow } = snapshot
  const secondsLeft =
    predictionWindow.secondsUntilLock !== null
      ? Math.max(0, Math.round((snapshotAt + predictionWindow.secondsUntilLock * 1000 - now) / 1000))
      : null
  const summaries = [...snapshot.summaries].sort((a, b) => b.innings - a.innings)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-primary">Demo match centre</p>
          <h1 className="mt-1 font-display text-4xl font-extrabold uppercase leading-[0.95] tracking-tight text-balance sm:text-5xl">
            {snapshot.match.name}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone="primary">
              <span className="relative flex size-1.5" aria-hidden="true">
                <span className="absolute inline-flex size-full animate-pulse-live rounded-full bg-primary" />
                <span className="relative inline-flex size-1.5 rounded-full bg-primary" />
              </span>
              Demo live
            </Badge>
            <Badge tone="outline">ID {snapshot.match.id}</Badge>
            <Badge tone="outline">T{snapshot.match.totalOvers} simulator</Badge>
          </div>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <StatusNote status={status} />
          <div className="flex flex-wrap gap-1.5">
            <Link to={matchFeaturePath('demo', 'predictions')} className={buttonStyles('outline', 'sm', 'h-8 px-3 text-xs')}>
              Predict
            </Link>
            <Link to={matchFeaturePath('demo', 'chat')} className={buttonStyles('outline', 'sm', 'h-8 px-3 text-xs')}>
              Fan chat
            </Link>
            <Link to={matchFeaturePath('demo', 'ask')} className={buttonStyles('outline', 'sm', 'h-8 px-3 text-xs')}>
              Ask AI
            </Link>
            <Link to="/matches" className={buttonStyles('outline', 'sm', 'h-8 px-3 text-xs')}>
              All matches
            </Link>
          </div>
        </div>
      </div>

      <MatchToolkit matchId="demo" kind="demo" />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          <Scoreboard snapshot={snapshot} />
          <MatchBanner snapshot={snapshot} />

          {summaries.map((summary) => (
            <InningsSummaryCard key={summary.id} summary={summary} />
          ))}

          {snapshot.firstInningsCard ? (
            <details className="panel group overflow-hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
                <span>
                  <span className="eyebrow block">First innings</span>
                  <span className="font-display text-2xl font-bold uppercase tracking-wide">
                    {snapshot.firstInningsCard.battingTeam.name}{' '}
                    {snapshot.firstInningsCard.score.runs}/{snapshot.firstInningsCard.score.wickets}
                  </span>
                </span>
                <span className="text-xs font-semibold text-primary group-open:hidden">Show scorecard</span>
                <span className="hidden text-xs font-semibold text-primary group-open:inline">Hide</span>
              </summary>
              <div className="space-y-4 border-t border-border/70 p-4 sm:p-5">
                <BattingCardInline card={snapshot.firstInningsCard} />
              </div>
            </details>
          ) : null}

          <BattingCard card={snapshot.scorecard} />
          <BowlingCard card={snapshot.scorecard} />
          <RunsPerOverChart snapshot={snapshot} />
        </div>

        <aside className="min-w-0 space-y-5 lg:sticky lg:top-20 lg:self-start">
          <PredictionTeaser
            window={predictionWindow}
            secondsLeft={secondsLeft}
            href={matchFeaturePath('demo', 'predictions')}
          />

          <section className="panel overflow-hidden" aria-label="Ball-by-ball commentary">
            <header className="flex items-center justify-between gap-2 px-4 py-3.5 sm:px-5">
              <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Commentary</h2>
              <Badge tone="outline">{snapshot.commentary.length} recent</Badge>
            </header>
            <div className="max-h-[560px] overflow-y-auto border-t border-border/70">
              <CommentaryFeed balls={snapshot.commentary} />
            </div>
          </section>
        </aside>
      </div>

      {progress.inningsComplete && !progress.cycleComplete ? (
        <p className="text-center text-xs text-muted">Waiting for the next innings to begin - the page updates automatically.</p>
      ) : null}
    </div>
  )
}

function BattingCardInline({ card }: { card: NonNullable<MatchSnapshot['firstInningsCard']> }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm">
        <thead>
          <tr className="border-b border-border/70 text-left text-[11px] uppercase tracking-wider text-muted">
            <th className="py-2 pr-3 font-semibold">Batter</th>
            <th className="px-3 py-2 font-semibold">How out</th>
            <th className="px-3 py-2 text-right font-semibold">R</th>
            <th className="px-3 py-2 text-right font-semibold">B</th>
            <th className="px-3 py-2 text-right font-semibold">4s</th>
            <th className="px-3 py-2 text-right font-semibold">6s</th>
          </tr>
        </thead>
        <tbody>
          {card.batting
            .filter((row) => row.status !== 'yet-to-bat')
            .map((row) => (
              <tr key={row.name} className="border-b border-border/40 last:border-0">
                <td className="py-2 pr-3 font-semibold">{row.name}</td>
                <td className="px-3 py-2 text-xs text-muted">{row.out ? row.dismissal : 'not out'}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{row.runs}</td>
                <td className="px-3 py-2 text-right tabular-nums">{row.balls}</td>
                <td className="px-3 py-2 text-right tabular-nums">{row.fours}</td>
                <td className="px-3 py-2 text-right tabular-nums">{row.sixes}</td>
              </tr>
            ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-muted">
        Extras {card.score.extras.total} · Total {card.score.runs}/{card.score.wickets} in {card.score.overs} overs · RR{' '}
        {card.score.runRate.toFixed(2)}
      </p>
    </div>
  )
}

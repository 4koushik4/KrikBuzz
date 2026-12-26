import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, TriangleAlert } from 'lucide-react'
import { CommentaryFeed } from '../components/match/CommentaryFeed'
import { InningsSummaryCard } from '../components/match/InningsSummaryCard'
import { MatchEventBanger, type BangerEvent, type BangerKind } from '../components/match/MatchEventBanger'
import { MatchFeatureTabs, matchFeaturePath } from '../components/match/MatchToolkit'
import { PredictionTeaser } from '../components/match/PredictionTeaser'
import { RunsPerOverChart } from '../components/match/RunsPerOverChart'
import { Scoreboard } from '../components/match/Scoreboard'
import { BattingCard, BowlingCard } from '../components/match/ScorecardTables'
import { WagonWheelReplay } from '../components/replay/WagonWheelReplay'
import { extractDemoShots } from '../components/replay/shot-data'
import { buttonStyles } from '../components/ui/Button'
import { useTitle } from '../hooks/useTitle'
import type { ConnectionStatus, MatchSnapshot } from '../lib/types'
import { useLiveStore } from '../store/live'

function StatusNote({ status }: { status: ConnectionStatus }) {
  if (status === 'live') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
        <span className="size-1.5 animate-pulse-live rounded-full bg-primary" aria-hidden="true" />
        Live feed
      </span>
    )
  }
  if (status === 'connecting' || status === 'reconnecting') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
        {status === 'connecting' ? 'Connecting…' : 'Reconnecting…'}
      </span>
    )
  }
  if (status === 'offline') return <span className="text-xs font-semibold text-accent">Offline</span>
  if (status === 'signed-out') {
    return (
      <Link to="/login?next=%2Flive" className="text-xs font-semibold text-primary underline-offset-4 hover:underline">
        Sign in for live updates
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
        <div className="mt-4 h-16 w-48 animate-pulse rounded-xl bg-surface-2" />
        <div className="mt-3 h-4 w-64 animate-pulse rounded bg-surface-2" />
      </div>
      {error ? (
        <div className="panel flex items-start gap-3 border-danger/35 p-4" role="alert">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold">Couldn&apos;t load the match centre</p>
            <p className="mt-0.5 text-sm text-muted">{error}</p>
            <a href="/live" className={buttonStyles('outline', 'sm', 'mt-3')}>
              Try again
            </a>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function MatchBanner({ snapshot }: { snapshot: MatchSnapshot }) {
  const { progress, match } = snapshot
  if (progress.inningsBreak) {
    return (
      <div className="panel border-accent/35 bg-accent/8 flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm sm:px-5" role="status">
        <span className="font-semibold text-accent">Innings break</span>
        <span className="text-muted">
          {match.teamB} need <strong className="text-foreground">{progress.runs + 1}</strong> from {match.totalOvers} overs.
        </span>
      </div>
    )
  }
  if (progress.cycleComplete) {
    return (
      <div className="panel border-primary/40 bg-primary/10 flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm sm:px-5" role="status">
        <span className="font-semibold text-primary">Match complete</span>
        <span className="text-muted">Next match starts automatically.</span>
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

  const shots = useMemo(() => (snapshot ? extractDemoShots(snapshot) : []), [snapshot])
  const [banger, setBanger] = useState<BangerEvent | null>(null)
  const dismissBanger = useCallback(() => setBanger(null), [])
  const seenSeqRef = useRef<number | null>(null)
  const lastMatchIdRef = useRef<string | null>(null)

  useEffect(() => {
    if (!snapshot) return
    if (lastMatchIdRef.current !== snapshot.match.id) {
      lastMatchIdRef.current = snapshot.match.id
      const highest = snapshot.commentary.reduce((max, b) => Math.max(max, b.seq), -1)
      seenSeqRef.current = highest
      setBanger(null)
      return
    }
    if (snapshot.commentary.length === 0) return
    const latest = snapshot.commentary.reduce((best, b) => (b.seq > best.seq ? b : best), snapshot.commentary[0])
    if (seenSeqRef.current === null || seenSeqRef.current < 0) {
      seenSeqRef.current = latest.seq
      return
    }
    if (latest.seq <= seenSeqRef.current) return
    seenSeqRef.current = latest.seq

    let kind: BangerKind | null = null
    if (latest.wicket) kind = 'wicket'
    else if (latest.batterRuns === 6) kind = 'six'
    else if (latest.batterRuns === 4) kind = 'four'
    if (!kind) return

    setBanger({
      id: `${snapshot.match.id}:${latest.seq}`,
      kind,
      subtitle: `${latest.overLabel ?? `${latest.over}.${latest.ball}`} · ${latest.batter} · b ${latest.bowler}`,
    })
  }, [snapshot])

  if (!snapshot) {
    return (
      <div className="space-y-4">
        <h1 className="font-display text-4xl font-extrabold uppercase tracking-tight">Match centre</h1>
        <LoadingState error={error} />
      </div>
    )
  }

  const { predictionWindow } = snapshot
  const secondsLeft =
    predictionWindow.secondsUntilLock !== null
      ? Math.max(0, Math.round((snapshotAt + predictionWindow.secondsUntilLock * 1000 - now) / 1000))
      : null
  const summaries = [...snapshot.summaries].sort((a, b) => b.innings - a.innings)

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/matches"
          className="inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold text-muted transition-colors hover:text-primary"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          All matches
        </Link>
        <StatusNote status={status} />
      </div>

      <header>
        <h1 className="font-display text-3xl font-extrabold uppercase leading-[0.95] tracking-tight text-balance text-foreground sm:text-5xl">
          {snapshot.match.name}
        </h1>
      </header>

      <MatchFeatureTabs matchId="demo" />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_350px]">
        <div className="min-w-0 space-y-5">
          <Scoreboard snapshot={snapshot} />
          <MatchBanner snapshot={snapshot} />
          <WagonWheelReplay shots={shots} matchLabel={snapshot.match.name} />

          <div className="lg:hidden">
            <PredictionTeaser
              window={predictionWindow}
              secondsLeft={secondsLeft}
              href={matchFeaturePath('demo', 'predictions')}
            />
          </div>

          {summaries.map((summary) => (
            <InningsSummaryCard key={summary.id} summary={summary} />
          ))}

          {snapshot.firstInningsCard ? (
            <details className="panel group overflow-hidden">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 sm:px-5">
                <span>
                  <span className="eyebrow block">1st innings</span>
                  <span className="font-display text-xl font-bold uppercase tracking-wide sm:text-2xl">
                    {snapshot.firstInningsCard.battingTeam.name}{' '}
                    {snapshot.firstInningsCard.score.runs}/{snapshot.firstInningsCard.score.wickets}
                  </span>
                </span>
                <span className="text-xs font-semibold text-primary group-open:hidden">Show</span>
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
          <div className="hidden lg:block">
            <PredictionTeaser
              window={predictionWindow}
              secondsLeft={secondsLeft}
              href={matchFeaturePath('demo', 'predictions')}
            />
          </div>

          <section className="panel overflow-hidden" aria-label="Ball-by-ball commentary">
            <header className="flex items-center justify-between gap-2 px-4 py-3 sm:px-5">
              <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Commentary</h2>
              <span className="text-xs text-muted tabular-nums">{snapshot.commentary.length} balls</span>
            </header>
            <div className="max-h-[480px] overflow-y-auto border-t border-border/70 lg:max-h-[560px]">
              <CommentaryFeed balls={snapshot.commentary} />
            </div>
          </section>
        </aside>
      </div>

      <MatchEventBanger event={banger} onDismiss={dismissBanger} />
    </div>
  )
}

function BattingCardInline({ card }: { card: NonNullable<MatchSnapshot['firstInningsCard']> }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[460px] text-sm">
        <thead>
          <tr className="border-b border-border/70 text-left text-[11px] uppercase tracking-wider text-muted">
            <th className="py-2 pr-3 font-semibold">Batter</th>
            <th className="px-2 py-2 font-semibold">How out</th>
            <th className="px-2 py-2 text-right font-semibold">R</th>
            <th className="px-2 py-2 text-right font-semibold">B</th>
            <th className="px-2 py-2 text-right font-semibold">4s</th>
            <th className="px-2 py-2 text-right font-semibold">6s</th>
          </tr>
        </thead>
        <tbody>
          {card.batting
            .filter((row) => row.status !== 'yet-to-bat')
            .map((row) => (
              <tr key={row.name} className="border-b border-border/40 last:border-0">
                <td className="py-2 pr-3 font-semibold">{row.name}</td>
                <td className="px-2 py-2 text-xs text-muted">{row.out ? row.dismissal : 'not out'}</td>
                <td className="px-2 py-2 text-right font-semibold tabular-nums">{row.runs}</td>
                <td className="px-2 py-2 text-right tabular-nums">{row.balls}</td>
                <td className="px-2 py-2 text-right tabular-nums">{row.fours}</td>
                <td className="px-2 py-2 text-right tabular-nums">{row.sixes}</td>
              </tr>
            ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-muted tabular-nums">
        Extras {card.score.extras.total} · Total {card.score.runs}/{card.score.wickets} ({card.score.overs} ov) · RR{' '}
        {card.score.runRate.toFixed(2)}
      </p>
    </div>
  )
}

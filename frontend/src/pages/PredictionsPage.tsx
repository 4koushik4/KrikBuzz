import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Clock3, Lock, Target, TriangleAlert } from 'lucide-react'
import { LiveMatchPicker } from '../components/matches/LiveMatchPicker'
import { Badge } from '../components/ui/Badge'
import { Button, buttonStyles } from '../components/ui/Button'
import { useTitle } from '../hooks/useTitle'
import { ApiError, api } from '../lib/api'
import type { Prediction, PredictionBucket, PredictionWindow } from '../lib/types'
import { cn } from '../lib/utils'
import { useAuth } from '../store/auth'
import { useLiveStore } from '../store/live'

const BUCKETS: Array<{ value: PredictionBucket; title: string; hint: string; tag: string }> = [
  { value: '0-5', title: '0-5 runs', hint: 'Tight over - dots and singles, bowlers on top.', tag: 'Low scoring' },
  { value: '6-10', title: '6-10 runs', hint: 'Steady scoring with a boundary or a few extras.', tag: 'Balanced' },
  { value: '11+', title: '11+ runs', hint: 'Run fest - boundaries, big hits or a costly extra.', tag: 'Run fest' },
]

type Feedback = { tone: 'ok' | 'error' | 'info'; text: string }

function pointsTone(points: number): { className: string; label: string } {
  if (points >= 10) return { className: 'bg-primary text-primary-foreground', label: `+${points}` }
  if (points > 0) return { className: 'bg-accent text-accent-foreground', label: `+${points}` }
  return { className: 'bg-surface-2 text-muted', label: '+0' }
}

interface PredictionsBoardProps {
  matchId?: string
  leaderboardHref?: string
  loginNext?: string
  showHeader?: boolean
}

export function PredictionsBoard({
  matchId = 'demo',
  leaderboardHref = '/leaderboard',
  loginNext = '/predict',
  showHeader = true,
}: PredictionsBoardProps) {
  const { isAuthenticated, user } = useAuth()
  const snapshot = useLiveStore((state) => state.snapshot)
  const snapshotAt = useLiveStore((state) => state.snapshotAt)
  const settlementTick = useLiveStore((state) => state.settlementTick)

  const [mine, setMine] = useState<{ window: PredictionWindow; predictions: Prediction[] } | null>(null)
  const [selected, setSelected] = useState<PredictionBucket | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const pendingWindowKey = useRef<string>('')

  const loadMine = useCallback(async () => {
    if (!isAuthenticated) {
      setMine(null)
      return
    }
    try {
      const result = await api.myPredictions(matchId)
      setMine(result)
      setLoadError(null)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setMine(null)
      } else {
        setLoadError(error instanceof Error ? error.message : 'Unable to load your predictions')
      }
    }
  }, [isAuthenticated, matchId])

  useEffect(() => {
    void loadMine()
  }, [loadMine, settlementTick, snapshot?.match.currentCycle])

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [])

  const predictionWindow = mine?.window ?? snapshot?.predictionWindow ?? null
  const openKey = predictionWindow ? `${predictionWindow.innings}:${predictionWindow.openOver}:${snapshot?.match.currentCycle}` : ''

  // A new over opens: clear stale feedback / selection.
  useEffect(() => {
    if (pendingWindowKey.current && pendingWindowKey.current !== openKey) {
      setSelected(null)
      setFeedback(null)
    }
    pendingWindowKey.current = openKey
  }, [openKey])

  const lockAt = useMemo(
    () =>
      predictionWindow?.secondsUntilLock != null && snapshotAt
        ? snapshotAt + predictionWindow.secondsUntilLock * 1000
        : null,
    [predictionWindow?.secondsUntilLock, snapshotAt],
  )
  const remainingMs = lockAt !== null ? Math.max(0, lockAt - now) : 0
  const secondsLeft = lockAt !== null ? Math.ceil(remainingMs / 1000) : null

  const existingForOpen = useMemo(() => {
    if (!mine || !predictionWindow || predictionWindow.openOver === null || !snapshot) return undefined
    return mine.predictions.find(
      (prediction) =>
        prediction.cycle === snapshot.match.currentCycle &&
        prediction.innings === predictionWindow.innings &&
        prediction.over === predictionWindow.openOver,
    )
  }, [mine, predictionWindow, snapshot])

  const windowOpen = Boolean(
    predictionWindow &&
      predictionWindow.openOver !== null &&
      !predictionWindow.inningsBreak &&
      !predictionWindow.cycleComplete,
  )

  async function handleSubmit() {
    if (!predictionWindow || predictionWindow.openOver === null || selected === null || submitting) return
    const { innings, openOver } = predictionWindow
    setSubmitting(true)
    setFeedback(null)
    try {
      await api.submitPrediction(matchId, { innings, over: openOver, bucket: selected })
      setFeedback({ tone: 'ok', text: `Locked in: ${selected} runs in over ${openOver + 1}. Points settle when the over is bowled.` })
      setSelected(null)
      await loadMine()
    } catch (error) {
      if (error instanceof ApiError) {
        setFeedback({ tone: 'error', text: error.message })
        if (error.status === 409) await loadMine()
      } else {
        setFeedback({ tone: 'error', text: 'Could not submit your prediction. Please try again.' })
      }
    } finally {
      setSubmitting(false)
    }
  }

  const sortedPredictions = useMemo(
    () => [...(mine?.predictions ?? [])].sort((a, b) => b.innings - a.innings || b.over - a.over),
    [mine],
  )
  const totals = useMemo(
    () => ({
      points: sortedPredictions.reduce((sum, prediction) => sum + prediction.points, 0),
      scored: sortedPredictions.filter((prediction) => prediction.status === 'scored').length,
      exact: sortedPredictions.filter((prediction) => prediction.points === 10).length,
    }),
    [sortedPredictions],
  )

  return (
    <div className="space-y-6">
      {showHeader ? (
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow text-primary">Predict the next over</p>
            <h1 className="mt-1 font-display text-4xl font-extrabold uppercase leading-none tracking-tight sm:text-5xl">
              Over predictions
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted text-pretty">
              Pick how many runs will be scored in the next over before its first ball is bowled. Predictions lock the
              moment that over starts.
            </p>
          </div>
          <Link to={leaderboardHref} className={buttonStyles('outline', 'sm')}>
            Leaderboard
          </Link>
        </header>
      ) : null}

      {!isAuthenticated ? (
        <div className="panel flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary" aria-hidden="true">
              <Lock className="size-5" />
            </span>
            <div>
              <p className="font-semibold">Sign in to lock in predictions</p>
              <p className="text-sm text-muted">Create a free fan account to play, chat and appear on the leaderboard.</p>
            </div>
          </div>
          <Link to={`/login?next=${encodeURIComponent(loginNext)}`} className={buttonStyles('primary', 'md')}>
            Log in to play
          </Link>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="panel p-5 sm:p-6" aria-label="Submit a prediction">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Next up</p>
              {windowOpen && predictionWindow ? (
                <h2 className="mt-1 font-display text-4xl font-extrabold uppercase leading-none tracking-tight">
                  Over {predictionWindow.openOver! + 1}{' '}
                  <span className="text-xl font-semibold normal-case tracking-normal text-muted">
                    · innings {predictionWindow.innings} · {snapshot?.scorecard.battingTeam.name ?? ''}
                  </span>
                </h2>
              ) : (
                <h2 className="mt-1 font-display text-3xl font-extrabold uppercase leading-tight tracking-tight">
                  {predictionWindow?.cycleComplete
                    ? 'Match complete'
                    : predictionWindow?.inningsBreak
                      ? 'Innings break'
                      : 'Waiting for the next over'}
                </h2>
              )}
            </div>
            {windowOpen ? (
              <Badge tone={remainingMs > 0 && remainingMs < 6000 ? 'accent' : 'primary'} className="tabular-nums">
                <Clock3 className="size-3" aria-hidden="true" />
                {secondsLeft !== null ? `Locks in ~${secondsLeft}s` : 'Open until the first ball'}
              </Badge>
            ) : (
              <Badge tone="outline">{predictionWindow?.inningsBreak ? 'Paused' : predictionWindow?.cycleComplete ? 'Resetting' : 'Locked'}</Badge>
            )}
          </div>

          {windowOpen ? (
            <div className="mt-3">
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{
                    width: `${lockAt && predictionWindow?.secondsUntilLock ? Math.min(100, (remainingMs / (predictionWindow.secondsUntilLock * 1000)) * 100) : 0}%`,
                  }}
                />
              </div>
              <p className="mt-1.5 text-xs text-muted">Estimated time until over {predictionWindow!.openOver! + 1} starts.</p>
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted">
              {predictionWindow?.cycleComplete
                ? 'Both innings are done. A fresh T6 cycle starts automatically - predictions reopen with its first over.'
                : predictionWindow?.inningsBreak
                  ? 'Predictions pause during the innings break and reopen for the first over of the chase.'
                  : 'No over is open for predictions right now.'}
            </p>
          )}

          <fieldset className="mt-5 grid gap-3 sm:grid-cols-3" disabled={!windowOpen || !isAuthenticated || submitting}>
            <legend className="sr-only">Choose the runs bucket for over {windowOpen && predictionWindow ? predictionWindow.openOver! + 1 : ''}</legend>
            {BUCKETS.map((bucket) => {
              const active = selected === bucket.value
              return (
                <button
                  key={bucket.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setSelected(bucket.value)
                    setFeedback(null)
                  }}
                  className={cn(
                    'flex h-full flex-col items-start gap-1.5 rounded-2xl border p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60',
                    active
                      ? 'border-primary bg-primary/10 ring-1 ring-primary'
                      : 'border-border bg-surface-2/50 hover:border-primary/40',
                  )}
                >
                  <span className="eyebrow">{bucket.tag}</span>
                  <span className="font-display text-3xl font-extrabold uppercase leading-none tracking-tight">{bucket.title}</span>
                  <span className="text-xs leading-relaxed text-muted">{bucket.hint}</span>
                </button>
              )
            })}
          </fieldset>

          {feedback ? (
            <div
              role={feedback.tone === 'error' ? 'alert' : 'status'}
              className={cn(
                'mt-4 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm',
                feedback.tone === 'ok'
                  ? 'border-primary/40 bg-primary/10 text-primary'
                  : feedback.tone === 'error'
                    ? 'border-danger/40 bg-danger/10 text-danger'
                    : 'border-border bg-surface-2 text-muted',
              )}
            >
              {feedback.tone === 'ok' ? (
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              ) : feedback.tone === 'error' ? (
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              ) : null}
              <span>{feedback.text}</span>
            </div>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {isAuthenticated ? (
              existingForOpen ? (
                <p className="flex items-center gap-2 text-sm font-semibold text-primary">
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                  You predicted {existingForOpen.bucket} runs for over {existingForOpen.over + 1}.
                </p>
              ) : (
                <Button onClick={handleSubmit} loading={submitting} disabled={!windowOpen || !selected} size="lg">
                  <Target className="size-5" aria-hidden="true" />
                  {windowOpen ? `Lock prediction for over ${predictionWindow!.openOver! + 1}` : 'Predictions locked'}
                </Button>
              )
            ) : (
              <Link to={`/login?next=${encodeURIComponent(loginNext)}`} className={buttonStyles('primary', 'lg')}>
                Log in to predict
              </Link>
            )}
            {!selected && isAuthenticated && windowOpen && !existingForOpen ? (
              <span className="text-xs text-muted">Choose a runs bucket first.</span>
            ) : null}
          </div>

          <ul className="mt-6 grid gap-2 border-t border-border/70 pt-4 text-xs text-muted sm:grid-cols-3">
            <li>
              <strong className="text-primary">+10</strong> exact bucket
            </li>
            <li>
              <strong className="text-accent">+3</strong> neighbouring bucket
            </li>
            <li>
              <strong className="text-foreground">0</strong> miss
            </li>
          </ul>
        </section>

        <aside className="space-y-5">
          <section className="panel p-5" aria-label="Your prediction summary">
            <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Your card</h2>
            {isAuthenticated ? (
              <>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-surface-2 px-2 py-3">
                    <dt className="eyebrow">Points</dt>
                    <dd className="mt-1 font-display text-3xl font-extrabold leading-none text-primary tabular-nums">{totals.points}</dd>
                  </div>
                  <div className="rounded-xl bg-surface-2 px-2 py-3">
                    <dt className="eyebrow">Exact</dt>
                    <dd className="mt-1 font-display text-3xl font-extrabold leading-none tabular-nums">{totals.exact}</dd>
                  </div>
                  <div className="rounded-xl bg-surface-2 px-2 py-3">
                    <dt className="eyebrow">Settled</dt>
                    <dd className="mt-1 font-display text-3xl font-extrabold leading-none tabular-nums">{totals.scored}</dd>
                  </div>
                </dl>
                <p className="mt-3 text-xs text-muted">
                  Signed in as <span className="font-semibold text-foreground">{user?.name}</span>. One prediction per over, per fan.
                </p>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted">Log in to see your points and prediction history.</p>
            )}
          </section>

          <section className="panel overflow-hidden" aria-label="My predictions">
            <header className="flex items-center justify-between px-5 py-3.5">
              <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Your picks</h2>
              <Badge tone="outline">{sortedPredictions.length}</Badge>
            </header>
            {loadError ? (
              <p role="alert" className="border-t border-border/70 px-5 py-4 text-sm text-danger">
                {loadError}
              </p>
            ) : sortedPredictions.length === 0 ? (
              <p className="border-t border-border/70 px-5 py-5 text-sm text-muted">
                {isAuthenticated
                  ? 'No predictions yet. Pick a bucket for the next open over and lock it in.'
                  : 'Sign in to start predicting.'}
              </p>
            ) : (
              <ol className="divide-y divide-border/60 border-t border-border/70">
                {sortedPredictions.map((prediction) => {
                  const tone = pointsTone(prediction.points)
                  return (
                    <li key={prediction.id} className="flex items-center justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">
                          Innings {prediction.innings} · Over {prediction.over + 1}
                        </p>
                        <p className="mt-0.5 text-xs text-muted">
                          Picked <span className="font-semibold text-foreground">{prediction.bucket}</span>
                          {prediction.status === 'scored' && prediction.actualRuns !== null && prediction.actualRuns !== undefined
                            ? ` · actual ${prediction.actualRuns} runs (${prediction.actualBucket})`
                            : ' · awaiting result'}
                        </p>
                      </div>
                      {prediction.status === 'scored' ? (
                        <span className={cn('rounded-full px-2.5 py-1 text-xs font-bold tabular-nums', tone.className)}>{tone.label}</span>
                      ) : (
                        <Badge tone="outline">
                          <Clock3 className="size-3" aria-hidden="true" />
                          Pending
                        </Badge>
                      )}
                    </li>
                  )
                })}
              </ol>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}

export function PredictionsPage() {
  useTitle('Predict live matches')
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-primary">Over predictions</p>
          <h1 className="mt-1 font-display text-4xl font-extrabold uppercase leading-none tracking-tight sm:text-5xl">
            Pick a live match
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted text-pretty">
            Choose any live match below to call the runs in the next over and climb its leaderboard.
          </p>
        </div>
        <Link to="/leaderboard" className={buttonStyles('outline', 'sm')}>
          Leaderboard
        </Link>
      </header>

      <LiveMatchPicker feature="predictions" />
    </div>
  )
}

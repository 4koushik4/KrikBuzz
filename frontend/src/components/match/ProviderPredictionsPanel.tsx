import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Clock3, Lock, Target, TriangleAlert } from 'lucide-react'
import { ApiError, api } from '../../lib/api'
import { providerBackendMatchId, type CricketMatchUI } from '../../lib/cricket-api'
import { deriveLiveWindow } from '../../lib/live-window'
import type { PredictionBucket } from '../../lib/types'
import { cn } from '../../lib/utils'
import { useAuth } from '../../store/auth'
import { Badge } from '../ui/Badge'
import { Button, buttonStyles } from '../ui/Button'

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

/**
 * Over predictions for a real live (provider) match. Every read/write is keyed by
 * this match id, and the open over is derived from the live match payload that
 * polls every 2s. Selection/input state is preserved across score refreshes.
 */
export function ProviderPredictionsPanel({
  matchId,
  live,
  loginNext,
}: {
  matchId: string
  live: CricketMatchUI | null
  loginNext?: string
}) {
  const { isAuthenticated, user } = useAuth()
  const queryClient = useQueryClient()
  const backendId = providerBackendMatchId(matchId)
  const liveWindow = useMemo(() => deriveLiveWindow(live), [live])

  const [selected, setSelected] = useState<PredictionBucket | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['predictions', backendId],
    queryFn: () => api.myPredictions(backendId),
    enabled: isAuthenticated,
    refetchInterval: liveWindow?.matchComplete ? false : 3_000,
  })

  const predictions = data?.predictions ?? []
  const serverWindow = data?.window

  const innings = liveWindow?.innings ?? serverWindow?.innings ?? 1
  const openOver = liveWindow ? liveWindow.openOver : (serverWindow?.openOver ?? null)
  const lockedOver = liveWindow ? liveWindow.lockedOver : (serverWindow?.lockedOver ?? null)
  const inningsBreak = liveWindow ? liveWindow.inningsBreak : (serverWindow?.inningsBreak ?? false)
  const cycleComplete = liveWindow
    ? liveWindow.matchComplete || liveWindow.state === 'completed'
    : (serverWindow?.cycleComplete ?? false)
  const notStarted = liveWindow?.state === 'upcoming'
  const windowOpen = openOver !== null && !inningsBreak && !cycleComplete && !notStarted

  const openKey = `${backendId}:${innings}:${openOver ?? 'closed'}`
  useEffect(() => {
    setSelected(null)
    setFeedback(null)
  }, [openKey])

  const existingForOpen = useMemo(() => {
    if (openOver === null) return undefined
    return predictions.find((prediction) => prediction.innings === innings && prediction.over === openOver)
  }, [predictions, innings, openOver])

  const sortedPredictions = useMemo(
    () => [...predictions].sort((a, b) => b.innings - a.innings || b.over - a.over),
    [predictions],
  )
  const totals = useMemo(
    () => ({
      points: sortedPredictions.reduce((sum, prediction) => sum + prediction.points, 0),
      scored: sortedPredictions.filter((prediction) => prediction.status === 'scored').length,
      exact: sortedPredictions.filter((prediction) => prediction.points === 10).length,
    }),
    [sortedPredictions],
  )

  async function handleSubmit() {
    if (openOver === null || innings === null || selected === null || submitting) return
    setSubmitting(true)
    setFeedback(null)
    try {
      await api.submitPrediction(backendId, { innings, over: openOver, bucket: selected })
      setFeedback({
        tone: 'ok',
        text: `Locked in: ${selected} runs in over ${openOver + 1}. Points settle when the over completes.`,
      })
      setSelected(null)
      await queryClient.invalidateQueries({ queryKey: ['predictions', backendId] })
      await queryClient.invalidateQueries({ queryKey: ['leaderboard', backendId] })
      await refetch()
    } catch (caught) {
      if (caught instanceof ApiError) {
        setFeedback({ tone: 'error', text: caught.message })
        if (caught.status === 409) await refetch()
      } else {
        setFeedback({ tone: 'error', text: 'Could not submit your prediction. Please try again.' })
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-5 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow text-primary">Over predictions · live match</p>
          <h2 className="mt-1 font-display text-3xl font-extrabold uppercase leading-none tracking-tight sm:text-4xl">
            {windowOpen ? (
              <>
                Over {openOver + 1}{' '}
                <span className="font-sans text-base font-semibold normal-case tracking-normal text-muted">
                  · innings {innings} · {liveWindow?.teamName ?? ''}
                </span>
              </>
            ) : cycleComplete ? (
              'Match complete'
            ) : inningsBreak ? (
              'Innings break'
            ) : notStarted ? (
              'Match not started'
            ) : (
              'Waiting for the next over'
            )}
          </h2>
        </div>
        {windowOpen ? (
          <Badge tone="primary" className="tabular-nums">
            <Clock3 className="size-3" aria-hidden="true" />
            Open until the first ball
          </Badge>
        ) : (
          <Badge tone="outline">
            {cycleComplete ? 'Closed' : inningsBreak ? 'Paused' : notStarted ? 'Not started' : 'Locked'}
          </Badge>
        )}
      </div>

      {liveWindow && liveWindow.state !== 'upcoming' ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          <span className="font-semibold text-foreground/85">
            {liveWindow.teamShort || liveWindow.teamName} {liveWindow.runs}/{liveWindow.wickets}
          </span>
          <span>{liveWindow.overs} overs</span>
          {liveWindow.currentRunRate !== null ? <span>RR {liveWindow.currentRunRate.toFixed(2)}</span> : null}
          {lockedOver !== null ? (
            <span className="text-accent">Over {lockedOver + 1} in progress - predictions locked</span>
          ) : openOver !== null ? (
            <span>Next open over: {openOver + 1}</span>
          ) : null}
        </p>
      ) : null}

      {!isAuthenticated ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-surface-2/40 p-4">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary" aria-hidden="true">
              <Lock className="size-5" />
            </span>
            <div>
              <p className="font-semibold">Sign in to lock in predictions</p>
              <p className="text-sm text-muted">
                Predictions, points and the leaderboard for this match are tied to your fan account.
              </p>
            </div>
          </div>
          <Link
            to={`/login?next=${encodeURIComponent(loginNext ?? `/matches/${matchId}/predictions`)}`}
            className={buttonStyles('primary', 'md')}
          >
            Log in to play
          </Link>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="rounded-2xl border border-border bg-surface-2/25 p-4 sm:p-5" aria-label="Submit a prediction">
          <p className="text-sm text-muted text-pretty">
            {windowOpen
              ? `Call the runs for over ${openOver + 1}. The over locks the moment its first ball is bowled, and points settle when the over completes.`
              : cycleComplete
                ? 'This match is complete. Predictions for this match are closed.'
                : inningsBreak
                  ? 'Predictions pause during the innings break and reopen for the first over of the chase.'
                  : notStarted
                    ? 'Predictions open as soon as the match starts. First ball has not been bowled yet.'
                    : 'No over is open for predictions right now.'}
          </p>

          <fieldset className="mt-4 grid gap-3 sm:grid-cols-3" disabled={!windowOpen || !isAuthenticated || submitting}>
            <legend className="sr-only">
              Choose the runs bucket for over {windowOpen && openOver !== null ? openOver + 1 : ''}
            </legend>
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
                  <span className="font-display text-3xl font-extrabold uppercase leading-none tracking-tight">
                    {bucket.title}
                  </span>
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
                <Button
                  onClick={handleSubmit}
                  loading={submitting}
                  disabled={!windowOpen || !selected}
                  size="lg"
                >
                  <Target className="size-5" aria-hidden="true" />
                  {windowOpen ? `Lock prediction for over ${openOver + 1}` : 'Predictions locked'}
                </Button>
              )
            ) : (
              <Link
                to={`/login?next=${encodeURIComponent(loginNext ?? `/matches/${matchId}/predictions`)}`}
                className={buttonStyles('primary', 'lg')}
              >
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

        <aside className="space-y-4">
          <section className="rounded-2xl border border-border bg-surface-2/25 p-4" aria-label="Your prediction summary">
            <h3 className="font-display text-xl font-bold uppercase tracking-wide">Your card</h3>
            {isAuthenticated ? (
              <>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-surface-2 px-2 py-3">
                    <dt className="eyebrow">Points</dt>
                    <dd className="mt-1 font-display text-2xl font-extrabold leading-none text-primary tabular-nums">
                      {totals.points}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-surface-2 px-2 py-3">
                    <dt className="eyebrow">Exact</dt>
                    <dd className="mt-1 font-display text-2xl font-extrabold leading-none tabular-nums">
                      {totals.exact}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-surface-2 px-2 py-3">
                    <dt className="eyebrow">Settled</dt>
                    <dd className="mt-1 font-display text-2xl font-extrabold leading-none tabular-nums">
                      {totals.scored}
                    </dd>
                  </div>
                </dl>
                <p className="mt-3 text-xs text-muted">
                  Signed in as <span className="font-semibold text-foreground">{user?.name}</span>. Points here count
                  only for this match.
                </p>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted">Log in to see your points and prediction history for this match.</p>
            )}
          </section>

          <section className="overflow-hidden rounded-2xl border border-border bg-surface-2/25" aria-label="My predictions">
            <header className="flex items-center justify-between gap-2 px-4 py-3">
              <h3 className="font-display text-xl font-bold uppercase tracking-wide">Your picks</h3>
              <Badge tone="outline">{sortedPredictions.length}</Badge>
            </header>
            {isError ? (
              <div className="border-t border-border/70 px-4 py-4">
                <p role="alert" className="text-sm text-danger">
                  {error instanceof Error ? error.message : 'Your predictions for this match could not be loaded.'}
                </p>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
                  Try again
                </Button>
              </div>
            ) : !isAuthenticated ? (
              <p className="border-t border-border/70 px-4 py-5 text-sm text-muted">
                Sign in to start predicting on this match.
              </p>
            ) : isLoading ? (
              <div className="space-y-2 border-t border-border/70 px-4 py-4" aria-busy="true">
                <div className="h-10 animate-pulse rounded-lg bg-surface-2" />
                <div className="h-10 animate-pulse rounded-lg bg-surface-2" />
              </div>
            ) : sortedPredictions.length === 0 ? (
              <p className="border-t border-border/70 px-4 py-5 text-sm text-muted">
                No predictions yet for this match. Pick a bucket for the next open over and lock it in.
              </p>
            ) : (
              <ol className="divide-y divide-border/60 border-t border-border/70">
                {sortedPredictions.map((prediction) => {
                  const tone = pointsTone(prediction.points)
                  return (
                    <li key={prediction.id} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">
                          Innings {prediction.innings} · Over {prediction.over + 1}
                        </p>
                        <p className="mt-0.5 text-xs text-muted">
                          Picked <span className="font-semibold text-foreground">{prediction.bucket}</span>
                          {prediction.status === 'scored' &&
                          prediction.actualRuns !== null &&
                          prediction.actualRuns !== undefined
                            ? ` · actual ${prediction.actualRuns} runs (${prediction.actualBucket})`
                            : ' · awaiting result'}
                        </p>
                      </div>
                      {prediction.status === 'scored' ? (
                        <span className={cn('rounded-full px-2.5 py-1 text-xs font-bold tabular-nums', tone.className)}>
                          {tone.label}
                        </span>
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

import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { Badge } from '../components/ui/Badge'
import { Button, buttonStyles } from '../components/ui/Button'
import { useTitle } from '../hooks/useTitle'
import { api } from '../lib/api'
import type { Prediction } from '../lib/types'
import { cn, initials } from '../lib/utils'
import { useAuth, useAuthStore } from '../store/auth'
import { useLiveStore } from '../store/live'

export function ProfilePage() {
  useTitle('Your profile')
  const { user } = useAuth()
  const navigate = useNavigate()
  const entries = useLiveStore((state) => state.leaderboard)
  const [predictions, setPredictions] = useState<Prediction[]>([])

  useEffect(() => {
    let cancelled = false
    api
      .myPredictions('demo')
      .then((result) => {
        if (!cancelled) setPredictions(result.predictions)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  if (!user) return null

  const myEntry = entries.find((entry) => entry.userId === user.id)
  const points = myEntry?.points ?? predictions.reduce((sum, prediction) => sum + prediction.points, 0)
  const exact = myEntry?.correctPredictions ?? predictions.filter((prediction) => prediction.points === 10).length
  const recent = [...predictions].sort((a, b) => b.innings - a.innings || b.over - a.over).slice(0, 8)

  function signOut() {
    useAuthStore.getState().logout()
    navigate('/')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="panel flex flex-wrap items-center gap-4 p-5 sm:p-6">
        <span className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-primary font-display text-2xl font-extrabold text-primary-foreground">
          {initials(user.name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="eyebrow text-primary">Fan profile</p>
          <h1 className="mt-0.5 truncate font-display text-4xl font-extrabold uppercase leading-none tracking-tight">
            {user.name}
          </h1>
          <p className="mt-1 truncate text-sm text-muted">{user.email}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={user.role === 'admin' ? 'accent' : 'outline'}>{user.role}</Badge>
          <Button variant="outline" size="sm" onClick={signOut}>
            <LogOut className="size-4" aria-hidden="true" />
            Sign out
          </Button>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-4 sm:grid-cols-4" aria-label="Your stats">
        <div className="panel p-4">
          <p className="eyebrow">Points</p>
          <p className="mt-1.5 font-display text-4xl font-extrabold leading-none text-primary tabular-nums">{points}</p>
        </div>
        <div className="panel p-4">
          <p className="eyebrow">Rank</p>
          <p className="mt-1.5 font-display text-4xl font-extrabold leading-none tabular-nums">
            {myEntry ? `#${myEntry.rank}` : '—'}
          </p>
        </div>
        <div className="panel p-4">
          <p className="eyebrow">Exact calls</p>
          <p className="mt-1.5 font-display text-4xl font-extrabold leading-none tabular-nums">{exact}</p>
        </div>
        <div className="panel p-4">
          <p className="eyebrow">Predictions</p>
          <p className="mt-1.5 font-display text-4xl font-extrabold leading-none tabular-nums">
            {myEntry?.predictionCount ?? predictions.length}
          </p>
        </div>
      </section>

      <section className="panel overflow-hidden" aria-label="Recent predictions">
        <header className="flex items-center justify-between px-5 py-3.5">
          <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Recent predictions</h2>
          <Link to="/predict" className={buttonStyles('outline', 'sm')}>
            Predict next over
          </Link>
        </header>
        {recent.length === 0 ? (
          <p className="border-t border-border/70 px-5 py-5 text-sm text-muted">
            No predictions yet.{' '}
            <Link to="/predict" className="font-semibold text-primary hover:underline">
              Lock in your first over
            </Link>
            .
          </p>
        ) : (
          <ol className="divide-y divide-border/60 border-t border-border/70">
            {recent.map((prediction) => (
              <li key={prediction.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <div>
                  <p className="text-sm font-semibold">
                    Innings {prediction.innings} · Over {prediction.over + 1}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    Picked {prediction.bucket}
                    {prediction.status === 'scored' && prediction.actualRuns != null
                      ? ` · actual ${prediction.actualRuns} runs (${prediction.actualBucket})`
                      : ' · awaiting result'}
                  </p>
                </div>
                <span
                  className={cn(
                    'rounded-full px-2.5 py-1 text-xs font-bold tabular-nums',
                    prediction.points >= 10
                      ? 'bg-primary text-primary-foreground'
                      : prediction.points > 0
                        ? 'bg-accent text-accent-foreground'
                        : 'bg-surface-2 text-muted',
                  )}
                >
                  {prediction.status === 'scored' ? `+${prediction.points}` : 'Pending'}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}

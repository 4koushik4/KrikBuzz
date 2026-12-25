import { useCallback, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Trophy } from 'lucide-react'
import { Badge } from '../components/ui/Badge'
import { buttonStyles } from '../components/ui/Button'
import { useTitle } from '../hooks/useTitle'
import { api } from '../lib/api'
import type { LeaderboardEntry } from '../lib/types'
import { avatarTone, cn, initials } from '../lib/utils'
import { useAuth } from '../store/auth'
import { useLiveStore } from '../store/live'

function accuracy(entry: LeaderboardEntry): string {
  if (entry.predictionCount === 0) return '—'
  return `${Math.round((entry.correctPredictions / entry.predictionCount) * 100)}%`
}

function PodiumCard({ entry, highlight }: { entry: LeaderboardEntry; highlight: boolean }) {
  return (
    <li
      className={cn(
        'panel flex flex-col gap-2 p-5',
        entry.rank === 1 ? 'border-primary/60 bg-primary/5' : 'bg-surface',
      )}
    >
      <div className="flex items-center justify-between">
        <span
          className={cn(
            'font-display text-5xl font-extrabold leading-none tabular-nums',
            entry.rank === 1 ? 'text-primary' : entry.rank === 2 ? 'text-foreground' : 'text-accent',
          )}
        >
          #{entry.rank}
        </span>
        {highlight ? <Badge tone="primary">You</Badge> : <Badge tone="outline">{entry.correctPredictions} exact</Badge>}
      </div>
      <div className="mt-1 flex items-center gap-2.5">
        <span
          className={cn('flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold', avatarTone(entry.name))}
          aria-hidden="true"
        >
          {initials(entry.name)}
        </span>
        <p className="truncate font-semibold">{entry.name}</p>
      </div>
      <p className="font-display text-4xl font-extrabold leading-none tabular-nums">
        {entry.points}
        <span className="ml-1.5 font-sans text-xs font-bold uppercase tracking-wider text-muted">pts</span>
      </p>
    </li>
  )
}

export function LeaderboardPage() {
  useTitle('Fan leaderboard')
  const entries = useLiveStore((state) => state.leaderboard)
  const settlementTick = useLiveStore((state) => state.settlementTick)
  const { user } = useAuth()

  const load = useCallback(async () => {
    try {
      const result = await api.leaderboard('demo')
      useLiveStore.getState().setLeaderboard(result.entries)
    } catch {
      // keep the last known board; the live socket will push the next update
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, settlementTick])

  const chartData = useMemo(
    () => entries.slice(0, 8).map((entry) => ({ name: entry.name.split(' ')[0], points: entry.points })),
    [entries],
  )

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-primary">Live standings</p>
          <h1 className="mt-1 font-display text-4xl font-extrabold uppercase leading-none tracking-tight sm:text-5xl">
            Fan leaderboard
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted text-pretty">
            Every completed over is settled instantly. Exact bucket = 10 points, neighbouring bucket = 3 points. Ties
            break on exact hits, then who got there first.
          </p>
        </div>
        <Link to="/predict" className={buttonStyles('primary', 'sm')}>
          Make a prediction
        </Link>
      </header>

      {entries.length === 0 ? (
        <div className="panel flex flex-col items-center gap-3 px-6 py-14 text-center">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-primary/12 text-primary" aria-hidden="true">
            <Trophy className="size-7" />
          </span>
          <h2 className="font-display text-3xl font-extrabold uppercase tracking-tight">The board is wide open</h2>
          <p className="max-w-md text-sm text-muted">
            Nobody has locked in a prediction yet. Predict the runs in the next over and you could be first on the
            board when it settles.
          </p>
          <Link to="/predict" className={buttonStyles('primary', 'md', 'mt-2')}>
            Be the first to predict
          </Link>
        </div>
      ) : (
        <>
          <ol className="grid gap-4 sm:grid-cols-3" aria-label="Top three fans">
            {entries.slice(0, 3).map((entry) => (
              <PodiumCard key={entry.userId} entry={entry} highlight={entry.userId === user?.id} />
            ))}
          </ol>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
            <section className="panel overflow-hidden" aria-label="Full leaderboard">
              <header className="flex items-center justify-between px-5 py-3.5">
                <h2 className="font-display text-2xl font-bold uppercase tracking-wide">All fans</h2>
                <Badge tone="outline">{entries.length} ranked</Badge>
              </header>
              <div className="overflow-x-auto border-t border-border/70">
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wider text-muted">
                      <th className="px-5 py-2.5 font-semibold">#</th>
                      <th className="px-3 py-2.5 font-semibold">Fan</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Points</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Exact</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Picks</th>
                      <th className="px-5 py-2.5 text-right font-semibold">Accuracy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((entry) => {
                      const isMe = entry.userId === user?.id
                      return (
                        <tr
                          key={entry.userId}
                          className={cn('border-t border-border/40', isMe && 'bg-primary/5')}
                        >
                          <td className="px-5 py-3 font-display text-xl font-bold tabular-nums">{entry.rank}</td>
                          <td className="px-3 py-3">
                            <span className="flex items-center gap-2.5">
                              <span
                                className={cn(
                                  'flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold',
                                  avatarTone(entry.name),
                                )}
                                aria-hidden="true"
                              >
                                {initials(entry.name)}
                              </span>
                              <span className="truncate font-semibold">{entry.name}</span>
                              {isMe ? <Badge tone="primary">You</Badge> : null}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-right font-display text-xl font-bold tabular-nums text-primary">
                            {entry.points}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">{entry.correctPredictions}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{entry.predictionCount}</td>
                          <td className="px-5 py-3 text-right tabular-nums text-muted">{accuracy(entry)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <aside className="space-y-5">
              {chartData.length >= 2 ? (
                <section className="panel p-5" aria-label="Points chart">
                  <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Points race</h2>
                  <p className="text-xs text-muted">Top {chartData.length} fans by points</p>
                  <div className="mt-3 h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 4 }}>
                        <CartesianGrid horizontal={false} stroke="var(--color-border)" strokeDasharray="3 5" />
                        <XAxis
                          type="number"
                          allowDecimals={false}
                          tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
                          axisLine={{ stroke: 'var(--color-border)' }}
                          tickLine={false}
                        />
                        <YAxis
                          type="category"
                          dataKey="name"
                          width={76}
                          tick={{ fill: 'var(--color-foreground)', fontSize: 12 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: 'var(--color-surface-2)', opacity: 0.5 }}
                          contentStyle={{
                            background: 'var(--color-surface)',
                            border: '1px solid var(--color-border)',
                            borderRadius: 12,
                            fontSize: 12,
                          }}
                          labelStyle={{ color: 'var(--color-foreground)' }}
                        />
                        <Bar dataKey="points" fill="var(--color-primary)" radius={[0, 6, 6, 0]} maxBarSize={22} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>
              ) : null}

              <section className="panel p-5">
                <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Scoring</h2>
                <ul className="mt-3 space-y-2.5 text-sm">
                  <li className="flex items-center justify-between gap-3">
                    <span className="text-muted">Exact bucket</span>
                    <Badge tone="primary">+10</Badge>
                  </li>
                  <li className="flex items-center justify-between gap-3">
                    <span className="text-muted">Neighbouring bucket</span>
                    <Badge tone="accent">+3</Badge>
                  </li>
                  <li className="flex items-center justify-between gap-3">
                    <span className="text-muted">Miss</span>
                    <Badge tone="outline">0</Badge>
                  </li>
                </ul>
                <p className="mt-3 text-xs text-muted">
                  Buckets are 0-5, 6-10 and 11+ runs in the over. Extras count towards the over total.
                </p>
              </section>
            </aside>
          </div>
        </>
      )}
    </div>
  )
}

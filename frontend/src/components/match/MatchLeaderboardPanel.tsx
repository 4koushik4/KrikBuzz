import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Trophy } from 'lucide-react'
import { api } from '../../lib/api'
import { avatarTone, cn, initials } from '../../lib/utils'
import { useAuth } from '../../store/auth'
import { Badge } from '../ui/Badge'
import { Button, buttonStyles } from '../ui/Button'
import { matchFeaturePath } from './MatchToolkit'

/** Standings for one match only. Provider matches keep their own (often empty) board. */
export function MatchLeaderboardPanel({ matchId, kind }: { matchId: string; kind: 'demo' | 'provider' }) {
  const { user } = useAuth()
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['leaderboard', matchId],
    queryFn: () => api.leaderboard(matchId),
    refetchInterval: 15_000,
  })
  const entries = data?.entries ?? []

  if (isLoading) {
    return (
      <div className="space-y-2 p-4 sm:p-5" aria-busy="true">
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="h-12 animate-pulse rounded-xl bg-surface-2" />
        ))}
      </div>
    )
  }

  if (isError) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-6 sm:px-5" role="alert">
        <p className="text-sm text-danger">
          {error instanceof Error ? error.message : 'The leaderboard for this match could not be loaded.'}
        </p>
        <Button variant="outline" size="sm" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    )
  }

  if (entries.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 px-4 py-10 text-center sm:px-5">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/12 text-primary" aria-hidden="true">
          <Trophy className="size-6" />
        </span>
        <p className="font-semibold">{kind === 'demo' ? 'No predictions on this match yet' : 'No predictions on this match'}</p>
        <p className="max-w-md text-sm leading-relaxed text-muted text-pretty">
          {kind === 'demo'
            ? 'Nobody has locked in a prediction on this demo match yet. Call the next over and you could be first on its board.'
            : 'This match has no over-prediction game, so its leaderboard stays empty. The demo match runs its own separate predictions and standings.'}
        </p>
        {kind === 'demo' ? (
          <Link to={matchFeaturePath(matchId, 'predictions')} className={buttonStyles('primary', 'sm')}>
            Predict on this match
          </Link>
        ) : (
          <Link to="/matches/demo/predictions" className={buttonStyles('outline', 'sm')}>
            Open demo predictions
          </Link>
        )}
      </div>
    )
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[460px] text-sm">
        <thead>
          <tr className="border-b border-border/70 text-left text-[11px] uppercase tracking-wider text-muted">
            <th className="px-4 py-2.5 font-semibold sm:px-5">#</th>
            <th className="px-3 py-2.5 font-semibold">Fan</th>
            <th className="px-3 py-2.5 text-right font-semibold">Picks</th>
            <th className="hidden px-3 py-2.5 text-right font-semibold sm:table-cell">Exact</th>
            <th className="px-4 py-2.5 text-right font-semibold sm:px-5">Points</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => {
            const mine = entry.userId === user?.id
            return (
              <tr key={entry.userId} className={cn('border-b border-border/40 last:border-0', mine && 'bg-primary/5')}>
                <td className="px-4 py-3 font-display text-xl font-bold tabular-nums sm:px-5">{entry.rank}</td>
                <td className="px-3 py-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={cn(
                        'flex size-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold',
                        avatarTone(entry.name),
                      )}
                      aria-hidden="true"
                    >
                      {initials(entry.name)}
                    </span>
                    <span className="truncate font-semibold">{entry.name}</span>
                    {mine ? <Badge tone="primary">You</Badge> : null}
                  </div>
                </td>
                <td className="px-3 py-3 text-right tabular-nums">{entry.predictionCount}</td>
                <td className="hidden px-3 py-3 text-right tabular-nums sm:table-cell">{entry.correctPredictions}</td>
                <td className="px-4 py-3 text-right font-semibold tabular-nums text-primary sm:px-5">{entry.points}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

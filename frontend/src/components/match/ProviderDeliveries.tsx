import { useQuery } from '@tanstack/react-query'
import { Badge } from '../ui/Badge'
import { api } from '../../lib/api'
import type { SerializedBall } from '../../lib/types'
import { cn, relativeTime } from '../../lib/utils'
import { useNow } from '../../hooks/useNow'

function outcomeTone(ball: SerializedBall): string {
  if (ball.wicket) return 'bg-danger/15 text-danger border-danger/30'
  if (ball.type === 'wide' || ball.type === 'noball') return 'bg-accent/15 text-accent border-accent/30'
  if (ball.batterRuns >= 4) return 'bg-primary/15 text-primary border-primary/30'
  return 'bg-surface-2 text-foreground border-border'
}

/**
 * Verified delivery records synced from the live feed. These are real DELIVERY rows,
 * never reconstructed from a score snapshot.
 */
export function ProviderDeliveries({
  matchId,
  deliveryCount,
  compact = false,
}: {
  matchId: string
  deliveryCount: number
  compact?: boolean
}) {
  const now = useNow(30_000)
  const { data, isLoading } = useQuery({
    queryKey: ['match-balls', matchId],
    queryFn: () => api.balls(matchId, 0, 200),
    enabled: deliveryCount > 0,
    refetchInterval: 20_000,
  })

  if (deliveryCount === 0) {
    return (
      <section className="panel px-4 py-4 sm:px-5" aria-label="Verified deliveries">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-2xl font-bold uppercase leading-none tracking-wide">Verified deliveries</h2>
          <Badge tone="outline">Data type · delivery</Badge>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-muted text-pretty">
          No verified delivery records are published for this match yet. The score snapshot above is shown as-is and
          nothing is invented to fill the gap.
        </p>
      </section>
    )
  }

  const balls = data?.balls ?? []
  const ordered = [...balls].sort((a, b) => b.seq - a.seq)

  return (
    <section className="panel overflow-hidden" aria-label="Verified deliveries">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 px-4 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display text-2xl font-bold uppercase leading-none tracking-wide">Verified deliveries</h2>
          <Badge tone="outline">Data type · delivery</Badge>
        </div>
        <span className="text-[11px] uppercase tracking-wide text-muted">
          {deliveryCount} record{deliveryCount === 1 ? '' : 's'} · newest first
        </span>
      </header>

      {isLoading ? (
        <p className="px-4 py-6 text-sm text-muted sm:px-5">Loading stored deliveries...</p>
      ) : ordered.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted sm:px-5">No delivery records returned by the backend.</p>
      ) : (
        <ol className={cn('divide-y divide-border/60', compact ? 'max-h-[420px] overflow-y-auto' : '')}>
          {ordered.map((ball) => (
            <li key={ball.id} className="flex gap-3 px-4 py-3 sm:px-5">
              <span
                className={cn(
                  'flex h-8 min-w-12 shrink-0 items-center justify-center rounded-lg border px-2 font-display text-sm font-extrabold tabular-nums',
                  outcomeTone(ball),
                )}
              >
                {ball.label}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  <span className="text-foreground/80">{ball.overLabel ?? `${ball.over}.${ball.ball}`}</span>
                  <span>
                    {ball.bowler} to {ball.batter}
                  </span>
                  {ball.commentary ? (
                    <span className="rounded-full border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[9px] font-bold text-primary">
                      AI commentary
                    </span>
                  ) : null}
                </p>
                {ball.description ? (
                  <p className="mt-1 text-sm leading-relaxed text-foreground/90 text-pretty">{ball.description}</p>
                ) : null}
                {ball.commentary ? (
                  <p className="mt-1 text-xs leading-relaxed text-muted italic text-pretty">{ball.commentary}</p>
                ) : null}
                <p className="mt-1 text-[10px] uppercase tracking-wide text-muted">
                  Seq #{ball.seq} · stored {relativeTime(ball.createdAt, now)}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

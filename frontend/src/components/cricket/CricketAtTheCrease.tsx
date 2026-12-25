import type { CricketCurrentState } from '../../lib/cricket-api'
import { formatDecimal, isTerminalMatchState, oversLabel } from '../../lib/cricket'
import { Badge } from '../ui/Badge'

/** Batters at the crease and the current bowler. Empty lists collapse into a clean "Match complete" state. */
export function CricketAtTheCrease({ current, state }: { current: CricketCurrentState; state: string }) {
  const complete = isTerminalMatchState(state)
  const batters = current.at_the_crease
  const bowler = current.bowler
  const hasBatters = batters.length > 0
  const hasBowler = Boolean(bowler)

  return (
    <section className="panel overflow-hidden" aria-label="At the crease">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 px-4 py-2.5 sm:px-5">
        <h2 className="font-display text-2xl font-bold uppercase leading-none tracking-wide">At the crease</h2>
        {complete ? (
          <Badge tone="outline">Match complete</Badge>
        ) : (
          <Badge tone="primary">
            <span className="relative flex size-1.5" aria-hidden="true">
              <span className="absolute inline-flex size-full animate-pulse-live rounded-full bg-primary" />
              <span className="relative inline-flex size-1.5 rounded-full bg-primary" />
            </span>
            Live
          </Badge>
        )}
      </header>

      {!hasBatters && !hasBowler ? (
        <p className="px-4 py-4 text-sm leading-relaxed text-muted text-pretty sm:px-5">
          {complete
            ? 'Match complete - both innings are finished, so there are no batters at the crease and no bowler to show.'
            : 'No batters or bowler are listed right now. This panel updates automatically as the match progresses.'}
        </p>
      ) : (
        <div className="grid gap-4 px-4 py-4 sm:grid-cols-2 sm:px-5">
          {hasBatters ? (
            <div className={hasBowler ? 'panel-2 p-4' : 'panel-2 p-4 sm:col-span-2'}>
              <p className="eyebrow">Batters</p>
              <ul className="mt-3 space-y-3">
                {batters.map((batter, index) => (
                  <li key={`${batter.name}-${index}`} className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        <span className="truncate">{batter.name}</span>
                        {batter.on_strike ? (
                          <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                            On strike
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 text-[11px] uppercase tracking-wide text-muted">
                        SR {formatDecimal(batter.strike_rate)}
                      </p>
                    </div>
                    <p className="shrink-0 font-display text-2xl font-extrabold leading-none tabular-nums">
                      {batter.runs}
                      <span className="ml-1 text-sm font-semibold text-muted">({batter.balls})</span>
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {bowler ? (
            <div className={hasBatters ? 'panel-2 p-4' : 'panel-2 p-4 sm:col-span-2'}>
              <p className="eyebrow">Bowler</p>
              <div className="mt-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{bowler.name}</p>
                  <p className="mt-0.5 text-[11px] uppercase tracking-wide text-muted">
                    {oversLabel(bowler.overs)} ov · Econ {formatDecimal(bowler.economy)}
                  </p>
                </div>
                <p className="shrink-0 font-display text-2xl font-extrabold leading-none tabular-nums">
                  {bowler.wickets}
                  <span className="mx-0.5 text-muted/70">/</span>
                  {bowler.runs}
                </p>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}

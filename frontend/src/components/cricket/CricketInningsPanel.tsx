import { useState, type ReactNode } from 'react'
import type { CricketInnings } from '../../lib/cricket-api'
import { formatDecimal, oversLabel } from '../../lib/cricket'
import { cn } from '../../lib/utils'

function StatBox({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="panel-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3.5 py-2.5">
      <span className="eyebrow">{label}</span>
      <span className="text-sm font-semibold tabular-nums">{children}</span>
    </div>
  )
}

/** Innings switcher with batting/bowling tables, boundary counts and extras. */
export function CricketInningsPanel({ innings }: { innings: CricketInnings[] }) {
  const [selectedId, setSelectedId] = useState<number | null>(null)

  if (innings.length === 0) {
    return (
      <section className="panel p-4 sm:p-5" aria-label="Innings scorecard">
        <h2 className="font-display text-2xl font-bold uppercase leading-none tracking-wide">Scorecard</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted text-pretty">
          The innings scorecard will appear here once the match gets under way.
        </p>
      </section>
    )
  }

  const active = innings.find((entry) => entry.innings_id === selectedId) ?? innings[innings.length - 1]
  const activeIndex = innings.findIndex((entry) => entry.innings_id === active.innings_id)
  const counts = active.summary_counts

  return (
    <section className="panel overflow-hidden" aria-label="Innings scorecard">
      <div
        className="flex flex-wrap gap-1.5 border-b border-border/70 px-4 py-3 sm:px-5"
        role="tablist"
        aria-label="Innings"
      >
        {innings.map((entry, index) => {
          const selected = entry.innings_id === active.innings_id
          return (
            <button
              key={`${entry.innings_id}-${index}`}
              type="button"
              role="tab"
              id={`innings-tab-${entry.innings_id}-${index}`}
              aria-selected={selected}
              aria-controls={`innings-panel-${entry.innings_id}-${index}`}
              onClick={() => setSelectedId(entry.innings_id)}
              className={cn(
                'inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors',
                selected ? 'bg-primary text-primary-foreground' : 'bg-surface-2 text-muted hover:text-foreground',
              )}
            >
              {entry.short_name || entry.batting_team}
              <span className="tabular-nums">{entry.score || '—'}</span>
              <span className={cn('text-xs tabular-nums', selected ? 'text-primary-foreground/80' : 'text-muted')}>
                {oversLabel(entry.overs)} ov
              </span>
            </button>
          )
        })}
      </div>

      <div
        role="tabpanel"
        id={`innings-panel-${active.innings_id}-${activeIndex}`}
        aria-labelledby={`innings-tab-${active.innings_id}-${activeIndex}`}
        className="space-y-5 px-4 py-4 sm:px-5"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="eyebrow">Innings {activeIndex + 1}</p>
            <h3 className="mt-0.5 font-display text-2xl font-bold uppercase leading-none tracking-wide">
              {active.batting_team}
            </h3>
          </div>
          <p className="font-display text-3xl font-extrabold leading-none tabular-nums">
            {active.score || '—'}
            <span className="ml-2 font-sans text-xs font-semibold text-muted">
              {oversLabel(active.overs)} ov · RR {formatDecimal(active.run_rate)}
            </span>
          </p>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <StatBox label="Boundaries">
            {counts.fours} fours · {counts.sixes} sixes
          </StatBox>
          <StatBox label="Extras">
            {counts.extras}{' '}
            <span className="font-normal text-muted">
              (wd {counts.wides} · nb {counts.no_balls} · b {counts.byes} · lb {counts.leg_byes})
            </span>
          </StatBox>
        </div>

        <div className="space-y-2">
          <h4 className="font-display text-xl font-bold uppercase leading-none tracking-wide">Batting</h4>
          {active.batting.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <caption className="sr-only">{active.batting_team} batting</caption>
                <thead>
                  <tr className="border-b border-border/70 text-left text-[11px] uppercase tracking-wider text-muted">
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      Batter
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      R
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      B
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      4s
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      6s
                    </th>
                    <th scope="col" className="py-2 pl-2 text-right font-semibold">
                      SR
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {active.batting.map((row, index) => (
                    <tr key={`${row.name}-${index}`} className="border-b border-border/35 last:border-0">
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold">{row.name}</p>
                        <p className={cn('text-[11px]', row.how_out ? 'text-muted' : 'text-primary')}>
                          {row.how_out ?? 'not out'}
                        </p>
                      </td>
                      <td className="px-2 py-2.5 text-right font-semibold tabular-nums">{row.runs}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-muted">{row.balls}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-muted">{row.fours}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-muted">{row.sixes}</td>
                      <td className="py-2.5 pl-2 text-right tabular-nums text-muted">
                        {formatDecimal(row.strike_rate)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-muted">Batting card is not available for this innings yet.</p>
          )}
        </div>

        <div className="space-y-2">
          <h4 className="font-display text-xl font-bold uppercase leading-none tracking-wide">Bowling</h4>
          {active.bowling.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <caption className="sr-only">{active.batting_team} bowling</caption>
                <thead>
                  <tr className="border-b border-border/70 text-left text-[11px] uppercase tracking-wider text-muted">
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      Bowler
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      O
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      M
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      R
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      W
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      Econ
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      Wd
                    </th>
                    <th scope="col" className="py-2 pl-2 text-right font-semibold">
                      Nb
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {active.bowling.map((row, index) => (
                    <tr key={`${row.name}-${index}`} className="border-b border-border/35 last:border-0">
                      <td className="py-2.5 pr-3 font-semibold">{row.name}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{oversLabel(row.overs)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-muted">{row.maidens}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{row.runs}</td>
                      <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-primary">
                        {row.wickets}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-muted">
                        {formatDecimal(row.economy)}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-muted">{row.wides}</td>
                      <td className="py-2.5 pl-2 text-right tabular-nums text-muted">{row.no_balls}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-muted">Bowling figures are not available for this innings yet.</p>
          )}
        </div>
      </div>
    </section>
  )
}

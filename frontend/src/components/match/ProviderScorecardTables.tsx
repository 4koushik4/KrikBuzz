import type { ProviderScorecard } from '../../lib/types'
import { cn } from '../../lib/utils'

/** Read-only scorecard tables for a live-feed match, rendered from stored source data. */
export function ProviderScorecardTables({ scorecard }: { scorecard: ProviderScorecard }) {
  if (scorecard.innings.length === 0) return null

  return (
    <section className="panel overflow-hidden" aria-label="Scorecard">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 px-4 py-2.5 sm:px-5">
        <span className="eyebrow text-primary">Scorecard</span>
        <span className="rounded-full border border-border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">
          Data type · scorecard
        </span>
      </header>

      <div className="divide-y divide-border/60">
        {scorecard.innings.map((innings) => (
          <div key={innings.innings} className="space-y-4 px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-display text-2xl font-bold uppercase leading-none tracking-wide">
                {innings.team}
              </h3>
              <p className="font-display text-2xl font-extrabold leading-none tabular-nums">
                {innings.runs}
                <span className="mx-0.5 text-lg text-muted/70">/</span>
                {innings.wickets}
                <span className="ml-1.5 text-sm font-semibold text-muted">
                  {innings.overs ? `(${innings.overs} ov)` : ''}
                </span>
              </p>
            </div>

            {innings.batting.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-sm">
                  <caption className="sr-only">{innings.team} batting</caption>
                  <thead>
                    <tr className="border-b border-border/70 text-left text-[11px] uppercase tracking-wider text-muted">
                      <th scope="col" className="py-2 pr-3 font-semibold">Batter</th>
                      <th scope="col" className="px-2 py-2 text-right font-semibold">R</th>
                      <th scope="col" className="px-2 py-2 text-right font-semibold">B</th>
                      <th scope="col" className="px-2 py-2 text-right font-semibold">4s</th>
                      <th scope="col" className="px-2 py-2 text-right font-semibold">6s</th>
                      <th scope="col" className="py-2 pl-2 text-right font-semibold">SR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {innings.batting.map((row) => (
                      <tr key={row.name} className="border-b border-border/35 last:border-0">
                        <td className="py-2.5 pr-3">
                          <p className={cn('font-semibold', row.status === 'not-batted' && 'text-muted')}>
                            {row.name}
                          </p>
                          {row.dismissal ? (
                            <p className="text-[11px] text-muted">{row.dismissal}</p>
                          ) : row.status === 'not-out' ? (
                            <p className="text-[11px] text-primary">not out</p>
                          ) : null}
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold tabular-nums">{row.runs}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-muted">{row.balls}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-muted">{row.fours}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-muted">{row.sixes}</td>
                        <td className="py-2.5 pl-2 text-right tabular-nums text-muted">{row.strike_rate.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            <p className="text-xs text-muted">
              Extras {innings.extras.total}
              {innings.extras.total > 0
                ? ` (wd ${innings.extras.wides}, nb ${innings.extras.noballs}, b ${innings.extras.byes}, lb ${innings.extras.leg_byes})`
                : ''}{' '}
              · Run rate {innings.run_rate.toFixed(2)}
            </p>

            {innings.bowling.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-sm">
                  <caption className="sr-only">{innings.team} bowling</caption>
                  <thead>
                    <tr className="border-b border-border/70 text-left text-[11px] uppercase tracking-wider text-muted">
                      <th scope="col" className="py-2 pr-3 font-semibold">Bowler</th>
                      <th scope="col" className="px-2 py-2 text-right font-semibold">O</th>
                      <th scope="col" className="px-2 py-2 text-right font-semibold">M</th>
                      <th scope="col" className="px-2 py-2 text-right font-semibold">R</th>
                      <th scope="col" className="px-2 py-2 text-right font-semibold">W</th>
                      <th scope="col" className="py-2 pl-2 text-right font-semibold">Econ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {innings.bowling.map((row) => (
                      <tr key={row.name} className="border-b border-border/35 last:border-0">
                        <td className="py-2.5 pr-3 font-semibold">{row.name}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{row.overs}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-muted">{row.maidens}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{row.runs_conceded}</td>
                        <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-primary">{row.wickets}</td>
                        <td className="py-2.5 pl-2 text-right tabular-nums text-muted">{row.economy.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  )
}

import { cn } from '../../lib/utils'
import type { InningsCard } from '../../lib/types'

const TH = 'px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-muted'
const TD = 'px-3 py-2.5 text-right tabular-nums'

export function BattingCard({ card }: { card: InningsCard }) {
  const { score, batting, battingTeam } = card
  const batted = batting.filter((row) => row.status !== 'yet-to-bat')

  return (
    <section className="panel overflow-hidden" aria-label={`${battingTeam.name} batting`}>
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
        <h3 className="font-display text-2xl font-bold uppercase tracking-wide">Batting</h3>
        <span className="text-xs text-muted">
          {battingTeam.name} · {score.runs}/{score.wickets} in {score.overs} overs
        </span>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-y border-border/70">
              <th className="px-4 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-muted sm:px-5">Batter</th>
              <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-muted">How out</th>
              <th className={TH}>R</th>
              <th className={TH}>B</th>
              <th className={TH}>4s</th>
              <th className={TH}>6s</th>
              <th className={cn(TH, 'px-4 sm:px-5')}>SR</th>
            </tr>
          </thead>
          <tbody>
            {batted.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-sm text-muted">
                  No deliveries faced yet in this innings.
                </td>
              </tr>
            ) : (
              batted.map((row) => (
                <tr key={row.name} className="border-b border-border/40 last:border-0">
                  <td className="px-4 py-2.5 font-semibold sm:px-5">
                    {row.name}
                    {row.status === 'batting' ? <span className="ml-1 text-primary" aria-label="at the crease">*</span> : null}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-muted">
                    {row.out ? row.dismissal : row.status === 'batting' || row.status === 'not-out' ? 'not out' : ''}
                  </td>
                  <td className={cn(TD, 'font-semibold')}>{row.runs}</td>
                  <td className={TD}>{row.balls}</td>
                  <td className={TD}>{row.fours}</td>
                  <td className={TD}>{row.sixes}</td>
                  <td className={cn(TD, 'px-4 text-muted sm:px-5')}>{row.strikeRate.toFixed(1)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <footer className="flex flex-wrap gap-x-5 gap-y-1 border-t border-border/70 px-4 py-3 text-xs text-muted sm:px-5">
        <span>
          Extras <strong className="text-foreground">{score.extras.total}</strong> (wd {score.extras.wides}, nb {score.extras.noballs})
        </span>
        <span>
          Total <strong className="text-foreground">{score.runs}/{score.wickets}</strong> in {score.overs} overs
        </span>
        <span>
          RR <strong className="text-foreground">{score.runRate.toFixed(2)}</strong>
        </span>
      </footer>
    </section>
  )
}

export function BowlingCard({ card }: { card: InningsCard }) {
  const bowlers = card.bowling.filter((row) => row.legalBalls > 0 || row.runsConceded > 0)

  return (
    <section className="panel overflow-hidden" aria-label="Bowling figures">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
        <h3 className="font-display text-2xl font-bold uppercase tracking-wide">Bowling</h3>
        <span className="text-xs text-muted">{card.battingTeam.name} innings</span>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] text-sm">
          <thead>
            <tr className="border-y border-border/70">
              <th className="px-4 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-muted sm:px-5">Bowler</th>
              <th className={TH}>O</th>
              <th className={TH}>R</th>
              <th className={TH}>W</th>
              <th className={cn(TH, 'px-4 sm:px-5')}>Econ</th>
            </tr>
          </thead>
          <tbody>
            {bowlers.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-sm text-muted">
                  No overs bowled yet.
                </td>
              </tr>
            ) : (
              bowlers.map((row) => (
                <tr key={row.name} className="border-b border-border/40 last:border-0">
                  <td className="px-4 py-2.5 font-semibold sm:px-5">
                    {row.name}
                    {row.wides > 0 || row.noballs > 0 ? (
                      <span className="ml-2 text-xs font-normal text-muted">
                        wd {row.wides} · nb {row.noballs}
                      </span>
                    ) : null}
                  </td>
                  <td className={TD}>{row.overs}</td>
                  <td className={TD}>{row.runsConceded}</td>
                  <td className={cn(TD, 'font-semibold')}>{row.wickets}</td>
                  <td className={cn(TD, 'px-4 text-muted sm:px-5')}>{row.economy.toFixed(2)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}

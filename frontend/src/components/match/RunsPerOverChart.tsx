import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { MatchSnapshot } from '../../lib/types'

interface TooltipPayloadItem {
  payload?: { over: number; runs: number; balls: string[] }
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: TooltipPayloadItem[] }) {
  if (!active || !payload || payload.length === 0) return null
  const point = payload[0]?.payload
  if (!point) return null
  return (
    <div className="rounded-xl border border-border bg-surface px-3 py-2 text-xs shadow-lg">
      <p className="font-semibold text-foreground">Over {point.over + 1}</p>
      <p className="mt-0.5 text-muted">
        {point.runs} run{point.runs === 1 ? '' : 's'} · {point.balls.join(', ')}
      </p>
    </div>
  )
}

export function RunsPerOverChart({ snapshot }: { snapshot: MatchSnapshot }) {
  const data = snapshot.overAggregates
  if (data.length === 0) return null

  return (
    <section className="panel p-4 sm:p-5" aria-label="Runs per over">
      <header className="flex items-center justify-between gap-2">
        <div>
          <p className="eyebrow">Momentum</p>
          <h3 className="font-display text-2xl font-bold uppercase tracking-wide">Runs per over</h3>
        </div>
        <span className="text-xs text-muted">{snapshot.scorecard.battingTeam.name}</span>
      </header>
      <div className="mt-3 h-48 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -22 }} barCategoryGap="28%">
            <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 5" />
            <XAxis
              dataKey="over"
              tickFormatter={(over: number) => `Ov ${over + 1}`}
              tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
              axisLine={{ stroke: 'var(--color-border)' }}
              tickLine={false}
            />
            <YAxis
              allowDecimals={false}
              tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip cursor={{ fill: 'var(--color-surface-2)', opacity: 0.6 }} content={<ChartTooltip />} />
            <Bar dataKey="runs" fill="var(--color-primary)" radius={[6, 6, 0, 0]} maxBarSize={44} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-xs text-muted">Runs conceded per over in the current innings, extras included.</p>
    </section>
  )
}

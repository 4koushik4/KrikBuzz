import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { CricketMomentumPoint } from '../../lib/cricket-api'

interface TooltipPayloadItem {
  payload?: CricketMomentumPoint
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: TooltipPayloadItem[] }) {
  if (!active || !payload || payload.length === 0) return null
  const point = payload[0]?.payload
  if (!point) return null
  return (
    <div className="rounded-xl border border-border bg-surface px-3 py-2 text-xs shadow-lg">
      <p className="font-semibold text-foreground">{point.over}</p>
      <p className="mt-0.5 text-muted">
        {point.runs} run{point.runs === 1 ? '' : 's'}
      </p>
    </div>
  )
}

/** "Runs per over" momentum bar chart for the live-feed match. */
export function CricketMomentumChart({ momentum }: { momentum: CricketMomentumPoint[] }) {
  return (
    <section className="panel p-4 sm:p-5" aria-label="Runs per over">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="eyebrow">Momentum</p>
          <h3 className="font-display text-2xl font-bold uppercase tracking-wide">Runs per over</h3>
        </div>
        {momentum.length > 0 ? (
          <span className="text-xs text-muted">
            {momentum.length} over{momentum.length === 1 ? '' : 's'}
          </span>
        ) : null}
      </header>

      {momentum.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-border bg-surface-2/30 px-4 py-6 text-sm leading-relaxed text-muted text-pretty">
          Momentum data appears here once overs have been bowled. This fixture has no momentum points yet.
        </p>
      ) : (
        <div className="mt-3 h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={momentum} margin={{ top: 8, right: 4, bottom: 0, left: -22 }} barCategoryGap="28%">
              <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 5" />
              <XAxis
                dataKey="over"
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
      )}
      <p className="mt-2 text-xs text-muted">Runs scored per over across the most recent overs.</p>
    </section>
  )
}

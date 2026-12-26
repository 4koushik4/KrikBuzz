import { useState } from 'react'
import { BarChart3, LineChart as LineChartIcon } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { CricketMomentumPoint } from '../../lib/cricket-api'
import { cn } from '../../lib/utils'

type ChartMode = 'bar' | 'line'

interface TooltipPayloadItem {
  payload?: CricketMomentumPoint
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: TooltipPayloadItem[] }) {
  if (!active || !payload || payload.length === 0) return null
  const point = payload[0]?.payload
  if (!point) return null
  return (
    <div className="rounded-xl border border-border bg-surface px-3 py-2 text-xs shadow-sm">
      <p className="font-semibold text-foreground">{point.over}</p>
      <p className="mt-0.5 text-muted">
        {point.runs} run{point.runs === 1 ? '' : 's'}
      </p>
    </div>
  )
}

/** "Runs per over" momentum chart with Bar / Line toggle for live-feed matches. */
export function CricketMomentumChart({ momentum }: { momentum: CricketMomentumPoint[] }) {
  const [mode, setMode] = useState<ChartMode>('bar')

  return (
    <section className="panel p-4 sm:p-5" aria-label="Runs per over">
      <header className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <p className="eyebrow">Momentum</p>
          <h3 className="font-display text-2xl font-bold uppercase tracking-wide">Runs per over</h3>
        </div>
        <div className="flex items-center gap-2.5">
          {momentum.length > 0 ? (
            <span className="hidden text-xs text-muted sm:inline">
              {momentum.length} over{momentum.length === 1 ? '' : 's'}
            </span>
          ) : null}
          <div
            role="group"
            aria-label="Momentum chart type"
            className="inline-flex items-center rounded-xl border border-border bg-surface-2/80 p-0.5"
          >
            <button
              type="button"
              onClick={() => setMode('bar')}
              aria-pressed={mode === 'bar'}
              className={cn(
                'inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-colors',
                mode === 'bar' ? 'bg-primary text-primary-foreground shadow-xs' : 'text-muted hover:text-foreground',
              )}
            >
              <BarChart3 className="size-3.5" aria-hidden="true" />
              <span>Bar</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('line')}
              aria-pressed={mode === 'line'}
              className={cn(
                'inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-colors',
                mode === 'line' ? 'bg-primary text-primary-foreground shadow-xs' : 'text-muted hover:text-foreground',
              )}
            >
              <LineChartIcon className="size-3.5" aria-hidden="true" />
              <span>Line</span>
            </button>
          </div>
        </div>
      </header>

      {momentum.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-border bg-surface-2/30 px-4 py-6 text-sm leading-relaxed text-muted text-pretty">
          Momentum data appears here once overs have been bowled. This fixture has no momentum points yet.
        </p>
      ) : (
        <div className="mt-3 h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {mode === 'bar' ? (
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
            ) : (
              <LineChart data={momentum} margin={{ top: 10, right: 12, bottom: 0, left: -22 }}>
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
                <Tooltip cursor={{ stroke: 'var(--color-primary)', strokeDasharray: '3 3' }} content={<ChartTooltip />} />
                <Line
                  type="monotone"
                  dataKey="runs"
                  stroke="var(--color-primary-ink)"
                  strokeWidth={2.75}
                  dot={{ r: 3.5, fill: 'var(--color-primary)', stroke: '#ffffff', strokeWidth: 1.5 }}
                  activeDot={{ r: 5.5, fill: 'var(--color-primary)', stroke: '#ffffff', strokeWidth: 2 }}
                />
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
      <p className="mt-2 text-xs text-muted">Runs scored per over across the most recent overs.</p>
    </section>
  )
}

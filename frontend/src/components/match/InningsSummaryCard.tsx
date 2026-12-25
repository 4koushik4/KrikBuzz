import { NotebookPen } from 'lucide-react'
import type { InningsSummary } from '../../lib/types'
import { Badge } from '../ui/Badge'

export function InningsSummaryCard({ summary }: { summary: InningsSummary }) {
  return (
    <section className="panel p-4 sm:p-5" aria-label={`${summary.innings === 1 ? 'First' : 'Second'} innings recap`}>
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary/12 text-primary" aria-hidden="true">
            <NotebookPen className="size-4.5" />
          </span>
          <div>
            <p className="eyebrow">Innings recap</p>
            <h3 className="font-display text-2xl font-bold uppercase leading-tight tracking-wide">
              {summary.innings === 1 ? 'First innings' : 'Second innings'} report
            </h3>
          </div>
        </div>
        <Badge tone={summary.source === 'ai' ? 'primary' : 'default'}>
          {summary.source === 'ai' ? 'AI written' : 'Data report'}
        </Badge>
      </header>

      <p className="mt-3.5 text-sm leading-relaxed text-foreground/90 text-pretty">{summary.summary}</p>

      <ul className="mt-4 grid gap-2">
        {summary.highlights.map((highlight, index) => (
          <li key={index} className="flex gap-2.5 text-sm leading-relaxed text-muted">
            <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
            <span>{highlight}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

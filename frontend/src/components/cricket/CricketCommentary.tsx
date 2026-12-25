import type { CricketCommentaryItem } from '../../lib/cricket-api'
import { sanitizeCommentaryHtml } from '../../lib/cricket'
import { Badge } from '../ui/Badge'

type EventTone = 'default' | 'primary' | 'accent' | 'danger' | 'outline'

function eventTone(event: string): EventTone {
  const value = event.toUpperCase()
  if (value === 'SIX' || value === 'FOUR') return 'primary'
  if (value === 'FIFTY' || value === 'HUNDRED') return 'accent'
  if (value === 'WICKET' || value === 'OUT') return 'danger'
  if (value === 'BALL') return 'default'
  return 'outline'
}

function eventLabel(event: string): string {
  return event.trim() || 'BALL'
}

function overLabel(over: number | string | null): string | null {
  if (over === null || over === undefined) return null
  const text = String(over).trim()
  if (!text) return null
  return /^ov\b/i.test(text) ? text : `Ov ${text}`
}

function commentTime(timestamp: number | null): string | null {
  if (timestamp === null || !Number.isFinite(timestamp)) return null
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function CommentaryRow({ item }: { item: CricketCommentaryItem }) {
  const over = overLabel(item.over)
  const time = commentTime(item.timestamp)
  const safeHtml = sanitizeCommentaryHtml(item.text)
  const hasPairing = Boolean(item.bowler && item.batter)

  return (
    <li className="px-4 py-3.5 sm:px-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={eventTone(item.event)}>{eventLabel(item.event)}</Badge>
        {over ? (
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">{over}</span>
        ) : null}
        {item.team ? (
          <span className="rounded-full border border-border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">
            {item.team}
          </span>
        ) : null}
        {hasPairing ? (
          <span className="text-[11px] font-semibold text-muted">
            {item.bowler} to {item.batter}
          </span>
        ) : null}
        {time ? (
          <time className="ml-auto text-[10px] uppercase tracking-wide text-muted" dateTime={new Date(item.timestamp ?? 0).toISOString()}>
            {time}
          </time>
        ) : null}
      </div>
      <p
        className="mt-1.5 text-sm leading-relaxed text-foreground/90 text-pretty [&_b]:font-semibold [&_b]:text-foreground [&_i]:italic"
        dangerouslySetInnerHTML={{ __html: safeHtml }}
      />
    </li>
  )
}

/** Ball-by-ball commentary list with event badges and sanitized inline HTML. */
export function CricketCommentary({ commentary }: { commentary: CricketCommentaryItem[] }) {
  return (
    <section className="panel overflow-hidden" aria-label="Ball-by-ball commentary">
      <header className="flex items-center justify-between gap-2 px-4 py-3.5 sm:px-5">
        <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Commentary</h2>
        <Badge tone="outline">{commentary.length} recent</Badge>
      </header>
      {commentary.length === 0 ? (
        <p className="border-t border-border/70 px-4 py-6 text-sm leading-relaxed text-muted text-pretty sm:px-5">
          Ball-by-ball commentary will appear here as soon as the match gets under way.
        </p>
      ) : (
        <ol
          className="max-h-[560px] divide-y divide-border/60 overflow-y-auto border-t border-border/70"
          aria-label="Ball-by-ball commentary"
        >
          {commentary.map((item, index) => (
            <CommentaryRow key={`${item.timestamp ?? 'na'}-${index}`} item={item} />
          ))}
        </ol>
      )}
    </section>
  )
}

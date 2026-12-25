import { Link } from 'react-router-dom'
import { Bell } from 'lucide-react'
import { useMatches } from '../../hooks/useMatches'
import { useNow } from '../../hooks/useNow'
import { formatMatchTime, timeUntil } from '../../lib/provider'
import type { ProviderMatchSummary } from '../../lib/types'

/** Real, data-driven match alerts: live matches and the next upcoming fixture from the synced feed. */
export function NotificationBell() {
  const { data } = useMatches()
  const now = useNow(30_000)

  const providerMatches = (data?.matches ?? []).filter(
    (match): match is ProviderMatchSummary => match.kind === 'provider',
  )
  const live = providerMatches.filter((match) => match.status === 'live')
  const nextUp = providerMatches.find(
    (match) => match.status === 'upcoming' && match.startTime !== null && Date.parse(match.startTime) > now,
  )

  const hasAlert = live.length > 0 || Boolean(nextUp)

  return (
    <details className="relative">
      <summary
        aria-label="Match alerts"
        className="relative flex size-9 cursor-pointer list-none items-center justify-center rounded-full border border-border text-muted transition-colors hover:border-primary/50 hover:text-foreground [&::-webkit-details-marker]:hidden"
      >
        <Bell className="size-4" aria-hidden="true" />
        {hasAlert ? (
          <span className="absolute right-2 top-2 size-1.5 rounded-full bg-primary" aria-hidden="true" />
        ) : null}
      </summary>
      <div className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-border bg-surface p-3 shadow-xl">
        <p className="eyebrow px-1">Match alerts</p>
        {!hasAlert ? (
          <p className="mt-2 px-1 text-sm text-muted">No live or upcoming matches on the feed right now.</p>
        ) : null}
        {live.length > 0 ? (
          <Link
            to="/matches?status=live"
            className="mt-2 block rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary/15"
          >
            {live.length} match{live.length === 1 ? '' : 'es'} live right now
          </Link>
        ) : null}
        {nextUp && nextUp.startTime ? (
          <Link
            to={`/matches/${encodeURIComponent(nextUp.id)}`}
            className="mt-2 block rounded-xl bg-surface-2 px-3 py-2 text-sm transition-colors hover:bg-surface-2/70"
          >
            <span className="block truncate font-semibold">{nextUp.name}</span>
            <span className="text-xs text-muted">
              {formatMatchTime(nextUp.startTime, now)} · {timeUntil(nextUp.startTime, now)}
            </span>
          </Link>
        ) : null}
        <p className="mt-2 px-1 text-[11px] leading-relaxed text-muted">
          Alerts reflect the live match data synced by the backend.
        </p>
      </div>
    </details>
  )
}

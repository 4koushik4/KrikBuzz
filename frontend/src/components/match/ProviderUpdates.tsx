import type { ProviderUpdate } from '../../lib/types'
import { clockTime, cn, relativeTime } from '../../lib/utils'

/**
 * Snapshot timeline for provider matches. The feed reports score snapshots, not
 * deliveries, so every change the backend detects is listed here as-is.
 */
export function ProviderUpdates({ updates, statusText }: { updates: ProviderUpdate[]; statusText: string }) {
  return (
    <div>
      <p className="border-b border-border/60 px-4 py-3 text-xs leading-relaxed text-muted sm:px-5">
        Score snapshots synced for this match. Every detected change is listed below as a score
        snapshot; verified deliveries are stored separately and no deliveries are invented from a snapshot.
      </p>
      {updates.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted sm:px-5">
          No score changes have been synced yet. Current status: {statusText || 'awaiting the next provider update'}.
        </p>
      ) : (
        <ol className="divide-y divide-border/60" aria-label="Score snapshot updates">
          {updates.map((update, index) => (
            <li key={update.id} className={cn('flex gap-3 px-4 py-3.5 sm:px-5', index === 0 && 'animate-rise')}>
              <span
                className={cn(
                  'mt-1.5 size-2 shrink-0 rounded-full',
                  update.state === 'live' ? 'bg-primary' : update.state === 'completed' ? 'bg-accent' : 'bg-muted/50',
                )}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] text-muted tabular-nums">
                  {clockTime(update.at)} · {relativeTime(update.at)}
                </p>
                <p className="mt-0.5 text-sm font-semibold text-foreground">{update.scoreline}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">{update.statusText}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

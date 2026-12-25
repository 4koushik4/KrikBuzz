import { RefreshCw } from 'lucide-react'
import { useNow } from '../../hooks/useNow'
import { cn, relativeTime } from '../../lib/utils'

/** Freshness line for the deployed live data service (replaces the backend scraper status). */
export function LiveDataStatus({ updatedAt, className }: { updatedAt?: number; className?: string }) {
  const now = useNow(15_000)
  const updatedIso = updatedAt ? new Date(updatedAt).toISOString() : null

  return (
    <span className={cn('inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted', className)}>
      <span className="inline-flex items-center gap-1.5 font-semibold text-foreground/80">
        <RefreshCw className="size-3.5 text-primary" aria-hidden="true" />
        Live data service
      </span>
      <span>{updatedIso ? `updated ${relativeTime(updatedIso, now)}` : 'awaiting first update'}</span>
      <span className="text-muted/80">· refreshes every 30s while this tab is visible</span>
    </span>
  )
}

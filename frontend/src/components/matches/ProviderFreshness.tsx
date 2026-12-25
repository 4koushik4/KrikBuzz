import { RefreshCw, ShieldAlert, TriangleAlert } from 'lucide-react'
import { scraperStateLabel, timeUntil } from '../../lib/provider'
import type { ProviderMeta } from '../../lib/types'
import { cn, relativeTime } from '../../lib/utils'
import { useNow } from '../../hooks/useNow'

/**
 * Live data-service status: scraper health, last sync, discovered active
 * matches, next collection and delayed-data warnings.
 */
export function ProviderFreshness({ provider, className }: { provider: ProviderMeta; className?: string }) {
  const now = useNow(30_000)
  const scraper = provider.scraper

  if (!provider.configured) {
    return (
      <p className={cn('inline-flex items-center gap-2 text-xs font-semibold text-muted', className)}>
        <RefreshCw className="size-3.5" aria-hidden="true" />
        Live data service is not configured - only the always-on demo match is available.
      </p>
    )
  }

  const scraperTrouble = !scraper.reachable || scraper.state !== 'ok'
  const activeCount = scraper.activeMatches

  return (
    <div className={cn('flex flex-col gap-1.5 text-xs', className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="inline-flex flex-wrap items-center gap-1.5 font-semibold text-foreground/80">
          <RefreshCw
            className={cn('size-3.5', scraper.reachable && scraper.state === 'ok' ? 'text-primary' : 'text-accent')}
            aria-hidden="true"
          />
          Live data service
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide',
              scraper.reachable && scraper.state === 'ok'
                ? 'border-primary/40 bg-primary/10 text-primary'
                : 'border-accent/45 bg-accent/10 text-accent',
            )}
          >
            {!scraper.reachable ? (
              <ShieldAlert className="size-3" aria-hidden="true" />
            ) : null}
            {scraper.reachable ? `Scraper ${scraperStateLabel(scraper.state)}` : 'Scraper unreachable'}
          </span>
          <span className="font-normal text-muted">
            {scraper.lastSyncAt ? `· last sync ${relativeTime(scraper.lastSyncAt, now)}` : '· awaiting first sync'}
          </span>
        </span>
        {scraper.reachable ? (
          <span className="text-muted">
            {activeCount} active match{activeCount === 1 ? '' : 'es'} discovered
            {scraper.discovered.total > 0 ? ` · ${scraper.discovered.total} tracked` : ''}
          </span>
        ) : null}
        {provider.autoSync.enabled && scraper.nextSyncAt ? (
          <span className="text-muted">Next collection {timeUntil(scraper.nextSyncAt, now)}</span>
        ) : !provider.autoSync.enabled ? (
          <span className="text-muted">Automatic collection is off</span>
        ) : null}
      </div>

      {scraperTrouble ? (
        <p className="inline-flex items-start gap-1.5 font-semibold text-accent">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>
            {scraper.limitation ??
              (scraper.reachable
                ? 'Live data may be delayed while the data service recovers.'
                : 'Live data service is unreachable - showing the last stored matches and the always-on demo match.')}
          </span>
        </p>
      ) : provider.stale ? (
        <p className="inline-flex items-center gap-1 font-semibold text-accent">
          <TriangleAlert className="size-3.5" aria-hidden="true" />
          Data may be delayed - the last successful sync is older than expected.
        </p>
      ) : null}
    </div>
  )
}

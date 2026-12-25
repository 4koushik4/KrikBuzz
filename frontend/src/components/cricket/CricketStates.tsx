import { Loader2 } from 'lucide-react'
import { cn } from '../../lib/utils'

/** Shown when the free-tier live data service takes longer than 4s to answer (Render cold start). */
export function WakingUpNotice({ className }: { className?: string }) {
  return (
    <div
      role="status"
      className={cn(
        'panel flex items-start gap-2.5 border-accent/35 bg-accent/8 px-4 py-3 text-sm text-accent',
        className,
      )}
    >
      <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden="true" />
      <p className="leading-relaxed text-pretty">
        <span className="font-semibold">Waking up live server...</span> The free-tier live data service is starting
        from sleep - this can take up to a minute.
      </p>
    </div>
  )
}

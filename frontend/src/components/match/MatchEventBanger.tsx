import { useEffect, type CSSProperties } from 'react'
import { cn } from '../../lib/utils'

export type BangerKind = 'six' | 'four' | 'wicket'

export interface BangerEvent {
  id: string
  kind: BangerKind
  subtitle?: string
}

const BANGER_COPY: Record<
  BangerKind,
  {
    badge: string
    headline: string
    tag: string
    cardClass: string
    accentText: string
    ringColor: string
    particleColors: string[]
  }
> = {
  six: {
    badge: '6',
    headline: 'MAXIMUM!',
    tag: 'OUT OF THE PARK',
    cardClass: 'border-primary/80 bg-[#042413]/95 text-white shadow-[0_0_60px_rgba(0,230,118,0.55)]',
    accentText: 'text-[#00e676]',
    ringColor: 'border-[#00e676]',
    particleColors: ['#00e676', '#a7f3d0', '#fde047', '#ffffff'],
  },
  four: {
    badge: '4',
    headline: 'FOUR!',
    tag: 'CRACKING BOUNDARY',
    cardClass: 'border-sky-400/80 bg-[#041d2c]/95 text-white shadow-[0_0_55px_rgba(56,189,248,0.48)]',
    accentText: 'text-[#38bdf8]',
    ringColor: 'border-[#38bdf8]',
    particleColors: ['#38bdf8', '#00e676', '#e0f2fe', '#ffffff'],
  },
  wicket: {
    badge: 'W',
    headline: 'WICKET!',
    tag: 'BIG BREAKTHROUGH',
    cardClass: 'border-red-500/80 bg-[#2b0909]/95 text-white shadow-[0_0_60px_rgba(239,68,68,0.55)]',
    accentText: 'text-[#ff5252]',
    ringColor: 'border-[#ff5252]',
    particleColors: ['#ff5252', '#fbbf24', '#fecaca', '#ffffff'],
  },
}

const BURST_ANGLES = Array.from({ length: 16 }, (_, index) => (index / 16) * Math.PI * 2)

function WicketIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
      <rect x="17" y="18" width="5" height="40" rx="2" fill="currentColor" transform="rotate(-14 19 58)" />
      <rect x="30" y="16" width="5" height="42" rx="2" fill="currentColor" />
      <rect x="43" y="18" width="5" height="40" rx="2" fill="currentColor" transform="rotate(14 45 58)" />
      <rect x="14" y="9" width="16" height="4" rx="2" fill="#fbbf24" transform="rotate(-24 22 11)" />
      <rect x="35" y="7" width="16" height="4" rx="2" fill="#fbbf24" transform="rotate(28 43 9)" />
    </svg>
  )
}

/**
 * High-energy broadcast celebration ("banger") that flashes on screen whenever a
 * live delivery is a SIX, FOUR, or WICKET. Auto-dismisses after 2.8 seconds and
 * can be tapped to clear immediately.
 */
export function MatchEventBanger({
  event,
  onDismiss,
}: {
  event: BangerEvent | null
  onDismiss: () => void
}) {
  useEffect(() => {
    if (!event) return
    const timer = window.setTimeout(onDismiss, 2800)
    return () => window.clearTimeout(timer)
  }, [event, onDismiss])

  if (!event) return null
  const meta = BANGER_COPY[event.kind]

  return (
    <div
      key={event.id}
      role="status"
      aria-live="assertive"
      onClick={onDismiss}
      className="fixed inset-0 z-[70] flex cursor-pointer items-center justify-center p-4"
    >
      {/* Dim radial backdrop */}
      <div className="banger-backdrop pointer-events-none absolute inset-0 bg-black/35" aria-hidden="true" />

      {/* Shockwave rings */}
      <div className="pointer-events-none absolute flex items-center justify-center" aria-hidden="true">
        <span className={cn('banger-ring absolute size-40 rounded-full border-4 sm:size-56', meta.ringColor)} />
        <span
          className={cn('banger-ring absolute size-40 rounded-full border-2 sm:size-56', meta.ringColor)}
          style={{ animationDelay: '140ms' }}
        />
      </div>

      {/* Radial spark particles */}
      <div className="pointer-events-none absolute flex items-center justify-center" aria-hidden="true">
        {BURST_ANGLES.map((angle, idx) => {
          const distance = 115 + (idx % 3) * 38
          const tx = Math.cos(angle) * distance
          const ty = Math.sin(angle) * distance
          const color = meta.particleColors[idx % meta.particleColors.length]
          return (
            <span
              key={idx}
              className="banger-particle absolute size-2.5 rounded-full sm:size-3"
              style={
                {
                  backgroundColor: color,
                  '--tx': `${tx.toFixed(1)}px`,
                  '--ty': `${ty.toFixed(1)}px`,
                  animationDelay: `${(idx % 4) * 35}ms`,
                } as CSSProperties
              }
            />
          )
        })}
      </div>

      {/* Main celebration banner */}
      <div
        className={cn(
          'banger-card relative flex w-full max-w-xs flex-col items-center rounded-3xl border-2 px-6 py-7 text-center sm:max-w-sm sm:px-8 sm:py-8',
          meta.cardClass,
        )}
      >
        <span className={cn('text-[11px] font-bold uppercase tracking-[0.24em]', meta.accentText)}>
          {meta.tag}
        </span>

        <div className="mt-2 flex items-center justify-center gap-3">
          {event.kind === 'wicket' ? (
            <WicketIcon className={cn('size-16 sm:size-20', meta.accentText)} />
          ) : (
            <span
              className={cn(
                'font-display text-8xl font-extrabold leading-none tracking-tight sm:text-9xl',
                meta.accentText,
              )}
            >
              {meta.badge}
            </span>
          )}
        </div>

        <p className="mt-2 font-display text-4xl font-extrabold uppercase leading-none tracking-wide text-white sm:text-5xl">
          {meta.headline}
        </p>

        {event.subtitle ? (
          <p className="mt-2.5 line-clamp-2 max-w-[260px] text-xs font-medium text-white/80 sm:text-sm">
            {event.subtitle}
          </p>
        ) : null}

        <span className="mt-4 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/50">
          Tap to dismiss
        </span>
      </div>
    </div>
  )
}

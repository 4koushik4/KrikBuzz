import { Link } from 'react-router-dom'
import { ArrowRight, MessagesSquare, RefreshCw, Sparkles, Target, TriangleAlert } from 'lucide-react'
import { useCricketMatches, useSlowLoading } from '../../hooks/useCricket'
import { categorizeMatches } from '../../lib/match-sections'
import { cn, initials } from '../../lib/utils'
import { useLiveStore } from '../../store/live'
import { matchFeaturePath } from '../match/MatchToolkit'
import { WakingUpNotice } from '../cricket/CricketStates'
import { Button } from '../ui/Button'

export type LivePickerFeature = 'predictions' | 'chat' | 'ask'

const FEATURE_META: Record<LivePickerFeature, { action: string; icon: typeof Target }> = {
  predictions: { action: 'Predict', icon: Target },
  chat: { action: 'Join room', icon: MessagesSquare },
  ask: { action: 'Ask AI', icon: Sparkles },
}

interface LiveMatchPickerProps {
  feature: LivePickerFeature
  onSelect?: (matchId: string) => void
  compact?: boolean
}

function TeamBadge({ code, name }: { code: string; name: string }) {
  const label = code && code !== '?' ? code.slice(0, 4) : initials(name)
  return (
    <span
      aria-hidden="true"
      className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-[10px] font-bold uppercase text-foreground/80"
    >
      {label}
    </span>
  )
}

/**
 * Shared live-match directory listing the always-live Demo match plus every
 * currently live match from the public cricket feed. Used by /predict, /chat,
 * and the AI Chat launcher sheet.
 */
export function LiveMatchPicker({ feature, onSelect, compact = false }: LiveMatchPickerProps) {
  const snapshot = useLiveStore((state) => state.snapshot)
  const { data, isLoading, isError, error, refetch, isFetching } = useCricketMatches()
  const wakeNotice = useSlowLoading(isLoading || (isError && isFetching))

  const liveMatches = categorizeMatches(data).live
  const meta = FEATURE_META[feature]
  const ActionIcon = meta.icon

  const demoScore = snapshot
    ? `${snapshot.scorecard.score.runs}/${snapshot.scorecard.score.wickets} (${snapshot.scorecard.score.overs} ov)`
    : 'Always live · T6 simulator'
  const demoTeamA = snapshot?.match.teamA ?? 'Mumbai Mavericks'
  const demoTeamB = snapshot?.match.teamB ?? 'Chennai Chargers'
  const demoShortA = snapshot?.match.teamAShort ?? 'MM'
  const demoShortB = snapshot?.match.teamBShort ?? 'CC'

  const gridClass = compact
    ? 'flex flex-col gap-2.5'
    : 'grid min-w-0 grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3'

  return (
    <div className="space-y-4">
      <div className={gridClass}>
        <Link
          to={matchFeaturePath('demo', feature)}
          onClick={() => onSelect?.('demo')}
          className={cn(
            'neon-card group flex w-full min-w-0 max-w-full flex-col gap-3 overflow-hidden transition-all duration-150 hover:border-primary focus-visible:border-primary',
            compact ? 'p-3.5' : 'min-h-36 p-4',
          )}
        >
          <header className="flex min-w-0 items-center justify-between gap-2 text-xs">
            <span className="inline-flex shrink-0 items-center gap-1.5 font-bold uppercase tracking-wider text-primary">
              <span className="size-1.5 animate-pulse-live rounded-full bg-primary" aria-hidden="true" />
              Live demo
            </span>
            <span className="min-w-0 truncate text-muted tabular-nums">{demoScore}</span>
          </header>

          <div className={cn('min-w-0', compact ? 'flex items-center gap-2.5' : 'space-y-2')}>
            <div className="flex min-w-0 items-center gap-2">
              <TeamBadge code={demoShortA} name={demoTeamA} />
              <span className="min-w-0 truncate text-sm font-semibold text-foreground">{demoTeamA}</span>
            </div>
            {compact ? <span className="shrink-0 text-xs font-medium text-muted">vs</span> : null}
            <div className="flex min-w-0 items-center gap-2">
              <TeamBadge code={demoShortB} name={demoTeamB} />
              <span className="min-w-0 truncate text-sm font-semibold text-foreground">{demoTeamB}</span>
            </div>
          </div>

          <footer className="mt-auto flex min-w-0 items-center justify-between gap-2 border-t border-border/70 pt-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-primary">
              <ActionIcon className="size-3.5 shrink-0" aria-hidden="true" />
              {meta.action}
            </span>
            <ArrowRight className="size-4 shrink-0 text-primary transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </footer>
        </Link>

        {isLoading
          ? Array.from({ length: compact ? 2 : 3 }).map((_, index) => (
              <div key={index} className={cn('panel animate-pulse', compact ? 'h-24' : 'h-36')} />
            ))
          : liveMatches.map((match) => {
              const statusLabel =
                match.statusText && match.statusText.toLowerCase() !== 'live' ? match.statusText : 'Live now'
              return (
                <Link
                  key={match.id}
                  to={matchFeaturePath(match.id, feature)}
                  onClick={() => onSelect?.(match.id)}
                  className={cn(
                    'panel group flex w-full min-w-0 max-w-full flex-col gap-3 overflow-hidden border-primary/35 transition-all duration-150 hover:border-primary focus-visible:border-primary',
                    compact ? 'p-3.5' : 'min-h-36 p-4',
                  )}
                >
                  <header className="flex min-w-0 items-center gap-2 text-xs">
                    <span className="inline-flex shrink-0 items-center gap-1.5 font-bold uppercase tracking-wider text-primary">
                      <span className="size-1.5 animate-pulse-live rounded-full bg-primary" aria-hidden="true" />
                      Live
                    </span>
                    {match.descriptor ? (
                      <>
                        <span className="shrink-0 text-border" aria-hidden="true">·</span>
                        <span className="min-w-0 truncate text-muted">{match.descriptor}</span>
                      </>
                    ) : null}
                  </header>

                  <div className={cn('min-w-0', compact ? 'flex items-center gap-2.5' : 'space-y-2')}>
                    <div className="flex min-w-0 items-center gap-2">
                      <TeamBadge code={match.teamAShort} name={match.teamA} />
                      <span className="min-w-0 truncate text-sm font-semibold text-foreground">{match.teamA}</span>
                    </div>
                    {compact ? <span className="shrink-0 text-xs font-medium text-muted">vs</span> : null}
                    <div className="flex min-w-0 items-center gap-2">
                      <TeamBadge code={match.teamBShort} name={match.teamB} />
                      <span className="min-w-0 truncate text-sm font-semibold text-foreground">{match.teamB}</span>
                    </div>
                  </div>

                  <footer className="mt-auto flex min-w-0 items-center justify-between gap-2 border-t border-border/70 pt-2.5 text-xs">
                    <span className="min-w-0 truncate font-semibold text-primary">{statusLabel}</span>
                    <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-foreground group-hover:text-primary">
                      {meta.action}
                      <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                  </footer>
                </Link>
              )
            })}
      </div>

      {isLoading && wakeNotice ? <WakingUpNotice /> : null}

      {isError && !data ? (
        <div className="panel flex flex-wrap items-center justify-between gap-3 p-4" role="alert">
          <div className="flex items-start gap-2.5">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-foreground">Live feed unavailable</p>
              <p className="mt-0.5 text-xs text-muted">
                {error instanceof Error ? error.message : 'Demo match above is still open.'}
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" loading={isFetching} onClick={() => void refetch()}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : !isLoading && liveMatches.length === 0 ? (
        <p className="text-xs text-muted">
          No real-world matches are live right now. The Demo Live match above is open 24/7.
        </p>
      ) : null}
    </div>
  )
}

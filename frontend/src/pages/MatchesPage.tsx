import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Activity, CalendarClock, History, LayoutGrid, RefreshCw, Search, TriangleAlert, X } from 'lucide-react'
import { WakingUpNotice } from '../components/cricket/CricketStates'
import { CricketMatchCard } from '../components/matches/CricketMatchCard'
import { LiveDataStatus } from '../components/matches/LiveDataStatus'
import { DemoMatchCard } from '../components/matches/MatchCard'
import { Button, buttonStyles } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { useCricketMatches, useSlowLoading } from '../hooks/useCricket'
import { useMatches } from '../hooks/useMatches'
import { useTitle } from '../hooks/useTitle'
import type { CricketCardModel } from '../lib/cricket'
import { localDemoSummary, summaryFromSnapshot } from '../lib/demo-sim'
import { categorizeMatches } from '../lib/match-sections'
import type { MatchSummary } from '../lib/types'
import { cn } from '../lib/utils'
import { useLiveStore } from '../store/live'

type FilterValue = 'all' | 'live' | 'upcoming' | 'results'

const PAGE_SIZE = 12
const SECTION_PREVIEW = 6

const FILTERS: Array<{ value: FilterValue; label: string; icon: typeof Activity }> = [
  { value: 'all', label: 'All', icon: LayoutGrid },
  { value: 'live', label: 'Live', icon: Activity },
  { value: 'upcoming', label: 'Upcoming', icon: CalendarClock },
  { value: 'results', label: 'Results', icon: History },
]

function normalizeFilter(value: string | null): FilterValue {
  if (value === 'live' || value === 'upcoming') return value
  if (value === 'results' || value === 'completed' || value === 'recent') return 'results'
  return 'all'
}

function matchesQuery(match: CricketCardModel, query: string): boolean {
  if (!query) return true
  const haystack = [match.title, match.teamA, match.teamB, match.statusText ?? '', match.descriptor ?? '']
  return haystack.some((text) => text.toLowerCase().includes(query))
}

function emptyStateMessage(filter: FilterValue, query: string, searchInput: string): string {
  if (query) {
    return `Nothing matches "${searchInput.trim()}" in this view. Try another team or clear the search.`
  }
  if (filter === 'live') return 'No live matches right now. The demo match is always available on the Live tab.'
  if (filter === 'upcoming') return 'No upcoming fixtures are scheduled right now.'
  if (filter === 'results') return 'No completed or live matches to show in Results right now.'
  return 'No matches in this view right now.'
}

function SectionHeading({
  eyebrow,
  title,
  count,
  action,
}: {
  eyebrow: string
  title: string
  count?: number
  action?: { to: string; label: string }
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="eyebrow text-primary">{eyebrow}</p>
        <h2 className="mt-1 flex items-baseline gap-2.5 font-display text-3xl font-extrabold uppercase leading-none tracking-tight sm:text-4xl">
          {title}
          {count !== undefined ? (
            <span className="font-sans text-sm font-semibold tracking-normal text-muted tabular-nums">{count}</span>
          ) : null}
        </h2>
      </div>
      {action ? (
        <Link to={action.to} className={buttonStyles('outline', 'sm')}>
          {action.label}
        </Link>
      ) : null}
    </div>
  )
}

function SkeletonGrid() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading matches">
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className="panel space-y-4 p-5">
          <div className="h-4 w-32 animate-pulse rounded bg-surface-2" />
          <div className="h-8 w-full animate-pulse rounded-lg bg-surface-2" />
          <div className="h-8 w-full animate-pulse rounded-lg bg-surface-2" />
          <div className="h-3 w-2/3 animate-pulse rounded bg-surface-2" />
        </div>
      ))}
    </div>
  )
}

/** The permanent demo match, shown even while real-world data is loading or unavailable. */
function PermanentDemoSection({ show, demo }: { show: boolean; demo: MatchSummary }) {
  if (!show) return null
  return (
    <section className="space-y-4" aria-label="Live matches">
      <SectionHeading eyebrow="Always on" title="Live now" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <DemoMatchCard match={demo} />
      </div>
    </section>
  )
}

function ShowMoreButton({ onClick }: { onClick: () => void }) {
  return (
    <div className="flex justify-center">
      <Button variant="outline" size="sm" onClick={onClick}>
        Show more matches
      </Button>
    </div>
  )
}

export function MatchesPage() {
  useTitle('Live matches, fixtures & results')
  const [searchParams, setSearchParams] = useSearchParams()
  const filter = normalizeFilter(searchParams.get('status'))
  const initialQuery = searchParams.get('q') ?? ''
  const [searchInput, setSearchInput] = useState(initialQuery)
  const [query, setQuery] = useState(initialQuery.trim().toLowerCase())
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  const { data, isLoading, isError, error, refetch, isFetching, dataUpdatedAt } = useCricketMatches()
  // The permanent demo match updates from the app's simulator backend when present.
  const { data: legacyData } = useMatches()
  const wakeNotice = useSlowLoading(isLoading || (isError && isFetching))

  // Debounce the team search, then reflect it in the URL so results are shareable.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmed = searchInput.trim()
      setQuery(trimmed.toLowerCase())
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous)
          if (trimmed) next.set('q', trimmed)
          else next.delete('q')
          return next
        },
        { replace: true },
      )
    }, 300)
    return () => window.clearTimeout(timer)
  }, [searchInput, setSearchParams])

  useEffect(() => {
    setVisibleCount(PAGE_SIZE)
  }, [filter, query])

  function setFilter(value: FilterValue) {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        if (value === 'all') next.delete('status')
        else next.set('status', value)
        return next
      },
      { replace: false },
    )
  }

  // The demo match is permanent: the ticking live snapshot drives the card when
  // present, and the browser simulator covers the first paint / offline backend.
  const liveSnapshot = useLiveStore((state) => state.snapshot)
  const demo = useMemo(() => {
    if (liveSnapshot && liveSnapshot.match.id === 'demo') return summaryFromSnapshot(liveSnapshot)
    return legacyData?.matches.find((match): match is MatchSummary => match.kind === 'demo') ?? localDemoSummary()
  }, [liveSnapshot, legacyData])

  // Every match is filed strictly from its own category tag + derived state, and
  // deduplicated by match_id, so previews and results never leak into Live.
  const collections = useMemo(() => categorizeMatches(data), [data])
  const { counts } = collections

  const filtered = useMemo(
    () => ({
      live: collections.live.filter((match) => matchesQuery(match, query)),
      upcoming: collections.upcoming.filter((match) => matchesQuery(match, query)),
      completed: collections.completed.filter((match) => matchesQuery(match, query)),
      results: collections.results.filter((match) => matchesQuery(match, query)),
    }),
    [collections, query],
  )

  const showLive = filter === 'all' || filter === 'live'
  const showDemo = showLive
  const showUpcoming = filter === 'all' || filter === 'upcoming'
  const showResults = filter === 'all' || filter === 'results'

  // The Results tab lists live and completed matches together; the combined All
  // view keeps live cards in the Live section only so nothing appears twice.
  const resultsPool = filter === 'results' ? filtered.results : filtered.completed

  const liveVisible = filter === 'all' ? filtered.live.slice(0, SECTION_PREVIEW) : filtered.live.slice(0, visibleCount)
  const upcomingVisible =
    filter === 'all' ? filtered.upcoming.slice(0, SECTION_PREVIEW) : filtered.upcoming.slice(0, visibleCount)
  const resultsVisible =
    filter === 'all' ? resultsPool.slice(0, SECTION_PREVIEW) : resultsPool.slice(0, visibleCount)

  const hasResults =
    (showLive && (showDemo || filtered.live.length > 0)) ||
    (showUpcoming && filtered.upcoming.length > 0) ||
    (showResults && resultsPool.length > 0)

  const liveAction =
    filter === 'all' && collections.live.length > SECTION_PREVIEW
      ? { to: '/matches?status=live', label: 'All live' }
      : undefined
  const upcomingAction =
    filter === 'all' && collections.upcoming.length > SECTION_PREVIEW
      ? { to: '/matches?status=upcoming', label: 'All fixtures' }
      : undefined
  const resultsAction =
    filter === 'all' && collections.completed.length > SECTION_PREVIEW
      ? { to: '/matches?status=results', label: 'All results' }
      : undefined

  return (
    <div className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow text-primary">Match directory</p>
          <h1 className="mt-1 font-display text-4xl font-extrabold uppercase leading-[0.95] tracking-tight text-balance sm:text-5xl">
            Live matches, fixtures &amp; results
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted text-pretty">
            Real-world matches synced through our live data service, plus the permanent ball-by-ball demo
            match that never goes offline.
          </p>
        </div>
        <Link to="/live" className={buttonStyles('outline', 'sm')}>
          <Activity className="size-4" aria-hidden="true" />
          Demo match centre
        </Link>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        {data ? (
          <LiveDataStatus updatedAt={dataUpdatedAt} />
        ) : (
          <span className="text-xs text-muted">
            {isError ? 'Live data service unavailable' : 'Connecting to the live data service...'}
          </span>
        )}
        {isFetching && !isLoading ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-muted" role="status">
            <RefreshCw className="size-3 animate-spin" aria-hidden="true" />
            Refreshing
          </span>
        ) : null}
      </div>

      <div className="panel flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter matches by status">
          {FILTERS.map((item) => {
            const active = filter === item.value
            const Icon = item.icon
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(item.value)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors',
                  active ? 'bg-primary text-primary-foreground' : 'bg-surface-2 text-muted hover:text-foreground',
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
                {item.label}
                <span className={cn('text-xs tabular-nums', active ? 'text-primary-foreground/80' : 'text-muted')}>
                  {counts[item.value]}
                </span>
              </button>
            )
          })}
        </div>

        <div className="relative sm:w-72">
          <label htmlFor="match-search" className="sr-only">
            Search matches by team or competition
          </label>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <Input
            id="match-search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search teams or competitions"
            autoComplete="off"
            maxLength={80}
            className="w-full pl-10 pr-10"
          />
          {searchInput ? (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-10">
          <PermanentDemoSection show={showLive} demo={demo} />
          <div className="space-y-4">
            {wakeNotice ? <WakingUpNotice /> : null}
            <SkeletonGrid />
          </div>
        </div>
      ) : isError && !data ? (
        <div className="space-y-10">
          <PermanentDemoSection show={showLive} demo={demo} />
          <div className="space-y-4">
            {wakeNotice && isFetching ? <WakingUpNotice /> : null}
            <div className="panel flex items-start gap-3 border-danger/40 p-5" role="alert">
              <TriangleAlert className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
              <div>
                <p className="font-semibold">We couldn&apos;t load the match directory</p>
                <p className="mt-0.5 text-sm text-muted">
                  {error instanceof Error ? error.message : 'Please try again in a moment.'}
                </p>
                <Button variant="outline" size="sm" className="mt-3" loading={isFetching} onClick={() => void refetch()}>
                  <RefreshCw className="size-4" aria-hidden="true" />
                  Retry
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : !data ? (
        <div className="space-y-10">
          <PermanentDemoSection show={showLive} demo={demo} />
          <div className="space-y-4">
            {wakeNotice ? <WakingUpNotice /> : null}
            <SkeletonGrid />
          </div>
        </div>
      ) : !hasResults ? (
        <div className="panel flex flex-col items-center gap-3 px-6 py-14 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-surface-2 text-muted" aria-hidden="true">
            <Search className="size-5" />
          </span>
          <h2 className="font-display text-3xl font-extrabold uppercase tracking-tight">No matches found</h2>
          <p className="max-w-md text-sm text-muted">{emptyStateMessage(filter, query, searchInput)}</p>
          <div className="mt-1 flex flex-wrap justify-center gap-2">
            {query ? (
              <Button variant="outline" size="sm" onClick={() => setSearchInput('')}>
                Clear search
              </Button>
            ) : null}
            <Link to="/live" className={buttonStyles('primary', 'sm')}>
              Open demo match
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-10">
          {showLive && (showDemo || filtered.live.length > 0) ? (
            <section className="space-y-4" aria-label="Live matches">
              <SectionHeading
                eyebrow="On right now"
                title="Live now"
                count={filtered.live.length}
                action={liveAction}
              />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {showDemo && demo ? <DemoMatchCard match={demo} /> : null}
                {liveVisible.map((match) => (
                  <CricketMatchCard key={match.id} match={match} />
                ))}
              </div>
              {filtered.live.length === 0 ? (
                <p className="text-sm text-muted">
                  {query
                    ? 'No live matches match your search - the demo match above runs 24/7.'
                    : 'No real-world match is live at this moment. The demo match above runs 24/7.'}
                </p>
              ) : null}
              {filter === 'live' && filtered.live.length > visibleCount ? (
                <ShowMoreButton onClick={() => setVisibleCount((count) => count + PAGE_SIZE)} />
              ) : null}
            </section>
          ) : null}

          {showUpcoming && filtered.upcoming.length > 0 ? (
            <section className="space-y-4" aria-label="Upcoming matches">
              <SectionHeading
                eyebrow="Next on the calendar"
                title="Upcoming"
                count={filtered.upcoming.length}
                action={upcomingAction}
              />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {upcomingVisible.map((match) => (
                  <CricketMatchCard key={match.id} match={match} />
                ))}
              </div>
              {filter === 'upcoming' && filtered.upcoming.length > visibleCount ? (
                <ShowMoreButton onClick={() => setVisibleCount((count) => count + PAGE_SIZE)} />
              ) : null}
            </section>
          ) : null}

          {showResults && resultsPool.length > 0 ? (
            <section className="space-y-4" aria-label={filter === 'results' ? 'Match results' : 'Recent results'}>
              <SectionHeading
                eyebrow={filter === 'results' ? 'Completed & live' : 'Fresh off the pitch'}
                title={filter === 'results' ? 'Results' : 'Recent'}
                count={resultsPool.length}
                action={resultsAction}
              />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {resultsVisible.map((match) => (
                  <CricketMatchCard key={match.id} match={match} showOutcome={filter === 'results'} />
                ))}
              </div>
              {filter === 'results' && resultsPool.length > visibleCount ? (
                <ShowMoreButton onClick={() => setVisibleCount((count) => count + PAGE_SIZE)} />
              ) : null}
            </section>
          ) : null}
        </div>
      )}
    </div>
  )
}

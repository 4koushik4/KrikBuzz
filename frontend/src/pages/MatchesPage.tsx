import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { RefreshCw, Search, TriangleAlert, X } from 'lucide-react'
import { WakingUpNotice } from '../components/cricket/CricketStates'
import { CricketMatchCard } from '../components/matches/CricketMatchCard'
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

const FILTERS: Array<{ value: FilterValue; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'live', label: 'Live' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'results', label: 'Results' },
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

function SectionHeading({
  title,
  count,
  action,
}: {
  title: string
  count?: number
  action?: { to: string; label: string }
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="flex items-baseline gap-2 font-display text-2xl font-extrabold uppercase leading-none tracking-tight text-foreground sm:text-3xl">
        {title}
        {count !== undefined ? (
          <span className="font-sans text-sm font-semibold tracking-normal text-muted tabular-nums">{count}</span>
        ) : null}
      </h2>
      {action ? (
        <Link to={action.to} className="whitespace-nowrap text-sm font-semibold text-primary hover:underline">
          {action.label}
        </Link>
      ) : null}
    </div>
  )
}

function SkeletonGrid() {
  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading matches">
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className="panel space-y-3 p-4">
          <div className="h-3.5 w-28 animate-pulse rounded bg-surface-2" />
          <div className="h-7 w-full animate-pulse rounded-lg bg-surface-2" />
          <div className="h-7 w-full animate-pulse rounded-lg bg-surface-2" />
          <div className="h-3 w-2/3 animate-pulse rounded bg-surface-2" />
        </div>
      ))}
    </div>
  )
}

function PermanentDemoSection({ show, demo }: { show: boolean; demo: MatchSummary }) {
  if (!show) return null
  return (
    <section className="space-y-3.5" aria-label="Live matches">
      <SectionHeading title="Live now" />
      <div className="grid min-w-0 grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        <DemoMatchCard match={demo} />
      </div>
    </section>
  )
}

function ShowMoreButton({ onClick }: { onClick: () => void }) {
  return (
    <div className="flex justify-center">
      <Button variant="outline" size="sm" onClick={onClick}>
        Show more
      </Button>
    </div>
  )
}

export function MatchesPage() {
  useTitle('Matches')
  const [searchParams, setSearchParams] = useSearchParams()
  const filter = normalizeFilter(searchParams.get('status'))
  const initialQuery = searchParams.get('q') ?? ''
  const [searchInput, setSearchInput] = useState(initialQuery)
  const [query, setQuery] = useState(initialQuery.trim().toLowerCase())
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  const { data, isLoading, isError, error, refetch, isFetching } = useCricketMatches()
  const { data: legacyData } = useMatches()
  const wakeNotice = useSlowLoading(isLoading || (isError && isFetching))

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

  const liveSnapshot = useLiveStore((state) => state.snapshot)
  const demo = useMemo(() => {
    if (liveSnapshot && liveSnapshot.match.id === 'demo') return summaryFromSnapshot(liveSnapshot)
    return legacyData?.matches.find((match): match is MatchSummary => match.kind === 'demo') ?? localDemoSummary()
  }, [liveSnapshot, legacyData])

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
  const showUpcoming = filter === 'all' || filter === 'upcoming'
  const showResults = filter === 'all' || filter === 'results'
  const resultsPool = filter === 'results' ? filtered.results : filtered.completed

  const liveVisible = filter === 'all' ? filtered.live.slice(0, SECTION_PREVIEW) : filtered.live.slice(0, visibleCount)
  const upcomingVisible =
    filter === 'all' ? filtered.upcoming.slice(0, SECTION_PREVIEW) : filtered.upcoming.slice(0, visibleCount)
  const resultsVisible =
    filter === 'all' ? resultsPool.slice(0, SECTION_PREVIEW) : resultsPool.slice(0, visibleCount)

  const hasResults =
    (showLive && (showLive || filtered.live.length > 0)) ||
    (showUpcoming && filtered.upcoming.length > 0) ||
    (showResults && resultsPool.length > 0)

  return (
    <div className="space-y-5 sm:space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="font-display text-4xl font-extrabold uppercase leading-none tracking-tight text-foreground sm:text-5xl">
            Matches
          </h1>
          {isFetching && !isLoading ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted" role="status">
              <RefreshCw className="size-3 animate-spin" aria-hidden="true" />
              Updating
            </span>
          ) : null}
        </div>
        <Link to="/live" className={buttonStyles('outline', 'sm')}>
          Open live demo
        </Link>
      </header>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="flex flex-nowrap gap-1 overflow-x-auto rounded-xl border border-border bg-surface-2/80 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="group"
          aria-label="Filter matches by status"
        >
          {FILTERS.map((item) => {
            const active = filter === item.value
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(item.value)}
                className={cn(
                  'inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 text-sm font-semibold transition-all sm:min-h-9',
                  active ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted hover:text-foreground',
                )}
              >
                {item.label}
                <span className={cn('text-xs tabular-nums', active ? 'text-primary-foreground/75' : 'text-muted')}>
                  {counts[item.value]}
                </span>
              </button>
            )
          })}
        </div>

        <div className="relative sm:w-64">
          <label htmlFor="match-search" className="sr-only">
            Search matches
          </label>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <Input
            id="match-search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search teams…"
            autoComplete="off"
            maxLength={80}
            className="pl-10 pr-10"
          />
          {searchInput ? (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {isLoading || !data ? (
        <div className="space-y-8">
          <PermanentDemoSection show={showLive} demo={demo} />
          <div className="space-y-3">
            {wakeNotice && (!isError || isFetching) ? <WakingUpNotice /> : null}
            {isError && !data ? (
              <div className="panel flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5" role="alert">
                <div className="flex items-start gap-3">
                  <TriangleAlert className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold">Live directory unavailable</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {error instanceof Error ? error.message : 'Please try again in a moment.'}
                    </p>
                  </div>
                </div>
                <Button variant="outline" size="sm" loading={isFetching} onClick={() => void refetch()}>
                  <RefreshCw className="size-4" aria-hidden="true" />
                  Retry
                </Button>
              </div>
            ) : (
              <SkeletonGrid />
            )}
          </div>
        </div>
      ) : !hasResults ? (
        <div className="panel flex flex-col items-center gap-3 px-6 py-12 text-center">
          <h2 className="font-display text-2xl font-extrabold uppercase tracking-tight">No matches found</h2>
          <p className="max-w-sm text-sm text-muted">
            {query ? `No results for "${searchInput.trim()}".` : 'No fixtures in this view right now.'}
          </p>
          <div className="flex gap-2">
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
        <div className="space-y-8">
          {showLive ? (
            <section className="space-y-3.5" aria-label="Live matches">
              <SectionHeading
                title="Live now"
                count={filtered.live.length}
                action={filter === 'all' && collections.live.length > SECTION_PREVIEW ? { to: '/matches?status=live', label: 'All live' } : undefined}
              />
              <div className="grid min-w-0 grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {demo ? <DemoMatchCard match={demo} /> : null}
                {liveVisible.map((match) => (
                  <CricketMatchCard key={match.id} match={match} />
                ))}
              </div>
              {filter === 'live' && filtered.live.length > visibleCount ? (
                <ShowMoreButton onClick={() => setVisibleCount((count) => count + PAGE_SIZE)} />
              ) : null}
            </section>
          ) : null}

          {showUpcoming && filtered.upcoming.length > 0 ? (
            <section className="space-y-3.5" aria-label="Upcoming matches">
              <SectionHeading
                title="Upcoming"
                count={filtered.upcoming.length}
                action={
                  filter === 'all' && collections.upcoming.length > SECTION_PREVIEW
                    ? { to: '/matches?status=upcoming', label: 'All fixtures' }
                    : undefined
                }
              />
              <div className="grid min-w-0 grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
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
            <section className="space-y-3.5" aria-label="Match results">
              <SectionHeading
                title={filter === 'results' ? 'Results' : 'Recent'}
                count={resultsPool.length}
                action={
                  filter === 'all' && collections.completed.length > SECTION_PREVIEW
                    ? { to: '/matches?status=results', label: 'All results' }
                    : undefined
                }
              />
              <div className="grid min-w-0 grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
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

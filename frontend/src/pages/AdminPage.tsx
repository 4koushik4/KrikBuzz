import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bot,
  CheckCircle2,
  Database,
  History,
  RefreshCw,
  Search,
  ShieldAlert,
  TriangleAlert,
  Users,
  Radio,
} from 'lucide-react'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { useNow } from '../hooks/useNow'
import { useTitle } from '../hooks/useTitle'
import { ApiError, api } from '../lib/api'
import { scraperStateLabel, timeUntil } from '../lib/provider'
import type { AdminMatchRow, AdminOverview, AdminSyncRun, AdminUser, Role } from '../lib/types'
import { cn, relativeTime } from '../lib/utils'

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error && error.message) return error.message
  return fallback
}

function StatTile({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string
  value: string
  hint?: string
  tone?: 'default' | 'primary' | 'accent' | 'danger'
}) {
  const toneClass =
    tone === 'primary' ? 'text-primary' : tone === 'accent' ? 'text-accent' : tone === 'danger' ? 'text-danger' : 'text-foreground'
  return (
    <div className="panel p-4">
      <p className="eyebrow">{label}</p>
      <p className={cn('mt-1.5 font-display text-3xl font-extrabold leading-none tabular-nums', toneClass)}>{value}</p>
      {hint ? <p className="mt-1.5 text-xs leading-relaxed text-muted">{hint}</p> : null}
    </div>
  )
}

function SyncStatusBadge({ status }: { status: string }) {
  if (status === 'success') return <Badge tone="primary">Success</Badge>
  if (status === 'failed') return <Badge tone="danger">Failed</Badge>
  return <Badge tone="accent">{status}</Badge>
}

function SyncRunsTable({ runs, now }: { runs: AdminSyncRun[]; now: number }) {
  if (runs.length === 0) {
    return <p className="px-5 py-6 text-sm text-muted">No sync runs recorded yet.</p>
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[880px] text-sm">
        <thead>
          <tr className="border-b border-border/70 text-left text-[11px] uppercase tracking-wider text-muted">
            <th className="px-5 py-2.5 font-semibold">When</th>
            <th className="px-3 py-2.5 font-semibold">Trigger</th>
            <th className="px-3 py-2.5 font-semibold">Status</th>
            <th className="px-3 py-2.5 text-right font-semibold">Seen</th>
            <th className="px-3 py-2.5 text-right font-semibold">New</th>
            <th className="px-3 py-2.5 text-right font-semibold">Updated</th>
            <th className="px-3 py-2.5 text-right font-semibold">Deliveries</th>
            <th className="px-3 py-2.5 text-right font-semibold">Requests</th>
            <th className="px-5 py-2.5 text-right font-semibold">Duration</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={run.id} className="border-b border-border/40 align-top last:border-0">
              <td className="px-5 py-3">
                <p className="font-semibold tabular-nums">{relativeTime(run.startedAt, now)}</p>
                <p className="text-[11px] text-muted">{new Date(run.startedAt).toLocaleString()}</p>
              </td>
              <td className="px-3 py-3 capitalize">{run.trigger}</td>
              <td className="px-3 py-3">
                <SyncStatusBadge status={run.status} />
                {run.error ? <p className="mt-1 max-w-[240px] text-[11px] leading-relaxed text-danger">{run.error}</p> : null}
              </td>
              <td className="px-3 py-3 text-right tabular-nums">{run.matchesSeen}</td>
              <td className="px-3 py-3 text-right tabular-nums">{run.matchesCreated}</td>
              <td className="px-3 py-3 text-right tabular-nums">{run.matchesUpdated}</td>
              <td className="px-3 py-3 text-right tabular-nums">
                <span className="font-semibold text-primary">+{run.deliveriesNew}</span>
                <span className="text-muted"> / {run.deliveriesSkipped} skipped</span>
              </td>
              <td className="px-3 py-3 text-right tabular-nums">
                {run.requestsMade ?? '—'}
                {run.cacheHits ? <span className="text-muted"> / {run.cacheHits} cached</span> : null}
              </td>
              <td className="px-5 py-3 text-right tabular-nums">{run.durationMs !== null ? `${(run.durationMs / 1000).toFixed(1)}s` : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const STATE_ORDER: Record<string, number> = { live: 0, upcoming: 1, completed: 2 }

function MatchVisibilityPanel({
  matches,
  onToggle,
  pendingId,
  error,
  now,
}: {
  matches: AdminMatchRow[]
  onToggle: (id: string, visible: boolean) => void
  pendingId: string | null
  error: string | null
  now: number
}) {
  const [filter, setFilter] = useState('')
  const rows = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    const providerRows = matches
      .filter((match) => match.kind === 'provider')
      .filter((match) =>
        !needle
          ? true
          : [match.name, match.competition ?? '', match.teamA, match.teamB].some((text) =>
              text.toLowerCase().includes(needle),
            ),
      )
      .sort((a, b) => (STATE_ORDER[a.status] ?? 9) - (STATE_ORDER[b.status] ?? 9))
      .slice(0, 200)
    const demo = matches.find((match) => match.kind !== 'provider')
    return { demo, providerRows }
  }, [matches, filter])

  return (
    <section className="panel overflow-hidden" aria-label="Match visibility controls">
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <div>
          <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Match visibility</h2>
          <p className="text-xs text-muted">Hidden matches disappear from the public list, match centre and API.</p>
        </div>
        <div className="relative w-full sm:w-64">
          <label htmlFor="admin-match-search" className="sr-only">
            Filter matches
          </label>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <Input
            id="admin-match-search"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Filter by team or competition"
            className="w-full pl-10"
          />
        </div>
      </header>
      {error ? (
        <p role="alert" className="border-t border-danger/30 bg-danger/10 px-5 py-2.5 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="max-h-[460px] overflow-auto border-t border-border/70">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="sticky top-0 z-10 bg-surface">
            <tr className="border-b border-border/70 text-left text-[11px] uppercase tracking-wider text-muted">
              <th className="px-5 py-2.5 font-semibold">Match</th>
              <th className="px-3 py-2.5 font-semibold">Status</th>
              <th className="px-3 py-2.5 font-semibold">Synced</th>
              <th className="px-5 py-2.5 text-right font-semibold">Visible</th>
            </tr>
          </thead>
          <tbody>
            {rows.demo ? (
              <tr className="border-b border-border/40">
                <td className="px-5 py-3">
                  <p className="font-semibold">{rows.demo.name}</p>
                  <p className="text-[11px] text-muted">Permanent demo match · ID demo</p>
                </td>
                <td className="px-3 py-3">
                  <Badge tone="primary">Demo live</Badge>
                </td>
                <td className="px-3 py-3 text-xs text-muted">Simulated 24/7</td>
                <td className="px-5 py-3 text-right">
                  <Badge tone="outline">Always visible</Badge>
                </td>
              </tr>
            ) : null}
            {rows.providerRows.map((match) => (
              <tr key={match.id} className="border-b border-border/40 last:border-0">
                <td className="px-5 py-3">
                  <p className="font-semibold">{match.name}</p>
                  <p className="line-clamp-1 text-[11px] text-muted">
                    {match.sourceType === 'CRICBUZZ' ? 'Live feed' : match.sourceType} · {match.competition ?? 'competition n/a'} ·{' '}
                    {match.matchType ?? 'format n/a'} · source {match.sourceMatchId ?? 'n/a'} · internal {match.id}
                  </p>
                </td>
                <td className="px-3 py-3">
                  <Badge tone={match.status === 'live' ? 'primary' : match.status === 'upcoming' ? 'accent' : 'outline'}>
                    {match.status}
                  </Badge>
                </td>
                <td className="px-3 py-3 text-xs text-muted">
                  {match.lastSyncedAt ? relativeTime(match.lastSyncedAt, now) : 'never'}
                </td>
                <td className="px-5 py-3 text-right">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={match.visible}
                    aria-label={`${match.visible ? 'Hide' : 'Show'} ${match.name}`}
                    disabled={pendingId === match.id}
                    onClick={() => onToggle(match.id, !match.visible)}
                    className={cn(
                      'relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:opacity-50',
                      match.visible ? 'bg-primary' : 'bg-surface-2 border border-border',
                    )}
                  >
                    <span
                      className={cn(
                        'inline-block size-4.5 rounded-full bg-background shadow transition-transform',
                        match.visible ? 'translate-x-[22px]' : 'translate-x-[3px]',
                      )}
                      aria-hidden="true"
                    />
                  </button>
                </td>
              </tr>
            ))}
            {rows.providerRows.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-5 py-6 text-sm text-muted">
                  {filter ? 'No matches match that filter.' : 'No synced matches yet.'}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function UsersPanel({
  users,
  loading,
  search,
  onSearch,
  onRoleChange,
  pendingId,
  error,
}: {
  users: AdminUser[]
  loading: boolean
  search: string
  onSearch: (value: string) => void
  onRoleChange: (user: AdminUser, role: Role) => void
  pendingId: string | null
  error: string | null
}) {
  return (
    <section className="panel overflow-hidden" aria-label="User management">
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <div>
          <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Users</h2>
          <p className="text-xs text-muted">Promote trusted fans to admin, or demote them back. The last admin cannot be removed.</p>
        </div>
        <div className="relative w-full sm:w-64">
          <label htmlFor="admin-user-search" className="sr-only">
            Search users
          </label>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <Input
            id="admin-user-search"
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder="Search name or email"
            className="w-full pl-10"
          />
        </div>
      </header>
      {error ? (
        <p role="alert" className="border-t border-danger/30 bg-danger/10 px-5 py-2.5 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {loading ? (
        <p className="border-t border-border/70 px-5 py-6 text-sm text-muted">Loading users...</p>
      ) : users.length === 0 ? (
        <p className="border-t border-border/70 px-5 py-6 text-sm text-muted">No users found.</p>
      ) : (
        <div className="overflow-x-auto border-t border-border/70">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-border/70 text-left text-[11px] uppercase tracking-wider text-muted">
                <th className="px-5 py-2.5 font-semibold">User</th>
                <th className="px-3 py-2.5 font-semibold">Role</th>
                <th className="px-3 py-2.5 text-right font-semibold">Predictions</th>
                <th className="px-3 py-2.5 text-right font-semibold">Chat</th>
                <th className="px-5 py-2.5 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id} className="border-b border-border/40 last:border-0">
                  <td className="px-5 py-3">
                    <p className="font-semibold">{user.name}</p>
                    <p className="text-[11px] text-muted">{user.email}</p>
                  </td>
                  <td className="px-3 py-3">
                    <Badge tone={user.role === 'admin' ? 'accent' : 'outline'}>{user.role}</Badge>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">{user.predictions}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{user.chatMessages}</td>
                  <td className="px-5 py-3 text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      loading={pendingId === user.id}
                      onClick={() => onRoleChange(user, user.role === 'admin' ? 'fan' : 'admin')}
                    >
                      {user.role === 'admin' ? 'Make fan' : 'Make admin'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export function AdminPage() {
  useTitle('Admin dashboard')
  const now = useNow(15_000)
  const queryClient = useQueryClient()
  const [syncFeedback, setSyncFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [visibilityError, setVisibilityError] = useState<string | null>(null)
  const [roleError, setRoleError] = useState<string | null>(null)
  const [userSearch, setUserSearch] = useState('')
  const [userQuery, setUserQuery] = useState('')

  useEffect(() => {
    const timer = window.setTimeout(() => setUserQuery(userSearch.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [userSearch])

  const overviewQuery = useQuery<AdminOverview>({
    queryKey: ['admin-overview'],
    queryFn: () => api.admin.overview(),
    refetchInterval: 15_000,
  })

  const usersQuery = useQuery({
    queryKey: ['admin-users', userQuery],
    queryFn: () => api.admin.users(userQuery),
    refetchInterval: 30_000,
  })

  const syncMutation = useMutation({
    mutationFn: () => api.admin.sync(),
    onMutate: () => setSyncFeedback(null),
    onSuccess: (result) => {
      setSyncFeedback({
        tone: 'ok',
        text: `Sync finished: ${result.outcome.matchesSeen} matches seen, ${result.outcome.matchesCreated} new, ${result.outcome.matchesUpdated} updated · ${result.outcome.deliveriesNew} new deliveries (${result.outcome.deliveriesSkipped} skipped) in ${(result.outcome.durationMs / 1000).toFixed(1)}s · ${result.outcome.requestsMade ?? '—'} source requests, ${result.outcome.cacheHits ?? '—'} cached.`,
      })
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] })
      void queryClient.invalidateQueries({ queryKey: ['matches'] })
    },
    onError: (error) => setSyncFeedback({ tone: 'error', text: errorMessage(error, 'The live sync failed.') }),
  })

  const visibilityMutation = useMutation({
    mutationFn: (input: { id: string; visible: boolean }) => api.admin.setVisibility(input.id, input.visible),
    onMutate: () => setVisibilityError(null),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] })
      void queryClient.invalidateQueries({ queryKey: ['matches'] })
    },
    onError: (error) => setVisibilityError(errorMessage(error, 'Could not update match visibility.')),
  })

  const roleMutation = useMutation({
    mutationFn: (input: { id: string; role: Role }) => api.admin.setUserRole(input.id, input.role),
    onMutate: () => setRoleError(null),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] })
    },
    onError: (error) => setRoleError(errorMessage(error, 'Could not update the user role.')),
  })

  const overview = overviewQuery.data

  if (overviewQuery.isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="h-10 w-64 animate-pulse rounded bg-surface-2" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="panel h-28 animate-pulse" />
          ))}
        </div>
      </div>
    )
  }

  if (overviewQuery.isError || !overview) {
    return (
      <div className="panel flex items-start gap-3 border-danger/40 p-5" role="alert">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
        <div>
          <p className="font-semibold">We couldn&apos;t load the admin dashboard</p>
          <p className="mt-0.5 text-sm text-muted">{errorMessage(overviewQuery.error, 'Please try again in a moment.')}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void overviewQuery.refetch()}>
            <RefreshCw className="size-4" aria-hidden="true" />
            Try again
          </Button>
        </div>
      </div>
    )
  }

  const { provider, simulator, ai, realtime, summary } = overview
  const scraper = provider.scraper
  const scraperHealthy = scraper.reachable && scraper.state === 'ok'

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow text-primary">Platform management</p>
          <h1 className="mt-1 font-display text-4xl font-extrabold uppercase leading-none tracking-tight sm:text-5xl">
            Admin dashboard
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted text-pretty">
            Live data-service health, scraper status, match visibility, the demo simulator and user management.
            Auto-refreshes every 15 seconds.
          </p>
        </div>
        <Button onClick={() => syncMutation.mutate()} loading={syncMutation.isPending}>
          <RefreshCw className="size-4" aria-hidden="true" />
          Sync live data now
        </Button>
      </header>

      {syncFeedback ? (
        <div
          role={syncFeedback.tone === 'error' ? 'alert' : 'status'}
          className={cn(
            'panel flex items-start gap-2.5 px-4 py-3 text-sm',
            syncFeedback.tone === 'ok' ? 'border-primary/40 bg-primary/8 text-primary' : 'border-danger/40 bg-danger/10 text-danger',
          )}
        >
          {syncFeedback.tone === 'ok' ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          ) : (
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          )}
          <span>{syncFeedback.text}</span>
        </div>
      ) : null}

      <section aria-label="Live data-service status" className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Live data service</h2>
          {provider.status.configured ? (
            <Badge tone={scraperHealthy ? 'primary' : scraper.reachable ? 'accent' : 'danger'}>
              {scraper.reachable ? (scraperHealthy ? 'Healthy' : `Scraper ${scraperStateLabel(scraper.state)}`) : 'Unreachable'}
            </Badge>
          ) : (
            <Badge tone="outline">Not configured</Badge>
          )}
          {provider.stale && scraperHealthy ? <Badge tone="accent">Data delayed</Badge> : null}
        </div>

        {!provider.status.configured ? (
          <p className="panel px-5 py-4 text-sm text-muted">
            The live data service API key and URL are not set, so real matches cannot sync. Deploy the data service,
            set both variables and restart the backend.
          </p>
        ) : null}

        {scraper.limitation ? (
          <p role="status" className="panel border-accent/40 bg-accent/8 px-5 py-3 text-sm text-accent">
            {scraper.limitation}
          </p>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile
            label="Last successful sync"
            value={provider.lastSuccessAt ? relativeTime(provider.lastSuccessAt, now) : 'Never'}
            hint={
              provider.lastSuccessAt
                ? `Last attempt ${provider.lastAttemptAt ? relativeTime(provider.lastAttemptAt, now) : 'n/a'}`
                : 'No sync has completed yet'
            }
            tone={provider.stale ? 'accent' : 'primary'}
          />
          <StatTile
            label="Scraper health"
            value={scraper.reachable ? scraperStateLabel(scraper.state) : 'Unreachable'}
            hint={
              scraper.reachable
                ? `${scraper.requestsMade} requests · ${scraper.cacheHits} cached · limit ${scraper.rateLimitPerMinute}/min`
                : (scraper.limitation ?? 'The python data service did not answer')
            }
            tone={scraperHealthy ? 'primary' : 'danger'}
          />
          <StatTile
            label="Next auto sync"
            value={provider.autoSync.nextAt ? timeUntil(provider.autoSync.nextAt, now) : 'Off'}
            hint={
              provider.autoSync.enabled
                ? `Ingest live every ≥${Math.round(provider.autoSync.liveIntervalMs / 1000)}s · idle every ${Math.round(provider.autoSync.idleIntervalMs / 60_000)}m`
                : 'Automatic sync is disabled'
            }
          />
          <StatTile
            label="Active matches discovered"
            value={String(scraper.activeMatches)}
            hint={`${scraper.discovered.total} tracked · ${scraper.discovered.live} live · ${scraper.discovered.upcoming} upcoming · ${scraper.discovered.completed} completed`}
            tone={scraper.activeMatches > 0 ? 'primary' : 'default'}
          />
        </div>
      </section>

      <section className="panel overflow-hidden" aria-label="Sync history">
        <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div>
            <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Synchronization log</h2>
            <p className="text-xs text-muted">Most recent sync runs, newest first.</p>
          </div>
          <History className="size-5 text-muted" aria-hidden="true" />
        </header>
        <div className="border-t border-border/70">
          <SyncRunsTable runs={overview.syncRuns} now={now} />
        </div>
      </section>

      <MatchVisibilityPanel
        matches={overview.matches}
        now={now}
        pendingId={visibilityMutation.isPending ? (visibilityMutation.variables?.id ?? null) : null}
        error={visibilityError}
        onToggle={(id, visible) => visibilityMutation.mutate({ id, visible })}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="panel p-5" aria-label="Demo simulator status">
          <div className="flex items-center gap-2">
            <Radio className="size-5 text-primary" aria-hidden="true" />
            <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Demo simulator</h2>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl bg-surface-2/60 px-3 py-2.5">
              <dt className="eyebrow">Simulator</dt>
              <dd className="mt-1 font-semibold">{simulator.enabled ? (simulator.running ? 'Running' : 'Enabled, not running') : 'Disabled'}</dd>
            </div>
            <div className="rounded-xl bg-surface-2/60 px-3 py-2.5">
              <dt className="eyebrow">Leadership</dt>
              <dd className="mt-1 font-semibold">{simulator.leader ? 'This instance leads' : 'Standby instance'}</dd>
            </div>
            <div className="rounded-xl bg-surface-2/60 px-3 py-2.5">
              <dt className="eyebrow">Ball interval</dt>
              <dd className="mt-1 font-semibold tabular-nums">{(simulator.intervalMs / 1000).toFixed(1)}s</dd>
            </div>
            <div className="rounded-xl bg-surface-2/60 px-3 py-2.5">
              <dt className="eyebrow">Demo cycle</dt>
              <dd className="mt-1 font-semibold tabular-nums">
                {simulator.match ? `Cycle ${simulator.match.currentCycle} · innings ${simulator.match.currentInnings}` : 'No demo match'}
              </dd>
            </div>
          </dl>
          {simulator.match ? (
            <p className="mt-3 text-xs text-muted">
              Demo match {simulator.match.id} is {simulator.match.status} with {simulator.match.balls.toLocaleString()} deliveries stored.
            </p>
          ) : null}
        </section>

        <section className="panel p-5" aria-label="Platform status">
          <div className="flex items-center gap-2">
            <Database className="size-5 text-primary" aria-hidden="true" />
            <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Platform status</h2>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl bg-surface-2/60 px-3 py-2.5">
              <dt className="eyebrow">AI engine</dt>
              <dd className="mt-1 flex items-center gap-1.5 font-semibold">
                <Bot className="size-4 text-primary" aria-hidden="true" />
                {ai.available ? `${ai.provider} · ${ai.model}` : 'Fallback templates'}
              </dd>
            </div>
            <div className="rounded-xl bg-surface-2/60 px-3 py-2.5">
              <dt className="eyebrow">Live connections</dt>
              <dd className="mt-1 font-semibold tabular-nums">{realtime.connections}</dd>
            </div>
            <div className="rounded-xl bg-surface-2/60 px-3 py-2.5">
              <dt className="eyebrow">Commentary queue</dt>
              <dd className="mt-1 font-semibold tabular-nums">
                {realtime.commentaryQueue.active} active · {realtime.commentaryQueue.pending} waiting
              </dd>
            </div>
            <div className="rounded-xl bg-surface-2/60 px-3 py-2.5">
              <dt className="eyebrow">Synced matches</dt>
              <dd className="mt-1 font-semibold tabular-nums">
                {Object.values(summary.providerMatches).reduce((total, count) => total + count, 0)}
                <span className="font-normal text-muted">
                  {' '}
                  ({Object.entries(summary.providerMatches).map(([state, count]) => `${count} ${state}`).join(' · ') || 'none'})
                </span>
              </dd>
            </div>
          </dl>
          <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
            <Users className="size-3.5" aria-hidden="true" />
            {summary.users} registered users · {overview.matches.length} matches stored
          </p>
        </section>
      </div>

      <UsersPanel
        users={usersQuery.data?.users ?? []}
        loading={usersQuery.isLoading}
        search={userSearch}
        onSearch={setUserSearch}
        pendingId={roleMutation.isPending ? (roleMutation.variables?.id ?? null) : null}
        error={
          roleError ??
          (usersQuery.isError ? errorMessage(usersQuery.error, 'Could not load users.') : null)
        }
        onRoleChange={(user, role) => roleMutation.mutate({ id: user.id, role })}
      />

      {overview.failedRuns.length > 0 ? (
        <section className="panel border-danger/30 p-5" aria-label="Failed syncs">
          <div className="flex items-center gap-2">
            <ShieldAlert className="size-5 text-danger" aria-hidden="true" />
            <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Recent failed syncs</h2>
          </div>
          <ul className="mt-3 space-y-2 text-sm">
            {overview.failedRuns.map((run) => (
              <li key={run.id} className="rounded-xl border border-danger/25 bg-danger/5 px-3.5 py-2.5">
                <p className="font-semibold text-danger">
                  {new Date(run.startedAt).toLocaleString()} · {run.trigger}
                </p>
                <p className="mt-0.5 break-words text-xs text-muted">{run.error ?? 'Unknown error'}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

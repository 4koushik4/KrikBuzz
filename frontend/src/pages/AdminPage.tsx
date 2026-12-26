import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  Ban,
  Bot,
  CheckCircle2,
  Database,
  FastForward,
  LayoutDashboard,
  MessagesSquare,
  PencilLine,
  Play,
  Radio,
  RefreshCw,
  Save,
  ShieldAlert,
  Square,
  Trash2,
  TriangleAlert,
  Trophy,
  UserCheck,
  Users,
  Wifi,
  X,
} from 'lucide-react'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Input, Textarea } from '../components/ui/Input'
import { useCricketMatches } from '../hooks/useCricket'
import { useNow } from '../hooks/useNow'
import { useTitle } from '../hooks/useTitle'
import { ApiError, api } from '../lib/api'
import { categorizeMatches } from '../lib/match-sections'
import type { AdminChatMessage, AdminOverview, AdminUser, Role } from '../lib/types'
import { cn, relativeTime } from '../lib/utils'
import { useAuthStore } from '../store/auth'

type AdminTab = 'dashboard' | 'matches' | 'users' | 'chat' | 'system'
type Tone = 'default' | 'primary' | 'accent' | 'danger' | 'outline'

const TABS: Array<{ id: AdminTab; label: string; icon: typeof Activity }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'matches', label: 'Match management', icon: Trophy },
  { id: 'users', label: 'User management', icon: Users },
  { id: 'chat', label: 'Chat moderation', icon: MessagesSquare },
  { id: 'system', label: 'System monitoring', icon: Activity },
]

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error && error.message) return error.message
  return fallback
}

function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${minutes}m ${Math.floor(seconds % 60)}s`
}

function aiServiceLabel(ai: { available: boolean; provider: string; model: string | null }): string {
  if (!ai.available) return 'Not configured'
  const provider = ai.provider.toLowerCase()
  if (provider === 'google' || provider === 'gemini') return 'Gemini'
  if (provider === 'groq') return 'Groq'
  if (provider === 'gateway') return 'AI Gateway'
  return ai.provider
}

function statusTone(status: string): Tone {
  const value = status.toLowerCase()
  if (value === 'live' || value === 'running' || value === 'active' || value === 'ok') return 'primary'
  if (value === 'upcoming' || value === 'paused' || value === 'stopped') return 'accent'
  if (value === 'disabled' || value === 'error' || value === 'failed') return 'danger'
  return 'outline'
}

function StatCard({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string
  value: string
  hint?: string
  tone?: Tone
}) {
  const toneClass =
    tone === 'primary'
      ? 'text-primary'
      : tone === 'accent'
        ? 'text-accent'
        : tone === 'danger'
          ? 'text-danger'
          : 'text-foreground'
  return (
    <div className="panel p-4">
      <p className="eyebrow">{label}</p>
      <p className={cn('mt-1.5 font-display text-3xl font-extrabold leading-none tabular-nums', toneClass)}>{value}</p>
      {hint ? <p className="mt-1.5 text-xs leading-relaxed text-muted">{hint}</p> : null}
    </div>
  )
}

function StatusBadge({ ok, okLabel, badLabel }: { ok: boolean; okLabel: string; badLabel: string }) {
  return <Badge tone={ok ? 'primary' : 'danger'}>{ok ? okLabel : badLabel}</Badge>
}

function TabLoading({ label }: { label: string }) {
  return (
    <div className="panel space-y-3 p-5" aria-busy="true" aria-label={label}>
      <div className="h-4 w-40 animate-pulse rounded bg-surface-2" />
      <div className="h-10 w-full animate-pulse rounded-xl bg-surface-2" />
      <div className="h-10 w-2/3 animate-pulse rounded-xl bg-surface-2" />
    </div>
  )
}

export function AdminPage() {
  useTitle('Admin panel')
  const now = useNow(15_000)
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((state) => state.user)
  const [tab, setTab] = useState<AdminTab>('dashboard')
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [chatMatchId, setChatMatchId] = useState('')
  const [chatFlaggedOnly, setChatFlaggedOnly] = useState(false)
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null)
  const [editName, setEditName] = useState('')
  const [editTeam, setEditTeam] = useState('')
  const [editCity, setEditCity] = useState('')
  const [editBio, setEditBio] = useState('')
  const [editRole, setEditRole] = useState<Role>('fan')

  // Live feed counts come straight from https://cricbuzzscrapper.onrender.com/api/matches/all.
  const { data: cricketData, isError: cricketError } = useCricketMatches()
  const cricketCollections = useMemo(() => categorizeMatches(cricketData), [cricketData])

  const overviewQuery = useQuery<AdminOverview>({
    queryKey: ['admin-overview'],
    queryFn: () => api.admin.overview(),
    refetchInterval: 15_000,
  })

  const usersQuery = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => api.admin.users(),
    enabled: tab === 'users',
    refetchInterval: 30_000,
  })

  const chatQuery = useQuery({
    queryKey: ['admin-chat', chatMatchId, chatFlaggedOnly],
    queryFn: () => api.admin.chat({ matchId: chatMatchId || undefined, flagged: chatFlaggedOnly, limit: 100 }),
    enabled: tab === 'chat',
    refetchInterval: 8_000,
  })

  const overview = overviewQuery.data
  const demoMatchId = overview?.simulator.match?.id ?? 'demo'

  const simulateMutation = useMutation({
    mutationFn: (action: 'start' | 'stop' | 'tick') => api.admin.simulate(demoMatchId, action),
    onSuccess: (_result, action) => {
      setFeedback({
        tone: 'ok',
        text:
          action === 'tick'
            ? 'Manual tick bowled one demo delivery.'
            : action === 'start'
              ? 'Demo simulator started.'
              : 'Demo simulator stopped.',
      })
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] })
      void queryClient.invalidateQueries({ queryKey: ['matches'] })
    },
    onError: (error) => setFeedback({ tone: 'error', text: errorMessage(error, 'Could not update the demo simulator.') }),
  })

  const statusMutation = useMutation({
    mutationFn: (input: { userId: string; active: boolean }) => api.admin.setUserStatus(input.userId, input.active),
    onSuccess: (result) => {
      setFeedback({ tone: 'ok', text: `${result.user.name} was ${result.user.active ? 'activated' : 'deactivated'}.` })
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      void queryClient.invalidateQueries({ queryKey: ['admin-chat'] })
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] })
    },
    onError: (error) => setFeedback({ tone: 'error', text: errorMessage(error, 'Could not update the account status.') }),
  })

  const updateUserMutation = useMutation({
    mutationFn: (input: {
      userId: string
      name: string
      favoriteTeam: string
      city: string
      bio: string
      role: Role
    }) =>
      api.admin.updateUser(input.userId, {
        name: input.name,
        favoriteTeam: input.favoriteTeam,
        city: input.city,
        bio: input.bio,
        role: input.role,
      }),
    onSuccess: (result) => {
      setEditingUser(null)
      if (currentUser && result.user.id === currentUser.id) {
        useAuthStore.getState().setUser({ ...currentUser, ...result.user })
      }
      setFeedback({
        tone: 'ok',
        text: result.synced
          ? `Updated ${result.user.name} and synced to Supabase.`
          : `Updated ${result.user.name}. Changes are live for the user and admin.`,
      })
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      void queryClient.invalidateQueries({ queryKey: ['admin-chat'] })
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] })
    },
    onError: (error) => setFeedback({ tone: 'error', text: errorMessage(error, 'Could not update the user.') }),
  })

  function openUserEditor(user: AdminUser) {
    setEditingUser(user)
    setEditName(user.name)
    setEditTeam(user.favoriteTeam ?? '')
    setEditCity(user.city ?? '')
    setEditBio(user.bio ?? '')
    setEditRole(user.role)
  }

  function submitUserEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingUser) return
    updateUserMutation.mutate({
      userId: editingUser.id,
      name: editName.trim(),
      favoriteTeam: editTeam.trim(),
      city: editCity.trim(),
      bio: editBio.trim(),
      role: editRole,
    })
  }

  const deleteMessageMutation = useMutation({
    mutationFn: (messageId: string) => api.admin.deleteChatMessage(messageId),
    onSuccess: () => {
      setFeedback({ tone: 'ok', text: 'Chat message removed.' })
      void queryClient.invalidateQueries({ queryKey: ['admin-chat'] })
    },
    onError: (error) => setFeedback({ tone: 'error', text: errorMessage(error, 'Could not delete the message.') }),
  })

  if (overviewQuery.isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="h-10 w-56 animate-pulse rounded bg-surface-2" />
        <TabLoading label="Loading admin panel" />
      </div>
    )
  }

  if (overviewQuery.isError || !overview) {
    return (
      <div className="panel flex items-start gap-3 border-danger/40 p-5" role="alert">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
        <div>
          <p className="font-semibold">We couldn&apos;t load the admin panel</p>
          <p className="mt-0.5 text-sm text-muted">
            {errorMessage(overviewQuery.error, 'The backend admin API is unavailable right now.')}
          </p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void overviewQuery.refetch()}>
            <RefreshCw className="size-4" aria-hidden="true" />
            Try again
          </Button>
        </div>
      </div>
    )
  }

  const simulator = overview.simulator
  const simulatorActive =
    simulator.active ?? (simulator.enabled && simulator.running && simulator.match?.status === 'live')
  const simulatorLabel = !simulator.enabled ? 'Disabled' : simulatorActive ? 'Running' : 'Stopped'
  const demoStatus = simulator.match?.status ?? 'Not seeded'
  const system = overview.system
  const aiStatus = system?.ai ?? overview.ai
  const systemErrors = system?.errors ?? overview.failedRuns.slice(0, 8).map((run) => ({
    at: run.startedAt,
    source: 'provider-sync',
    message: run.error ?? 'Sync run failed',
  }))

  return (
    <div className="space-y-5">
      <header>
        <p className="eyebrow text-primary">Platform management</p>
        <h1 className="mt-1 font-display text-4xl font-extrabold uppercase leading-none tracking-tight sm:text-5xl">
          Admin panel
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted text-pretty">
          Compact controls for the live feed, demo simulator, fan accounts, chat moderation and system health.
        </p>
      </header>

      {feedback ? (
        <div
          role={feedback.tone === 'error' ? 'alert' : 'status'}
          className={cn(
            'panel flex items-start gap-2.5 px-4 py-2.5 text-sm',
            feedback.tone === 'ok'
              ? 'border-primary/40 bg-primary/8 text-primary'
              : 'border-danger/40 bg-danger/10 text-danger',
          )}
        >
          {feedback.tone === 'ok' ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          ) : (
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      <nav aria-label="Admin sections" className="panel flex gap-1 overflow-x-auto p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {TABS.map((item) => {
          const Icon = item.icon
          const active = tab === item.id
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-semibold transition-colors',
                active ? 'bg-primary text-primary-foreground' : 'text-muted hover:bg-surface-2 hover:text-foreground',
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
              {item.label}
            </button>
          )
        })}
      </nav>

      {tab === 'dashboard' ? (
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Admin dashboard">
          <StatCard label="Total registered users" value={String(overview.summary.users)} hint="All accounts in the database" tone="primary" />
          <StatCard
            label="Available matches"
            value={cricketData ? String(cricketCollections.counts.all) : '—'}
            hint={
              cricketData
                ? `${cricketCollections.counts.live} live · ${cricketCollections.counts.upcoming} upcoming · ${cricketCollections.counts.results} results`
                : cricketError
                  ? 'Live feed unavailable'
                  : 'Loading /api/matches/all...'
            }
            tone="primary"
          />
          <StatCard
            label="Live matches"
            value={cricketData ? String(cricketCollections.counts.live) : '—'}
            hint="In-progress matches from cricbuzzscrapper.onrender.com/api/matches/all"
            tone={cricketCollections.counts.live > 0 ? 'primary' : 'default'}
          />
          <StatCard
            label="Demo match"
            value={demoStatus === 'live' ? 'Live' : demoStatus}
            hint={
              simulator.match
                ? `Cycle ${simulator.match.currentCycle} · innings ${simulator.match.currentInnings} · ${simulator.match.balls.toLocaleString()} deliveries`
                : 'Seed the demo match to enable the simulator'
            }
            tone={statusTone(demoStatus)}
          />
          <StatCard
            label="Simulator"
            value={simulatorLabel}
            hint={`${simulator.enabled ? 'Enabled' : 'Disabled'} · ball every ${(simulator.intervalMs / 1000).toFixed(1)}s`}
            tone={simulatorActive ? 'primary' : simulator.enabled ? 'accent' : 'danger'}
          />
          <StatCard
            label="Stored matches"
            value={String(overview.matches.length)}
            hint="Demo + synced provider matches in the database"
          />
        </section>
      ) : null}

      {tab === 'matches' ? (
        <div className="space-y-5">
          <section className="panel p-5" aria-label="Demo simulator controls">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Radio className="size-5 text-primary" aria-hidden="true" />
                <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Demo simulator</h2>
                <Badge tone={simulatorActive ? 'primary' : simulator.enabled ? 'accent' : 'danger'}>{simulatorLabel}</Badge>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  loading={simulateMutation.isPending && simulateMutation.variables === 'start'}
                  disabled={!simulator.enabled || simulatorActive}
                  onClick={() => simulateMutation.mutate('start')}
                >
                  <Play className="size-4" aria-hidden="true" />
                  Start
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  loading={simulateMutation.isPending && simulateMutation.variables === 'stop'}
                  disabled={!simulator.enabled || !simulatorActive}
                  onClick={() => simulateMutation.mutate('stop')}
                >
                  <Square className="size-4" aria-hidden="true" />
                  Stop
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  loading={simulateMutation.isPending && simulateMutation.variables === 'tick'}
                  disabled={!simulator.match}
                  onClick={() => simulateMutation.mutate('tick')}
                >
                  <FastForward className="size-4" aria-hidden="true" />
                  Manual tick
                </Button>
              </div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted">
              {simulator.match
                ? `Demo match ${simulator.match.id} is ${simulator.match.status} · T${simulator.match.totalOvers} · cycle ${simulator.match.currentCycle}, innings ${simulator.match.currentInnings}.`
                : 'No demo match found in the database yet.'}
            </p>
          </section>

          <section className="panel overflow-hidden" aria-label="All matches">
            <header className="flex items-center justify-between gap-3 px-5 py-3.5">
              <div>
                <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Matches</h2>
                <p className="text-xs text-muted">All matches stored by the backend with their current status.</p>
              </div>
              <Badge tone="outline">{overview.matches.length}</Badge>
            </header>
            {overview.matches.length === 0 ? (
              <p className="border-t border-border/70 px-5 py-6 text-sm text-muted">No matches stored yet.</p>
            ) : (
              <div className="max-h-[460px] overflow-auto border-t border-border/70">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="sticky top-0 z-10 bg-surface">
                    <tr className="border-b border-border/70 text-left text-[11px] uppercase tracking-wider text-muted">
                      <th className="px-5 py-2.5 font-semibold">Match</th>
                      <th className="px-3 py-2.5 font-semibold">Type</th>
                      <th className="px-3 py-2.5 font-semibold">Status</th>
                      <th className="px-5 py-2.5 text-right font-semibold">Last synced</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.matches.map((match) => (
                      <tr key={match.id} className="border-b border-border/40 align-top last:border-0">
                        <td className="px-5 py-3">
                          <p className="font-semibold">{match.name}</p>
                          <p className="line-clamp-1 text-[11px] text-muted">
                            ID {match.id}
                            {match.sourceMatchId ? ` · source ${match.sourceMatchId}` : ''}
                            {match.competition ? ` · ${match.competition}` : ''}
                            {match.matchType ? ` · ${match.matchType}` : ''}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <Badge tone={match.kind === 'demo' ? 'accent' : 'outline'}>
                            {match.kind === 'demo' ? 'Demo' : match.sourceType === 'CRICBUZZ' ? 'Live feed' : match.sourceType}
                          </Badge>
                        </td>
                        <td className="px-3 py-3">
                          <Badge tone={statusTone(match.status)}>{match.status}</Badge>
                        </td>
                        <td className="px-5 py-3 text-right text-xs text-muted">
                          {match.lastSyncedAt ? relativeTime(match.lastSyncedAt, now) : 'never'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}

      {tab === 'users' ? (
        <section className="panel overflow-hidden" aria-label="User management">
          <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <div>
              <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Users</h2>
              <p className="text-xs text-muted">View, edit, activate or deactivate accounts. Edits sync to each user&apos;s profile.</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => void usersQuery.refetch()} loading={usersQuery.isFetching}>
              <RefreshCw className="size-4" aria-hidden="true" />
              Refresh
            </Button>
          </header>

          {usersQuery.data?.storage ? (
            <div
              className={cn(
                'flex flex-wrap items-center justify-between gap-2 border-t border-border/70 px-5 py-2.5 text-xs',
                usersQuery.data.storage.provider === 'supabase'
                  ? 'bg-primary/8 text-foreground'
                  : 'bg-surface-2/60 text-muted',
              )}
            >
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Database
                  className={cn(
                    'size-3.5 shrink-0',
                    usersQuery.data.storage.provider === 'supabase' ? 'text-primary' : 'text-muted',
                  )}
                  aria-hidden="true"
                />
                {usersQuery.data.storage.provider === 'supabase'
                  ? 'Synced with Supabase'
                  : 'Supabase sync pending'}
              </span>
              <span className="text-muted">
                {usersQuery.data.storage.provider === 'supabase' && usersQuery.data.storage.lastSyncedAt
                  ? `Last sync ${relativeTime(usersQuery.data.storage.lastSyncedAt)}`
                  : usersQuery.data.storage.lastError ?? usersQuery.data.storage.setupHint}
              </span>
            </div>
          ) : null}

          {editingUser ? (
            <form
              onSubmit={submitUserEdit}
              className="grid gap-3 border-t border-primary/35 bg-primary/5 px-5 py-4 sm:grid-cols-2"
              aria-label={`Edit ${editingUser.name}`}
            >
              <div className="flex items-center justify-between gap-2 sm:col-span-2">
                <p className="text-sm font-semibold text-foreground">
                  Editing <span className="text-primary">{editingUser.email}</span>
                </p>
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  aria-label="Close user editor"
                  className="flex size-8 items-center justify-center rounded-lg border border-border bg-surface text-muted hover:text-foreground"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
              <div className="space-y-1">
                <label htmlFor="admin-edit-name" className="text-xs font-semibold text-foreground">
                  Display name
                </label>
                <Input
                  id="admin-edit-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  minLength={2}
                  maxLength={40}
                  required
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="admin-edit-role" className="text-xs font-semibold text-foreground">
                  Role
                </label>
                <select
                  id="admin-edit-role"
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value === 'admin' ? 'admin' : 'fan')}
                  className="h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                >
                  <option value="fan">Fan</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="admin-edit-team" className="text-xs font-semibold text-foreground">
                  Favorite team
                </label>
                <Input
                  id="admin-edit-team"
                  value={editTeam}
                  onChange={(e) => setEditTeam(e.target.value)}
                  maxLength={40}
                  placeholder="Optional"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="admin-edit-city" className="text-xs font-semibold text-foreground">
                  City
                </label>
                <Input
                  id="admin-edit-city"
                  value={editCity}
                  onChange={(e) => setEditCity(e.target.value)}
                  maxLength={40}
                  placeholder="Optional"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="admin-edit-bio" className="text-xs font-semibold text-foreground">
                  Bio
                </label>
                <Textarea
                  id="admin-edit-bio"
                  rows={2}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  maxLength={160}
                  placeholder="Optional short bio"
                />
              </div>
              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setEditingUser(null)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" loading={updateUserMutation.isPending}>
                  <Save className="size-4" aria-hidden="true" />
                  Save user
                </Button>
              </div>
            </form>
          ) : null}

          {usersQuery.isLoading ? (
            <p className="border-t border-border/70 px-5 py-6 text-sm text-muted">Loading users...</p>
          ) : usersQuery.isError ? (
            <p role="alert" className="border-t border-border/70 px-5 py-4 text-sm text-danger">
              {errorMessage(usersQuery.error, 'Could not load users.')}
            </p>
          ) : (usersQuery.data?.users ?? []).length === 0 ? (
            <p className="border-t border-border/70 px-5 py-6 text-sm text-muted">No users found.</p>
          ) : (
            <div className="overflow-x-auto border-t border-border/70">
              <table className="w-full min-w-[780px] text-sm">
                <thead>
                  <tr className="border-b border-border/70 text-left text-[11px] uppercase tracking-wider text-muted">
                    <th className="px-5 py-2.5 font-semibold">Name</th>
                    <th className="px-3 py-2.5 font-semibold">Email</th>
                    <th className="px-3 py-2.5 font-semibold">Profile</th>
                    <th className="px-3 py-2.5 font-semibold">Role</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-5 py-2.5 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(usersQuery.data?.users ?? []).map((user: AdminUser) => {
                    const self = currentUser?.id === user.id
                    const pending = statusMutation.isPending && statusMutation.variables?.userId === user.id
                    const profileLine = [user.favoriteTeam, user.city].filter(Boolean).join(' · ')
                    return (
                      <tr key={user.id} className="border-b border-border/40 last:border-0">
                        <td className="px-5 py-3 font-semibold">
                          {user.name}
                          {self ? <span className="ml-2 text-[11px] font-normal text-muted">(you)</span> : null}
                        </td>
                        <td className="px-3 py-3 text-xs text-muted">{user.email}</td>
                        <td className="px-3 py-3 text-xs text-muted">
                          {profileLine || <span className="text-muted/60">—</span>}
                        </td>
                        <td className="px-3 py-3">
                          <Badge tone={user.role === 'admin' ? 'accent' : 'outline'}>{user.role.toUpperCase()}</Badge>
                        </td>
                        <td className="px-3 py-3">
                          <StatusBadge ok={user.active} okLabel="ACTIVE" badLabel="DISABLED" />
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button variant="outline" size="sm" onClick={() => openUserEditor(user)}>
                              <PencilLine className="size-3.5" aria-hidden="true" />
                              Edit
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              loading={pending}
                              disabled={self && user.active}
                              title={self && user.active ? 'You cannot deactivate your own admin account.' : undefined}
                              onClick={() => statusMutation.mutate({ userId: user.id, active: !user.active })}
                            >
                              {user.active ? (
                                <>
                                  <Ban className="size-3.5" aria-hidden="true" />
                                  Deactivate
                                </>
                              ) : (
                                <>
                                  <UserCheck className="size-3.5" aria-hidden="true" />
                                  Activate
                                </>
                              )}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {tab === 'chat' ? (
        <section className="panel overflow-hidden" aria-label="Fan chat moderation">
          <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <div>
              <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Fan chat moderation</h2>
              <p className="text-xs text-muted">Review messages, remove inappropriate ones and ban abusive accounts.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="admin-chat-match" className="sr-only">
                Filter chat by match
              </label>
              <select
                id="admin-chat-match"
                value={chatMatchId}
                onChange={(event) => setChatMatchId(event.target.value)}
                className="h-9 max-w-[240px] rounded-xl border border-border bg-surface-2 px-3 text-xs font-semibold text-foreground"
              >
                <option value="">All matches</option>
                {overview.matches.map((match) => (
                  <option key={match.id} value={match.id}>
                    {match.name} ({match.id})
                  </option>
                ))}
              </select>
              <Button
                variant={chatFlaggedOnly ? 'primary' : 'outline'}
                size="sm"
                aria-pressed={chatFlaggedOnly}
                onClick={() => setChatFlaggedOnly((value) => !value)}
              >
                <ShieldAlert className="size-4" aria-hidden="true" />
                Flagged only
              </Button>
              <Button variant="outline" size="sm" onClick={() => void chatQuery.refetch()} loading={chatQuery.isFetching}>
                <RefreshCw className="size-4" aria-hidden="true" />
                Refresh
              </Button>
            </div>
          </header>
          {chatQuery.isLoading ? (
            <p className="border-t border-border/70 px-5 py-6 text-sm text-muted">Loading chat messages...</p>
          ) : chatQuery.isError ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 px-5 py-4">
              <p role="alert" className="text-sm text-danger">
                {errorMessage(chatQuery.error, 'Could not load chat messages.')}
              </p>
              <Button variant="outline" size="sm" onClick={() => void chatQuery.refetch()}>
                Try again
              </Button>
            </div>
          ) : (chatQuery.data?.messages ?? []).length === 0 ? (
            <p className="border-t border-border/70 px-5 py-6 text-sm text-muted">
              {chatFlaggedOnly ? 'No flagged messages for this filter.' : 'No chat messages yet.'}
            </p>
          ) : (
            <ul className="divide-y divide-border/60 border-t border-border/70">
              {(chatQuery.data?.messages ?? []).map((message: AdminChatMessage) => {
                const deleting = deleteMessageMutation.isPending && deleteMessageMutation.variables === message.id
                const banning = statusMutation.isPending && statusMutation.variables?.userId === message.userId
                return (
                  <li key={message.id} className="flex flex-col gap-2 px-5 py-3.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                      <span className="font-semibold text-foreground/90">{message.userName}</span>
                      <span>{message.userEmail}</span>
                      <span aria-hidden="true">·</span>
                      <span>{message.matchName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{relativeTime(message.createdAt, now)}</span>
                      {message.flagged ? (
                        <Badge tone="danger">
                          <ShieldAlert className="size-3" aria-hidden="true" />
                          Flagged{message.flagReason ? `: ${message.flagReason}` : ''}
                        </Badge>
                      ) : null}
                      {!message.userActive ? <Badge tone="outline">User banned</Badge> : null}
                    </div>
                    <p className="break-words text-sm leading-relaxed text-foreground">{message.text}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        loading={deleting}
                        onClick={() => deleteMessageMutation.mutate(message.id)}
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        Delete message
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        loading={banning}
                        onClick={() => statusMutation.mutate({ userId: message.userId, active: !message.userActive })}
                      >
                        {message.userActive ? (
                          <>
                            <Ban className="size-3.5" aria-hidden="true" />
                            Ban user
                          </>
                        ) : (
                          <>
                            <UserCheck className="size-3.5" aria-hidden="true" />
                            Unban user
                          </>
                        )}
                      </Button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      ) : null}

      {tab === 'system' ? (
        <div className="space-y-5">
          <section className="grid gap-4 sm:grid-cols-2" aria-label="System status">
            <div className="panel flex items-start justify-between gap-3 p-4">
              <div>
                <p className="eyebrow">Backend health</p>
                <p className="mt-1 font-semibold">{system?.backend.status === 'ok' || !system ? 'Online' : system.backend.status}</p>
                <p className="mt-1 text-xs text-muted">
                  Uptime {formatUptime(system?.backend.uptimeSeconds ?? 0)}
                  {system?.backend.nodeEnv ? ` · ${system.backend.nodeEnv}` : ''}
                </p>
              </div>
              <Activity className="size-5 text-primary" aria-hidden="true" />
            </div>
            <div className="panel flex items-start justify-between gap-3 p-4">
              <div>
                <p className="eyebrow">Database connection</p>
                <p className="mt-1 font-semibold">{system ? (system.database.connected ? 'Connected' : 'Disconnected') : 'Connected'}</p>
                <p className="mt-1 text-xs text-muted">
                  {system?.database.connected
                    ? `PostgreSQL · ${system.database.latencyMs ?? 0}ms`
                    : (system?.database.error ?? 'Prisma query check')}
                </p>
              </div>
              <Database className="size-5 text-primary" aria-hidden="true" />
            </div>
            <div className="panel flex items-start justify-between gap-3 p-4">
              <div>
                <p className="eyebrow">WebSocket status</p>
                <p className="mt-1 font-semibold">
                  {system?.websocket.status === 'ok' || !system ? 'Online' : system.websocket.status}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {system?.websocket.connections ?? overview.realtime.connections} connections ·{' '}
                  {system?.websocket.rooms ?? Object.keys(overview.realtime.perMatch).length} rooms
                </p>
              </div>
              <Wifi className="size-5 text-primary" aria-hidden="true" />
            </div>
            <div className="panel flex items-start justify-between gap-3 p-4">
              <div>
                <p className="eyebrow">AI service (Groq / Gemini)</p>
                <p className="mt-1 flex items-center gap-1.5 font-semibold">
                  <Bot className="size-4 text-primary" aria-hidden="true" />
                  {aiServiceLabel(aiStatus)}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {aiStatus.available ? (aiStatus.model ?? 'Model configured') : 'Fallback templates in use'}
                </p>
              </div>
              <Badge tone={aiStatus.available ? 'primary' : 'accent'}>
                {aiStatus.available ? 'Available' : 'Fallback'}
              </Badge>
            </div>
          </section>

          <section className="panel overflow-hidden" aria-label="Recent system errors">
            <header className="flex items-center gap-2 px-5 py-3.5">
              <TriangleAlert className="size-5 text-danger" aria-hidden="true" />
              <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Recent system errors</h2>
            </header>
            {systemErrors.length === 0 ? (
              <p className="border-t border-border/70 px-5 py-6 text-sm text-muted">No recent system errors.</p>
            ) : (
              <ul className="divide-y divide-border/60 border-t border-border/70">
                {systemErrors.slice(0, 8).map((entry, index) => (
                  <li key={`${entry.at}-${index}`} className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-5 py-3 text-sm">
                    <span className="text-xs text-muted">{relativeTime(entry.at, now)}</span>
                    <Badge tone="outline">{entry.source}</Badge>
                    <span className="break-words text-foreground/90">{entry.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}
    </div>
  )
}

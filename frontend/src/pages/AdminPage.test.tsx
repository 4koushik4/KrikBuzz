import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../lib/api'
import type { AdminChatMessage, AdminOverview, AdminUser } from '../lib/types'
import { useAuthStore } from '../store/auth'
import { AdminPage } from './AdminPage'

vi.mock('../hooks/useCricket', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks/useCricket')>()
  return { ...actual, useCricketMatches: vi.fn() }
})

vi.mock('../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api')>()
  return {
    ...actual,
    api: {
      ...actual.api,
      admin: {
        ...actual.api.admin,
        overview: vi.fn(),
        users: vi.fn(),
        chat: vi.fn(),
        setUserStatus: vi.fn(),
        deleteChatMessage: vi.fn(),
        simulate: vi.fn(),
      },
    },
  }
})

const { useCricketMatches } = await import('../hooks/useCricket')

const USERS: AdminUser[] = [
  { id: 'u1', name: 'Fan One', email: 'fan@example.com', role: 'fan', active: true, createdAt: '2026-01-01T00:00:00.000Z', predictions: 2, chatMessages: 1 },
  { id: 'u2', name: 'Platform Admin', email: 'admin@krikbuzz.test', role: 'admin', active: true, createdAt: '2026-01-01T00:00:00.000Z', predictions: 0, chatMessages: 0 },
]

const CHAT: AdminChatMessage[] = [
  {
    id: 'm1',
    matchId: 'demo',
    matchName: 'Demo match',
    userId: 'u1',
    userName: 'Fan One',
    userEmail: 'fan@example.com',
    userActive: true,
    text: 'That umpire is an idiot',
    flagged: true,
    flagReason: 'Contains "idiot"',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
]

function makeOverview(): AdminOverview {
  return {
    provider: { name: 'cricbuzz' },
    syncRuns: [],
    failedRuns: [],
    matches: [
      {
        id: 'demo',
        kind: 'demo',
        sourceType: 'SIMULATOR',
        sourceMatchId: null,
        dataType: 'DELIVERY',
        name: 'Demo match',
        teamA: 'MM',
        teamB: 'CC',
        teamAShort: 'MM',
        teamBShort: 'CC',
        status: 'live',
        statusText: null,
        competition: null,
        matchType: 'T6',
        startTime: null,
        lastSyncedAt: null,
        visible: true,
      },
    ],
    summary: { users: 12, providerMatches: {} },
    simulator: {
      enabled: true,
      running: true,
      active: true,
      leader: true,
      intervalMs: 3000,
      match: { id: 'demo', status: 'live', currentCycle: 1, currentInnings: 1, totalOvers: 6, balls: 42 },
    },
    realtime: { connections: 3, perMatch: { demo: 3 }, commentaryQueue: { pending: 0, active: 0 } },
    ai: { available: true, provider: 'google', model: 'gemini-2.5-flash-lite' },
    system: {
      backend: { status: 'ok', uptimeSeconds: 3600, nodeEnv: 'test' },
      database: { connected: true, latencyMs: 2, error: null },
      websocket: { status: 'ok', connections: 3, rooms: 1 },
      ai: { available: true, provider: 'google', model: 'gemini-2.5-flash-lite' },
      errors: [{ at: new Date().toISOString(), source: 'api', message: 'Minor test error' }],
    },
    serverTime: new Date().toISOString(),
  } as unknown as AdminOverview
}

beforeEach(() => {
  useAuthStore.setState({ token: 'admin-token', user: { id: 'u2', name: 'Platform Admin', email: 'admin@krikbuzz.test', role: 'admin' } })
  vi.mocked(useCricketMatches).mockReturnValue({
    data: {
      live: [
        { match_id: '101', category: 'live', title: 'India vs Sri Lanka', url: '' },
        { match_id: '102', category: 'live', title: 'Australia vs New Zealand', url: '' },
      ],
      recent: [],
      upcoming: [],
      counts: { live: 2, recent: 0, upcoming: 0 },
    },
    isLoading: false,
    isError: false,
    error: null,
    isFetching: false,
    dataUpdatedAt: Date.now(),
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useCricketMatches>)
  vi.mocked(api.admin.overview).mockResolvedValue(makeOverview())
  vi.mocked(api.admin.users).mockResolvedValue({ users: USERS })
  vi.mocked(api.admin.chat).mockResolvedValue({ messages: CHAT })
  vi.mocked(api.admin.setUserStatus).mockResolvedValue({
    user: { id: 'u1', name: 'Fan One', email: 'fan@example.com', role: 'fan', active: false, createdAt: '2026-01-01T00:00:00.000Z' },
  })
  vi.mocked(api.admin.deleteChatMessage).mockResolvedValue({ ok: true, id: 'm1' })
  vi.mocked(api.admin.simulate).mockResolvedValue({ ok: true, action: 'tick' })
})

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <AdminPage />
    </QueryClientProvider>,
  )
}

describe('AdminPage', () => {
  it('renders the 5 admin tabs and compact dashboard stats', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Admin panel' })

    expect(screen.getAllByRole('tab')).toHaveLength(5)
    expect(screen.getByText('Total registered users')).toBeInTheDocument()
    expect(screen.getByText('12')).toBeInTheDocument()
    expect(screen.getByText('Live matches')).toBeInTheDocument()
    expect(screen.getByText('Demo match')).toBeInTheDocument()
    expect(screen.getByText('Simulator')).toBeInTheDocument()
  })

  it('lists matches and runs simulator controls', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Admin panel' })
    fireEvent.click(screen.getByRole('tab', { name: 'Match management' }))

    expect(screen.getByText('Demo simulator')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Manual tick/ }))
    await waitFor(() => expect(api.admin.simulate).toHaveBeenCalledWith('demo', 'tick'))
  })

  it('toggles user account activation', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Admin panel' })
    fireEvent.click(screen.getByRole('tab', { name: 'User management' }))
    await screen.findByText('Fan One')

    fireEvent.click(screen.getAllByRole('button', { name: /Deactivate/ })[0])
    await waitFor(() => expect(api.admin.setUserStatus).toHaveBeenCalledWith('u1', false))
  })

  it('shows flagged chat messages and deletes them', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Admin panel' })
    fireEvent.click(screen.getByRole('tab', { name: 'Chat moderation' }))
    await screen.findByText('That umpire is an idiot')

    expect(screen.getByText(/Flagged: Contains "idiot"/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Delete message/ }))
    await waitFor(() => expect(api.admin.deleteChatMessage).toHaveBeenCalledWith('m1'))
  })

  it('shows system monitoring status badges and recent errors', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Admin panel' })
    fireEvent.click(screen.getByRole('tab', { name: 'System monitoring' }))

    expect(screen.getByText('Backend health')).toBeInTheDocument()
    expect(screen.getByText('Database connection')).toBeInTheDocument()
    expect(screen.getByText('WebSocket status')).toBeInTheDocument()
    expect(screen.getByText('AI service (Groq / Gemini)')).toBeInTheDocument()
    expect(screen.getByText('Gemini')).toBeInTheDocument()
    expect(screen.getByText('Recent system errors')).toBeInTheDocument()
    expect(screen.getByText('Minor test error')).toBeInTheDocument()
  })
})

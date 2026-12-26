import type {
  AdminChatMessage,
  AdminOverview,
  AdminSyncRun,
  AdminUser,
  AnyMatchSnapshot,
  AskResponse,
  AuthResponse,
  ChatMessage,
  ChatReactionKey,
  ChatReactionSummary,
  LeaderboardEntry,
  MatchesResponse,
  Prediction,
  PredictionBucket,
  PredictionWindow,
  ProviderMeta,
  Role,
  SerializedBall,
  User,
  UserStorageStatus,
} from './types'

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

let tokenGetter: () => string | null = () => null

export function setTokenGetter(getter: () => string | null) {
  tokenGetter = getter
}

interface ErrorPayload {
  error?: { code?: string; message?: string; details?: unknown }
}

async function request<T>(path: string, options: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  const token = tokenGetter()
  if (token) headers.Authorization = `Bearer ${token}`

  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    })
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error
    throw new ApiError(0, 'NETWORK_ERROR', 'You appear to be offline. Check your connection and try again.')
  }

  const payload = (await response.json().catch(() => null)) as (T & ErrorPayload) | null
  if (!response.ok) {
    const error = (payload as ErrorPayload | null)?.error
    throw new ApiError(
      response.status,
      error?.code ?? 'REQUEST_FAILED',
      error?.message ?? 'Something went wrong. Please try again.',
      error?.details,
    )
  }
  // A 200 that is not JSON means the API is missing (e.g. an SPA rewrite serving index.html).
  if (payload === null || typeof payload !== 'object') {
    throw new ApiError(502, 'INVALID_RESPONSE', 'The server returned an unreadable response. Please try again.')
  }
  return payload as T
}

export const api = {
  signup: (body: { name: string; email: string; password: string }) =>
    request<AuthResponse>('/api/auth/signup', { method: 'POST', body }),
  login: (body: { email: string; password: string }) =>
    request<AuthResponse>('/api/auth/login', { method: 'POST', body }),
  me: () => request<{ user: User }>('/api/auth/me'),
  updateMe: (body: { name?: string; favoriteTeam?: string; city?: string; bio?: string }) =>
    request<{ user: User; synced: boolean }>('/api/auth/me', { method: 'PATCH', body }),

  matches: () => request<MatchesResponse>('/api/matches'),
  match: (matchId: string, signal?: AbortSignal) =>
    request<AnyMatchSnapshot>(`/api/matches/${encodeURIComponent(matchId)}`, { signal }),
  balls: (matchId: string, since = 0, limit = 500) =>
    request<{ balls: SerializedBall[]; snapshotOnly?: boolean; dataType?: string }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}&limit=${limit}`,
    ),

  myPredictions: (matchId: string) =>
    request<{ window: PredictionWindow; predictions: Prediction[] }>(`/api/matches/${matchId}/predictions`),
  submitPrediction: (matchId: string, body: { innings: number; over: number; bucket: PredictionBucket }) =>
    request<{ prediction: Prediction; window: PredictionWindow }>(`/api/matches/${matchId}/predictions`, {
      method: 'POST',
      body,
    }),
  leaderboard: (matchId: string) =>
    request<{ entries: LeaderboardEntry[] }>(`/api/matches/${matchId}/leaderboard`),

  chatHistory: (matchId: string) => request<{ messages: ChatMessage[] }>(`/api/matches/${matchId}/chat`),
  sendChat: (matchId: string, text: string) =>
    request<{ message: ChatMessage }>(`/api/matches/${matchId}/chat`, { method: 'POST', body: { text } }),
  toggleReaction: (matchId: string, messageId: string, reaction: ChatReactionKey) =>
    request<{ messageId: string; reactions: ChatReactionSummary[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat/${encodeURIComponent(messageId)}/reactions`,
      { method: 'POST', body: { reaction } },
    ),
  sendChatBurst: (matchId: string, emoji: string, label: string, id?: string) =>
    request<{ ok: boolean; burst: { id: string; emoji: string; label: string; at: string } }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat/burst`,
      { method: 'POST', body: id ? { emoji, label, id } : { emoji, label } },
    ),

  ask: (matchId: string, question: string, liveContext?: unknown) =>
    request<AskResponse>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      body: liveContext ? { question, live_context: liveContext } : { question },
    }),

  admin: {
    overview: () => request<AdminOverview>('/api/admin/overview'),
    sync: () =>
      request<{
        outcome: {
          status: string
          matchesSeen: number
          matchesCreated: number
          matchesUpdated: number
          deliveriesNew: number
          deliveriesSkipped: number
          requestsMade: number | null
          cacheHits: number | null
          durationMs: number
        }
        provider: ProviderMeta
        syncRuns: AdminSyncRun[]
        failedRuns: AdminSyncRun[]
      }>('/api/admin/sync', { method: 'POST' }),
    setVisibility: (matchId: string, visible: boolean) =>
      request<{ match: { id: string; visible: boolean } }>(`/api/admin/matches/${encodeURIComponent(matchId)}/visibility`, {
        method: 'PATCH',
        body: { visible },
      }),
    users: (search = '') =>
      request<{ users: AdminUser[]; storage?: UserStorageStatus }>(
        `/api/admin/users${search ? `?search=${encodeURIComponent(search)}` : ''}`,
      ),
    updateUser: (
      userId: string,
      body: {
        name?: string
        favoriteTeam?: string
        city?: string
        bio?: string
        role?: Role
        active?: boolean
      },
    ) =>
      request<{ user: AdminUser; synced: boolean; storage?: UserStorageStatus }>(
        `/api/admin/users/${encodeURIComponent(userId)}`,
        { method: 'PATCH', body },
      ),
    setUserRole: (userId: string, role: Role) =>
      request<{ user: Pick<AdminUser, 'id' | 'name' | 'email' | 'role' | 'createdAt'> }>(
        `/api/admin/users/${encodeURIComponent(userId)}/role`,
        { method: 'PATCH', body: { role } },
      ),
    setUserStatus: (userId: string, active: boolean) =>
      request<{ user: Pick<AdminUser, 'id' | 'name' | 'email' | 'role' | 'active' | 'createdAt'> }>(
        `/api/admin/users/${encodeURIComponent(userId)}/status`,
        { method: 'PATCH', body: { active } },
      ),
    chat: (params: { matchId?: string; flagged?: boolean; limit?: number } = {}) => {
      const search = new URLSearchParams()
      if (params.matchId) search.set('matchId', params.matchId)
      if (params.flagged) search.set('flagged', '1')
      if (params.limit) search.set('limit', String(params.limit))
      const query = search.toString()
      return request<{ messages: AdminChatMessage[] }>(`/api/admin/chat${query ? `?${query}` : ''}`)
    },
    deleteChatMessage: (messageId: string) =>
      request<{ ok: boolean; id: string }>(`/api/admin/chat/${encodeURIComponent(messageId)}`, { method: 'DELETE' }),
    simulate: (matchId: string, action: 'start' | 'stop' | 'tick', outcome?: string) =>
      request<{ ok: boolean; action: string; status?: string }>(`/api/matches/${encodeURIComponent(matchId)}/simulate`, {
        method: 'POST',
        body: outcome ? { action, outcome } : { action },
      }),
  },
}

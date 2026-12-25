import { z } from 'zod'
import { env } from '../../config/env'
import {
  commentaryResponseSchema,
  deliveriesResponseSchema,
  healthSchema,
  matchDetailSchema,
  matchesResponseSchema,
  scorecardResponseSchema,
  syncStatusSchema,
  syncTriggerResponseSchema,
  type WireCommentaryResponse,
  type WireDeliveriesResponse,
  type WireHealth,
  type WireMatchDetail,
  type WireMatchesResponse,
  type WireScorecardResponse,
  type WireSyncStatus,
  type WireSyncTriggerResponse,
} from './cricbuzz.schemas'

export type ProviderErrorCode = 'NOT_CONFIGURED' | 'UNAUTHORIZED' | 'UNAVAILABLE' | 'UPSTREAM' | 'INVALID_RESPONSE'

export class ProviderError extends Error {
  constructor(
    public readonly code: ProviderErrorCode,
    message: string,
    public readonly status?: number,
  ) {
    super(message)
    this.name = 'ProviderError'
  }
}

export function isProviderConfigured(): boolean {
  return Boolean(env.CRICBUZZ_SERVICE_URL && env.CRICBUZZ_SERVICE_API_KEY)
}

interface RequestOptions {
  method?: 'GET' | 'POST'
  timeoutMs?: number
}

async function request<T>(path: string, schema: z.ZodType<T>, options: RequestOptions = {}): Promise<T> {
  const apiKey = env.CRICBUZZ_SERVICE_API_KEY
  if (!apiKey) {
    throw new ProviderError(
      'NOT_CONFIGURED',
      'Live data service is not configured (service credentials missing)',
    )
  }
  const base = env.CRICBUZZ_SERVICE_URL.replace(/\/$/, '')
  const timeoutMs = options.timeoutMs ?? env.CRICBUZZ_TIMEOUT_MS

  let response: Response
  try {
    response = await fetch(`${base}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        accept: 'application/json',
        'x-internal-api-key': apiKey,
      },
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    throw new ProviderError('UNAVAILABLE', `Live data service unreachable: ${(error as Error).message}`)
  }

  // 401/403 from the service means our internal key was rejected; still report UNAUTHORIZED.
  if (response.status === 401 || response.status === 403) {
    throw new ProviderError('UNAUTHORIZED', 'Live data service rejected the internal API key', response.status)
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new ProviderError(
      'INVALID_RESPONSE',
      `Live data service returned an unreadable response (HTTP ${response.status})`,
      response.status,
    )
  }

  if (!response.ok) {
    const detail =
      typeof (payload as { detail?: unknown } | null)?.detail === 'string'
        ? (payload as { detail: string }).detail
        : `HTTP ${response.status}`
    throw new ProviderError('UPSTREAM', `Live data service error: ${detail}`, response.status)
  }

  const parsed = schema.safeParse(payload)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new ProviderError(
      'INVALID_RESPONSE',
      `Live data service response failed validation: ${issue ? `${issue.path.join('.') || 'payload'} ${issue.message}` : 'invalid payload'}`,
    )
  }
  return parsed.data
}

export function fetchCricbuzzHealth(): Promise<WireHealth> {
  return request('/health', healthSchema, { timeoutMs: Math.min(env.CRICBUZZ_TIMEOUT_MS, 5000) })
}

export function fetchCricbuzzSyncStatus(): Promise<WireSyncStatus> {
  return request('/sync/status', syncStatusSchema, { timeoutMs: Math.min(env.CRICBUZZ_TIMEOUT_MS, 5000) })
}

export function triggerCricbuzzSync(): Promise<WireSyncTriggerResponse> {
  return request('/sync/trigger', syncTriggerResponseSchema, { method: 'POST' })
}

export function fetchCricbuzzMatches(): Promise<WireMatchesResponse> {
  return request('/matches', matchesResponseSchema)
}

export function fetchCricbuzzMatch(matchId: string): Promise<WireMatchDetail> {
  return request(`/matches/${encodeURIComponent(matchId)}`, matchDetailSchema)
}

export function fetchCricbuzzDeliveries(sourceMatchId: string): Promise<WireDeliveriesResponse> {
  return request(`/matches/${encodeURIComponent(sourceMatchId)}/deliveries`, deliveriesResponseSchema)
}

export function fetchCricbuzzScorecard(sourceMatchId: string): Promise<WireScorecardResponse> {
  return request(`/matches/${encodeURIComponent(sourceMatchId)}/scorecard`, scorecardResponseSchema)
}

export function fetchCricbuzzCommentary(sourceMatchId: string): Promise<WireCommentaryResponse> {
  return request(`/matches/${encodeURIComponent(sourceMatchId)}/commentary`, commentaryResponseSchema)
}

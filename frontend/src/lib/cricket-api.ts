export type CricketCategory = 'live' | 'recent' | 'upcoming'

export interface CricketMatchListItem {
  match_id: string
  category: CricketCategory
  title: string
  url: string
  /** Scheduled start time as Unix epoch milliseconds; null when the feed has none. */
  match_start_timestamp?: number | null
}

export interface CricketMatchCounts {
  live: number
  recent: number
  upcoming: number
}

export interface CricketAllMatchesResponse {
  live: CricketMatchListItem[]
  recent: CricketMatchListItem[]
  upcoming: CricketMatchListItem[]
  counts: CricketMatchCounts
}

export interface CricketTeam {
  name: string
  short: string
}

export interface CricketTeams {
  team1: CricketTeam
  team2: CricketTeam
}

export interface CricketCurrentBatter {
  name: string
  on_strike: boolean
  runs: number
  balls: number
  strike_rate: number
}

export interface CricketCurrentBowler {
  name: string
  wickets: number
  runs: number
  overs: number
  economy: number
}

export interface CricketCurrentState {
  this_over_balls: string[]
  recent_overs_raw: string | null
  run_rate: number | null
  dot_balls_recent: number
  at_the_crease: CricketCurrentBatter[]
  bowler: CricketCurrentBowler | null
}

export interface CricketSummaryCounts {
  fours: number
  sixes: number
  extras: number
  wides: number
  no_balls: number
  byes: number
  leg_byes: number
}

export interface CricketBattingRow {
  name: string
  how_out: string | null
  runs: number
  balls: number
  fours: number
  sixes: number
  strike_rate: number
}

export interface CricketBowlingRow {
  name: string
  overs: number
  maidens: number
  runs: number
  wickets: number
  economy: number
  wides: number
  no_balls: number
}

export interface CricketInnings {
  innings_id: number
  batting_team: string
  short_name: string
  score: string
  overs: number
  run_rate: number
  summary_counts: CricketSummaryCounts
  batting: CricketBattingRow[]
  bowling: CricketBowlingRow[]
}

export interface CricketMomentumPoint {
  over: string
  runs: number
}

export interface CricketCommentaryItem {
  over: number | string | null
  innings_id: number | null
  team: string | null
  event: string
  text: string
  timestamp: number | null
  batter: string | null
  bowler: string | null
}

export interface CricketMatchUI {
  match_id: string
  state: string
  status: string
  format: string
  series: string
  venue: string
  teams: CricketTeams
  current: CricketCurrentState
  innings: CricketInnings[]
  momentum: CricketMomentumPoint[]
  commentary: CricketCommentaryItem[]
  /** True when the upstream scraper could not return full detail yet and a clean preview is shown. */
  isFallback?: boolean
  matchStartTimestamp?: number | null
}

export type CricketApiErrorKind = 'network' | 'timeout' | 'server' | 'not-found' | 'http' | 'invalid'

export class CricketApiError extends Error {
  constructor(
    public readonly kind: CricketApiErrorKind,
    message: string,
    public readonly status?: number,
  ) {
    super(message)
    this.name = 'CricketApiError'
  }
}

const DEFAULT_BASE_URL = '/api/cricket'
const REQUEST_TIMEOUT_MS = 30_000

interface ProcessLike {
  env?: Record<string, string | undefined>
}

function resolveBaseUrl(): string {
  const viteEnv = import.meta.env as Record<string, string | undefined>
  const nodeProcess = (globalThis as { process?: ProcessLike }).process
  const configured =
    viteEnv.VITE_CRICKET_API_BASE_URL ??
    viteEnv.NEXT_PUBLIC_API_BASE_URL ??
    nodeProcess?.env?.NEXT_PUBLIC_API_BASE_URL
  if (configured?.trim()) {
    return configured.trim().replace(/\/+$/, '')
  }
  const apiBase = viteEnv.VITE_API_BASE_URL?.trim().replace(/\/+$/, '')
  if (apiBase) {
    return `${apiBase}/api/cricket`
  }
  return DEFAULT_BASE_URL
}

export const CRICKET_API_BASE_URL = resolveBaseUrl()

async function requestJson(path: string, signal?: AbortSignal): Promise<unknown> {
  const controller = new AbortController()
  let timedOut = false
  const timeoutId = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, REQUEST_TIMEOUT_MS)

  const handleAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', handleAbort, { once: true })
  }

  try {
    const response = await fetch(`${CRICKET_API_BASE_URL}${path}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })

    if (!response.ok) {
      if (response.status === 404) {
        throw new CricketApiError('not-found', 'This match is not available on the live data service.', 404)
      }
      if (response.status >= 500) {
        throw new CricketApiError(
          'server',
          'The live data service could not build this response right now. It may still be waking up - please retry.',
          response.status,
        )
      }
      throw new CricketApiError(
        'http',
        `The live data service responded with an error (${response.status}).`,
        response.status,
      )
    }

    try {
      return await response.json()
    } catch {
      throw new CricketApiError('invalid', 'The live data service returned an unreadable response.')
    }
  } catch (error) {
    if (error instanceof CricketApiError) throw error
    if (timedOut) {
      throw new CricketApiError(
        'timeout',
        'The live data service took too long to respond. It may still be waking up - please retry.',
      )
    }
    if (signal?.aborted) throw error
    throw new CricketApiError(
      'network',
      'We could not reach the live data service right now. It may be waking up or still fetching this match - please retry.',
    )
  } finally {
    clearTimeout(timeoutId)
    signal?.removeEventListener('abort', handleAbort)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return fallback
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  return fallback
}

function asNullableNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  return null
}

function asNullableString(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asCount(value: unknown, fallback: number): number {
  const parsed = asNullableNumber(value)
  return parsed !== null && parsed >= 0 ? Math.trunc(parsed) : fallback
}

function normalizeList(value: unknown, category: CricketCategory): CricketMatchListItem[] {
  const items: CricketMatchListItem[] = []
  for (const entry of asArray(value)) {
    if (!isRecord(entry)) continue
    const matchId = asString(entry.match_id).trim()
    if (!matchId) continue
    const rawCategory = asString(entry.category).toLowerCase()
    items.push({
      match_id: matchId,
      category: rawCategory === 'live' || rawCategory === 'recent' || rawCategory === 'upcoming' ? rawCategory : category,
      title: asString(entry.title, `Match ${matchId}`),
      url: asString(entry.url),
      match_start_timestamp: asNullableNumber(entry.match_start_timestamp),
    })
  }
  return items
}

function normalizeTeam(value: unknown, fallbackName: string, fallbackShort: string): CricketTeam {
  if (!isRecord(value)) return { name: fallbackName, short: fallbackShort }
  const name = asString(value.name).trim() || fallbackName
  return { name, short: asString(value.short).trim() || fallbackShort }
}

function normalizeCurrent(value: unknown): CricketCurrentState {
  const record = isRecord(value) ? value : {}
  const balls = asArray(record.this_over_balls)
    .map((ball) => asString(ball).trim())
    .filter((ball) => ball.length > 0)

  const atTheCrease: CricketCurrentBatter[] = []
  for (const entry of asArray(record.at_the_crease)) {
    if (!isRecord(entry)) continue
    atTheCrease.push({
      name: asString(entry.name, 'Batter'),
      on_strike: entry.on_strike === true,
      runs: asNumber(entry.runs),
      balls: asNumber(entry.balls),
      strike_rate: asNumber(entry.strike_rate),
    })
  }

  const bowlerRecord = isRecord(record.bowler) ? record.bowler : null
  const bowler: CricketCurrentBowler | null = bowlerRecord
    ? {
        name: asString(bowlerRecord.name, 'Bowler'),
        wickets: asNumber(bowlerRecord.wickets),
        runs: asNumber(bowlerRecord.runs),
        overs: asNumber(bowlerRecord.overs),
        economy: asNumber(bowlerRecord.economy),
      }
    : null

  return {
    this_over_balls: balls,
    recent_overs_raw: typeof record.recent_overs_raw === 'string' ? record.recent_overs_raw : null,
    run_rate: asNullableNumber(record.run_rate),
    dot_balls_recent: asNumber(record.dot_balls_recent),
    at_the_crease: atTheCrease,
    bowler,
  }
}

function normalizeInnings(value: unknown, index: number): CricketInnings {
  const record = isRecord(value) ? value : {}
  const countsRecord = isRecord(record.summary_counts) ? record.summary_counts : {}

  const batting: CricketBattingRow[] = []
  for (const entry of asArray(record.batting)) {
    if (!isRecord(entry)) continue
    const howOut = typeof entry.how_out === 'string' && entry.how_out.trim() ? entry.how_out.trim() : null
    batting.push({
      name: asString(entry.name, 'Batter'),
      how_out: howOut,
      runs: asNumber(entry.runs),
      balls: asNumber(entry.balls),
      fours: asNumber(entry.fours),
      sixes: asNumber(entry.sixes),
      strike_rate: asNumber(entry.strike_rate),
    })
  }

  const bowling: CricketBowlingRow[] = []
  for (const entry of asArray(record.bowling)) {
    if (!isRecord(entry)) continue
    bowling.push({
      name: asString(entry.name, 'Bowler'),
      overs: asNumber(entry.overs),
      maidens: asNumber(entry.maidens),
      runs: asNumber(entry.runs),
      wickets: asNumber(entry.wickets),
      economy: asNumber(entry.economy),
      wides: asNumber(entry.wides),
      no_balls: asNumber(entry.no_balls),
    })
  }

  const battingTeam = asString(record.batting_team, `Team ${index + 1}`)
  const shortName = asString(record.short_name) || battingTeam

  return {
    innings_id: asNumber(record.innings_id, index + 1),
    batting_team: battingTeam,
    short_name: shortName,
    score: asString(record.score),
    overs: asNumber(record.overs),
    run_rate: asNumber(record.run_rate),
    summary_counts: {
      fours: asNumber(countsRecord.fours),
      sixes: asNumber(countsRecord.sixes),
      extras: asNumber(countsRecord.extras),
      wides: asNumber(countsRecord.wides),
      no_balls: asNumber(countsRecord.no_balls),
      byes: asNumber(countsRecord.byes),
      leg_byes: asNumber(countsRecord.leg_byes),
    },
    batting,
    bowling,
  }
}

function normalizeMomentum(value: unknown): CricketMomentumPoint[] {
  const points: CricketMomentumPoint[] = []
  for (const entry of asArray(value)) {
    if (!isRecord(entry)) continue
    const over = asString(entry.over).trim()
    if (!over) continue
    points.push({ over, runs: asNumber(entry.runs) })
  }
  return points
}

function normalizeCommentary(value: unknown): CricketCommentaryItem[] {
  const items: CricketCommentaryItem[] = []
  for (const entry of asArray(value)) {
    if (!isRecord(entry)) continue
    const text = asString(entry.text)
    if (!text.trim()) continue
    const over = typeof entry.over === 'number' || typeof entry.over === 'string' ? entry.over : null
    const inningsId = asNullableNumber(entry.innings_id)
    items.push({
      over,
      innings_id: inningsId === null ? null : Math.trunc(inningsId),
      team: asNullableString(entry.team),
      event: asString(entry.event, 'BALL').trim().toUpperCase() || 'BALL',
      text,
      timestamp: asNullableNumber(entry.timestamp),
      batter: asNullableString(entry.batter),
      bowler: asNullableString(entry.bowler),
    })
  }
  return items
}

function normalizeMatchUI(raw: Record<string, unknown>, fallbackId: string): CricketMatchUI {
  const teamsRecord = isRecord(raw.teams) ? raw.teams : {}
  return {
    match_id: asString(raw.match_id, fallbackId) || fallbackId,
    state: asString(raw.state),
    status: asString(raw.status),
    format: asString(raw.format),
    series: asString(raw.series),
    venue: asString(raw.venue),
    teams: {
      team1: normalizeTeam(teamsRecord.team1, 'Team 1', 'T1'),
      team2: normalizeTeam(teamsRecord.team2, 'Team 2', 'T2'),
    },
    current: normalizeCurrent(raw.current),
    innings: asArray(raw.innings).map((entry, index) => normalizeInnings(entry, index)),
    momentum: normalizeMomentum(raw.momentum),
    commentary: normalizeCommentary(raw.commentary),
    isFallback: raw._fallback === true,
    matchStartTimestamp: asNullableNumber(raw.match_start_timestamp),
  }
}

/** Internal backend id for a live Cricbuzz match (`cb-<source_id>`). Demo stays `demo`. */
export function providerBackendMatchId(matchId: string): string {
  const trimmed = String(matchId ?? '').trim()
  if (!trimmed || trimmed === 'demo' || trimmed.startsWith('cb-')) return trimmed
  return `cb-${trimmed}`
}

/** All live, recent and upcoming matches with category counts. Works around Render cold starts with a 60s request timeout. */
export async function fetchAllMatches(signal?: AbortSignal): Promise<CricketAllMatchesResponse> {
  const raw = await requestJson('/api/matches/all', signal)
  if (
    !isRecord(raw) ||
    (!Array.isArray(raw.live) && !Array.isArray(raw.recent) && !Array.isArray(raw.upcoming))
  ) {
    throw new CricketApiError('invalid', 'The live data service returned match data in an unexpected format.')
  }

  const live = normalizeList(raw.live, 'live')
  const recent = normalizeList(raw.recent, 'recent')
  const upcoming = normalizeList(raw.upcoming, 'upcoming')
  const countsRecord = isRecord(raw.counts) ? raw.counts : {}

  return {
    live,
    recent,
    upcoming,
    counts: {
      live: asCount(countsRecord.live, live.length),
      recent: asCount(countsRecord.recent, recent.length),
      upcoming: asCount(countsRecord.upcoming, upcoming.length),
    },
  }
}

/** Complete match dashboard (header, current over, innings scorecards, momentum and commentary). */
export async function fetchMatchUI(matchId: string, signal?: AbortSignal): Promise<CricketMatchUI> {
  const id = String(matchId ?? '').trim()
  if (!id) throw new CricketApiError('invalid', 'A match id is required to load the match centre.')

  const raw = await requestJson(`/api/match/${encodeURIComponent(id)}/ui`, signal)
  if (!isRecord(raw)) {
    throw new CricketApiError('invalid', 'The live data service returned match data in an unexpected format.')
  }
  return normalizeMatchUI(raw, id)
}

import { Prisma, type Match } from '@prisma/client'
import { env } from '../../config/env'
import { prisma } from '../../config/prisma'
import { AppError, notFound } from '../../utils/errors'

export type LiveProviderState = 'live' | 'upcoming' | 'completed'

export interface LiveMatchTeam {
  name: string
  short: string
}

export interface LiveMatchBatter {
  name: string
  onStrike: boolean
  runs: number
  balls: number
  strikeRate: number
}

export interface LiveMatchBowler {
  name: string
  wickets: number
  runs: number
  overs: number
  economy: number
}

export interface LiveMatchInnings {
  inningsId: number
  team: string
  teamShort: string
  score: string
  runs: number
  wickets: number
  overs: number
  runRate: number | null
  summaryCounts: { fours: number; sixes: number; extras: number; wides: number; noBalls: number }
  batting: Array<{
    name: string
    runs: number
    balls: number
    fours: number
    sixes: number
    strikeRate: number
    dismissal: string | null
    status: string
  }>
  bowling: Array<{
    name: string
    overs: string
    maidens: number
    runsConceded: number
    wickets: number
    economy: number
    wides: number
    noBalls: number
  }>
}

export interface LiveMatchContext {
  matchId: string
  state: string
  status: string
  format: string
  series: string
  venue: string
  startTimestamp: number | null
  teams: { team1: LiveMatchTeam; team2: LiveMatchTeam }
  current: {
    thisOverBalls: string[]
    recentOversRaw: string | null
    runRate: number | null
    dotBallsRecent: number
    atTheCrease: LiveMatchBatter[]
    bowler: LiveMatchBowler | null
  }
  innings: LiveMatchInnings[]
  momentum: Array<{ over: number; label: string; runs: number }>
  commentary: Array<{
    inningsId: number | null
    team: string | null
    event: string
    text: string
    timestamp: number | null
    batter: string | null
    bowler: string | null
  }>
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

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function normalizeTeam(value: unknown, fallbackName: string, fallbackShort: string): LiveMatchTeam {
  if (!isRecord(value)) return { name: fallbackName, short: fallbackShort }
  const name = asString(value.name).trim() || fallbackName
  return { name, short: asString(value.short).trim() || fallbackShort }
}

/** Parses the live UI payload (external Cricbuzz feed or the frontend-normalized copy). */
export function normalizeLiveMatchContext(raw: unknown, fallbackMatchId = ''): LiveMatchContext | null {
  if (!isRecord(raw)) return null
  const teamsRecord = isRecord(raw.teams) ? raw.teams : {}
  const currentRecord = isRecord(raw.current) ? raw.current : {}

  const matchId = asString(raw.match_id).trim() || fallbackMatchId
  if (!matchId) return null

  const atTheCrease: LiveMatchBatter[] = []
  for (const entry of asArray(currentRecord.at_the_crease)) {
    if (!isRecord(entry)) continue
    atTheCrease.push({
      name: asString(entry.name, 'Batter'),
      onStrike: entry.on_strike === true,
      runs: asNumber(entry.runs),
      balls: asNumber(entry.balls),
      strikeRate: asNumber(entry.strike_rate),
    })
  }

  const bowlerRecord = isRecord(currentRecord.bowler) ? currentRecord.bowler : null
  const bowler: LiveMatchBowler | null = bowlerRecord
    ? {
        name: asString(bowlerRecord.name, 'Bowler'),
        wickets: asNumber(bowlerRecord.wickets),
        runs: asNumber(bowlerRecord.runs),
        overs: asNumber(bowlerRecord.overs),
        economy: asNumber(bowlerRecord.economy),
      }
    : null

  const thisOverBalls = asArray(currentRecord.this_over_balls)
    .map((ball) => asString(ball).trim())
    .filter((ball) => ball.length > 0)

  const innings: LiveMatchInnings[] = []
  for (const entry of asArray(raw.innings)) {
    if (!isRecord(entry)) continue
    const score = asString(entry.score)
    const parsedScore = parseScore(score)
    const overs = parseOversNumber(entry.overs)
    const countsRecord = isRecord(entry.summary_counts) ? entry.summary_counts : {}
    innings.push({
      inningsId: Math.trunc(asNumber(entry.innings_id, innings.length + 1)) || innings.length + 1,
      team: asString(entry.batting_team) || asString(entry.short_name, `Team ${innings.length + 1}`),
      teamShort: asString(entry.short_name) || asString(entry.batting_team, `T${innings.length + 1}`),
      score,
      runs: parsedScore.runs,
      wickets: parsedScore.wickets,
      overs,
      runRate: asNullableNumber(entry.run_rate),
      summaryCounts: {
        fours: asNumber(countsRecord.fours),
        sixes: asNumber(countsRecord.sixes),
        extras: asNumber(countsRecord.extras),
        wides: asNumber(countsRecord.wides),
        noBalls: asNumber(countsRecord.no_balls),
      },
      batting: asArray(entry.batting).flatMap((row) => {
        if (!isRecord(row)) return []
        return [
          {
            name: asString(row.name, 'Batter'),
            runs: asNumber(row.runs),
            balls: asNumber(row.balls),
            fours: asNumber(row.fours),
            sixes: asNumber(row.sixes),
            strikeRate: asNumber(row.strike_rate),
            dismissal: typeof row.how_out === 'string' && row.how_out.trim() ? row.how_out : null,
            status: 'not-out',
          },
        ]
      }),
      bowling: asArray(entry.bowling).flatMap((row) => {
        if (!isRecord(row)) return []
        return [
          {
            name: asString(row.name, 'Bowler'),
            overs: asString(row.overs),
            maidens: asNumber(row.maidens),
            runsConceded: asNumber(row.runs),
            wickets: asNumber(row.wickets),
            economy: asNumber(row.economy),
            wides: asNumber(row.wides),
            noBalls: asNumber(row.no_balls),
          },
        ]
      }),
    })
  }

  const momentum = asArray(raw.momentum).flatMap((entry) => {
    if (!isRecord(entry)) return []
    const label = asString(entry.over)
    const overNumber = parseMomentumOver(label)
    if (overNumber === null) return []
    return [{ over: overNumber, label, runs: asNumber(entry.runs) }]
  })

  const commentary = asArray(raw.commentary).flatMap((entry) => {
    if (!isRecord(entry)) return []
    const text = asString(entry.text).trim()
    if (!text) return []
    const inningsId = asNullableNumber(entry.innings_id)
    return [
      {
        inningsId: inningsId === null ? null : Math.trunc(inningsId),
        team: typeof entry.team === 'string' ? entry.team : null,
        event: asString(entry.event, 'BALL').trim().toUpperCase() || 'BALL',
        text,
        timestamp: asNullableNumber(entry.timestamp),
        batter: typeof entry.batter === 'string' ? entry.batter : null,
        bowler: typeof entry.bowler === 'string' ? entry.bowler : null,
      },
    ]
  })

  return {
    matchId,
    state: asString(raw.state),
    status: asString(raw.status),
    format: asString(raw.format),
    series: asString(raw.series),
    venue: asString(raw.venue),
    startTimestamp: asNullableNumber(raw.match_start_timestamp),
    teams: {
      team1: normalizeTeam(teamsRecord.team1, 'Team 1', 'T1'),
      team2: normalizeTeam(teamsRecord.team2, 'Team 2', 'T2'),
    },
    current: {
      thisOverBalls,
      recentOversRaw: typeof currentRecord.recent_overs_raw === 'string' ? currentRecord.recent_overs_raw : null,
      runRate: asNullableNumber(currentRecord.run_rate),
      dotBallsRecent: asNumber(currentRecord.dot_balls_recent),
      atTheCrease,
      bowler,
    },
    innings,
    momentum,
    commentary,
  }
}

export function liveStateFromString(state: unknown): LiveProviderState {
  const value = String(state ?? '').toLowerCase()
  if (/\b(complete|completed|result|won|abandon|cancel)/.test(value)) return 'completed'
  if (/\b(preview|upcoming|scheduled|not started|starts)\b/.test(value)) return 'upcoming'
  return 'live'
}

export function parseScore(value: unknown): { runs: number; wickets: number } {
  if (typeof value === 'string') {
    const match = /(\d+)\s*\/\s*(\d+)/.exec(value)
    if (match) return { runs: Number(match[1]), wickets: Number(match[2]) }
    const runsOnly = /^\s*(\d+)\s*$/.exec(value)
    if (runsOnly) return { runs: Number(runsOnly[1]), wickets: 0 }
  }
  if (typeof value === 'number' && Number.isFinite(value)) return { runs: value, wickets: 0 }
  return { runs: 0, wickets: 0 }
}

export function parseOversNumber(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(String(value ?? '').trim())
  if (!Number.isFinite(parsed) || parsed < 0) return 0
  return parsed
}

export function splitOvers(overs: number): { completedOvers: number; ballsIntoOver: number; legalBalls: number } {
  const safe = Number.isFinite(overs) && overs > 0 ? overs : 0
  const completedOvers = Math.floor(safe + 1e-9)
  const ballsIntoOver = Math.min(9, Math.max(0, Math.round((safe - completedOvers) * 10)))
  return { completedOvers, ballsIntoOver, legalBalls: completedOvers * 6 + ballsIntoOver }
}

export function oversForFormat(format: string): number {
  const value = (format || '').toUpperCase()
  if (value.includes('T20')) return 20
  if (value.includes('T10')) return 10
  if (value.includes('T6')) return 6
  if (value.includes('ODI') || value.includes('50')) return 50
  return 20
}

function parseMomentumOver(label: string): number | null {
  const match = /(\d+)/.exec(label)
  if (match) return Number(match[1])
  const asNumberValue = asNullableNumber(label)
  return asNumberValue === null ? null : Math.trunc(asNumberValue)
}

export interface LiveOverWindow {
  state: LiveProviderState
  innings: number
  teamName: string
  teamShort: string
  runs: number
  wickets: number
  overs: number
  completedOvers: number
  ballsIntoOver: number
  legalBalls: number
  totalOvers: number
  openOver: number | null
  lockedOver: number | null
  inningsBreak: boolean
  matchComplete: boolean
  /** Completed-over totals from the live momentum feed, keyed by 0-based over index. */
  overRuns: Map<number, number>
}

export function momentumOverRuns(context: LiveMatchContext): Map<number, number> {
  const map = new Map<number, number>()
  for (const entry of context.momentum) {
    // Momentum labels overs 1-based ("Ov 6" -> over index 5).
    const index = entry.over - 1
    if (index >= 0) map.set(index, entry.runs)
  }
  return map
}

export function computeLiveOverWindow(context: LiveMatchContext): LiveOverWindow {
  const state = liveStateFromString(context.state)
  const inningsList = [...context.innings].sort((a, b) => a.inningsId - b.inningsId)
  const active = inningsList[inningsList.length - 1]
  const innings = active?.inningsId ?? 1
  const overs = active?.overs ?? 0
  const { completedOvers, ballsIntoOver, legalBalls } = splitOvers(overs)
  const runs = active?.runs ?? 0
  const wickets = active?.wickets ?? 0
  const totalOvers = oversForFormat(context.format)
  const teamShort = active?.teamShort || ''
  const teamName = active?.team || ''

  const inningsFinished = Boolean(active) && (wickets >= 10 || (completedOvers >= totalOvers && ballsIntoOver === 0))
  const matchComplete = state === 'completed' || (state === 'live' && inningsList.length >= 2 && inningsFinished)
  const inningsBreak = state === 'live' && !matchComplete && innings === 1 && inningsFinished

  let openOver: number | null = null
  let lockedOver: number | null = null
  if (state === 'live' && !matchComplete && !inningsBreak && active) {
    if (ballsIntoOver > 0) {
      lockedOver = completedOvers
      openOver = completedOvers + 1 < totalOvers ? completedOvers + 1 : null
    } else {
      openOver = completedOvers < totalOvers ? completedOvers : null
    }
  }

  return {
    state,
    innings,
    teamName,
    teamShort,
    runs,
    wickets,
    overs,
    completedOvers,
    ballsIntoOver,
    legalBalls,
    totalOvers,
    openOver,
    lockedOver,
    inningsBreak,
    matchComplete,
    overRuns: momentumOverRuns(context),
  }
}

export function canonicalProviderMatchId(input: string): string {
  const trimmed = String(input ?? '').trim()
  if (trimmed === 'demo') return 'demo'
  return trimmed.startsWith('cb-') ? trimmed : `cb-${trimmed}`
}

export function sourceIdFromMatchId(input: string): string {
  const trimmed = String(input ?? '').trim()
  return trimmed.startsWith('cb-') ? trimmed.slice(3) : trimmed
}

function liveApiBaseUrl(): string {
  return (process.env.LIVE_MATCH_API_URL || env.LIVE_MATCH_API_URL || 'https://cricbuzzscrapper.onrender.com').replace(
    /\/+$/,
    '',
  )
}

/** Fetches the live match UI payload used by the fan features. */
export async function fetchLiveMatchContext(matchIdInput: string): Promise<LiveMatchContext> {
  const sourceId = sourceIdFromMatchId(matchIdInput)
  if (!sourceId) throw notFound('Match not found')
  let response: Response
  try {
    response = await fetch(`${liveApiBaseUrl()}/api/match/${encodeURIComponent(sourceId)}/ui`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(8_000),
    })
  } catch (error) {
    throw new AppError(
      502,
      'LIVE_FEED_UNAVAILABLE',
      'The live match feed is unreachable right now. Please retry.',
      (error as Error).message,
    )
  }
  if (response.status === 404) throw notFound('Match not found')
  if (!response.ok) {
    throw new AppError(502, 'LIVE_FEED_UNAVAILABLE', `The live match feed responded with HTTP ${response.status}.`)
  }
  const payload = await response.json().catch(() => null)
  const normalized = normalizeLiveMatchContext(payload, sourceId)
  if (!normalized) throw new AppError(502, 'LIVE_FEED_INVALID', 'The live match feed returned an unreadable payload.')
  return normalized
}

export function liveContextMatches(context: LiveMatchContext, matchIdInput: string): boolean {
  return sourceIdFromMatchId(context.matchId) === sourceIdFromMatchId(matchIdInput)
}

export async function findMatchRow(matchIdInput: string): Promise<Match | null> {
  const input = String(matchIdInput ?? '').trim()
  if (!input) return null
  const canonical = canonicalProviderMatchId(input)
  const sourceId = sourceIdFromMatchId(input)
  return prisma.match.findFirst({
    where: { OR: [{ id: input }, { id: canonical }, { sourceMatchId: sourceId }] },
  })
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 3).toUpperCase()
  return parts
    .slice(0, 3)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
}

function providerRowPayload(context: LiveMatchContext, sourceId: string) {
  const window = computeLiveOverWindow(context)
  const team1 = context.teams.team1
  const team2 = context.teams.team2
  return {
    kind: 'provider',
    sourceType: 'CRICBUZZ',
    sourceMatchId: sourceId,
    dataType: 'SCORE_SNAPSHOT',
    name: `${team1.name} vs ${team2.name}`,
    teamA: team1.name,
    teamB: team2.name,
    teamAShort: team1.short || initials(team1.name),
    teamBShort: team2.short || initials(team2.name),
    venue: context.venue || '',
    totalOvers: window.totalOvers,
    squadA: [] as Prisma.InputJsonValue,
    squadB: [] as Prisma.InputJsonValue,
    status: window.state,
    competition: context.series || null,
    matchType: context.format || null,
    startTime: context.startTimestamp ? new Date(context.startTimestamp) : null,
    statusText: context.status || '',
    lastSyncedAt: new Date(),
  }
}

export interface ResolvedMatch {
  row: Match
  context: LiveMatchContext | null
}

/**
 * Resolves any public match id (demo, `cb-<id>`, or the bare Cricbuzz id) to its
 * Match row. A provider match that has not been synced yet is provisioned on
 * demand from the public live feed so every live match gets its own isolated
 * chat room, prediction board and leaderboard.
 */
export async function resolveProviderMatch(
  matchIdInput: string,
  options: { context?: LiveMatchContext | null; fetchContext?: boolean } = {},
): Promise<ResolvedMatch> {
  const input = String(matchIdInput ?? '').trim()
  if (!input) throw notFound('Match not found')
  if (input === 'demo') {
    const row = await prisma.match.findUnique({ where: { id: 'demo' } })
    if (!row) throw notFound('Match not found')
    return { row, context: options.context ?? null }
  }

  const existing = await findMatchRow(input)
  const override =
    options.context && liveContextMatches(options.context, input) ? options.context : options.context ?? null

  if (existing) {
    if (existing.kind === 'provider' && !existing.visible) throw notFound('Match not found')
    if (existing.kind === 'demo') return { row: existing, context: null }
    let context = override && liveContextMatches(override, existing.sourceMatchId ?? input) ? override : null
    if (!context && options.fetchContext) {
      context = await fetchLiveMatchContext(existing.sourceMatchId ?? input).catch(() => null)
    }
    return { row: existing, context }
  }

  const context = override && liveContextMatches(override, input) ? override : null
  const resolvedContext = context ?? (await fetchLiveMatchContext(input))
  const sourceId = sourceIdFromMatchId(input)
  const canonicalId = canonicalProviderMatchId(input)
  try {
    const created = await prisma.match.create({
      data: { id: canonicalId, visible: true, ...providerRowPayload(resolvedContext, sourceId) },
    })
    return { row: created, context: resolvedContext }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const row = await findMatchRow(input)
      if (row) return { row, context: resolvedContext }
    }
    throw error
  }
}

export function providerMatchDisplayName(context: LiveMatchContext): string {
  return `${context.teams.team1.name} vs ${context.teams.team2.name}`
}

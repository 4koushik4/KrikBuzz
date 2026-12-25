/**
 * Normalization for the internal Cricbuzz data service.
 *
 * Pure functions only: the wire payloads are validated with zod in
 * `cricbuzz.schemas.ts`, and the mapping between source identities and our
 * internal match/delivery contract lives here so it is unit-testable without
 * touching the network or the database.
 *
 * Key rules:
 *  - Cricbuzz source ids are never used directly as our match ids; the internal
 *    id is `cb-<source_match_id>`.
 *  - Score snapshots never become deliveries: deliveries only come from the
 *    service's verified `DELIVERY` records.
 */

import type { WireDelivery, WireMatchSummary, WireTeamRef } from './cricbuzz.schemas'

export type ProviderState = 'live' | 'upcoming' | 'completed'

export interface ProviderInnings {
  team: string
  teamShort: string
  teamImage: string | null
  runs: number
  wickets: number
  /** Overs in source notation ("49.4", "20"), empty when not supplied. */
  overs: string
  legalBalls: number | null
  runRate: number
}

export interface ProviderSnapshot {
  state: ProviderState
  statusText: string
  innings: ProviderInnings[]
  target: number | null
  runsNeeded: number | null
  ballsRemaining: number | null
  requiredRunRate: number | null
}

export interface NormalizedProviderMatch {
  /** Stable internal match id derived from the Cricbuzz source id. */
  id: string
  sourceMatchId: string
  name: string
  competition: string | null
  matchType: string | null
  /** Overs per innings for the format, 0 when the format has no fixed quota (Test). */
  formatOvers: number
  state: ProviderState
  statusText: string
  startTime: Date | null
  teamA: string
  teamB: string
  teamAShort: string
  teamBShort: string
  teamAImage: string | null
  teamBImage: string | null
  venue: string
  snapshot: ProviderSnapshot
  scoreline: string
  deliveriesAvailable: boolean
  commentaryAvailable: boolean
  scorecardAvailable: boolean
}

export const INTERNAL_MATCH_PREFIX = 'cb-'

export function toInternalMatchId(sourceMatchId: string): string {
  return `${INTERNAL_MATCH_PREFIX}${sourceMatchId}`
}

export function isInternalCricbuzzId(matchId: string): boolean {
  return /^cb-\d{2,12}$/.test(matchId)
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/** "162/10 (49.4)" -> { runs: 162, wickets: 10, overs: "49.4" }. Returns null when unparseable. */
export function parseProviderScore(raw: string | undefined | null): { runs: number; wickets: number; overs: string } | null {
  const value = (raw ?? '').trim()
  if (!value) return null
  const match = /^(\d{1,4})\s*(?:\/\s*(\d{1,2}))?\s*(?:\(\s*(\d{1,3}(?:\.\d)?)\s*\))?/.exec(value)
  if (!match) return null
  const runs = Number(match[1])
  const wickets = match[2] === undefined ? 0 : Number(match[2])
  const overs = match[3] ?? ''
  return { runs, wickets, overs }
}

/** Cricket overs notation ("49.4") -> balls faced. Returns null when unknown. */
export function providerOversToBalls(overs: string | null | undefined): number | null {
  const value = (overs ?? '').trim()
  if (!value) return null
  const match = /^(\d{1,3})(?:\.(\d))?$/.exec(value)
  if (!match) return null
  const completedOvers = Number(match[1])
  const balls = match[2] === undefined ? 0 : Math.min(5, Number(match[2]))
  return completedOvers * 6 + balls
}

function initialsFor(name: string): string {
  const initials = name
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('')
  return (initials || name.slice(0, 3)).slice(0, 4).toUpperCase()
}

export function normalizeProviderTeam(raw: WireTeamRef | { name: string; short?: string | null; image?: string | null }): {
  name: string
  short: string
  image: string | null
} {
  const name = (raw.name ?? '').trim() || 'Unknown team'
  const short = (raw.short ?? '').trim().toUpperCase() || initialsFor(name)
  return { name, short, image: raw.image?.trim() || null }
}

export function teamsFromTitle(title: string): Array<{ name: string; short: string; image: null }> {
  const parts = title.split(/\s+(?:vs\.?|v)\s+/i)
  if (parts.length !== 2) return []
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .map((name) => ({ name, short: initialsFor(name), image: null }))
}

export function normalizeProviderMatchType(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim().toUpperCase()
  if (!value) return null
  if (value === 'T20I') return 'T20I'
  if (value === 'TEST') return 'Test'
  if (value === 'ODI' || value === 'OD') return 'ODI'
  if (value === 'T20') return 'T20'
  if (value === 'T10') return 'T10'
  return value.charAt(0) + value.slice(1).toLowerCase()
}

export function providerFormatOvers(matchType: string | null): number {
  if (!matchType) return 0
  const key = matchType.toUpperCase()
  if (key === 'TEST') return 0
  if (key === 'ODI' || key === 'OD') return 50
  if (key === 'T20' || key === 'T20I') return 20
  if (key === 'T10') return 10
  return 0
}

export function parseProviderDate(raw: string | null | undefined): Date | null {
  const value = (raw ?? '').trim()
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function providerScoreline(innings: ProviderInnings[]): string {
  return innings
    .map((entry) => `${entry.teamShort} ${entry.runs}/${entry.wickets}${entry.overs ? ` (${entry.overs})` : ''}`)
    .join(' · ')
}

function buildSnapshot(
  state: ProviderState,
  statusText: string,
  innings: ProviderInnings[],
  formatOvers: number,
): ProviderSnapshot {
  let target: number | null = null
  let runsNeeded: number | null = null
  let ballsRemaining: number | null = null
  let requiredRunRate: number | null = null

  if (state === 'live' && innings.length >= 2 && formatOvers > 0) {
    // Only a limited-overs chase with the first innings complete has a target.
    const first = innings[0]
    const second = innings[1]
    const firstClosed = first.wickets >= 10 || (first.legalBalls !== null && first.legalBalls >= formatOvers * 6)
    if (firstClosed || first.runs > 0) {
      target = first.runs + 1
      runsNeeded = target - second.runs
      if (second.legalBalls !== null) {
        ballsRemaining = Math.max(0, formatOvers * 6 - second.legalBalls)
      }
      if (runsNeeded > 0 && ballsRemaining !== null && ballsRemaining > 0) {
        requiredRunRate = round2((runsNeeded / ballsRemaining) * 6)
      }
    }
  }

  return { state, statusText, innings, target, runsNeeded, ballsRemaining, requiredRunRate }
}

/**
 * Normalize one validated Cricbuzz match summary. Returns null when the record
 * cannot be mapped safely (no source id, missing the second team).
 */
export function normalizeCricbuzzMatch(raw: WireMatchSummary, now = new Date()): NormalizedProviderMatch | null {
  const sourceMatchId = raw.source_match_id.trim()
  if (!/^\d{2,12}$/.test(sourceMatchId)) return null
  if (raw.source_type !== 'CRICBUZZ') return null
  if (raw.last_synced_at && Number.isNaN(new Date(raw.last_synced_at).getTime())) return null

  let teams = raw.teams.filter((team) => team.name.trim().length > 0).map(normalizeProviderTeam)
  if (teams.length < 2) {
    const parsed = teamsFromTitle(raw.title.trim())
    if (parsed.length === 2) teams = parsed
  }
  if (teams.length < 2) return null
  const [teamA, teamB] = teams

  const matchType = normalizeProviderMatchType(raw.format)
  const formatOvers = providerFormatOvers(matchType)
  const startTime = parseProviderDate(raw.start_time ?? null)
  const state: ProviderState = raw.state
  const statusText = raw.status_text?.trim() || (state === 'upcoming' ? 'Fixture yet to start' : '')

  const innings: ProviderInnings[] = raw.innings.map((entry) => {
    const matched =
      teams.find((team) => team.name.toLowerCase() === entry.team.trim().toLowerCase()) ??
      teams.find((team) => team.short === entry.team_short.trim().toUpperCase())
    const team = matched ?? normalizeProviderTeam({ name: entry.team, short: entry.team_short, image: null })
    const runs = Math.max(0, Math.trunc(entry.runs))
    const wickets = Math.min(10, Math.max(0, Math.trunc(entry.wickets)))
    const overs = (entry.overs ?? '').trim()
    const legalBalls = entry.legal_balls ?? providerOversToBalls(overs)
    const runRate =
      Number.isFinite(entry.run_rate) && entry.run_rate >= 0
        ? round2(entry.run_rate)
        : legalBalls && legalBalls > 0
          ? round2((runs / legalBalls) * 6)
          : 0
    return {
      team: team.name,
      teamShort: team.short,
      teamImage: team.image,
      runs,
      wickets,
      overs,
      legalBalls,
      runRate,
    }
  })

  const snapshot = buildSnapshot(state, statusText, innings, formatOvers)
  const name = raw.title.trim() || `${teamA.name} vs ${teamB.name}`
  const scoreline =
    providerScoreline(innings) ||
    raw.scoreline?.trim() ||
    statusText ||
    (state === 'upcoming' ? 'Fixture' : '')

  return {
    id: toInternalMatchId(sourceMatchId),
    sourceMatchId,
    name,
    competition: raw.competition?.trim() || null,
    matchType,
    formatOvers,
    state,
    statusText,
    startTime,
    teamA: teamA.name,
    teamB: teamB.name,
    teamAShort: teamA.short,
    teamBShort: teamB.short,
    teamAImage: teamA.image,
    teamBImage: teamB.image,
    venue: raw.venue?.trim() ?? '',
    snapshot,
    scoreline,
    deliveriesAvailable: Boolean(raw.deliveries_available),
    commentaryAvailable: Boolean(raw.commentary_available),
    scorecardAvailable: Boolean(raw.scorecard_available),
  }
}

export function normalizeCricbuzzMatches(data: WireMatchSummary[], now = new Date()): NormalizedProviderMatch[] {
  const normalized: NormalizedProviderMatch[] = []
  const seen = new Set<string>()
  for (const entry of data) {
    const match = normalizeCricbuzzMatch(entry, now)
    if (!match || seen.has(match.id)) continue
    seen.add(match.id)
    normalized.push(match)
  }
  return normalized
}

export interface NormalizedCricbuzzDelivery {
  sourceRecordKey: string
  innings: number
  overNumber: number
  ballNumber: number
  ballLabel: string
  batterName: string
  bowlerName: string
  batterRuns: number
  extras: number
  extraType: 'wide' | 'noball' | null
  isLegal: boolean
  isWicket: boolean
  wicketType: string | null
  sourceDescription: string
  sourceTimestamp: Date | null
}

/**
 * Map one validated, verified Cricbuzz delivery to the fields stored on Ball.
 * Deliveries are only ever created from explicit DELIVERY records.
 */
export function normalizeCricbuzzDelivery(raw: WireDelivery, expectedSourceMatchId?: string): NormalizedCricbuzzDelivery | null {
  if (raw.data_type !== 'DELIVERY' || raw.source_type !== 'CRICBUZZ') return null
  const sourceRecordKey = raw.delivery_key.trim()
  if (!sourceRecordKey) return null
  if (expectedSourceMatchId && raw.source_match_id !== expectedSourceMatchId) return null
  if (!Number.isInteger(raw.over) || raw.over < 0 || !Number.isInteger(raw.ball) || raw.ball < 0) return null
  const runs = Math.trunc(raw.runs)
  const batterRuns = Math.trunc(raw.batter_runs)
  const extras = Math.trunc(raw.extras)
  if (runs < 0 || batterRuns < 0 || extras < 0) return null
  const extraType = raw.extra_type === 'wide' ? 'wide' : raw.extra_type === 'noball' ? 'noball' : null

  return {
    sourceRecordKey,
    innings: Math.max(1, Math.trunc(raw.innings)),
    overNumber: Math.trunc(raw.over),
    ballNumber: Math.trunc(raw.ball),
    ballLabel: raw.ball_label.trim(),
    batterName: (raw.batter ?? '').trim() || 'Unknown batter',
    bowlerName: (raw.bowler ?? '').trim() || 'Unknown bowler',
    batterRuns,
    extras,
    extraType,
    isLegal: raw.is_legal,
    isWicket: raw.is_wicket,
    wicketType: raw.wicket_type?.trim() || null,
    sourceDescription: raw.description ?? '',
    sourceTimestamp: parseProviderDate(raw.source_timestamp ?? null),
  }
}

export function isProviderSnapshot(value: unknown): value is ProviderSnapshot {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<ProviderSnapshot>
  return typeof candidate.state === 'string' && Array.isArray(candidate.innings)
}

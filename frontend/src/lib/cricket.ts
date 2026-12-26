import type { CricketInnings, CricketMatchListItem, CricketTeam } from './cricket-api'
import type { ProviderState } from './types'
import { initials } from './utils'

export interface CricketCardModel {
  id: string
  title: string
  category: CricketMatchListItem['category']
  teamA: string
  teamB: string
  teamAShort: string
  teamBShort: string
  scoreA?: string | null
  scoreB?: string | null
  statusText: string | null
  descriptor: string | null
  state: ProviderState
  url: string | null
  matchStartTimestamp: number | null
}

export interface ParsedMatchTitle {
  teamA: string
  teamB: string
  teamAShort?: string | null
  teamBShort?: string | null
  scoreA?: string | null
  scoreB?: string | null
  statusText: string | null
  descriptor: string | null
}

const SCORE_PATTERN =
  '\\d+(?:-\\d+)?(?:\\s*d)?(?:\\s*&\\s*\\d+(?:-\\d+)?(?:\\s*d)?)?(?:\\s*\\((?:[\\d.]+|f\\/o)\\))?'
const MATCH_STATUS_TAIL_REGEX =
  /\s+(Match\s+(?:drawn|tied|abandoned|cancelled|canceled|no\s+result)\b.*)$/i
const SCORED_PAIR_REGEX = new RegExp(
  `^(.+?)\\s+([A-Z][A-Z0-9]{1,6})\\s+(${SCORE_PATTERN})\\s+(.+?)\\s+([A-Z][A-Z0-9]{1,6})\\s+(${SCORE_PATTERN})(?:\\s+(.+))?$`,
)
const UNSCORED_PAIR_REGEX =
  /^(.+?)\s+([A-Z][A-Z0-9]{1,6})\s+(.+?)\s+([A-Z][A-Z0-9]{1,6})$/
const VENUE_BOUNDARY_REGEX =
  /^.*?\b(?:International\s+Stadium\s+Complex|International\s+Stadium|Cricket\s+Ground(?:\s+[A-Z]|\s+No\.?\s+\d+)?|Academy\s+Ground(?:\s+No\.?\s+\d+)?|Oval\s+Ground|College\s+Ground|School\s+Ground|Railway\s+Ground|Stadium\s+[A-Z]\s+Ground|Stadium|Ground|Oval|Park|Arena|Complex|Academy|Field|Kingsmead|Newlands|Wankhede|Khandheri|White\s+River)\s+(.+)$/i

function normalizeSpaces(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function stripVenuePrefix(prefix: string, statusText: string | null): string {
  const cleaned = normalizeSpaces(prefix)
  if (!cleaned) return 'Team 1'

  const winnerMatch = statusText ? /^(.+?)\s+(?:won|beat|defeated)\b/i.exec(statusText) : null
  if (winnerMatch) {
    const winner = normalizeSpaces(winnerMatch[1]).replace(/\s*-\s*/g, ' - ')
    const normalizedCleaned = cleaned.replace(/\s*-\s*/g, ' - ')
    if (normalizedCleaned.toLowerCase().endsWith(winner.toLowerCase()) && normalizedCleaned.length > winner.length) {
      return winner
    }
  }

  const venueMatch = VENUE_BOUNDARY_REGEX.exec(cleaned)
  if (venueMatch?.[1]) return normalizeSpaces(venueMatch[1])

  const commaParts = cleaned.split(',')
  if (commaParts.length > 1) {
    const tail = normalizeSpaces(commaParts[commaParts.length - 1])
    if (tail) return tail
  }

  return cleaned
}

function parseCompactResultTitle(title: string): ParsedMatchTitle | null {
  const bulletIndex = title.indexOf('•')
  if (bulletIndex <= 0) return null

  const descriptor = normalizeSpaces(title.slice(0, bulletIndex)) || null
  const body = normalizeSpaces(title.slice(bulletIndex + 1))

  const scored = SCORED_PAIR_REGEX.exec(body)
  if (scored) {
    const statusText = scored[7] ? normalizeSpaces(scored[7]).replace(/\s*-\s*/g, ' - ') : null
    const rawTeamA = stripVenuePrefix(scored[1], statusText)
    const teamAShort = scored[2].trim()
    const scoreA = normalizeSpaces(scored[3])
    const teamB = normalizeSpaces(scored[4]).replace(/\s*-\s*/g, ' - ')
    const teamBShort = scored[5].trim()
    const scoreB = normalizeSpaces(scored[6])
    return {
      teamA: rawTeamA || teamAShort,
      teamB: teamB || teamBShort,
      teamAShort,
      teamBShort,
      scoreA,
      scoreB,
      statusText,
      descriptor,
    }
  }

  const matchStatus = MATCH_STATUS_TAIL_REGEX.exec(body)
  if (matchStatus && matchStatus.index > 0) {
    const statusText = normalizeSpaces(matchStatus[1])
    const teamsOnly = normalizeSpaces(body.slice(0, matchStatus.index))
    const unscored = UNSCORED_PAIR_REGEX.exec(teamsOnly)
    if (unscored) {
      const teamA = stripVenuePrefix(unscored[1], statusText)
      const teamAShort = unscored[2].trim()
      const teamB = normalizeSpaces(unscored[3]).replace(/\s*-\s*/g, ' - ')
      const teamBShort = unscored[4].trim()
      return {
        teamA: teamA || teamAShort,
        teamB: teamB || teamBShort,
        teamAShort,
        teamBShort,
        scoreA: null,
        scoreB: null,
        statusText,
        descriptor,
      }
    }
  }

  return null
}

/**
 * Titles from the live feed look like "IND vs SL - IND won", "Thailand vs Uzbekistan 3rd T20I",
 * "South Zone PDC vs Real Challengers Bengaluru LIVE 118th Match, Group D",
 * or compact results like "2nd T20I • Cuttack, Barabati Stadium India IND 191-8 (20) Sri Lanka SL 161-7 (20) India won by 30 runs".
 */
export function parseMatchTitle(rawTitle: string): ParsedMatchTitle {
  const title = (rawTitle ?? '').trim()
  if (!title) return { teamA: 'Team 1', teamB: 'Team 2', statusText: null, descriptor: null }

  if (title.includes('•') && !/\s+vs\.?\s+/i.test(title)) {
    const compact = parseCompactResultTitle(title)
    if (compact) return compact
  }

  let teamsPart = title
  let statusText: string | null = null
  const separatorIndex = title.search(/\s+-\s+/)
  if (separatorIndex > 0) {
    const separatorMatch = /\s+-\s+/.exec(title.slice(separatorIndex))
    const separatorLength = separatorMatch?.[0].length ?? 3
    teamsPart = title.slice(0, separatorIndex).trim()
    statusText = title.slice(separatorIndex + separatorLength).trim() || null
  }

  const vsMatch = /^(.+?)\s+vs\.?\s+(.+)$/i.exec(teamsPart)
  if (!vsMatch) return { teamA: teamsPart, teamB: '', statusText, descriptor: null }

  let teamB = vsMatch[2].trim()
  let descriptor: string | null = null
  const descriptorMatch = /\s+(\d+(?:st|nd|rd|th)?\b.*)$/i.exec(teamB)
  if (descriptorMatch && descriptorMatch.index > 0) {
    descriptor = descriptorMatch[1].trim()
    teamB = teamB.slice(0, descriptorMatch.index).trim()
  }
  if (/\s+LIVE$/i.test(teamB)) {
    teamB = teamB.replace(/\s+LIVE$/i, '').trim()
    if (!statusText) statusText = 'Live'
  }

  return { teamA: vsMatch[1].trim(), teamB, statusText, descriptor }
}

export function teamCode(team: string): string {
  const trimmed = team.trim()
  if (!trimmed) return '?'
  if (/^[A-Z0-9]{2,4}$/.test(trimmed)) return trimmed
  return initials(trimmed)
}

const TERMINAL_STATUS_PATTERN = /\b(won|beat|defeated|drawn|tied|abandoned|no result|cancelled|canceled)\b/i
const PREVIEW_STATUS_PATTERN = /\b(preview|upcoming|scheduled|starts|toss|yet to begin)\b/i
const LIVE_STATUS_PATTERN =
  /\b(live|in progress|innings break|need(?:s|ed)?|require(?:s|d)?|trail(?:s|ing)?|lead(?:s|ing)?|elected to (?:bat|bowl)|opt(?:ed)? to (?:bat|bowl)|stumps|delayed|rain)\b/i

export function cricketStateFromItem(item: Pick<CricketMatchListItem, 'title' | 'category'>): ProviderState {
  const status = parseMatchTitle(item.title).statusText ?? ''
  if (TERMINAL_STATUS_PATTERN.test(status)) return 'completed'
  if (PREVIEW_STATUS_PATTERN.test(status)) return 'upcoming'
  if (LIVE_STATUS_PATTERN.test(status)) return 'live'
  if (item.category === 'recent') return 'completed'
  if (item.category === 'upcoming') return 'upcoming'
  return 'live'
}

export function toCricketCard(item: CricketMatchListItem): CricketCardModel {
  const parsed = parseMatchTitle(item.title)
  const teamA = parsed.teamA || 'Team 1'
  const teamB = parsed.teamB || 'Team 2'
  return {
    id: item.match_id,
    title: item.title,
    category: item.category,
    teamA,
    teamB,
    teamAShort: parsed.teamAShort || teamCode(teamA),
    teamBShort: parsed.teamBShort || teamCode(teamB),
    scoreA: parsed.scoreA ?? null,
    scoreB: parsed.scoreB ?? null,
    statusText: parsed.statusText,
    descriptor: parsed.descriptor,
    state: cricketStateFromItem(item),
    url: item.url || null,
    matchStartTimestamp: item.match_start_timestamp ?? null,
  }
}

/** Formats a scheduled start timestamp for upcoming match cards, in the viewer's local time. */
export function formatMatchStart(timestamp: number | null | undefined): string | null {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return null
  return new Date(timestamp).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}

const TERMINAL_STATE_PATTERN = /^(complete|completed|result|abandoned|cancel(?:l)?ed|no result)\b/i

/** True only for final states - polling stops once a match reaches one of these. */
export function isTerminalMatchState(state: string | null | undefined): boolean {
  return TERMINAL_STATE_PATTERN.test((state ?? '').trim())
}

export function phaseFromState(state: string | null | undefined): ProviderState {
  const normalized = (state ?? '').trim()
  if (isTerminalMatchState(normalized)) return 'completed'
  if (/preview|upcoming|scheduled|yet to begin|starts/i.test(normalized)) return 'upcoming'
  return 'live'
}

export function findInningsForTeam(innings: CricketInnings[], team: CricketTeam): CricketInnings | null {
  const short = team.short.trim().toLowerCase()
  const name = team.name.trim().toLowerCase()
  if (!short && !name) return null
  return (
    innings.find((entry) => {
      const entryShort = entry.short_name.trim().toLowerCase()
      const entryTeam = entry.batting_team.trim().toLowerCase()
      return entryShort === short || entryTeam === name || entryShort === name || entryTeam === short
    }) ?? null
  )
}

export function formatDecimal(value: number | null | undefined, digits = 2): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '—'
}

export function oversLabel(overs: number | null | undefined): string {
  return typeof overs === 'number' && Number.isFinite(overs) ? `${overs}` : '—'
}

const ALLOWED_COMMENTARY_TAGS = new Set(['B', 'I', 'BR'])
const DROPPED_COMMENTARY_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'TEMPLATE',
  'NOSCRIPT',
  'SVG',
  'MATH',
  'LINK',
  'META',
])

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function serializeSafeNode(node: Node): string {
  if (node.nodeType === 3) return escapeHtml(node.textContent ?? '')
  if (node.nodeType !== 1) return ''

  const element = node as Element
  const tag = element.tagName.toUpperCase()
  if (DROPPED_COMMENTARY_TAGS.has(tag)) return ''

  const children = Array.from(element.childNodes)
    .map(serializeSafeNode)
    .join('')
  if (!ALLOWED_COMMENTARY_TAGS.has(tag)) return children
  if (tag === 'BR') return '<br>'

  const lower = tag.toLowerCase()
  return `<${lower}>${children}</${lower}>`
}

/**
 * Commentary arrives with inline HTML. Keep only text plus <b>, <i> and <br>
 * (attributes and every other tag are dropped) so it is safe to inject.
 */
export function sanitizeCommentaryHtml(raw: string): string {
  if (!raw) return ''
  if (typeof document === 'undefined') {
    return escapeHtml(
      raw
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/?(?!b\b|i\b)[^>]+>/gi, '')
        .replace(/<\/?[bi]\b[^>]*>/gi, ''),
    )
  }

  const template = document.createElement('template')
  template.innerHTML = raw
  return Array.from(template.content.childNodes)
    .map(serializeSafeNode)
    .join('')
}

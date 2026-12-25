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
  statusText: string | null
  descriptor: string | null
  state: ProviderState
  url: string | null
  matchStartTimestamp: number | null
}

export interface ParsedMatchTitle {
  teamA: string
  teamB: string
  statusText: string | null
  descriptor: string | null
}

/**
 * Titles from the live feed look like "IND vs SL - IND won", "Thailand vs Uzbekistan 3rd T20I"
 * or "South Zone PDC vs Real Challengers Bengaluru LIVE 118th Match, Group D".
 */
export function parseMatchTitle(rawTitle: string): ParsedMatchTitle {
  const title = (rawTitle ?? '').trim()
  if (!title) return { teamA: 'Team 1', teamB: 'Team 2', statusText: null, descriptor: null }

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

const TERMINAL_STATUS_PATTERN = /\b(won|beat|defeated|drawn|tied|abandoned|no result|cancelled)\b/i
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
    teamAShort: teamCode(teamA),
    teamBShort: teamCode(teamB),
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

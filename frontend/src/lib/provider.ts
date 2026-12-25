import type { ProviderInnings, ProviderMatchSummary, ProviderSnapshotData, ProviderState } from './types'

export interface ChaseInfo {
  chasingTeam: string
  target: number
  runsNeeded: number
  ballsRemaining: number | null
  requiredRunRate: number | null
  completed: boolean
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/** Chase equation derived from stored snapshot innings (no delivery data is assumed). */
export function chaseFromInnings(
  innings: ProviderInnings[],
  totalOvers: number,
  state: ProviderState,
): ChaseInfo | null {
  if (state !== 'live' || innings.length < 2 || totalOvers <= 0) return null
  const [first, second] = innings
  const target = first.runs + 1
  const runsNeeded = target - second.runs
  const ballsRemaining =
    second.legalBalls !== null ? Math.max(0, totalOvers * 6 - second.legalBalls) : null
  const requiredRunRate =
    runsNeeded > 0 && ballsRemaining !== null && ballsRemaining > 0 ? round2((runsNeeded / ballsRemaining) * 6) : null
  return {
    chasingTeam: second.team,
    target,
    runsNeeded: Math.max(0, runsNeeded),
    ballsRemaining,
    requiredRunRate,
    completed: runsNeeded <= 0,
  }
}

export function chaseFromSnapshot(snapshot: ProviderSnapshotData): ChaseInfo | null {
  if (snapshot.state !== 'live' || snapshot.innings.length < 2) return null
  if (snapshot.target === null || snapshot.runsNeeded === null) return null
  return {
    chasingTeam: snapshot.innings[1].team,
    target: snapshot.target,
    runsNeeded: Math.max(0, snapshot.runsNeeded),
    ballsRemaining: snapshot.ballsRemaining,
    requiredRunRate: snapshot.requiredRunRate,
    completed: snapshot.runsNeeded <= 0,
  }
}

export function chaseFromSummary(match: ProviderMatchSummary): ChaseInfo | null {
  return chaseFromInnings(match.innings, match.totalOvers, match.status)
}

export function inningsForTeam(match: ProviderMatchSummary, teamShort: string): ProviderInnings | null {
  return match.innings.find((entry) => entry.teamShort === teamShort) ?? null
}

/** Human label for a data-service scraper state reported by the live feed. */
export function scraperStateLabel(state: string | null | undefined): string {
  switch ((state ?? '').toLowerCase()) {
    case 'ok':
      return 'Healthy'
    case 'blocked':
      return 'Blocked'
    case 'robots_disallowed':
      return 'Robots disallowed'
    case 'rate_limited':
      return 'Rate limited'
    case 'unavailable':
      return 'Unavailable'
    default:
      return 'Unknown'
  }
}

/** True when synced data is old enough to warn viewers that it may be delayed. */
export function isDataDelayed(freshnessSeconds: number | null | undefined, thresholdSeconds = 300): boolean {
  return freshnessSeconds !== null && freshnessSeconds !== undefined && freshnessSeconds > thresholdSeconds
}

export function freshnessText(freshnessSeconds: number | null | undefined): string {
  if (freshnessSeconds === null || freshnessSeconds === undefined) return 'freshness unknown'
  if (freshnessSeconds < 5) return 'just now'
  if (freshnessSeconds < 60) return `${freshnessSeconds}s ago`
  const minutes = Math.floor(freshnessSeconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  return `${hours}h ago`
}

export function stateLabel(state: ProviderState): string {
  if (state === 'live') return 'Live'
  if (state === 'upcoming') return 'Upcoming'
  return 'Result'
}

export function formatMatchTime(iso: string | null, now = Date.now()): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const nowDate = new Date(now)
  const startOfDay = (value: Date) => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate())
  const dayDiff = Math.round((startOfDay(date) - startOfDay(nowDate)) / 86_400_000)
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (dayDiff === 0) return `Today, ${time}`
  if (dayDiff === 1) return `Tomorrow, ${time}`
  const day = date.toLocaleDateString([], { day: 'numeric', month: 'short' })
  return `${day}, ${time}`
}

export function timeUntil(iso: string | null, now = Date.now()): string {
  if (!iso) return ''
  const target = new Date(iso).getTime()
  if (Number.isNaN(target)) return ''
  const diff = target - now
  if (diff <= 0) return 'starting soon'
  const minutes = Math.round(diff / 60_000)
  if (minutes < 60) return `in ${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `in ${hours}h ${minutes % 60}m`
  return `in ${Math.floor(hours / 24)}d`
}

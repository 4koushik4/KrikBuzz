import type { CricketMatchUI } from './cricket-api'
import { phaseFromState } from './cricket'
import type { ProviderState } from './types'

export interface LiveWindowView {
  state: ProviderState
  innings: number
  teamName: string
  teamShort: string
  runs: number
  wickets: number
  overs: number
  completedOvers: number
  ballsIntoOver: number
  totalOvers: number
  openOver: number | null
  lockedOver: number | null
  inningsBreak: boolean
  matchComplete: boolean
  currentRunRate: number | null
  overRuns: Map<number, number>
}

export function oversForFormat(format: string | null | undefined): number {
  const value = (format ?? '').toUpperCase()
  if (value.includes('T20')) return 20
  if (value.includes('T10')) return 10
  if (value.includes('T6')) return 6
  if (value.includes('ODI') || value.includes('50')) return 50
  return 20
}

export function splitCricketOvers(overs: number): { completedOvers: number; ballsIntoOver: number; legalBalls: number } {
  const safe = Number.isFinite(overs) && overs > 0 ? overs : 0
  const completedOvers = Math.floor(safe + 1e-9)
  const ballsIntoOver = Math.min(9, Math.max(0, Math.round((safe - completedOvers) * 10)))
  return { completedOvers, ballsIntoOver, legalBalls: completedOvers * 6 + ballsIntoOver }
}

export function parseCricketScore(score: string | null | undefined): { runs: number; wickets: number } {
  const match = /(\d+)\s*\/\s*(\d+)/.exec(score ?? '')
  if (match) return { runs: Number(match[1]), wickets: Number(match[2]) }
  const runsOnly = /^\s*(\d+)\s*$/.exec(score ?? '')
  if (runsOnly) return { runs: Number(runsOnly[1]), wickets: 0 }
  return { runs: 0, wickets: 0 }
}

function momentumOverRuns(ui: CricketMatchUI): Map<number, number> {
  const map = new Map<number, number>()
  for (const entry of ui.momentum) {
    const digits = /(\d+)/.exec(entry.over)
    const label = digits ? Number(digits[1]) : Number(entry.over)
    if (!Number.isFinite(label)) continue
    // Momentum labels overs 1-based ("Ov 6" -> over index 5).
    const index = label - 1
    if (index >= 0) map.set(index, entry.runs)
  }
  return map
}

/**
 * Mirrors the backend live window rules so every provider match page can show
 * the current/next over and lock predictions as soon as the over begins, using
 * the same live payload that polls every 2 seconds.
 */
export function deriveLiveWindow(ui: CricketMatchUI | null | undefined): LiveWindowView | null {
  if (!ui) return null
  const state = phaseFromState(ui.state)
  const inningsList = [...ui.innings].sort((a, b) => a.innings_id - b.innings_id)
  const active = inningsList[inningsList.length - 1]
  const innings = active?.innings_id ?? 1
  const overs = typeof active?.overs === 'number' && Number.isFinite(active.overs) ? active.overs : 0
  const { completedOvers, ballsIntoOver, legalBalls } = splitCricketOvers(overs)
  const { runs, wickets } = parseCricketScore(active?.score)
  const totalOvers = oversForFormat(ui.format)
  const teamShort = active?.short_name ?? ''
  const teamName = active?.batting_team || teamShort || ''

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

  const currentRunRate =
    typeof ui.current.run_rate === 'number' && Number.isFinite(ui.current.run_rate)
      ? ui.current.run_rate
      : legalBalls > 0
        ? Math.round(((runs / legalBalls) * 6) * 100) / 100
        : null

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
    totalOvers,
    openOver,
    lockedOver,
    inningsBreak,
    matchComplete,
    currentRunRate,
    overRuns: momentumOverRuns(ui),
  }
}

/** Compact live match JSON sent alongside match_id to the backend Ask endpoint. */
export function compactLiveContext(ui: CricketMatchUI | null | undefined, fallbackMatchId: string) {
  if (!ui) return undefined
  return {
    match_id: ui.match_id || fallbackMatchId,
    state: ui.state,
    status: ui.status,
    format: ui.format,
    series: ui.series,
    venue: ui.venue,
    teams: ui.teams,
    current: ui.current,
    innings: ui.innings.map((innings) => ({
      innings_id: innings.innings_id,
      batting_team: innings.batting_team,
      short_name: innings.short_name,
      score: innings.score,
      overs: innings.overs,
      run_rate: innings.run_rate,
      summary_counts: innings.summary_counts,
      batting: innings.batting,
      bowling: innings.bowling,
    })),
    momentum: ui.momentum,
    commentary: ui.commentary.slice(0, 8),
  }
}

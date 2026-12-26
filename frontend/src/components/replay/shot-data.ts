import type { CricketMatchUI } from '../../lib/cricket-api'
import type { MatchSnapshot } from '../../lib/types'

export type ShotRuns = 1 | 2 | 3 | 4 | 6
export type PitchLength = 'yorker' | 'full' | 'good' | 'short'

export interface ReplayShot {
  id: string
  runs: ShotRuns
  /** Angle in radians around the crease (0 = straight down the ground toward bowler, +X = off side, -X = leg side). */
  angle: number
  /** Normalized landing distance from striker (0.18..1.05; >0.96 clears the rope for a 6). */
  distance: number
  /** Peak arc height multiplier. */
  loft: number
  batter: string
  bowler: string
  innings: number
  overLabel: string
  pitchLength: PitchLength
  /** Horizontal line offset on pitch (-1..1). */
  pitchLine: number
  zoneName: string
  commentary: string
}

export const SHOT_COLORS: Record<ShotRuns, { hex: string; fill: number; label: string; dotClass: string }> = {
  6: { hex: '#dc2626', fill: 0xdc2626, label: '6s', dotClass: 'bg-red-600' },
  4: { hex: '#0284c7', fill: 0x38bdf8, label: '4s', dotClass: 'bg-white border-2 border-slate-500' },
  3: { hex: '#f97316', fill: 0xf97316, label: '3s', dotClass: 'bg-orange-500' },
  2: { hex: '#92400e', fill: 0x92400e, label: '2s', dotClass: 'bg-amber-800' },
  1: { hex: '#7c3aed', fill: 0x7c3aed, label: '1s', dotClass: 'bg-violet-600' },
}

export const WAGON_ZONES: Array<{ name: string; startAngle: number; endAngle: number }> = [
  { name: 'Long-off', startAngle: 0, endAngle: Math.PI / 4 },
  { name: 'Cover', startAngle: Math.PI / 4, endAngle: Math.PI / 2 },
  { name: 'Point', startAngle: Math.PI / 2, endAngle: (3 * Math.PI) / 4 },
  { name: 'Third man', startAngle: (3 * Math.PI) / 4, endAngle: Math.PI },
  { name: 'Fine leg', startAngle: Math.PI, endAngle: (5 * Math.PI) / 4 },
  { name: 'Square leg', startAngle: (5 * Math.PI) / 4, endAngle: (3 * Math.PI) / 2 },
  { name: 'Mid-wicket', startAngle: (3 * Math.PI) / 2, endAngle: (7 * Math.PI) / 4 },
  { name: 'Long-on', startAngle: (7 * Math.PI) / 4, endAngle: Math.PI * 2 },
]

function hashString(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function zoneFromAngle(angle: number): string {
  const normalized = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
  const index = Math.min(WAGON_ZONES.length - 1, Math.floor(normalized / (Math.PI / 4)))
  return WAGON_ZONES[index].name
}

function angleFromCommentary(text: string, seed: number): number {
  const lower = text.toLowerCase()
  const jitter = (((seed % 1000) / 1000) - 0.5) * 0.34

  if (/straight|back past|down the ground|sight\s*screen/.test(lower)) return jitter * 0.6
  if (/long[\s-]?off/.test(lower)) return 0.34 + jitter
  if (/extra\s*cover/.test(lower)) return 0.92 + jitter
  if (/\bcover\b/.test(lower)) return 1.18 + jitter
  if (/backward\s*point/.test(lower)) return 1.85 + jitter
  if (/\bpoint\b/.test(lower)) return 1.58 + jitter
  if (/third\s*man|gully|slip/.test(lower)) return 2.38 + jitter
  if (/fine\s*leg/.test(lower)) return 3.72 + jitter
  if (/backward\s*square/.test(lower)) return 4.3 + jitter
  if (/square\s*leg/.test(lower)) return 4.72 + jitter
  if (/cow\s*corner|deep\s*mid[\s-]?wicket/.test(lower)) return 5.22 + jitter
  if (/mid[\s-]?wicket|\bpull\b|\bslog\b/.test(lower)) return 5.1 + jitter
  if (/long[\s-]?on|\bmid[\s-]?on\b/.test(lower)) return 5.9 + jitter
  if (/\bmid[\s-]?off\b/.test(lower)) return 0.55 + jitter

  // Deterministic spread across the field when direction isn't stated.
  return ((seed % 360) * Math.PI) / 180
}

function pitchFromCommentary(text: string, seed: number): { length: PitchLength; line: number } {
  const lower = text.toLowerCase()
  let length: PitchLength = 'good'
  if (/yorker|toes|base of/.test(lower)) length = 'yorker'
  else if (/full|half[\s-]?volley|overpitched|slot/.test(lower)) length = 'full'
  else if (/short|bouncer|bumper|back of a length/.test(lower)) length = 'short'
  else {
    const r = seed % 10
    length = r < 2 ? 'full' : r < 6 ? 'good' : r < 9 ? 'short' : 'yorker'
  }

  let line = (((seed >>> 4) % 100) / 100) * 1.4 - 0.7
  if (/outside off|wide outside/.test(lower)) line = 0.45 + ((seed % 30) / 100)
  else if (/on the pads|leg side|down leg|leg stump/.test(lower)) line = -0.45 - ((seed % 30) / 100)
  else if (/on off|off stump/.test(lower)) line = 0.18 + ((seed % 20) / 100)
  else if (/middle|stumps|straight/.test(lower)) line = ((seed % 20) - 10) / 100

  return { length, line: Math.max(-0.95, Math.min(0.95, line)) }
}

function distanceForRuns(runs: ShotRuns, seed: number): { distance: number; loft: number } {
  const frac = (seed % 1000) / 1000
  switch (runs) {
    case 6:
      return { distance: 1.02 + frac * 0.14, loft: 1.0 + frac * 0.42 }
    case 4:
      return { distance: 0.94 + frac * 0.04, loft: 0.16 + frac * 0.34 }
    case 3:
      return { distance: 0.72 + frac * 0.14, loft: 0.25 + frac * 0.25 }
    case 2:
      return { distance: 0.54 + frac * 0.18, loft: 0.22 + frac * 0.25 }
    case 1:
      return { distance: 0.28 + frac * 0.26, loft: 0.14 + frac * 0.18 }
  }
}

function normalizeShotRuns(runs: number): ShotRuns | null {
  if (runs >= 6) return 6
  if (runs === 4) return 4
  if (runs === 3) return 3
  if (runs === 2) return 2
  if (runs === 1) return 1
  return null
}

/** Extracts shot trajectories from the permanent Demo match snapshot. */
export function extractDemoShots(snapshot: MatchSnapshot | null): ReplayShot[] {
  if (!snapshot) return []
  const source = [...snapshot.commentary].reverse()
  const shots: ReplayShot[] = []

  for (const ball of source) {
    if (ball.wicket || ball.extraType !== null) continue
    const runs = normalizeShotRuns(ball.batterRuns)
    if (!runs) continue

    const text = ball.commentary ?? ball.description ?? `${ball.batter} scores ${runs}`
    const seed = hashString(`${ball.id}:${ball.seq}:${ball.batter}:${runs}`)
    const angle = angleFromCommentary(text, seed)
    const { distance, loft } = distanceForRuns(runs, seed)
    const pitch = pitchFromCommentary(text, seed)

    shots.push({
      id: ball.id,
      runs,
      angle,
      distance,
      loft,
      batter: ball.batter,
      bowler: ball.bowler,
      innings: ball.innings,
      overLabel: ball.overLabel ?? `${ball.over}.${ball.ball}`,
      pitchLength: pitch.length,
      pitchLine: pitch.line,
      zoneName: zoneFromAngle(angle),
      commentary: text,
    })
  }
  return shots
}

function runsFromCommentaryItem(event: string, text: string): ShotRuns | null {
  const upper = event.toUpperCase()
  if (upper === 'SIX') return 6
  if (upper === 'FOUR') return 4
  if (upper === 'THREE') return 3
  if (upper === 'TWO') return 2
  if (upper === 'ONE' || upper === 'SINGLE') return 1

  const lower = text.toLowerCase()
  if (/\bsix\b|,\s*six\b|6\s+runs?\b/.test(lower)) return 6
  if (/\bfour\b|,\s*four\b|4\s+runs?\b/.test(lower)) return 4
  if (/\b3\s+runs?\b|three\s+runs?/.test(lower)) return 3
  if (/\b2\s+runs?\b|two\s+runs?/.test(lower)) return 2
  if (/\b1\s+run\b|,\s*1\s+run\b|\bsingle\b/.test(lower)) return 1
  return null
}

/** Extracts shot trajectories from a real live match's commentary stream. */
export function extractProviderShots(match: CricketMatchUI | null): ReplayShot[] {
  if (!match || !Array.isArray(match.commentary)) return []
  const items = [...match.commentary].reverse()
  const shots: ReplayShot[] = []

  for (let idx = 0; idx < items.length; idx += 1) {
    const item = items[idx]
    const eventUpper = (item.event ?? '').toUpperCase()
    if (eventUpper === 'WICKET' || eventUpper === 'W') continue
    if (/\bwide\b|\bno[\s-]?ball\b/i.test(item.text)) continue

    const runs = runsFromCommentaryItem(item.event, item.text)
    if (!runs) continue

    const key = `${item.timestamp ?? idx}:${item.over ?? ''}:${item.batter ?? ''}:${item.text.slice(0, 28)}`
    const seed = hashString(key)
    const angle = angleFromCommentary(item.text, seed)
    const { distance, loft } = distanceForRuns(runs, seed)
    const pitch = pitchFromCommentary(item.text, seed)

    shots.push({
      id: key,
      runs,
      angle,
      distance,
      loft,
      batter: item.batter || 'Batter',
      bowler: item.bowler || 'Bowler',
      innings: item.innings_id ?? 1,
      overLabel: item.over != null ? String(item.over) : `B${idx + 1}`,
      pitchLength: pitch.length,
      pitchLine: pitch.line,
      zoneName: zoneFromAngle(angle),
      commentary: item.text,
    })
  }
  return shots
}

export function summarizeShots(shots: ReplayShot[]) {
  const counts: Record<ShotRuns, number> = { 6: 0, 4: 0, 3: 0, 2: 0, 1: 0 }
  for (const shot of shots) counts[shot.runs] += 1
  return { counts, total: shots.length }
}

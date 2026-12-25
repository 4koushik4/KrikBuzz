import type { Match } from '@prisma/client'
import { AiUnavailableError, aiGenerateText } from './provider'
import { prisma } from '../config/prisma'
import type { WireScorecard } from '../services/provider/cricbuzz.schemas'
import { providerScoreline, type ProviderInnings, type ProviderState } from '../services/provider/normalize'
import { computeLiveOverWindow, splitOvers, type LiveMatchContext } from '../services/provider/live'
import { scorecardFromRow, snapshotFromRow } from '../services/provider/views'
import { logger } from '../utils/logger'

export const PROVIDER_SUGGESTIONS = [
  'What is the current score?',
  'What is the target?',
  'What is the required run rate?',
  'When does the match start?',
  'Which competition is this?',
  'Who won?',
]

export const LIVE_PROVIDER_SUGGESTIONS = [
  'Who is at the crease?',
  'Current run rate breakdown',
  'Summary of the last over',
  'What is the target?',
  'Who won?',
  'When does the match start?',
]

export interface ProviderAskResponse {
  answer: string
  grounded: true
  source: 'database' | 'database+ai' | 'fallback'
  lastBallSeq: number
  suggestions: string[]
}

export interface ProviderDeliveryFact {
  label: string
  batter: string
  bowler: string
  runs: number
  wicket: boolean
  wicketType: string | null
  description: string | null
}

export interface ProviderLiveFacts {
  format: string
  series: string
  venue: string
  status: string
  currentRunRate: number | null
  thisOverBalls: string[]
  recentOversRaw: string | null
  atTheCrease: Array<{ name: string; onStrike: boolean; runs: number; balls: number; strikeRate: number }>
  bowler: { name: string; overs: number; runs: number; wickets: number; economy: number } | null
  innings: Array<{ innings: number; team: string; score: string; overs: number; runRate: number | null }>
  momentum: Array<{ over: string; runs: number }>
  lastOver: { over: string; runs: number } | null
  recentCommentary: Array<{ event: string; text: string; batter: string | null; bowler: string | null }>
}

export interface ProviderFacts {
  kind: 'cricbuzz-match'
  matchId: string
  internalMatchId: string
  sourceType: string
  sourceMatchId: string | null
  dataType: string
  name: string
  competition: string | null
  matchType: string | null
  state: ProviderState
  statusText: string
  venue: string
  startTime: string | null
  teamA: string
  teamB: string
  innings: ProviderInnings[]
  chase: { target: number | null; runsNeeded: number | null; ballsRemaining: number | null; requiredRunRate: number | null } | null
  scoreline: string
  /** Stored live-feed scorecard (batting/bowling cards), when one was synced. */
  scorecard: WireScorecard | null
  /** Most recent stored verified deliveries, newest first. */
  recentDeliveries: ProviderDeliveryFact[]
  /** Live match JSON from /api/match/{match_id}/ui, when available. */
  live?: ProviderLiveFacts
  source: 'Live feed'
  limitations: string
}

function limitationsFor(hasScorecard: boolean, deliveryCount: number): string {
  if (hasScorecard && deliveryCount > 0) {
    return 'This answer can only use the stored scorecard, score snapshot and verified deliveries for this match; anything else is not available.'
  }
  if (hasScorecard) {
    return 'The stored match record has a scorecard and score snapshot only: no verified delivery records are available.'
  }
  if (deliveryCount > 0) {
    return 'The stored match record has verified deliveries and a score snapshot only: no scorecard is available.'
  }
  return 'The stored match record currently contains a score snapshot only: no scorecard and no verified delivery records.'
}

const PROVIDER_ASK_SYSTEM = [
  'You are Krikbuzz Live, a cricket match assistant.',
  'Answer the question using ONLY the FACTS JSON supplied by the user.',
  'Never invent players, statistics, milestones or deliveries.',
  'If the FACTS do not contain the answer, say that the stored match record does not include that information.',
  'Reply in one or two short sentences, plain text, maximum 45 words.',
].join(' ')

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

function liveInnings(context: LiveMatchContext): ProviderInnings[] {
  return [...context.innings]
    .sort((a, b) => a.inningsId - b.inningsId)
    .map((entry) => {
      const { legalBalls } = splitOvers(entry.overs)
      return {
        team: entry.team,
        teamShort: entry.teamShort,
        teamImage: null,
        runs: entry.runs,
        wickets: entry.wickets,
        overs: entry.overs ? String(entry.overs) : '',
        legalBalls,
        runRate: entry.runRate ?? (legalBalls > 0 ? Math.round((entry.runs / legalBalls) * 6 * 100) / 100 : 0),
      }
    })
}

function buildLiveFacts(context: LiveMatchContext): ProviderLiveFacts {
  const window = computeLiveOverWindow(context)
  const momentum = [...context.momentum].sort((a, b) => a.over - b.over)
  const completed = momentum.filter((entry) => entry.over <= window.completedOvers)
  const lastCompleted = completed.length > 0 ? completed[completed.length - 1] : momentum[momentum.length - 1] ?? null
  return {
    format: context.format,
    series: context.series,
    venue: context.venue,
    status: context.status,
    currentRunRate:
      context.current.runRate ??
      (window.legalBalls > 0 ? Math.round((window.runs / window.legalBalls) * 6 * 100) / 100 : null),
    thisOverBalls: context.current.thisOverBalls,
    recentOversRaw: context.current.recentOversRaw,
    atTheCrease: context.current.atTheCrease,
    bowler: context.current.bowler,
    innings: [...context.innings]
      .sort((a, b) => a.inningsId - b.inningsId)
      .map((entry) => ({
        innings: entry.inningsId,
        team: entry.team,
        score: entry.score,
        overs: entry.overs,
        runRate: entry.runRate,
      })),
    momentum: momentum.map((entry) => ({ over: entry.label || `Ov ${entry.over}`, runs: entry.runs })),
    lastOver: lastCompleted ? { over: lastCompleted.label || `Ov ${lastCompleted.over}`, runs: lastCompleted.runs } : null,
    recentCommentary: context.commentary.slice(0, 8).map((entry) => ({
      event: entry.event,
      text: stripTags(entry.text),
      batter: entry.batter,
      bowler: entry.bowler,
    })),
  }
}

function liveScorecard(context: LiveMatchContext): WireScorecard | null {
  const hasCards = context.innings.some((entry) => entry.batting.length > 0 || entry.bowling.length > 0)
  if (!hasCards) return null
  return {
    innings: [...context.innings]
      .sort((a, b) => a.inningsId - b.inningsId)
      .map((entry) => ({
        innings: entry.inningsId,
        team: entry.team,
        team_short: entry.teamShort,
        runs: entry.runs,
        wickets: entry.wickets,
        overs: entry.overs ? String(entry.overs) : '',
        run_rate: entry.runRate ?? 0,
        extras: {
          total: entry.summaryCounts.extras,
          wides: entry.summaryCounts.wides,
          noballs: entry.summaryCounts.noBalls,
          byes: 0,
          leg_byes: 0,
        },
        batting: entry.batting.map((row) => ({
          name: row.name,
          runs: row.runs,
          balls: row.balls,
          fours: row.fours,
          sixes: row.sixes,
          strike_rate: row.strikeRate,
          dismissal: row.dismissal,
          status: row.status,
        })),
        bowling: entry.bowling.map((row) => ({
          name: row.name,
          overs: row.overs,
          maidens: row.maidens,
          runs_conceded: row.runsConceded,
          wickets: row.wickets,
          economy: row.economy,
          wides: row.wides,
          noballs: row.noBalls,
        })),
      })),
  }
}

function buildProviderFactsFromLive(row: Match, context: LiveMatchContext): ProviderFacts {
  const window = computeLiveOverWindow(context)
  const innings = liveInnings(context)
  let chase: ProviderFacts['chase'] = null
  if (window.state === 'live' && innings.length >= 2) {
    const first = innings[0]
    const second = innings[1]
    const target = first.runs + 1
    const runsNeeded = Math.max(0, target - second.runs)
    const ballsRemaining = Math.max(0, window.totalOvers * 6 - (second.legalBalls ?? 0))
    chase = {
      target,
      runsNeeded,
      ballsRemaining,
      requiredRunRate: runsNeeded > 0 && ballsRemaining > 0 ? Math.round((runsNeeded / ballsRemaining) * 6 * 100) / 100 : null,
    }
  }
  const live = buildLiveFacts(context)
  return {
    kind: 'cricbuzz-match',
    matchId: row.id,
    internalMatchId: row.id,
    sourceType: row.sourceType ?? 'CRICBUZZ',
    sourceMatchId: row.sourceMatchId,
    dataType: 'LIVE_FEED',
    name: row.name || `${context.teams.team1.name} vs ${context.teams.team2.name}`,
    competition: context.series || row.competition,
    matchType: context.format || row.matchType,
    state: window.state,
    statusText: context.status || row.statusText || '',
    venue: context.venue || row.venue,
    startTime: context.startTimestamp ? new Date(context.startTimestamp).toISOString() : (row.startTime?.toISOString() ?? null),
    teamA: context.teams.team1.name || row.teamA,
    teamB: context.teams.team2.name || row.teamB,
    innings,
    chase,
    scoreline: providerScoreline(innings) || context.status || 'Fixture',
    scorecard: liveScorecard(context),
    recentDeliveries: [],
    live,
    source: 'Live feed',
    limitations:
      'Answers use the live match feed for the current score, batters, bowler, run rate and recent overs - anything not in that feed is not available.',
  }
}

export async function buildProviderFacts(row: Match, context?: LiveMatchContext): Promise<ProviderFacts> {
  if (context) return buildProviderFactsFromLive(row, context)
  const snapshot = snapshotFromRow(row)
  const chaseActive =
    snapshot.state === 'live' &&
    snapshot.innings.length === 2 &&
    (snapshot.target !== null || snapshot.runsNeeded !== null)
  const scorecard = scorecardFromRow(row)
  const deliveryRows = await prisma.ball.findMany({
    where: { matchId: row.id },
    orderBy: { seq: 'desc' },
    take: 12,
    select: {
      overNumber: true,
      ballNumber: true,
      batterName: true,
      bowlerName: true,
      batterRuns: true,
      extras: true,
      isWicket: true,
      wicketType: true,
      sourceDescription: true,
      commentary: true,
    },
  })
  const deliveryCount = await prisma.ball.count({ where: { matchId: row.id } })
  return {
    kind: 'cricbuzz-match',
    matchId: row.id,
    internalMatchId: row.id,
    sourceType: row.sourceType ?? 'CRICBUZZ',
    sourceMatchId: row.sourceMatchId,
    dataType: row.dataType ?? 'SCORE_SNAPSHOT',
    name: row.name,
    competition: row.competition,
    matchType: row.matchType,
    state: snapshot.state,
    statusText: row.statusText ?? snapshot.statusText,
    venue: row.venue,
    startTime: row.startTime?.toISOString() ?? null,
    teamA: row.teamA,
    teamB: row.teamB,
    innings: snapshot.innings,
    chase: chaseActive
      ? {
          target: snapshot.target,
          runsNeeded: snapshot.runsNeeded,
          ballsRemaining: snapshot.ballsRemaining,
          requiredRunRate: snapshot.requiredRunRate,
        }
      : null,
    scoreline: providerScoreline(snapshot.innings) || row.statusText || 'Fixture',
    scorecard,
    recentDeliveries: deliveryRows.map((ball) => ({
      label: `${ball.overNumber}.${ball.ballNumber}`,
      batter: ball.batterName,
      bowler: ball.bowlerName,
      runs: ball.batterRuns + ball.extras,
      wicket: ball.isWicket,
      wicketType: ball.wicketType,
      description: ball.sourceDescription ?? ball.commentary ?? null,
    })),
    source: 'Live feed',
    limitations: limitationsFor(Boolean(scorecard), deliveryCount),
  }
}

function formatStart(iso: string | null): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return `${date.toUTCString()}`
}

function runsLabel(runs: number): string {
  return `${runs} run${runs === 1 ? '' : 's'}`
}

/** Deterministic answers for the questions a score snapshot can actually answer. */
export function answerProviderFromFacts(question: string, facts: ProviderFacts): string | null {
  const lower = question.toLowerCase()
  const innings = facts.innings
  const chase = facts.chase

  if (/\b(who won|who wins|the result|final result|winner|who won the match)\b/.test(lower)) {
    if (facts.state === 'completed') {
      return facts.statusText ? `Result: ${facts.statusText}.` : 'The match is complete.'
    }
    if (facts.state === 'upcoming') return 'The match has not started yet, so there is no result.'
    return `The match is still in progress. Current status: ${facts.statusText || facts.scoreline}.`
  }

  if (/\b(required run rate|required rate|runs? needed|how many .* need|the target|what is the target|chase|chasing)\b/.test(lower)) {
    if (facts.state === 'upcoming') return 'The match has not started yet, so there is no target.'
    if (chase && chase.runsNeeded !== null && chase.ballsRemaining !== null) {
      const chasing = innings[1]?.team ?? facts.teamB
      if (chase.runsNeeded <= 0) {
        return `${chasing} have passed the target of ${chase.target}.`
      }
      const rrr = chase.requiredRunRate !== null ? ` (required run rate ${chase.requiredRunRate})` : ''
      return `${chasing} need ${runsLabel(chase.runsNeeded)} from ${chase.ballsRemaining} balls to chase ${chase.target}${rrr}.`
    }
    if (innings.length === 2) {
      const [first, second] = innings
      if (second.runs > first.runs) {
        return `${second.team} chased it down: ${second.runs}/${second.wickets}${second.overs ? ` in ${second.overs} overs` : ''}, passing ${first.team}'s ${first.runs}/${first.wickets}.`
      }
      return `There is no live chase: ${first.team} made ${first.runs}/${first.wickets} and ${second.team} finished on ${second.runs}/${second.wickets}.`
    }
    return `There is no chase in progress. Score: ${facts.scoreline}.`
  }

  const live = facts.live
  if (live) {
    if (/\b(who is at the crease|at the crease|who is batting|on strike|batting now|current batter|who is bowling|current bowler)\b/.test(lower)) {
      const parts: string[] = []
      if (/\b(who is bowling|current bowler)\b/.test(lower)) {
        if (live.bowler) {
          parts.push(
            `${live.bowler.name} is bowling (${live.bowler.overs} ov, ${live.bowler.runs} runs, ${live.bowler.wickets} wicket${live.bowler.wickets === 1 ? '' : 's'}).`,
          )
        }
      }
      if (live.atTheCrease.length > 0) {
        const batters = live.atTheCrease.map(
          (batter) => `${batter.name}${batter.onStrike ? ' (on strike)' : ''} ${batter.runs} off ${batter.balls}`,
        )
        parts.push(`At the crease: ${batters.join(' and ')}.`)
      }
      if (parts.length > 0) return parts.join(' ')
      return 'The live feed has not listed the batters at the crease yet.'
    }

    if (/\b(current run rate|run rate breakdown|scoring rate|run rate|\brr\b)\b/.test(lower)) {
      const rate = live.currentRunRate === null ? 'not available' : live.currentRunRate.toFixed(2)
      const extras =
        live.recentOversRaw && live.recentOversRaw.trim()
          ? ` Recent balls: ${live.recentOversRaw.trim()}.`
          : live.thisOverBalls.length > 0
            ? ` This over: ${live.thisOverBalls.join(' ')}.`
            : ''
      return `${facts.scoreline}. Current run rate: ${rate} per over.${extras}`
    }

    if (/\b(summary of the last over|last over|previous over|last six balls)\b/.test(lower)) {
      const parts: string[] = []
      if (live.lastOver) parts.push(`${live.lastOver.over} went for ${live.lastOver.runs} run${live.lastOver.runs === 1 ? '' : 's'}.`)
      if (live.thisOverBalls.length > 0) parts.push(`This over: ${live.thisOverBalls.join(' ')}.`)
      if (live.recentOversRaw && live.recentOversRaw.trim()) parts.push(`Recent balls: ${live.recentOversRaw.trim()}.`)
      const latestLine = live.recentCommentary[0]?.text
      if (latestLine) parts.push(`Latest: ${latestLine}.`)
      if (parts.length > 0) return parts.join(' ')
      return 'The live feed has not published over details for this match yet.'
    }

    if (/\b(last ball|last delivery|previous ball|latest ball)\b/.test(lower)) {
      const latest = live.recentCommentary[0]
      if (latest) return `Latest: ${latest.text}.`
      if (live.thisOverBalls.length > 0) return `This over so far: ${live.thisOverBalls.join(' ')}.`
    }
  }

  if (/\b(when|start|starts|start time|date|time|schedule|venue|where)\b/.test(lower)) {
    const when = formatStart(facts.startTime)
    const parts: string[] = []
    if (when) parts.push(`starts ${when}`)
    if (facts.venue) parts.push(`at ${facts.venue}`)
    if (facts.competition) parts.push(`in ${facts.competition}`)
    if (parts.length > 0) return `This match ${parts.join(', ')}.`
    return facts.statusText || 'The provider has not supplied a start time for this match.'
  }

  if (/\b(competition|series|tournament|league|format|match type)\b/.test(lower)) {
    const type = facts.matchType ? `${facts.matchType} format` : 'format not specified'
    return facts.competition
      ? `This is a ${type} match in ${facts.competition}.`
      : `This match is listed as ${type}; the provider has not named a competition.`
  }

  if (/\b(top scorer|highest scorer|leading scorer|most runs|top batter)\b/.test(lower)) {
    const batters = (facts.scorecard?.innings ?? []).flatMap((innings) =>
      innings.batting.map((row) => ({ ...row, team: innings.team })),
    )
    if (batters.length === 0) return `I can't answer that for this match: ${facts.limitations}`
    const top = batters.reduce((best, row) => (row.runs > best.runs ? row : best))
    return `${top.name} (${top.team}) is the top scorer in the stored scorecard with ${top.runs} runs off ${top.balls} balls.`
  }

  if (/\b(sixes|fours|boundaries)\b/.test(lower)) {
    if (!facts.scorecard || facts.scorecard.innings.length === 0) {
      return `I can't answer that for this match: ${facts.limitations}`
    }
    const sixes = facts.scorecard.innings.reduce(
      (total, innings) => total + innings.batting.reduce((sum, row) => sum + row.sixes, 0),
      0,
    )
    const fours = facts.scorecard.innings.reduce(
      (total, innings) => total + innings.batting.reduce((sum, row) => sum + row.fours, 0),
      0,
    )
    return `The stored scorecard shows ${sixes} sixes and ${fours} fours across both innings.`
  }

  if (/\b(extras|wides|no-?balls|no balls)\b/.test(lower)) {
    if (!facts.scorecard || facts.scorecard.innings.length === 0) {
      return `I can't answer that for this match: ${facts.limitations}`
    }
    const extras = facts.scorecard.innings.reduce((total, innings) => total + innings.extras.total, 0)
    const wides = facts.scorecard.innings.reduce((total, innings) => total + innings.extras.wides, 0)
    const noballs = facts.scorecard.innings.reduce((total, innings) => total + innings.extras.noballs, 0)
    return `The stored scorecard shows ${extras} extras across both innings (${wides} wides, ${noballs} no-balls).`
  }

  if (/\b(last ball|last delivery|previous ball|latest ball|last wicket|latest wicket|last over|previous over)\b/.test(lower)) {
    const latest = facts.recentDeliveries[0]
    if (!latest) return `I can't answer that for this match: ${facts.limitations}`
    if (/\b(wicket|out)\b/.test(lower)) {
      const wicket = facts.recentDeliveries.find((delivery) => delivery.wicket)
      if (!wicket) return 'No wicket appears in the stored deliveries for this match.'
      return `The latest stored wicket was at ${wicket.label}: ${wicket.description ?? `${wicket.bowler} dismissed ${wicket.batter}`}.`
    }
    return `The latest stored delivery was ${latest.label}: ${latest.description ?? `${latest.bowler} to ${latest.batter}, ${latest.runs} run${latest.runs === 1 ? '' : 's'}.`}`
  }

  if (/\b(who is batting|at the crease|on strike|who is bowling|current bowler)\b/.test(lower)) {
    const latest = facts.recentDeliveries[0]
    if (!latest) return `I can't answer that for this match: ${facts.limitations}`
    return `The latest stored delivery was bowled by ${latest.bowler} to ${latest.batter}.`
  }

  if (/\b(partnership|strike rate|economy|scorecard|dots? balls?)\b/.test(lower) && !facts.scorecard) {
    return `I can't answer that for this match: ${facts.limitations}`
  }

  if (/\b(score|scores|scoring|total|runs|status|update|summary|how is .* going|what happened|current)\b/.test(lower)) {
    if (facts.state === 'upcoming') {
      const when = formatStart(facts.startTime)
      return `The match has not started yet${when ? ` - it starts ${when}` : ''}. ${facts.statusText}`.trim()
    }
    if (innings.length === 0) return facts.statusText || 'The provider has not published a score for this match yet.'
    const pieces = innings.map(
      (entry) => `${entry.team} ${entry.runs}/${entry.wickets}${entry.overs ? ` (${entry.overs} ov)` : ''}`,
    )
    let answer = `${facts.name}: ${pieces.join(' · ')}.`
    if (chase && chase.runsNeeded !== null && chase.runsNeeded > 0 && chase.ballsRemaining !== null) {
      answer += ` ${innings[1]?.team ?? facts.teamB} need ${runsLabel(chase.runsNeeded)} from ${chase.ballsRemaining} balls.`
    }
    if (facts.state === 'completed' && facts.statusText) answer += ` ${facts.statusText}.`
    return answer
  }

  return null
}

function allowedNumbers(facts: ProviderFacts): Set<string> {
  const text = JSON.stringify(facts)
  return new Set(text.match(/\d+(?:\.\d+)?/g) ?? [])
}

export function providerAnswerIsGrounded(answer: string, facts: ProviderFacts): boolean {
  const allowed = allowedNumbers(facts)
  const tokens = answer.match(/\d+(?:\.\d+)?/g) ?? []
  return tokens.every((token) => allowed.has(token))
}

function fallbackAnswer(facts: ProviderFacts): string {
  if (facts.state === 'upcoming') {
    const when = formatStart(facts.startTime)
    return `The match has not started yet${when ? ` - it starts ${when}` : ''}. ${facts.statusText}`.trim()
  }
  return `${facts.scoreline}. ${facts.limitations} Try asking about the score, the target, the required run rate or the result.`
}

/** Grounded Ask-the-Match answers for live-feed matches, using stored data plus any live context. */
export async function answerProviderQuestion(
  question: string,
  row: Match,
  context?: LiveMatchContext,
): Promise<ProviderAskResponse> {
  const facts = await buildProviderFacts(row, context)
  const suggestions = context ? LIVE_PROVIDER_SUGGESTIONS : PROVIDER_SUGGESTIONS
  const deterministic = answerProviderFromFacts(question, facts)
  if (deterministic) {
    return {
      answer: deterministic,
      grounded: true,
      source: context ? 'database+ai' : 'database',
      lastBallSeq: 0,
      suggestions,
    }
  }

  try {
    const raw = await aiGenerateText({
      system: PROVIDER_ASK_SYSTEM,
      prompt: `FACTS: ${JSON.stringify(facts)}\n\nQUESTION: ${question}\nAnswer using only FACTS.`,
      maxOutputTokens: 140,
      temperature: 0.2,
    })
    const answer = raw.replace(/\s+/g, ' ').replace(/[*_`#]/g, '').trim()
    if (answer.length < 3 || !providerAnswerIsGrounded(answer, facts)) {
      logger.warn('ai', 'Provider ask answer rejected by number verification', { answer: answer.slice(0, 200) })
      return { answer: fallbackAnswer(facts), grounded: true, source: 'fallback', lastBallSeq: 0, suggestions }
    }
    return { answer, grounded: true, source: 'database+ai', lastBallSeq: 0, suggestions }
  } catch (error) {
    if (!(error instanceof AiUnavailableError)) {
      logger.warn('ai', 'Provider ask AI call failed, using snapshot fallback', { error: (error as Error).message })
    }
    return { answer: fallbackAnswer(facts), grounded: true, source: 'fallback', lastBallSeq: 0, suggestions }
  }
}

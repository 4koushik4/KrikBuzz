import { AiUnavailableError, aiGenerateText } from './provider'
import { answerProviderQuestion } from './providerAsk'
import { ASK_SYSTEM } from './prompts'
import { prisma } from '../config/prisma'
import {
  fetchLiveMatchContext,
  liveContextMatches,
  normalizeLiveMatchContext,
  resolveProviderMatch,
} from '../services/provider/live'
import { answerMatchesFacts, getMatchFacts, type BatterFact, type BowlerFact, type MatchFacts } from '../services/stats.service'
import { notFound } from '../utils/errors'
import { logger } from '../utils/logger'

export const SUGGESTED_QUESTIONS = [
  'What is the current score?',
  'Who is the top scorer?',
  'What happened in the last over?',
  'How many sixes have been hit?',
  'Who took the last wicket?',
  'What is the required run rate?',
  'Who is batting now?',
  'How many extras have there been?',
]

export interface AskResponse {
  answer: string
  grounded: true
  source: 'database' | 'database+ai' | 'fallback'
  lastBallSeq: number
  suggestions: string[]
}

const STOP_WORDS = new Set([
  'who', 'what', 'where', 'when', 'why', 'how', 'which', 'is', 'are', 'was', 'were', 'can', 'could', 'do', 'does',
  'did', 'will', 'would', 'should', 'the', 'a', 'an', 'in', 'of', 'on', 'at', 'to', 'for', 'and', 'or', 'but', 'if',
  'hey', 'hi', 'hello', 'tell', 'me', 'about', 'has', 'have', 'had', 'this', 'that', 'match', 'score', 'scorecard',
  'runs', 'run', 'wicket', 'wickets', 'over', 'overs', 'ball', 'balls', 'six', 'sixes', 'four', 'fours', 'rate',
  'extras', 'wide', 'wides', 'no', 'noball', 'no-ball', 'no-balls', 'scorer', 'top', 'last', 'current', 'now',
  'today', 'please', 'there', 'their', 'they', 'krikbuzz', 'ai', 't6', 't20', 'ipl', 'many', 'much', 'more', 'most',
  'so', 'far', 'yet', 'still', 'get', 'got', 'win', 'wins', 'won', 'lose', 'loses', 'losing', 'ahead', 'behind',
  'winning', 'happened', 'happen', 'happening', 'bat', 'bats', 'batting', 'batted', 'bowl', 'bowls', 'bowled',
  'bowling', 'bowler', 'bowlers', 'batter', 'batters', 'scored', 'scoring', 'makes', 'made', 'make', 'hit', 'hits',
  'take', 'took', 'taken', 'need', 'needs', 'needed', 'going', 'play', 'played', 'playing', 'team', 'teams', 'side',
  'sides', 'game', 'innings', 'partnership', 'partnerships', 'boundary', 'boundaries', 'economy', 'strike', 'dot',
  'dots', 'total', 'target', 'targets', 'chase', 'chasing', 'required', 'summary', 'recap', 'update', 'status',
  'hitting', 'batting', 'best', 'good', 'right', 'doing', 'did', 'performance', 'figures', 'spell', 'number', 'left',
])

function findBatter(question: string, facts: MatchFacts): BatterFact | undefined {
  const q = question.toLowerCase()
  return facts.batters.find((batter) => {
    const full = batter.name.toLowerCase()
    if (q.includes(full)) return true
    return full
      .split(/\s+/)
      .filter((part) => part.length >= 4)
      .some((part) => new RegExp(`\\b${part}\\b`).test(q))
  })
}

function findBowler(question: string, facts: MatchFacts): BowlerFact | undefined {
  const q = question.toLowerCase()
  return facts.bowlers.find((bowler) => {
    const full = bowler.name.toLowerCase()
    if (q.includes(full)) return true
    return full
      .split(/\s+/)
      .filter((part) => part.length >= 4)
      .some((part) => new RegExp(`\\b${part}\\b`).test(q))
  })
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function resultAnswer(facts: MatchFacts): string | null {
  if (facts.stage !== 'cycle_complete' || !facts.score.firstInnings) return null
  const first = facts.score.firstInnings
  const chaseTeam = facts.battingTeam.name
  const firstTeam = facts.bowlingTeam.name
  const chase = facts.score.runs
  const defend = first.runs
  if (chase > defend) {
    return `${chaseTeam} chased it down: ${chase}/${facts.score.wickets} in ${facts.score.overs} overs, passing ${firstTeam}'s ${defend}.`
  }
  if (defend > chase) {
    return `${firstTeam} defended ${defend}: ${chaseTeam} were restricted to ${chase}/${facts.score.wickets} in ${facts.score.overs} overs (${first.overs} overs).`
  }
  return `It ended in a tie: both teams finished on ${chase}.`
}

/** Deterministic, database-grounded answers for the common match questions. */
export function answerFromFacts(question: string, facts: MatchFacts): string | null {
  const lower = question.toLowerCase()
  const team = facts.battingTeam.name
  const target = facts.score.target
  const need = target !== null ? target - facts.score.runs : null
  const ballsLeft = facts.match.totalOvers * 6 - facts.score.legalBalls

  if (/\b(who won|who wins|who will win|the result|final result|winner)\b/.test(lower)) {
    if (facts.stage === 'cycle_complete') return resultAnswer(facts)
    if (facts.stage === 'innings_break') {
      return `Innings break: ${team} posted ${facts.score.runs}/${facts.score.wickets} in ${facts.score.overs} overs. The chase has not started yet.`
    }
    return 'The match is still in progress, so there is no result yet.'
  }

  if (/\b(required run rate|required rate|run rate required|to win|chase|chasing|can .* win|who'?s ahead|who is ahead|who'?s winning|who is winning|how many runs do .* need|how many .* need)\b/.test(lower)) {
    if (target === null || need === null) {
      if (facts.stage === 'cycle_complete') return resultAnswer(facts)
      return `${team} are batting first: ${facts.score.runs}/${facts.score.wickets} after ${facts.score.overs} overs. There is no chase yet.`
    }
    if (need <= 0) return `${team} have passed the target of ${target} with ${facts.score.wickets} wickets down.`
    if (facts.stage === 'cycle_complete' || ballsLeft <= 0) {
      return `${team} finished on ${facts.score.runs}/${facts.score.wickets} in ${facts.score.overs} overs, chasing ${target}.`
    }
    const requiredRate = ((need / ballsLeft) * 6).toFixed(2)
    return `${team} need ${need} runs from ${ballsLeft} balls (required run rate ${requiredRate}) to chase ${target}.`
  }

  if (/\b(last wicket|latest wicket|who got out|who was out|last dismissal|last batsman out)\b/.test(lower)) {
    if (!facts.lastWicket) return 'No wickets have fallen yet in this innings.'
    const wicket = facts.lastWicket
    return `${wicket.batter} was the last batter out, ${wicket.wicketType ?? 'dismissed'} off ${wicket.bowler} in over ${wicket.over + 1}.`
  }

  if (/\b(last over|previous over|most recent over|last completed over)\b/.test(lower)) {
    if (!facts.lastOver) return 'No over has been completed yet in this innings.'
    return `Last completed over (over ${facts.lastOver.over + 1}): ${facts.lastOver.balls.join(', ')} for ${facts.lastOver.runs} runs. W = wicket, wd = wide, nb = no-ball.`
  }

  if (/\b(who is batting|who'?s batting|at the crease|on strike|who is on strike)\b/.test(lower)) {
    if (!facts.atCrease.striker) return 'No batters are at the crease right now.'
    return `${facts.atCrease.striker} and ${facts.atCrease.nonStriker} are batting for ${team}; ${facts.atCrease.bowler} is bowling.`
  }

  if (/\b(who is bowling|current bowler|bowling now|who bowls next)\b/.test(lower)) {
    if (!facts.atCrease.bowler) return 'No bowler is in action right now.'
    return `${facts.atCrease.bowler} is bowling for ${facts.bowlingTeam.name}.`
  }

  if (/\b(top scorer|highest scorer|leading scorer|most runs|top batter|best batter|top run scorer)\b/.test(lower)) {
    if (!facts.topScorer) return 'No runs have been scored yet in this innings.'
    return `${facts.topScorer.name} is the top scorer for ${team} with ${facts.topScorer.runs} runs off ${facts.topScorer.balls} balls (strike rate ${facts.topScorer.strikeRate}).`
  }

  if (/\b(most sixes|how many sixes|total sixes|number of sixes)\b/.test(lower)) {
    if (facts.mostSixes) {
      return `${team} have hit ${facts.boundaries.sixes} sixes in this innings; ${facts.mostSixes.name} leads with ${facts.mostSixes.sixes}.`
    }
    return `${team} have hit ${facts.boundaries.sixes} sixes in this innings.`
  }

  if (/\b(fours|boundaries|boundary count)\b/.test(lower)) {
    return `${team} have hit ${facts.boundaries.fours} fours and ${facts.boundaries.sixes} sixes (${facts.boundaries.fours + facts.boundaries.sixes} boundaries) in this innings.`
  }

  if (/\b(extras|wides|wide|no-?balls|no balls|noball)\b/.test(lower)) {
    return `There have been ${facts.extras.total} extras in this innings: ${facts.extras.wides} wides and ${facts.extras.noballs} no-balls.`
  }

  if (/\b(run rate|scoring rate)\b/.test(lower)) {
    return `${team}'s current run rate is ${facts.score.runRate} after ${facts.score.overs} overs.`
  }

  if (/\b(summary|recap|update|status)\b/.test(lower)) {
    const latest = facts.summaries[facts.summaries.length - 1]
    if (latest) return latest.summary
    return thisFallbackSummary(facts)
  }

  const batter = findBatter(question, facts)
  if (batter && /\b(how many|runs|score|batting|strike rate|doing|made|hit)\b/.test(lower)) {
    if (batter.status === 'yet-to-bat') return `${batter.name} has not batted yet in this innings.`
    const out = batter.dismissal ? `, dismissed ${batter.dismissal}` : ''
    return `${batter.name} has ${batter.runs} runs off ${batter.balls} balls (strike rate ${batter.strikeRate}${out}).`
  }

  const bowler = findBowler(question, facts)
  if (bowler && /\b(how many|wickets|bowling|economy|figures|spell|doing|bowled)\b/.test(lower)) {
    return `${bowler.name} has ${bowler.wickets} wicket${bowler.wickets === 1 ? '' : 's'} for ${bowler.runsConceded} runs in ${bowler.overs} overs (economy ${bowler.economy}).`
  }

  if (/\b(score|scorecard|total|how many runs)\b/.test(lower)) {
    if (facts.stage === 'not_started') return 'The match has not started yet, so the score is 0/0.'
    let answer = `${team} are ${facts.score.runs}/${facts.score.wickets} after ${facts.score.overs} overs (run rate ${facts.score.runRate}).`
    if (target !== null && need !== null && need > 0 && ballsLeft > 0) {
      answer += ` Chasing ${target}, they need ${need} runs from ${ballsLeft} balls.`
    }
    return answer
  }

  return null
}

function thisFallbackSummary(facts: MatchFacts): string {
  if (facts.stage === 'not_started') return 'The match is about to begin.'
  const top = facts.topScorer ? ` ${facts.topScorer.name} leads the way with ${facts.topScorer.runs} off ${facts.topScorer.balls}.` : ''
  return `${facts.battingTeam.name} are ${facts.score.runs}/${facts.score.wickets} after ${facts.score.overs} overs at a run rate of ${facts.score.runRate}.${top}`
}

/**
 * Human names that do not exist in the live data are rejected before any intent
 * matching, so a question about an absent player can never be answered with
 * someone else's numbers. Catches capitalised names ("Virat Kohli") and
 * lowercase pairs of unknown words ("virat kohli").
 */
function findUnknownEntity(question: string, facts: MatchFacts): string | null {
  const allowed = new Set<string>()
  const addName = (name: string) => name.toLowerCase().split(/[^a-z]+/).filter(Boolean).forEach((part) => allowed.add(part))
  facts.batters.forEach((batter) => addName(batter.name))
  facts.bowlers.forEach((bowler) => addName(bowler.name))
  addName(facts.match.teamA)
  addName(facts.match.teamB)
  addName(facts.match.venue)
  allowed.add(facts.match.teamAShort.toLowerCase())
  allowed.add(facts.match.teamBShort.toLowerCase())

  const rawTokens = question
    .split(/\s+/)
    .map((word) => word.replace(/[^A-Za-z0-9'’-]/g, ''))
    .filter(Boolean)

  // 1. Capitalised words that are neither stop words nor known names.
  for (const raw of rawTokens) {
    const cleaned = raw.replace(/[^A-Za-z-]/g, '')
    if (cleaned.length < 3) continue
    if (!/^[A-Z]/.test(cleaned)) continue
    if (cleaned === cleaned.toUpperCase()) continue // cricket shorthand such as RRR or SR
    const lower = cleaned.toLowerCase()
    if (STOP_WORDS.has(lower)) continue
    if (allowed.has(lower) || allowed.has(lower.replace(/s$/, ''))) continue
    return cleaned
  }

  // 2. Two consecutive words that are both outside the match vocabulary.
  const isKnown = (word: string) =>
    word.length === 0 || /^\d+$/.test(word) || STOP_WORDS.has(word) || allowed.has(word) || allowed.has(word.replace(/s$/, ''))
  const normalized = rawTokens.map((token) => token.toLowerCase().replace(/['’]s$/, '').replace(/['’]/g, ''))
  for (let index = 0; index < normalized.length - 1; index += 1) {
    const first = normalized[index]
    const second = normalized[index + 1]
    if (first.length >= 3 && second.length >= 3 && !isKnown(first) && !isKnown(second)) {
      return `${rawTokens[index]} ${rawTokens[index + 1]}`
    }
  }
  return null
}

function fallbackAnswer(facts: MatchFacts): string {
  if (facts.stage === 'not_started') {
    return 'The match is about to start, so there are no live numbers yet. Ask again once the first ball is bowled.'
  }
  return `${thisFallbackSummary(facts)} I can only answer from the live scorecard right now - try asking about the score, top scorer, the last over, wickets or extras.`
}

export async function answerMatchQuestion(
  question: string,
  matchId = 'demo',
  liveContextRaw?: unknown,
): Promise<AskResponse> {
  const trimmed = question.trim()
  const normalizedLive = normalizeLiveMatchContext(liveContextRaw) ?? null
  const matchRow = await prisma.match.findUnique({ where: { id: matchId } })

  // Real live matches (provider rows) get the live match JSON as grounded context.
  if (matchRow?.kind === 'provider') {
    if (!matchRow.visible) throw notFound('Match not found')
    let live =
      normalizedLive && liveContextMatches(normalizedLive, matchRow.sourceMatchId ?? matchId) ? normalizedLive : null
    if (!live) live = await fetchLiveMatchContext(matchRow.sourceMatchId ?? matchId).catch(() => null)
    return (await answerProviderQuestion(trimmed, matchRow, live ?? undefined)) as unknown as AskResponse
  }

  // A live match that has not been synced to Postgres yet is resolved (and its row
  // provisioned) from the live feed; everything stays scoped to this match id.
  if (!matchRow && matchId !== 'demo') {
    const { row, context } = await resolveProviderMatch(matchId, { context: normalizedLive })
    if (row.kind === 'provider') {
      let live = context
      if (!live) live = await fetchLiveMatchContext(row.sourceMatchId ?? matchId).catch(() => null)
      return (await answerProviderQuestion(trimmed, row, live ?? undefined)) as unknown as AskResponse
    }
  }

  if (!matchRow) throw notFound('Match not found')
  const facts = await getMatchFacts(matchRow.id)

  const unknown = findUnknownEntity(trimmed, facts)
  if (unknown) {
    return {
      answer: `I couldn't find "${unknown}" in this match's live data, so I can't answer about them. I only answer from the Krikbuzz scorecard.`,
      grounded: true,
      source: 'database',
      lastBallSeq: facts.lastBallSeq,
      suggestions: SUGGESTED_QUESTIONS,
    }
  }

  const deterministic = answerFromFacts(trimmed, facts)
  if (deterministic) {
    return { answer: deterministic, grounded: true, source: 'database', lastBallSeq: facts.lastBallSeq, suggestions: SUGGESTED_QUESTIONS }
  }

  try {
    const raw = await aiGenerateText({
      system: ASK_SYSTEM,
      prompt: `FACTS: ${JSON.stringify(facts)}\n\nQUESTION: ${trimmed}\nAnswer using only FACTS.`,
      maxOutputTokens: 180,
      temperature: 0.2,
    })
    const answer = raw.replace(/\s+/g, ' ').replace(/[*_`#]/g, '').trim()
    if (answer.length < 3) throw new Error('Empty AI answer')
    if (!answerMatchesFacts(answer, facts)) {
      logger.warn('ai', 'Ask answer rejected by number verification', { answer: answer.slice(0, 200) })
      return { answer: fallbackAnswer(facts), grounded: true, source: 'fallback', lastBallSeq: facts.lastBallSeq, suggestions: SUGGESTED_QUESTIONS }
    }
    return { answer, grounded: true, source: 'database+ai', lastBallSeq: facts.lastBallSeq, suggestions: SUGGESTED_QUESTIONS }
  } catch (error) {
    if (!(error instanceof AiUnavailableError)) {
      logger.warn('ai', 'Ask AI call failed, using database fallback', { error: (error as Error).message })
    }
    return { answer: fallbackAnswer(facts), grounded: true, source: 'fallback', lastBallSeq: facts.lastBallSeq, suggestions: SUGGESTED_QUESTIONS }
  }
}

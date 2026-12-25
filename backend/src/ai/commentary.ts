import type { Ball } from '@prisma/client'
import { AiUnavailableError, aiGenerateText } from './provider'
import { COMMENTARY_SYSTEM } from './prompts'
import { logger } from '../utils/logger'

export interface DeliveryFacts {
  batter: string
  nonStriker: string
  bowler: string
  innings: number
  over: number
  ballInOver: number
  overLabel: string
  runs: number
  batterRuns: number
  extras: number
  extraType: 'wide' | 'noball' | null
  isWicket: boolean
  wicketType: string | null
}

export function deliveryFactsFromBall(ball: Ball): DeliveryFacts {
  return {
    batter: ball.batterName,
    nonStriker: ball.nonStrikerName,
    bowler: ball.bowlerName,
    innings: ball.innings,
    over: ball.overNumber,
    ballInOver: ball.ballNumber,
    overLabel: `${ball.overNumber}.${ball.ballNumber}`,
    runs: ball.batterRuns + ball.extras,
    batterRuns: ball.batterRuns,
    extras: ball.extras,
    extraType: (ball.extraType as 'wide' | 'noball' | null) ?? null,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
  }
}

/** Deterministic, always-truthful commentary used when no LLM is configured or the call fails. */
export function fallbackCommentary(facts: DeliveryFacts): string {
  const { batter, bowler, batterRuns, wicketType } = facts

  if (facts.isWicket) {
    switch (wicketType) {
      case 'bowled':
        return `Bowled him! ${bowler} knocks over ${batter} for ${batterRuns}.`
      case 'caught':
        return `Caught! ${batter} picks out the fielder and ${bowler} strikes.`
      case 'lbw':
        return `Trapped in front! ${bowler} wins the lbw shout against ${batter}.`
      case 'stumped':
        return `Stumped! ${batter} is beaten in the flight by ${bowler}.`
      default:
        return `Wicket! ${batter} departs to ${bowler}.`
    }
  }
  if (facts.extraType === 'wide') {
    return `${bowler} sprays one down the leg side, wide called.`
  }
  if (facts.extraType === 'noball') {
    return batterRuns > 0
      ? `${bowler} oversteps, no-ball, and ${batter} accepts the gift for ${batterRuns}.`
      : `${bowler} oversteps and the umpire signals no-ball.`
  }
  switch (batterRuns) {
    case 6:
      return `Maximum! ${batter} launches ${bowler} high over the ropes for six.`
    case 4:
      return `Four! ${batter} times ${bowler} beautifully through the gap.`
    case 3:
      return `Hard running from ${batter}, three runs taken off ${bowler}.`
    case 2:
      return `${batter} works ${bowler} into the gap for a comfortable couple.`
    case 1:
      return `Nudged away by ${batter} for a single off ${bowler}.`
    default:
      return `Dot ball. ${bowler} keeps ${batter} quiet with a tight line.`
  }
}

function allowedNumbers(facts: DeliveryFacts): Set<string> {
  const numbers = [
    facts.runs,
    facts.batterRuns,
    facts.extras,
    facts.over,
    facts.over + 1,
    facts.ballInOver,
    facts.innings,
    facts.overLabel,
  ].map(String)
  return new Set(numbers)
}

/**
 * Guardrail for LLM commentary: one line, short, no links, and every numeric
 * token must come straight from the delivery facts (so the model cannot invent
 * scores or milestones).
 */
export function sanitizeCommentary(text: string, facts: DeliveryFacts): string | null {
  const firstLine = text.split(/\r?\n/).find((line) => line.trim().length > 0)
  if (!firstLine) return null
  const cleaned = firstLine
    .replace(/\*\*|__|`/g, '')
    .replace(/^["'\s]+|["'\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (cleaned.length < 8 || cleaned.length > 170) return null
  if (/https?:\/\/|www\.|@\w+|#\w+/.test(cleaned)) return null
  // Spelled-out numbers can't be checked against the facts, so reject milestone claims outright.
  if (/\b(fifty|century|hundred|half[- ]century|double[- ]century|milestone|five[- ]for|fifer|hat[- ]trick)\b/i.test(cleaned)) {
    return null
  }

  const allowed = allowedNumbers(facts)
  const tokens = cleaned.match(/\d+(?:\.\d+)?/g) ?? []
  for (const token of tokens) {
    if (!allowed.has(token)) return null
  }
  return cleaned
}

/** Generate one commentary line for a persisted ball: LLM when available, template otherwise. */
export async function generateBallCommentary(facts: DeliveryFacts): Promise<{ commentary: string; source: 'ai' | 'fallback' }> {
  try {
    const raw = await aiGenerateText({
      system: COMMENTARY_SYSTEM,
      prompt: `FACTS: ${JSON.stringify(facts)}\nWrite the commentary line for this delivery.`,
      maxOutputTokens: 80,
      temperature: 0.8,
    })
    const sanitized = sanitizeCommentary(raw, facts)
    if (sanitized) return { commentary: sanitized, source: 'ai' }

    logger.warn('ai', 'Commentary failed validation, using fallback', { raw: raw.slice(0, 200) })
    return { commentary: fallbackCommentary(facts), source: 'fallback' }
  } catch (error) {
    if (!(error instanceof AiUnavailableError)) {
      logger.warn('ai', 'Commentary generation failed, using fallback', { error: (error as Error).message })
    }
    return { commentary: fallbackCommentary(facts), source: 'fallback' }
  }
}

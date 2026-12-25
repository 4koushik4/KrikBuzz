import { Prisma, type InningsSummary } from '@prisma/client'
import { prisma } from '../config/prisma'
import { AiUnavailableError, aiGenerateText } from '../ai/provider'
import { SUMMARY_SYSTEM } from '../ai/prompts'
import { answerMatchesFacts, getInningsFacts, type InningsFacts } from './stats.service'
import { publishEvent } from '../realtime/bus'
import { logger } from '../utils/logger'
import type { InningsSummaryPayload } from '../realtime/events'

export function toSummaryPayload(row: InningsSummary): InningsSummaryPayload {
  return {
    id: row.id,
    innings: row.innings,
    cycle: row.cycle,
    summary: row.summary,
    highlights: (row.highlights as string[]) ?? [],
    source: row.source,
    createdAt: row.createdAt.toISOString(),
  }
}

/** Exactly three highlights, each computed from stored balls - never from a model. */
export function buildHighlights(facts: InningsFacts): string[] {
  const team = facts.battingTeam.name
  const score = facts.score
  const highlights: string[] = []

  if (facts.topScorer && (facts.topScorer.balls > 0 || facts.topScorer.runs > 0)) {
    highlights.push(
      `${facts.topScorer.name} top-scored for ${team} with ${facts.topScorer.runs} off ${facts.topScorer.balls} balls (strike rate ${facts.topScorer.strikeRate}).`,
    )
  } else {
    highlights.push(`${team} finished on ${score.runs}/${score.wickets} after ${score.overs} overs.`)
  }

  const bestStand = [...facts.partnerships].sort((a, b) => b.runs - a.runs)[0]
  if (bestStand && bestStand.runs > 0) {
    highlights.push(
      `${team} struck ${score.fours} fours and ${score.sixes} sixes; the biggest partnership was worth ${bestStand.runs} runs off ${bestStand.balls} balls.`,
    )
  } else {
    highlights.push(`${team} struck ${score.fours} fours and ${score.sixes} sixes in the innings.`)
  }

  if (facts.bestBowler && facts.bestBowler.wickets > 0) {
    highlights.push(
      `${facts.bestBowler.name} led ${facts.bowlingTeam.name} with ${facts.bestBowler.wickets}/${facts.bestBowler.runsConceded} in ${facts.bestBowler.overs} overs.`,
    )
  } else if (facts.bestBowler && facts.bestBowler.legalBalls > 0) {
    highlights.push(
      `${facts.bestBowler.name} was the pick of the bowlers for ${facts.bowlingTeam.name}, conceding ${facts.bestBowler.runsConceded} in ${facts.bestBowler.overs} overs.`,
    )
  } else {
    highlights.push(`${facts.bowlingTeam.name} took ${score.wickets} wicket${score.wickets === 1 ? '' : 's'} and conceded ${score.extras.total} extras.`)
  }

  return highlights.slice(0, 3)
}

export function deterministicSummary(facts: InningsFacts): string {
  const team = facts.battingTeam.name
  const score = facts.score
  let text = `${team} posted ${score.runs}/${score.wickets} after ${score.overs} overs at a run rate of ${score.runRate}.`
  if (facts.topScorer && facts.topScorer.balls > 0) {
    text += ` ${facts.topScorer.name} top-scored with ${facts.topScorer.runs} off ${facts.topScorer.balls} balls.`
  }
  text += ` ${team} hit ${score.fours} fours and ${score.sixes} sixes`
  if (facts.bestBowler && facts.bestBowler.wickets > 0) {
    text += `, while ${facts.bestBowler.name} returned ${facts.bestBowler.wickets}/${facts.bestBowler.runsConceded} for ${facts.bowlingTeam.name}.`
  } else {
    text += '.'
  }
  return text
}

async function generateSummaryText(facts: InningsFacts): Promise<{ summary: string; source: 'ai' | 'fallback' }> {
  try {
    const raw = await aiGenerateText({
      system: SUMMARY_SYSTEM,
      prompt: `FACTS: ${JSON.stringify(facts)}\nWrite the innings recap.`,
      maxOutputTokens: 160,
      temperature: 0.6,
    })
    const cleaned = raw.replace(/\s+/g, ' ').replace(/[*_`#]/g, '').trim()
    if (cleaned.length >= 20 && cleaned.length <= 420 && answerMatchesFacts(cleaned, facts)) {
      return { summary: cleaned, source: 'ai' }
    }
    logger.warn('ai', 'Innings summary failed validation, using deterministic recap')
    return { summary: deterministicSummary(facts), source: 'fallback' }
  } catch (error) {
    if (!(error instanceof AiUnavailableError)) {
      logger.warn('ai', 'Innings summary generation failed, using deterministic recap', {
        error: (error as Error).message,
      })
    }
    return { summary: deterministicSummary(facts), source: 'fallback' }
  }
}

/**
 * Create the one-and-only innings summary for (match, cycle, innings) and
 * broadcast it. Idempotent: an existing row is returned as-is.
 */
export async function ensureInningsSummary(
  matchId: string,
  cycle: number,
  innings: number,
): Promise<InningsSummaryPayload | null> {
  const key = { matchId_cycle_innings: { matchId, cycle, innings } }
  const existing = await prisma.inningsSummary.findUnique({ where: key })
  if (existing) return toSummaryPayload(existing)

  const facts = await getInningsFacts(matchId, cycle, innings)
  if (facts.overs.length === 0) return null

  const highlights = buildHighlights(facts)
  const { summary, source } = await generateSummaryText(facts)

  try {
    const row = await prisma.inningsSummary.create({
      data: { matchId, cycle, innings, summary, highlights, source },
    })
    await publishEvent(matchId, { type: 'innings_summary', summary: toSummaryPayload(row) })
    return toSummaryPayload(row)
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const raced = await prisma.inningsSummary.findUnique({ where: key })
      return raced ? toSummaryPayload(raced) : null
    }
    throw error
  }
}

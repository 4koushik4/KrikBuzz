import { z } from 'zod'
import { AiUnavailableError, aiGenerateObject } from './provider'
import { MODERATION_SYSTEM } from './prompts'
import { logger } from '../utils/logger'

export interface ModerationResult {
  allowed: boolean
  reason: string | null
  source: 'ai' | 'filter'
}

const moderationSchema = z.object({
  allowed: z.boolean(),
  reason: z.string().max(160).nullable(),
})

const SEVERE_TERMS = [
  'faggot',
  'nigger',
  'nigga',
  'retard',
  'chink',
  'kike',
  'tranny',
  'cunt',
  'motherfucker',
  'whore',
  'slut',
  'rape',
  'porn',
]

const THREAT_PATTERNS = [
  /\bi(?: will|'ll| am going to| wanna) (kill|murder|hurt|stab|shoot|beat|break|smash)\b/,
  /\b(kill|murder|stab|shoot|hurt|beat|break)\s+(you|your|him|her|them|his|their)\b/,
  /\b(your|ur) (legs|arms|face|neck|head) (will|is going to|gonna)\b/,
  /\bkill myself\b|\bkill your ?self\b|\bgo die\b|\bsuicide\b/,
  /\bi know where you live\b|\bfind (you|your house)\b/,
]

const LINK_PATTERN = /\b(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(com|net|org|xyz|ru|info|io|ly)\b/i
const CONTACT_SPAM = /(?:\+?\d[\d\s-]{8,}\d)/

/** Squash obfuscation: lowercase, strip digits-for-letters, collapse repeated letters. */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/[^a-z\s']/g, ' ')
    .replace(/([a-z])\1{2,}/g, '$1$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Deterministic safety filter. This is the fallback when no LLM is configured and
 * a fast pre-check in front of the LLM classifier (unsafe messages are always
 * blocked, even if the model would have allowed them).
 */
export function filterModerate(text: string): ModerationResult {
  const normalized = normalize(text)
  const compact = normalized.replace(/[\s']/g, '')

  if (LINK_PATTERN.test(text) || CONTACT_SPAM.test(text)) {
    return { allowed: false, reason: 'Links and contact spam are not allowed in fan chat.', source: 'filter' }
  }
  for (const term of SEVERE_TERMS) {
    if (normalized.includes(term) || compact.includes(term)) {
      return { allowed: false, reason: 'Abusive or hateful language is not allowed.', source: 'filter' }
    }
  }
  for (const pattern of THREAT_PATTERNS) {
    if (pattern.test(normalized)) {
      return { allowed: false, reason: 'Threats and harassment are not allowed.', source: 'filter' }
    }
  }
  if (/\b(f+u+c+k+|s+h+i+t+|b+i+t+c+h+|a+s+s+h+o+l+e+|b+a+s+t+a+r+d+)\w*\b/.test(normalized)) {
    return { allowed: false, reason: 'Please keep the chat respectful - no profanity.', source: 'filter' }
  }
  return { allowed: true, reason: null, source: 'filter' }
}

const FLAG_TERMS = [
  'idiot',
  'stupid',
  'loser',
  'shut up',
  'trash',
  'useless',
  'clown',
  'dumb',
  'moron',
  'pathetic',
  'scam',
  'cheat',
  'fixed',
  'spam',
]

/**
 * Lightweight heuristic that pre-flags borderline messages for the admin
 * moderation queue. It never blocks a message; it only highlights it for review.
 */
export function moderationFlagReason(text: string): string | null {
  if (LINK_PATTERN.test(text) || CONTACT_SPAM.test(text)) return 'Possible link or contact spam'
  const normalized = text.toLowerCase()
  for (const term of FLAG_TERMS) {
    if (new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(normalized)) {
      return `Contains "${term}"`
    }
  }
  if (text.length >= 12 && /[A-Z]/.test(text) && text === text.toUpperCase()) {
    return 'Shouting (all caps)'
  }
  return null
}

/** AI moderation via the configured LLM, with the deterministic filter as backstop. */
export async function moderateMessage(text: string): Promise<ModerationResult> {
  const preCheck = filterModerate(text)
  if (!preCheck.allowed) return preCheck

  try {
    const result = await aiGenerateObject({
      system: MODERATION_SYSTEM,
      prompt: `Chat message: ${JSON.stringify(text)}`,
      schema: moderationSchema,
      maxOutputTokens: 80,
      temperature: 0,
    })
    if (!result.allowed) {
      return {
        allowed: false,
        reason: (result.reason ?? 'This message was flagged by moderation.').slice(0, 160),
        source: 'ai',
      }
    }
    return { allowed: true, reason: null, source: 'ai' }
  } catch (error) {
    if (!(error instanceof AiUnavailableError)) {
      logger.warn('ai', 'Moderation call failed, using deterministic filter', { error: (error as Error).message })
    }
    return preCheck
  }
}

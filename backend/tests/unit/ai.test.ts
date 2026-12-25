import { describe, expect, it } from 'vitest'
import { fallbackCommentary, sanitizeCommentary, type DeliveryFacts } from '../../src/ai/commentary'
import { filterModerate, moderateMessage } from '../../src/ai/moderation'
import { getAiStatus } from '../../src/ai/provider'

const FACTS: DeliveryFacts = {
  batter: 'Arjun Rathore',
  nonStriker: 'Vihaan Malhotra',
  bowler: 'Naveen Pillai',
  innings: 1,
  over: 2,
  ballInOver: 4,
  overLabel: '2.4',
  runs: 4,
  batterRuns: 4,
  extras: 0,
  extraType: null,
  isWicket: false,
  wicketType: null,
}

describe('commentary guardrails', () => {
  it('accepts a grounded line that only uses delivery numbers', () => {
    expect(
      sanitizeCommentary('"**FOUR!** Arjun Rathore drills Naveen Pillai through cover."', FACTS),
    ).toBe('FOUR! Arjun Rathore drills Naveen Pillai through cover.')
    expect(sanitizeCommentary('Crunching drive from Arjun Rathore, 4 runs off 1 ball in over 2.4.', FACTS)).toBe(
      'Crunching drive from Arjun Rathore, 4 runs off 1 ball in over 2.4.',
    )
  })

  it('rejects invented numbers, links, mentions and long output', () => {
    expect(sanitizeCommentary('That is the fifty for Arjun Rathore!', FACTS)).toBeNull()
    expect(sanitizeCommentary('Arjun Rathore brings up his 50 in style.', FACTS)).toBeNull()
    expect(sanitizeCommentary('Free streaming at www.example.com right now.', FACTS)).toBeNull()
    expect(sanitizeCommentary('Follow @krikbuzz for more!', FACTS)).toBeNull()
    expect(sanitizeCommentary('Four! ' + 'great shot '.repeat(20), FACTS)).toBeNull()
    expect(sanitizeCommentary('   ', FACTS)).toBeNull()
    expect(sanitizeCommentary('Four', FACTS)).toBeNull()
  })

  it('uses only the first non-empty line', () => {
    expect(sanitizeCommentary('\n\nFour! Arjun Rathore nails the drive.\nA second line.', FACTS)).toBe(
      'Four! Arjun Rathore nails the drive.',
    )
  })

  it('produces truthful fallback commentary for every outcome type', () => {
    expect(fallbackCommentary(FACTS)).toBe('Four! Arjun Rathore times Naveen Pillai beautifully through the gap.')
    expect(fallbackCommentary({ ...FACTS, batterRuns: 6, runs: 6 })).toContain('six')
    expect(fallbackCommentary({ ...FACTS, batterRuns: 0, runs: 0 })).toContain('Dot ball')
    expect(fallbackCommentary({ ...FACTS, extras: 1, extraType: 'wide', batterRuns: 0, runs: 1 })).toContain('wide')
    expect(fallbackCommentary({ ...FACTS, extras: 1, extraType: 'noball', batterRuns: 0, runs: 1 })).toContain('no-ball')
    expect(
      fallbackCommentary({ ...FACTS, batterRuns: 0, runs: 0, isWicket: true, wicketType: 'bowled' }),
    ).toBe('Bowled him! Naveen Pillai knocks over Arjun Rathore for 0.')
    expect(
      fallbackCommentary({ ...FACTS, batterRuns: 0, runs: 0, isWicket: true, wicketType: 'caught' }),
    ).toBe('Caught! Arjun Rathore picks out the fielder and Naveen Pillai strikes.')
  })
})

describe('chat moderation filter', () => {
  it('allows normal cricket banter', () => {
    for (const text of [
      'What a shot! Chennai need 12 off 6.',
      'Mumbai Mavericks are batting well, come on!',
      'That lbw looked close, great over by Qureshi.',
      'This match is insane, 2 wides in a row.',
    ]) {
      const result = filterModerate(text)
      expect(result, text).toMatchObject({ allowed: true, reason: null })
    }
  })

  it('blocks threats including obfuscated spelling', () => {
    expect(filterModerate('I will kill you after the match')).toMatchObject({
      allowed: false,
      reason: 'Threats and harassment are not allowed.',
    })
    expect(filterModerate('k1ll your self').allowed).toBe(false)
    expect(filterModerate("i'll hurt you").allowed).toBe(false)
    expect(filterModerate('i know where you live').allowed).toBe(false)
  })

  it('blocks slurs, profanity, links and phone numbers', () => {
    expect(filterModerate('you are a f4ggot').reason).toBe('Abusive or hateful language is not allowed.')
    expect(filterModerate('this is fucking rubbish').reason).toContain('profanity')
    expect(filterModerate('free stream at www.spam.com').reason).toContain('Links')
    expect(filterModerate('call me on +91 98765 43210').reason).toContain('Links')
  })

  it('falls back to the deterministic filter when no LLM is configured', async () => {
    expect(getAiStatus()).toMatchObject({ available: false, provider: 'none' })
    const allowed = await moderateMessage('Great batting from Chennai Chargers!')
    expect(allowed).toMatchObject({ allowed: true, source: 'filter' })
    const blocked = await moderateMessage('I will kill you')
    expect(blocked).toMatchObject({ allowed: false, source: 'filter' })
  })
})

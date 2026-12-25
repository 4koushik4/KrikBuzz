import { describe, expect, it } from 'vitest'
import { moderationFlagReason } from '../../src/ai/moderation'
import { recentSystemErrors, recordSystemError } from '../../src/utils/errorLog'

describe('moderationFlagReason', () => {
  it('flags borderline abusive language and shouting', () => {
    expect(moderationFlagReason('That umpire is an idiot')).toBe('Contains "idiot"')
    expect(moderationFlagReason('STOP SHOUTING AT THE UMPIRE')).toBe('Shouting (all caps)')
    expect(moderationFlagReason('check out http://spam.example')).toBe('Possible link or contact spam')
  })

  it('does not flag normal fan messages', () => {
    expect(moderationFlagReason('What a six by India!')).toBeNull()
    expect(moderationFlagReason('Great over from the spinners')).toBeNull()
  })
})

describe('system error log', () => {
  it('keeps the most recent errors first', () => {
    recordSystemError('api', 'first error')
    recordSystemError('server', 'second error')
    const errors = recentSystemErrors(5)
    expect(errors[0]).toMatchObject({ source: 'server', message: 'second error' })
    expect(errors.some((entry) => entry.message === 'first error')).toBe(true)
  })
})

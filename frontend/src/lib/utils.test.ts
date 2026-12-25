import { describe, expect, it } from 'vitest'
import { avatarTone, clockTime, cn, initials, relativeTime } from './utils'

describe('cn', () => {
  it('joins truthy class names and skips falsy values', () => {
    expect(cn('flex', false, undefined, null, 'gap-2')).toBe('flex gap-2')
    expect(cn(false)).toBe('')
  })
})

describe('initials', () => {
  it('derives up to two uppercase initials from names', () => {
    expect(initials('Arjun Rathore')).toBe('AR')
    expect(initials('Karthik Subramanian Iyer')).toBe('KI')
    expect(initials('pranav')).toBe('PR')
    expect(initials('  ')).toBe('?')
    expect(initials('')).toBe('?')
  })
})

describe('avatarTone', () => {
  it('is stable per name and spreads names across the palette', () => {
    expect(avatarTone('Aarav Predictor')).toBe(avatarTone('Aarav Predictor'))
    const tones = new Set(['Arjun', 'Vihaan', 'Kabir', 'Rohan', 'Aditya', 'Neel', 'Sameer', 'Yash'].map(avatarTone))
    expect(tones.size).toBeGreaterThan(1)
  })
})

describe('relativeTime', () => {
  const now = Date.parse('2026-01-01T12:00:30.000Z')

  it('formats recent timestamps across second, minute, hour and day ranges', () => {
    expect(relativeTime('2026-01-01T12:00:28.000Z', now)).toBe('just now')
    expect(relativeTime('2026-01-01T12:00:15.000Z', now)).toBe('15s ago')
    expect(relativeTime('2026-01-01T11:55:00.000Z', now)).toBe('5m ago')
    expect(relativeTime('2026-01-01T09:00:00.000Z', now)).toBe('3h ago')
    expect(relativeTime('2025-12-30T12:00:00.000Z', now)).toBe('2d ago')
  })

  it('clamps future timestamps to just now and tolerates invalid input', () => {
    expect(relativeTime('2026-01-01T12:01:00.000Z', now)).toBe('just now')
    expect(relativeTime('not-a-date', now)).toBe('')
  })
})

describe('clockTime', () => {
  it('returns an empty string for invalid dates', () => {
    expect(clockTime('nope')).toBe('')
    expect(clockTime('2026-01-01T12:00:00.000Z').length).toBeGreaterThan(0)
  })
})

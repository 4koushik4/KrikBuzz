import { describe, expect, it } from 'vitest'
import {
  cricketStateFromItem,
  formatDecimal,
  formatMatchStart,
  isTerminalMatchState,
  parseMatchTitle,
  phaseFromState,
  sanitizeCommentaryHtml,
  toCricketCard,
} from './cricket'

describe('parseMatchTitle', () => {
  it('splits teams and result text around the dash separator', () => {
    expect(parseMatchTitle('IND vs SL - IND won')).toEqual({
      teamA: 'IND',
      teamB: 'SL',
      statusText: 'IND won',
      descriptor: null,
    })
  })

  it('peels a trailing match descriptor off the second team', () => {
    expect(parseMatchTitle('Thailand vs Uzbekistan 3rd T20I')).toEqual({
      teamA: 'Thailand',
      teamB: 'Uzbekistan',
      statusText: null,
      descriptor: '3rd T20I',
    })
  })

  it('treats a trailing LIVE marker as status rather than a team name', () => {
    expect(parseMatchTitle('South Zone PDC vs Real Challengers Bengaluru LIVE 118th Match, Group D')).toEqual({
      teamA: 'South Zone PDC',
      teamB: 'Real Challengers Bengaluru',
      statusText: 'Live',
      descriptor: '118th Match, Group D',
    })
  })

  it('parses compact bullet-formatted result titles with venues and scores', () => {
    expect(
      parseMatchTitle(
        '2nd T20I • Cuttack, Barabati Stadium India IND 191-8 (20) Sri Lanka SL 161-7 (20) India won by 30 runs',
      ),
    ).toMatchObject({
      descriptor: '2nd T20I',
      teamA: 'India',
      teamAShort: 'IND',
      scoreA: '191-8 (20)',
      teamB: 'Sri Lanka',
      teamBShort: 'SL',
      scoreB: '161-7 (20)',
      statusText: 'India won by 30 runs',
    })

    expect(
      parseMatchTitle(
        '2nd Test • Adelaide, Adelaide Oval New Zealand NZ 384 & 329-8 d Australia AUS 363 & 273 New Zealand won by 77 runs',
      ),
    ).toMatchObject({
      descriptor: '2nd Test',
      teamA: 'New Zealand',
      teamAShort: 'NZ',
      scoreA: '384 & 329-8 d',
      teamB: 'Australia',
      teamBShort: 'AUS',
      scoreB: '363 & 273',
      statusText: 'New Zealand won by 77 runs',
    })
  })

  it('falls back safely for empty titles', () => {
    expect(parseMatchTitle('')).toEqual({ teamA: 'Team 1', teamB: 'Team 2', statusText: null, descriptor: null })
  })
})

describe('toCricketCard', () => {
  it('derives state, team codes and descriptors from live feed items', () => {
    const card = toCricketCard({
      match_id: '151239',
      category: 'live',
      title: 'AUS vs NZ - Preview',
      url: 'https://example.com',
    })
    expect(card).toMatchObject({
      id: '151239',
      state: 'upcoming',
      teamA: 'AUS',
      teamB: 'NZ',
      teamAShort: 'AUS',
      teamBShort: 'NZ',
      statusText: 'Preview',
    })
  })

  it('marks recent results as completed and in-progress live items as live', () => {
    expect(
      toCricketCard({
        match_id: '1',
        category: 'recent',
        title: 'England vs Australia - England won by 5 wickets',
        url: '',
      }).state,
    ).toBe('completed')

    const live = toCricketCard({ match_id: '2', category: 'live', title: 'Thailand vs Uzbekistan', url: '' })
    expect(live.state).toBe('live')
    expect(live.teamAShort).toBe('TH')
    expect(live.teamBShort).toBe('UZ')
  })
})

describe('cricketStateFromItem', () => {
  it('keeps previews out of the live state even when tagged live', () => {
    expect(cricketStateFromItem({ category: 'live', title: 'AUS vs NZ - Preview' })).toBe('upcoming')
  })

  it('moves finished matches to completed regardless of their tag', () => {
    expect(cricketStateFromItem({ category: 'live', title: 'IND vs SL - IND won' })).toBe('completed')
    expect(cricketStateFromItem({ category: 'upcoming', title: 'IND vs SL - Match abandoned' })).toBe('completed')
  })

  it('detects in-progress status text even when the feed tags the match upcoming', () => {
    expect(cricketStateFromItem({ category: 'upcoming', title: 'IND vs SL - IND need 45 runs' })).toBe('live')
    expect(cricketStateFromItem({ category: 'upcoming', title: 'IND vs SL - Innings break' })).toBe('live')
    expect(cricketStateFromItem({ category: 'upcoming', title: 'IND vs SL - LIVE' })).toBe('live')
  })

  it('falls back to the category tag when the title has no status text', () => {
    expect(cricketStateFromItem({ category: 'upcoming', title: 'BAN vs AFG' })).toBe('upcoming')
    expect(cricketStateFromItem({ category: 'recent', title: 'BAN vs AFG' })).toBe('completed')
    expect(cricketStateFromItem({ category: 'live', title: 'BAN vs AFG' })).toBe('live')
  })
})

describe('match state helpers', () => {
  it('treats only final states as terminal so polling stops there', () => {
    expect(isTerminalMatchState('Complete')).toBe(true)
    expect(isTerminalMatchState('Result')).toBe(true)
    expect(isTerminalMatchState('completed')).toBe(true)
    expect(isTerminalMatchState('In Progress')).toBe(false)
    expect(isTerminalMatchState('Preview')).toBe(false)
    expect(isTerminalMatchState(null)).toBe(false)
  })

  it('maps raw states to card phases', () => {
    expect(phaseFromState('Complete')).toBe('completed')
    expect(phaseFromState('Preview')).toBe('upcoming')
    expect(phaseFromState('In Progress')).toBe('live')
  })
})

describe('sanitizeCommentaryHtml', () => {
  it('keeps b, i and br while stripping attributes and unsafe elements', () => {
    const raw =
      '<b>Boundary!</b> <i>through cover</i><br><img src=x onerror="alert(1)">' +
      '<a href="javascript:alert(1)">click</a><script>alert(1)</script><b onclick="x">safe</b>'
    expect(sanitizeCommentaryHtml(raw)).toBe('<b>Boundary!</b> <i>through cover</i><br>click<b>safe</b>')
  })

  it('escapes stray angle brackets and ampersands', () => {
    expect(sanitizeCommentaryHtml('1 < 2 & 3 > 2')).toBe('1 &lt; 2 &amp; 3 &gt; 2')
  })

  it('returns an empty string for empty commentary', () => {
    expect(sanitizeCommentaryHtml('')).toBe('')
  })
})

describe('formatMatchStart', () => {
  it('formats epoch milliseconds as a local en-IN date and time', () => {
    const timestamp = Date.UTC(2026, 11, 26, 14, 30)
    expect(formatMatchStart(timestamp)).toBe(
      new Date(timestamp).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }),
    )
  })

  it('returns null when the timestamp is missing or invalid', () => {
    expect(formatMatchStart(null)).toBeNull()
    expect(formatMatchStart(undefined)).toBeNull()
    expect(formatMatchStart(Number.NaN)).toBeNull()
  })
})

describe('formatDecimal', () => {
  it('formats finite numbers and falls back for missing values', () => {
    expect(formatDecimal(8.05)).toBe('8.05')
    expect(formatDecimal(12)).toBe('12.00')
    expect(formatDecimal(null)).toBe('—')
    expect(formatDecimal(Number.NaN)).toBe('—')
  })
})

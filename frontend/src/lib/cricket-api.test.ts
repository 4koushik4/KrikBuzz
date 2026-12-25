import { afterEach, describe, expect, it, vi } from 'vitest'
import { CRICKET_API_BASE_URL, CricketApiError, fetchAllMatches, fetchMatchUI } from './cricket-api'

function mockJson(payload: unknown, init: { ok?: boolean; status?: number } = {}) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => payload,
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('fetchAllMatches', () => {
  it('normalizes lists, drops malformed rows and keeps the API counts', async () => {
    const fetchMock = mockJson({
      live: [
        { match_id: '151657', category: 'live', title: 'IND vs SL - IND won', url: 'https://cb/1' },
        { title: 'missing id' },
      ],
      recent: [{ match_id: 99, category: 'recent', title: 'A vs B - A won', url: '' }],
      upcoming: [
        {
          match_id: '5',
          category: 'upcoming',
          title: 'C vs D - Preview',
          url: 'https://cb/5',
          match_start_timestamp: 1798241400000,
        },
        { match_id: '6', category: 'upcoming', title: 'E vs F', url: '', match_start_timestamp: null },
      ],
      counts: { live: 14, recent: 143, upcoming: 14 },
    })

    const result = await fetchAllMatches()
    expect(fetchMock).toHaveBeenCalledWith(
      `${CRICKET_API_BASE_URL}/api/matches/all`,
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    )
    expect(result.live).toEqual([
      {
        match_id: '151657',
        category: 'live',
        title: 'IND vs SL - IND won',
        url: 'https://cb/1',
        match_start_timestamp: null,
      },
    ])
    expect(result.recent[0]?.match_id).toBe('99')
    expect(result.upcoming).toHaveLength(2)
    expect(result.upcoming[0]?.match_start_timestamp).toBe(1798241400000)
    expect(result.upcoming[1]?.match_start_timestamp).toBeNull()
    expect(result.counts).toEqual({ live: 14, recent: 143, upcoming: 14 })
  })

  it('falls back to list lengths when counts are missing', async () => {
    mockJson({ live: [], recent: [{ match_id: '1', category: 'recent', title: 'A vs B', url: '' }], upcoming: [] })
    const result = await fetchAllMatches()
    expect(result.counts).toEqual({ live: 0, recent: 1, upcoming: 0 })
  })

  it('raises a friendly server error on 5xx responses', async () => {
    mockJson('boom', { ok: false, status: 500 })
    await expect(fetchAllMatches()).rejects.toMatchObject({
      name: 'CricketApiError',
      kind: 'server',
      status: 500,
    })
  })

  it('raises a network error when the request cannot be sent', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(fetchAllMatches()).rejects.toMatchObject({ kind: 'network' })
  })

  it('raises an invalid error when the payload has no match arrays', async () => {
    mockJson({ message: 'unexpected' })
    await expect(fetchAllMatches()).rejects.toBeInstanceOf(CricketApiError)
  })
})

describe('fetchMatchUI', () => {
  it('normalizes the complete dashboard payload and fills safe defaults', async () => {
    const fetchMock = mockJson({
      match_id: '151657',
      state: 'Complete',
      status: 'India won by 30 runs',
      format: 'T20',
      series: 'Sri Lanka tour of India, 2026',
      venue: 'Barabati Stadium, Cuttack',
      teams: { team1: { name: 'India', short: 'IND' }, team2: { name: 'Sri Lanka', short: 'SL' } },
      current: {
        this_over_balls: ['0', '0', '6', 'Wd', 1],
        recent_overs_raw: '... | 0 0 6 Wd 0 1 0',
        run_rate: 8.05,
        dot_balls_recent: 6,
        at_the_crease: [],
        bowler: null,
      },
      innings: [
        {
          innings_id: 1,
          batting_team: 'India',
          short_name: 'IND',
          score: '191/8',
          overs: 20,
          run_rate: 9.55,
          summary_counts: { fours: 10, sixes: 11, extras: 8, wides: 6, no_balls: 0, byes: 0, leg_byes: 2 },
          batting: [
            { name: 'Ishan Kishan', how_out: 'c Kusal Mendis b Dasun Shanaka', runs: 82, balls: 54, fours: 7, sixes: 2, strike_rate: 151.85 },
          ],
          bowling: [{ name: 'Nuwan Thushara', overs: 4, maidens: 0, runs: 31, wickets: 2, economy: 7.8, wides: 2, no_balls: 0 }],
        },
      ],
      momentum: [{ over: 'Ov 19', runs: 5 }, { over: 'Ov 20', runs: 8 }],
      commentary: [
        { over: null, innings_id: 2, team: 'SL', event: 'FIFTY', text: '<b>Fifty!</b>', timestamp: 1798132370219, batter: '', bowler: '' },
        { over: null, event: 'BALL', text: '   ' },
      ],
    })

    const result = await fetchMatchUI('151657')
    expect(fetchMock).toHaveBeenCalledWith(
      `${CRICKET_API_BASE_URL}/api/match/151657/ui`,
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    )
    expect(result.match_id).toBe('151657')
    expect(result.teams.team1).toEqual({ name: 'India', short: 'IND' })
    expect(result.current.this_over_balls).toEqual(['0', '0', '6', 'Wd', '1'])
    expect(result.current.bowler).toBeNull()
    expect(result.current.at_the_crease).toEqual([])
    expect(result.innings[0]?.summary_counts.fours).toBe(10)
    expect(result.innings[0]?.bowling[0]?.runs).toBe(31)
    expect(result.momentum).toEqual([
      { over: 'Ov 19', runs: 5 },
      { over: 'Ov 20', runs: 8 },
    ])
    expect(result.commentary).toHaveLength(1)
    expect(result.commentary[0]?.event).toBe('FIFTY')
  })

  it('returns empty collections when optional sections are missing', async () => {
    mockJson({ match_id: '9', state: 'Preview', status: '', teams: {} })
    const result = await fetchMatchUI('9')
    expect(result.innings).toEqual([])
    expect(result.momentum).toEqual([])
    expect(result.commentary).toEqual([])
    expect(result.current.this_over_balls).toEqual([])
    expect(result.teams.team1.name).toBe('Team 1')
  })

  it('maps 404 responses to a not-found error', async () => {
    mockJson('not found', { ok: false, status: 404 })
    await expect(fetchMatchUI('0')).rejects.toMatchObject({ kind: 'not-found', status: 404 })
  })

  it('rejects a missing match id before fetching', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchMatchUI('  ')).rejects.toMatchObject({ kind: 'invalid' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

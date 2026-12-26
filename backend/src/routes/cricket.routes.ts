import { Router } from 'express'

const router = Router()

const UPSTREAM_BASE = (process.env.CRICKET_API_BASE_URL ?? 'https://cricbuzzscrapper.onrender.com').replace(/\/+$/, '')
const MATCHES_TTL_MS = 10_000
const MATCH_DETAIL_TTL_MS = 1_500
const UPSTREAM_TIMEOUT_MS = 25_000
const SAFE_MATCH_ID = /^[a-zA-Z0-9_-]{1,40}$/

interface UpstreamListItem {
  match_id: string
  category: 'live' | 'recent' | 'upcoming'
  title: string
  url: string
  match_start_timestamp?: number | null
}

interface UpstreamMatchesPayload {
  live: UpstreamListItem[]
  recent: UpstreamListItem[]
  upcoming: UpstreamListItem[]
  counts: { live: number; recent: number; upcoming: number }
}

let matchesCache: { at: number; data: UpstreamMatchesPayload } | null = null
let matchesInFlight: Promise<UpstreamMatchesPayload | null> | null = null
const detailCache = new Map<string, { at: number; data: Record<string, unknown> }>()

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'TM'
  if (parts.length === 1) return parts[0].slice(0, 3).toUpperCase()
  return parts
    .slice(0, 3)
    .map((p) => p[0])
    .join('')
    .toUpperCase()
}

function parseTitleForFallback(title: string, category: UpstreamListItem['category']) {
  const raw = title.trim()
  let teamsPart = raw
  let statusText = ''
  const sep = raw.search(/\s+-\s+/)
  if (sep > 0) {
    teamsPart = raw.slice(0, sep).trim()
    statusText = raw.slice(sep + 3).trim()
  }

  let team1 = 'Team 1'
  let team2 = 'Team 2'
  let format = ''
  let series = ''

  const bulletIdx = raw.indexOf('•')
  if (bulletIdx > 0 && !/\s+vs\.?\s+/i.test(raw)) {
    format = raw.slice(0, bulletIdx).trim()
    const body = raw.slice(bulletIdx + 1).trim()
    const pair = /^(.+?)\s+([A-Z][A-Z0-9]{1,6})\s+.*?\s+(.+?)\s+([A-Z][A-Z0-9]{1,6})\b/.exec(body)
    if (pair) {
      team1 = pair[1].split(',').pop()?.trim() || pair[2]
      team2 = pair[3].trim() || pair[4]
      statusText = category === 'recent' ? 'Match complete' : 'Live'
    } else {
      team1 = raw
      team2 = 'TBA'
    }
  } else {
    const vs = /^(.+?)\s+vs\.?\s+(.+)$/i.exec(teamsPart)
    if (vs) {
      team1 = vs[1].trim()
      let right = vs[2].trim()
      const desc = /\s+(\d+(?:st|nd|rd|th)?\b.*|Final.*|Qualifier.*|Eliminator.*|Group\s+[A-Z].*)$/i.exec(right)
      if (desc && desc.index > 0) {
        series = desc[1].trim()
        right = right.slice(0, desc.index).trim()
      }
      right = right.replace(/\s+LIVE$/i, '').trim()
      team2 = right || 'Team 2'
    } else {
      team1 = teamsPart || 'Match'
      team2 = 'TBA'
    }
  }

  const lowerStatus = statusText.toLowerCase()
  let state = 'Preview'
  if (/\b(won|beat|defeated|drawn|tied|abandoned|no result|cancelled|complete)\b/.test(lowerStatus) || category === 'recent') {
    state = 'Complete'
  } else if (category === 'live' && !/\b(preview|upcoming|scheduled|yet to begin)\b/.test(lowerStatus)) {
    state = 'In Progress'
  }

  return {
    team1: { name: team1, short: /^[A-Z0-9]{2,5}$/.test(team1) ? team1 : initials(team1) },
    team2: { name: team2, short: /^[A-Z0-9]{2,5}$/.test(team2) ? team2 : initials(team2) },
    state,
    status: statusText || (state === 'Complete' ? 'Match complete' : state === 'Preview' ? 'Match preview — scorecard opens at the toss' : 'Live score details syncing'),
    format,
    series,
  }
}

async function fetchUpstreamJson(pathname: string): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS)
  try {
    return await fetch(`${UPSTREAM_BASE}${pathname}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
}

async function getCachedMatches(): Promise<UpstreamMatchesPayload | null> {
  if (matchesCache && Date.now() - matchesCache.at < MATCHES_TTL_MS) {
    return matchesCache.data
  }
  if (matchesInFlight) return matchesInFlight

  matchesInFlight = (async () => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await fetchUpstreamJson('/api/matches/all')
        if (!response.ok) continue
        const json = (await response.json()) as UpstreamMatchesPayload
        if (json && (Array.isArray(json.live) || Array.isArray(json.recent) || Array.isArray(json.upcoming))) {
          matchesCache = { at: Date.now(), data: json }
          return json
        }
      } catch {
        // Retry once before returning stale cache.
      }
    }
    return matchesCache?.data ?? null
  })().finally(() => {
    matchesInFlight = null
  })

  return matchesInFlight
}

function findListItem(data: UpstreamMatchesPayload | null, matchId: string): UpstreamListItem | null {
  if (!data) return null
  const all = [...(data.live ?? []), ...(data.recent ?? []), ...(data.upcoming ?? [])]
  return all.find((item) => String(item.match_id) === matchId) ?? null
}

function buildFallbackMatchUI(matchId: string, item: UpstreamListItem | null): Record<string, unknown> {
  const parsed = item
    ? parseTitleForFallback(item.title ?? '', item.category)
    : {
        team1: { name: 'Team 1', short: 'T1' },
        team2: { name: 'Team 2', short: 'T2' },
        state: 'Preview',
        status: 'Detailed scorecard is currently unavailable for this match.',
        format: '',
        series: '',
      }

  return {
    match_id: matchId,
    state: parsed.state,
    status: parsed.status,
    format: parsed.format,
    series: parsed.series,
    venue: '',
    match_start_timestamp: item?.match_start_timestamp ?? null,
    teams: { team1: parsed.team1, team2: parsed.team2 },
    current: {
      this_over_balls: [],
      recent_overs_raw: null,
      run_rate: null,
      dot_balls_recent: 0,
      at_the_crease: [],
      bowler: null,
    },
    innings: [],
    momentum: [],
    commentary: [],
    _fallback: true,
  }
}

router.get(['/matches/all', '/api/matches/all'], async (_req, res) => {
  const data = await getCachedMatches()
  if (!data) {
    res.status(503).json({ error: { code: 'LIVE_FEED_UNAVAILABLE', message: 'Live cricket feed is temporarily unavailable.' } })
    return
  }
  res.json(data)
})

router.get(['/match/:matchId/ui', '/api/match/:matchId/ui'], async (req, res) => {
  const rawId = String(req.params.matchId ?? '').replace(/^cb-/, '').trim()
  if (!SAFE_MATCH_ID.test(rawId)) {
    res.status(400).json({ error: { code: 'INVALID_MATCH_ID', message: 'Invalid match id.' } })
    return
  }

  const cached = detailCache.get(rawId)
  if (cached && Date.now() - cached.at < MATCH_DETAIL_TTL_MS) {
    res.json(cached.data)
    return
  }

  try {
    const response = await fetchUpstreamJson(`/api/match/${encodeURIComponent(rawId)}/ui`)
    if (response.ok) {
      const json = (await response.json()) as Record<string, unknown>
      if (json && typeof json === 'object') {
        detailCache.set(rawId, { at: Date.now(), data: json })
        res.json(json)
        return
      }
    }
  } catch {
    // Fall through to cached or synthesized preview below.
  }

  if (cached) {
    res.json(cached.data)
    return
  }

  const list = await getCachedMatches()
  const item = findListItem(list, rawId)
  if (item) {
    res.json(buildFallbackMatchUI(rawId, item))
    return
  }

  res.status(404).json({ error: { code: 'MATCH_NOT_FOUND', message: 'This match is not available on the live data service.' } })
})

export default router

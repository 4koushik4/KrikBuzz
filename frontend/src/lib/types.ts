export type Role = 'fan' | 'admin'

export interface User {
  id: string
  email: string
  name: string
  role: Role
  active?: boolean
  favoriteTeam?: string
  city?: string
  bio?: string
  createdAt?: string
  updatedAt?: string
  lastSeenAt?: string | null
}

export interface AuthResponse {
  token: string
  user: User
}

export type PredictionBucket = '0-5' | '6-10' | '11+'

export interface SerializedBall {
  id: string
  seq: number
  cycle: number
  innings: number
  over: number
  ball: number
  runs: number
  batterRuns: number
  extras: number
  extraType: 'wide' | 'noball' | null
  isLegal: boolean
  wicket: boolean
  wicketType: string | null
  type: 'normal' | 'wicket' | 'wide' | 'noball'
  label: string
  /** Over.ball position as supplied by the source (e.g. "16.2"). */
  overLabel?: string
  batter: string
  nonStriker: string
  bowler: string
  commentary: string | null
  commentarySource: string | null
  /** Original description from the source page (verified deliveries only). */
  description?: string | null
  dataType?: string
  createdAt: string
}

export interface InningsScore {
  runs: number
  wickets: number
  legalBalls: number
  overs: string
  runRate: number
  fours: number
  sixes: number
  dotBalls: number
  boundaries: number
  extras: { total: number; wides: number; noballs: number }
}

export interface BattingRow {
  name: string
  runs: number
  balls: number
  fours: number
  sixes: number
  strikeRate: number
  out: boolean
  dismissal: string | null
  status: 'batting' | 'out' | 'not-out' | 'yet-to-bat'
}

export interface BowlingRow {
  name: string
  overs: string
  legalBalls: number
  runsConceded: number
  wickets: number
  economy: number
  wides: number
  noballs: number
}

export interface TeamInfo {
  code: string
  name: string
}

export interface InningsCard {
  score: InningsScore
  battingTeam: TeamInfo
  batting: BattingRow[]
  bowling: BowlingRow[]
}

export interface LiveProgress {
  cycle: number
  innings: number
  runs: number
  wickets: number
  legalBalls: number
  overs: string
  runRate: number
  striker: string | null
  nonStriker: string | null
  nextBowler: string | null
  lastBatter: string | null
  lastBowler: string | null
  overNumber: number
  ballNumber: number
  nextBallStartsOver?: boolean
  inningsComplete: boolean
  inningsBreak: boolean
  cycleComplete: boolean
  matchStarted: boolean
  target: number | null
  firstInnings: InningsScore | null
}

export interface PredictionWindow {
  innings: number
  openOver: number | null
  lockedOver: number | null
  secondsUntilLock: number | null
  inningsBreak: boolean
  cycleComplete: boolean
}

export interface InningsSummary {
  id: string
  innings: number
  cycle: number
  summary: string
  highlights: string[]
  source: string
  createdAt: string
}

export interface MatchSnapshot {
  kind: 'demo'
  match: {
    id: string
    internalMatchId: string
    sourceType: string
    sourceMatchId: string | null
    dataType: string
    lastSyncedAt: string | null
    dataFreshness: number | null
    name: string
    teamA: string
    teamB: string
    teamAShort: string
    teamBShort: string
    venue: string
    status: string
    totalOvers: number
    currentInnings: number
    currentCycle: number
    squads: { A: Array<{ name: string; role: string }>; B: Array<{ name: string; role: string }> }
  }
  progress: LiveProgress
  scorecard: InningsCard
  firstInningsCard: InningsCard | null
  recentBalls: SerializedBall[]
  commentary: SerializedBall[]
  overAggregates: Array<{ over: number; runs: number; balls: string[] }>
  predictionWindow: PredictionWindow
  summaries: InningsSummary[]
  lastSeq: number
  serverTime: string
}

export interface MatchSummary {
  kind: 'demo'
  id: string
  internalMatchId: string
  sourceType: string
  sourceMatchId: string | null
  dataType: string
  lastSyncedAt: string | null
  dataFreshness: number | null
  name: string
  teamA: string
  teamB: string
  teamAShort: string
  teamBShort: string
  venue: string
  status: string
  totalOvers: number
  currentInnings: number
  currentCycle: number
  progress: LiveProgress
  battingTeam: TeamInfo
  predictionWindow: PredictionWindow
  lastBall: SerializedBall | null
}

/* ------------------------------------------------------------------ */
/* Live-feed (provider-synced) matches                                */
/* ------------------------------------------------------------------ */

export type ProviderState = 'live' | 'upcoming' | 'completed'

export interface ProviderInnings {
  team: string
  teamShort: string
  teamImage: string | null
  runs: number
  wickets: number
  overs: string
  legalBalls: number | null
  runRate: number
}

export interface ProviderSnapshotData {
  state: ProviderState
  statusText: string
  innings: ProviderInnings[]
  target: number | null
  runsNeeded: number | null
  ballsRemaining: number | null
  requiredRunRate: number | null
}

export interface ScraperProbe {
  reachable: boolean
  service: string
  version: string | null
  /** ok | degraded | blocked | error | idle | syncing | unreachable */
  status: string
  /** ok | blocked | robots_disallowed | rate_limited | unavailable | unknown */
  state: string
  limitation: string | null
  syncEnabled: boolean
  running: boolean
  lastSyncAt: string | null
  lastAttemptAt: string | null
  nextSyncAt: string | null
  discovered: { live: number; upcoming: number; completed: number; total: number }
  activeMatches: number
  requestsMade: number
  cacheHits: number
  retries: number
  lastDataFreshness: number | null
  rateLimitPerMinute: number
  lastError: string | null
}

export interface ProviderMeta {
  name: string
  configured: boolean
  lastAttemptAt: string | null
  lastSuccessAt: string | null
  lastError: string | null
  lastErrorAt: string | null
  stale: boolean
  staleAfterMs: number
  scraper: ScraperProbe
  autoSync: {
    enabled: boolean
    liveIntervalMs: number
    idleIntervalMs: number
    nextAt: string | null
    scheduledDelayMs: number | null
  }
}

export interface ProviderMatchSummary {
  kind: 'provider'
  id: string
  internalMatchId: string
  sourceType: string
  sourceMatchId: string | null
  dataType: string
  dataFreshness: number | null
  name: string
  teamA: string
  teamB: string
  teamAShort: string
  teamBShort: string
  teamAImage: string | null
  teamBImage: string | null
  venue: string
  status: ProviderState
  statusText: string
  competition: string | null
  matchType: string | null
  startTime: string | null
  totalOvers: number
  innings: ProviderInnings[]
  scoreline: string
  lastSyncedAt: string | null
  scorecardAvailable: boolean
}

export interface ProviderUpdate {
  id: string
  at: string
  state: ProviderState
  statusText: string
  scoreline: string
}

export interface ProviderBattingRow {
  name: string
  runs: number
  balls: number
  fours: number
  sixes: number
  strike_rate: number
  dismissal: string | null
  status: string
}

export interface ProviderBowlingRow {
  name: string
  overs: string
  maidens: number
  runs_conceded: number
  wickets: number
  economy: number
  wides: number
  noballs: number
}

export interface ProviderScorecardInnings {
  innings: number
  team: string
  team_short: string
  runs: number
  wickets: number
  overs: string
  run_rate: number
  extras: { total: number; wides: number; noballs: number; byes: number; leg_byes: number }
  batting: ProviderBattingRow[]
  bowling: ProviderBowlingRow[]
}

export interface ProviderScorecard {
  innings: ProviderScorecardInnings[]
}

export interface ProviderMatchDetail {
  kind: 'provider'
  match: {
    id: string
    internalMatchId: string
    name: string
    kind: 'provider'
    sourceType: string
    sourceMatchId: string | null
    dataType: string
    dataFreshness: number | null
    competition: string | null
    matchType: string | null
    status: ProviderState
    statusText: string
    venue: string
    startTime: string | null
    teamA: string
    teamB: string
    teamAShort: string
    teamBShort: string
    teamAImage: string | null
    teamBImage: string | null
    totalOvers: number
  }
  snapshot: ProviderSnapshotData
  scorecard: ProviderScorecard | null
  updates: ProviderUpdate[]
  provider: ProviderMeta
  lastSyncedAt: string | null
  lastSeq: number
  deliveryCount: number
  serverTime: string
}

export type AnyMatchSnapshot = MatchSnapshot | ProviderMatchDetail
export type MatchListItem = MatchSummary | ProviderMatchSummary

export interface MatchesResponse {
  matches: MatchListItem[]
  provider: ProviderMeta
  serverTime: string
}

/* ------------------------------------------------------------------ */
/* Admin                                                               */
/* ------------------------------------------------------------------ */

export interface AdminSyncRun {
  id: string
  provider: string
  trigger: string
  status: 'running' | 'success' | 'failed' | string
  startedAt: string
  finishedAt: string | null
  durationMs: number | null
  matchesSeen: number
  matchesCreated: number
  matchesUpdated: number
  deliveriesNew: number
  deliveriesSkipped: number
  requestsMade: number | null
  cacheHits: number | null
  error: string | null
}

export interface AdminMatchRow {
  id: string
  kind: string
  sourceType: string
  sourceMatchId: string | null
  dataType: string
  name: string
  teamA: string
  teamB: string
  teamAShort: string
  teamBShort: string
  status: string
  statusText: string | null
  competition: string | null
  matchType: string | null
  startTime: string | null
  lastSyncedAt: string | null
  visible: boolean
}

export interface AdminSystemError {
  at: string
  source: string
  message: string
}

export interface AdminOverview {
  provider: ProviderMeta & {
    status: {
      name: string
      configured: boolean
      lastAttemptAt: string | null
      lastSuccessAt: string | null
      lastError: string | null
      lastErrorAt: string | null
      scraperState: string | null
      scraperLimitation: string | null
      discoveredActive: number | null
      requestsMade: number | null
      cacheHits: number | null
    }
  }
  syncRuns: AdminSyncRun[]
  failedRuns: AdminSyncRun[]
  matches: AdminMatchRow[]
  summary: { users: number; providerMatches: Record<string, number> }
  simulator: {
    enabled: boolean
    running: boolean
    active?: boolean
    leader: boolean
    intervalMs: number
    match: {
      id: string
      status: string
      currentCycle: number
      currentInnings: number
      totalOvers: number
      balls: number
    } | null
  }
  realtime: {
    connections: number
    perMatch: Record<string, number>
    commentaryQueue: { pending: number; active: number }
  }
  ai: { available: boolean; provider: string; model: string | null }
  system?: {
    backend: { status: string; uptimeSeconds: number; nodeEnv: string }
    database: { connected: boolean; latencyMs: number | null; error: string | null }
    websocket: { status: string; connections: number; rooms: number }
    ai: { available: boolean; provider: string; model: string | null }
    errors: AdminSystemError[]
  }
  serverTime: string
}

export interface UserStorageStatus {
  provider: 'supabase' | 'memory'
  configured: boolean
  hasServiceKey: boolean
  tableReady: boolean
  lastSyncedAt: string | null
  lastError: string | null
  setupHint: string | null
}

export interface AdminUser {
  id: string
  name: string
  email: string
  role: Role
  active: boolean
  favoriteTeam?: string
  city?: string
  bio?: string
  createdAt: string
  updatedAt?: string
  lastSeenAt?: string | null
  predictions: number
  chatMessages: number
}

export interface AdminChatMessage {
  id: string
  matchId: string
  matchName: string
  userId: string
  userName: string
  userEmail: string
  userActive: boolean
  text: string
  flagged: boolean
  flagReason: string | null
  createdAt: string
}

export interface LeaderboardEntry {
  rank: number
  userId: string
  name: string
  points: number
  correctPredictions: number
  predictionCount: number
}

export type ChatReactionKey = 'fire' | 'clap' | 'six' | 'four' | 'wicket' | 'laugh'

export interface ChatReactionSummary {
  key: ChatReactionKey
  count: number
  userIds: string[]
}

export interface ChatMessage {
  id: string
  userId: string
  name: string
  text: string
  createdAt: string
  reactions?: ChatReactionSummary[]
}

export interface Prediction {
  id: string
  matchId: string
  cycle: number
  innings: number
  over: number
  bucket: string
  points: number
  status: 'pending' | 'scored'
  createdAt: string
  scoredAt: string | null
  actualRuns?: number | null
  actualBucket?: string | null
}

export interface AskResponse {
  answer: string
  grounded: true
  source: 'database' | 'database+ai' | 'fallback'
  lastBallSeq: number
  suggestions: string[]
}

export type WsEvent =
  | { type: 'hello'; matchId: string; serverTime: string; connections: number }
  | { type: 'ball'; seq: number; ball: SerializedBall }
  | { type: 'commentary'; seq: number; commentary: string; source: 'ai' | 'fallback' }
  | {
      type: 'over_complete'
      cycle: number
      innings: number
      over: number
      totalRuns: number
      actualBucket: string
      scoredPredictions: number
    }
  | { type: 'leaderboard'; entries: LeaderboardEntry[] }
  | { type: 'innings_summary'; summary: InningsSummary }
  | { type: 'cycle_started'; cycle: number; startedAt: string }
  | { type: 'chat'; message: ChatMessage }
  | { type: 'chat_reaction'; messageId: string; reactions: ChatReactionSummary[] }
  | { type: 'chat_burst'; id: string; emoji: string; label: string; at: string }
  | { type: 'snapshot_updated'; matchId: string; state: string; statusText: string; scoreline: string; at: string }
  | { type: 'pong'; time: string }

export type ConnectionStatus = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'offline' | 'signed-out'

import { z } from 'zod'

/**
 * Wire schemas for the internal Cricbuzz data service responses.
 * Every payload the Node backend consumes is validated here before use.
 */

export const teamRefSchema = z.object({
  name: z.string().min(1),
  short: z.string().min(1),
  image: z.string().nullable().optional(),
})

export const inningsSummarySchema = z.object({
  team: z.string().min(1),
  team_short: z.string().min(1),
  runs: z.number().int().nonnegative(),
  wickets: z.number().int().min(0).max(10),
  overs: z.string(),
  legal_balls: z.number().int().nonnegative().nullable().optional(),
  run_rate: z.number().nonnegative(),
})

export const matchStateSchema = z.enum(['live', 'upcoming', 'completed'])

export const matchSummarySchema = z.object({
  internal_match_id: z.string().min(1),
  source_type: z.literal('CRICBUZZ'),
  source_match_id: z.string().min(1),
  data_type: z.literal('SCORE_SNAPSHOT'),
  title: z.string().min(1),
  competition: z.string().nullable().optional(),
  format: z.string().nullable().optional(),
  venue: z.string().nullable().optional(),
  state: matchStateSchema,
  status_text: z.string(),
  start_time: z.string().nullable().optional(),
  teams: z.array(teamRefSchema),
  innings: z.array(inningsSummarySchema),
  scoreline: z.string(),
  source_url: z.string().nullable().optional(),
  last_synced_at: z.string(),
  data_freshness: z.number().int().nonnegative(),
  deliveries_available: z.boolean().optional(),
  commentary_available: z.boolean().optional(),
  scorecard_available: z.boolean().optional(),
})

export const scraperStateSchema = z.enum([
  'ok',
  'blocked',
  'robots_disallowed',
  'rate_limited',
  'unavailable',
  'unknown',
])

export const syncStatusSchema = z.object({
  service: z.string(),
  enabled: z.boolean(),
  running: z.boolean(),
  status: z.enum(['idle', 'syncing', 'ok', 'degraded', 'blocked', 'error']),
  scraper_state: scraperStateSchema,
  limitation: z.string().nullable(),
  last_attempt_at: z.string().nullable(),
  last_success_at: z.string().nullable(),
  last_error: z.string().nullable(),
  last_error_at: z.string().nullable(),
  last_duration_ms: z.number().int().nullable(),
  next_sync_at: z.string().nullable(),
  discovered: z.record(z.string(), z.number().int()),
  active_matches: z.number().int(),
  requests_made: z.number().int(),
  cache_hits: z.number().int(),
  retries: z.number().int(),
  rate_limit_per_minute: z.number().int(),
  last_data_freshness: z.number().int().nullable(),
})

export const matchesResponseSchema = z.object({
  service: z.string(),
  source_type: z.literal('CRICBUZZ'),
  server_time: z.string(),
  sync: syncStatusSchema,
  matches: z.array(matchSummarySchema),
})

export const commentaryEntrySchema = z.object({
  source_match_id: z.string(),
  innings: z.number().int(),
  ball_label: z.string().nullable().optional(),
  over: z.number().int().nullable().optional(),
  ball: z.number().int().nullable().optional(),
  text: z.string(),
  batter: z.string().nullable().optional(),
  bowler: z.string().nullable().optional(),
  runs: z.number().int().nullable().optional(),
  is_wicket: z.boolean(),
  source_timestamp: z.string().nullable().optional(),
  source_type: z.literal('CRICBUZZ'),
  data_type: z.literal('COMMENTARY'),
})

export const deliverySchema = z.object({
  delivery_key: z.string().min(1),
  source_match_id: z.string().min(1),
  innings: z.number().int().nonnegative(),
  over: z.number().int().nonnegative(),
  ball: z.number().int().nonnegative(),
  ball_label: z.string().min(1),
  batter: z.string().nullable().optional(),
  bowler: z.string().nullable().optional(),
  runs: z.number().int().nonnegative(),
  batter_runs: z.number().int().nonnegative(),
  extras: z.number().int().nonnegative(),
  extra_type: z.string().nullable().optional(),
  is_legal: z.boolean(),
  is_wicket: z.boolean(),
  wicket_type: z.string().nullable().optional(),
  description: z.string(),
  source_timestamp: z.string().nullable().optional(),
  source_type: z.literal('CRICBUZZ'),
  data_type: z.literal('DELIVERY'),
  revision: z.number().int().min(1),
})

export const deliveriesResponseSchema = z.object({
  internal_match_id: z.string(),
  source_type: z.literal('CRICBUZZ'),
  source_match_id: z.string(),
  data_type: z.literal('DELIVERY'),
  count: z.number().int(),
  last_synced_at: z.string().nullable(),
  data_freshness: z.number().int().nullable(),
  deliveries: z.array(deliverySchema),
})

export const commentaryResponseSchema = z.object({
  internal_match_id: z.string(),
  source_type: z.literal('CRICBUZZ'),
  source_match_id: z.string(),
  data_type: z.literal('COMMENTARY'),
  count: z.number().int(),
  last_synced_at: z.string().nullable(),
  data_freshness: z.number().int().nullable(),
  entries: z.array(commentaryEntrySchema),
})

export const battingRowSchema = z.object({
  name: z.string(),
  runs: z.number().int(),
  balls: z.number().int(),
  fours: z.number().int(),
  sixes: z.number().int(),
  strike_rate: z.number(),
  dismissal: z.string().nullable(),
  status: z.string(),
})

export const bowlingRowSchema = z.object({
  name: z.string(),
  overs: z.string(),
  maidens: z.number().int(),
  runs_conceded: z.number().int(),
  wickets: z.number().int(),
  economy: z.number(),
  wides: z.number().int(),
  noballs: z.number().int(),
})

export const extrasSchema = z.object({
  total: z.number().int(),
  wides: z.number().int(),
  noballs: z.number().int(),
  byes: z.number().int(),
  leg_byes: z.number().int(),
})

export const scorecardInningsSchema = z.object({
  innings: z.number().int(),
  team: z.string(),
  team_short: z.string(),
  runs: z.number().int(),
  wickets: z.number().int(),
  overs: z.string(),
  run_rate: z.number(),
  extras: extrasSchema,
  batting: z.array(battingRowSchema),
  bowling: z.array(bowlingRowSchema),
})

export const scorecardSchema = z.object({
  innings: z.array(scorecardInningsSchema),
})

export const scorecardResponseSchema = z.object({
  internal_match_id: z.string(),
  source_type: z.literal('CRICBUZZ'),
  source_match_id: z.string(),
  data_type: z.literal('SCORECARD'),
  available: z.boolean(),
  last_synced_at: z.string().nullable(),
  data_freshness: z.number().int().nullable(),
  scorecard: scorecardSchema.nullable(),
})

export const matchDetailSchema = matchSummarySchema.extend({
  scorecard: scorecardSchema.nullable(),
  commentary_count: z.number().int(),
  delivery_count: z.number().int(),
  recent_commentary: z.array(commentaryEntrySchema),
})

export const healthSchema = z.object({
  status: z.string(),
  service: z.string(),
  version: z.string(),
  time: z.string(),
  matches_stored: z.number().int(),
  last_success_at: z.string().nullable(),
  scraper_state: scraperStateSchema,
  limitation: z.string().nullable(),
})

export const syncTriggerResponseSchema = z.object({
  triggered: z.boolean(),
  already_running: z.boolean(),
  status: syncStatusSchema,
})

export type WireTeamRef = z.infer<typeof teamRefSchema>
export type WireInningsSummary = z.infer<typeof inningsSummarySchema>
export type WireMatchSummary = z.infer<typeof matchSummarySchema>
export type WireSyncStatus = z.infer<typeof syncStatusSchema>
export type WireMatchesResponse = z.infer<typeof matchesResponseSchema>
export type WireMatchDetail = z.infer<typeof matchDetailSchema>
export type WireDelivery = z.infer<typeof deliverySchema>
export type WireDeliveriesResponse = z.infer<typeof deliveriesResponseSchema>
export type WireScorecardResponse = z.infer<typeof scorecardResponseSchema>
export type WireScorecardInnings = z.infer<typeof scorecardInningsSchema>
export type WireScorecard = z.infer<typeof scorecardSchema>
export type WireCommentaryResponse = z.infer<typeof commentaryResponseSchema>
export type WireHealth = z.infer<typeof healthSchema>
export type WireSyncTriggerResponse = z.infer<typeof syncTriggerResponseSchema>

import { Router, type Request } from 'express'
import { askBodySchema, ask } from '../controllers/ask.controller'
import { burstBodySchema, chatBodySchema, history, postBurst, postChat, reactToChat, reactionBodySchema } from '../controllers/chat.controller'
import { getBalls, getMatch, listMatches } from '../controllers/match.controller'
import { leaderboard, makePrediction, myPredictions, predictBodySchema } from '../controllers/prediction.controller'
import { simulate, simulateBodySchema } from '../controllers/simulate.controller'
import { optionalAuth, requireAdmin, requireAuth } from '../middleware/auth'
import { rateLimit } from '../middleware/rateLimit'
import { validate } from '../middleware/validate'

const router = Router()

const userKey = (req: Request) => req.user?.id ?? req.ip ?? 'anon'
const predictLimiter = rateLimit({ name: 'predict', windowMs: 60_000, max: 60, key: userKey })
const askLimiter = rateLimit({ name: 'ask', windowMs: 60_000, max: 40, key: userKey })
const reactionLimiter = rateLimit({ name: 'reaction', windowMs: 10_000, max: 30, key: userKey })
const burstLimiter = rateLimit({ name: 'burst', windowMs: 10_000, max: 40, key: userKey })

router.get('/', listMatches)
router.post(
  '/:matchId/predictions',
  requireAuth,
  predictLimiter,
  validate({ body: predictBodySchema }),
  makePrediction,
)
router.get('/:matchId/predictions', requireAuth, myPredictions)
router.get('/:matchId/leaderboard', leaderboard)
router.get('/:matchId/chat', history)
router.post('/:matchId/chat', requireAuth, validate({ body: chatBodySchema }), postChat)
router.post('/:matchId/chat/burst', optionalAuth, burstLimiter, validate({ body: burstBodySchema }), postBurst)
router.post(
  '/:matchId/chat/:messageId/reactions',
  requireAuth,
  reactionLimiter,
  validate({ body: reactionBodySchema }),
  reactToChat,
)
router.post('/:matchId/ask', optionalAuth, askLimiter, validate({ body: askBodySchema }), ask)
router.post('/:matchId/simulate', requireAuth, requireAdmin, validate({ body: simulateBodySchema }), simulate)
router.get('/:matchId/balls', getBalls)
router.get('/:matchId', getMatch)

export default router

import { Router, type Request } from 'express'
import {
  listUsers,
  overview,
  setMatchVisibility,
  syncNow,
  updateUserRole,
} from '../controllers/admin.controller'
import { requireAdmin, requireAuth } from '../middleware/auth'
import { rateLimit } from '../middleware/rateLimit'

const router = Router()

// Every admin route re-verifies the JWT and the admin role from the database.
router.use(requireAuth, requireAdmin)

const syncLimiter = rateLimit({
  name: 'admin-sync',
  windowMs: 60_000,
  max: 6,
  key: (req: Request) => req.user?.id ?? req.ip ?? 'admin',
})

router.get('/overview', overview)
router.post('/sync', syncLimiter, syncNow)
router.patch('/matches/:matchId/visibility', setMatchVisibility)
router.get('/users', listUsers)
router.patch('/users/:userId/role', updateUserRole)

export default router

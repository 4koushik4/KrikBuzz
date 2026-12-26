import { Router } from 'express'
import { login, loginSchema, me, signup, signupSchema, updateMe, updateProfileSchema } from '../controllers/auth.controller'
import { requireAuth } from '../middleware/auth'
import { rateLimit } from '../middleware/rateLimit'
import { validate } from '../middleware/validate'

const router = Router()

const authLimiter = rateLimit({ name: 'auth', windowMs: 10 * 60_000, max: 40 })

router.post('/signup', authLimiter, validate({ body: signupSchema }), signup)
router.post('/login', authLimiter, validate({ body: loginSchema }), login)
router.get('/me', requireAuth, me)
router.patch('/me', requireAuth, validate({ body: updateProfileSchema }), updateMe)

export default router

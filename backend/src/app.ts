import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import cors from 'cors'
import express from 'express'
import { getAiStatus } from './ai/provider'
import { corsOrigins, env } from './config/env'
import { errorHandler, notFoundHandler } from './middleware/error'
import { rateLimit } from './middleware/rateLimit'
import { requestLogger } from './middleware/requestLogger'
import { busConfig, getBusMode } from './realtime/bus'
import adminRoutes from './routes/admin.routes'
import authRoutes from './routes/auth.routes'
import cricketRoutes from './routes/cricket.routes'
import matchRoutes from './routes/match.routes'

const here = path.dirname(fileURLToPath(import.meta.url))
const frontendDist = path.resolve(here, '../../frontend/dist')

export function createApp() {
  const app = express()
  app.set('trust proxy', 1)
  app.disable('x-powered-by')

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    res.setHeader('X-Frame-Options', 'SAMEORIGIN')
    next()
  })

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true)
        if (corsOrigins.includes(origin)) return callback(null, true)
        if (env.NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
          return callback(null, true)
        }
        return callback(null, false)
      },
      methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  )

  app.use(express.json({ limit: '100kb' }))
  app.use(requestLogger)

  // Liveness probe: no rate limit, no database dependency.
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' })
  })

  app.get('/api/status', (_req, res) => {
    res.json({
      ai: getAiStatus(),
      realtime: { bus: getBusMode(), redisConfigured: busConfig.redisConfigured },
      time: new Date().toISOString(),
    })
  })

  app.use('/api', rateLimit({ name: 'api', windowMs: env.RATE_LIMIT_WINDOW_MS, max: env.RATE_LIMIT_MAX }))
  app.use('/api/auth', authRoutes)
  app.use('/api/cricket', cricketRoutes)
  app.use('/api/matches', matchRoutes)
  app.use('/api/admin', adminRoutes)

  if (fs.existsSync(path.join(frontendDist, 'index.html'))) {
    app.use(express.static(frontendDist))
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        return next()
      }
      return res.sendFile(path.join(frontendDist, 'index.html'))
    })
  }

  app.use(notFoundHandler)
  app.use(errorHandler)
  return app
}

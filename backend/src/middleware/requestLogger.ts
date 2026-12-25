import type { NextFunction, Request, Response } from 'express'
import { logger } from '../utils/logger'

/** Structured access log: one JSON line per request with status and latency. */
export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const startedAt = process.hrtime.bigint()
  res.on('finish', () => {
    if (req.originalUrl === '/api/health') return
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000
    logger.info('http', 'request', {
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
    })
  })
  next()
}

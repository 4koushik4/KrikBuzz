import type { NextFunction, Request, Response } from 'express'
import { getRedis } from '../config/redis'
import { AppError } from '../utils/errors'

export interface RateLimitOptions {
  /** Bucket name used in the Redis key. */
  name: string
  windowMs: number
  max: number
  /** Defaults to the client IP. */
  key?: (req: Request) => string
}

// In-memory fallback used when REDIS_URL is not configured (single instance only).
const memoryBuckets = new Map<string, { count: number; resetAt: number }>()

/**
 * Fixed-window rate limiter. Uses Redis INCR/PEXPIRE when REDIS_URL is set so
 * limits are shared by every backend instance; otherwise falls back to process
 * memory (documented single-instance limitation).
 */
export function rateLimit({ name, windowMs, max, key }: RateLimitOptions) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const identity = key ? key(req) : (req.ip ?? 'unknown')
    const bucketKey = `krikbuzz:rl:${name}:${identity}`
    const redis = getRedis()

    try {
      if (redis) {
        const count = await redis.incr(bucketKey)
        if (count === 1) await redis.pexpire(bucketKey, windowMs)
        const ttl = await redis.pttl(bucketKey)
        res.setHeader('RateLimit-Limit', String(max))
        res.setHeader('RateLimit-Remaining', String(Math.max(0, max - count)))
        if (count > max) {
          res.setHeader('Retry-After', String(Math.max(1, Math.ceil(ttl / 1000))))
          return next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please slow down and try again shortly.'))
        }
        return next()
      }

      const now = Date.now()
      const bucket = memoryBuckets.get(bucketKey)
      if (!bucket || bucket.resetAt <= now) {
        memoryBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs })
        return next()
      }
      bucket.count += 1
      if (memoryBuckets.size > 10_000) {
        for (const [k, v] of memoryBuckets) if (v.resetAt <= now) memoryBuckets.delete(k)
      }
      if (bucket.count > max) {
        res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))))
        return next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please slow down and try again shortly.'))
      }
      return next()
    } catch {
      // A limiter backend outage must not take the API down.
      return next()
    }
  }
}

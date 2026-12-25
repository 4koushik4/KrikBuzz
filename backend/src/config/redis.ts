import Redis from 'ioredis'
import { env } from './env'
import { logger } from '../utils/logger'

let commandClient: Redis | null = null

export function hasRedis(): boolean {
  return Boolean(env.REDIS_URL)
}

/**
 * Shared Redis connection for rate limiting and publishing.
 * Returns null when REDIS_URL is not configured; callers fall back to
 * single-process behavior so local development needs no Redis.
 */
export function getRedis(): Redis | null {
  if (!env.REDIS_URL) return null
  if (!commandClient) {
    commandClient = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: 2,
      connectTimeout: 5000,
      lazyConnect: false,
      retryStrategy: (attempt) => Math.min(attempt * 500, 5000),
    })
    commandClient.on('error', (error) => logger.warn('redis', 'command connection error', { error: error.message }))
  }
  return commandClient
}

/** Dedicated subscriber connection: a client in subscriber mode cannot run commands. */
export function createRedisSubscriber(): Redis | null {
  if (!env.REDIS_URL) return null
  const subscriber = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    connectTimeout: 5000,
    retryStrategy: (attempt) => Math.min(attempt * 500, 5000),
  })
  subscriber.on('error', (error) => logger.warn('redis', 'subscriber connection error', { error: error.message }))
  return subscriber
}

export async function closeRedis(): Promise<void> {
  if (commandClient) {
    await commandClient.quit().catch(() => commandClient?.disconnect())
    commandClient = null
  }
}

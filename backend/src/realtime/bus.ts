import { randomUUID } from 'node:crypto'
import { createRedisSubscriber, getRedis } from '../config/redis'
import { env } from '../config/env'
import { logger } from '../utils/logger'
import type { BusEnvelope, WsEvent } from './events'

const CHANNEL = 'krikbuzz:events'
export const INSTANCE_ID = `${process.env.HOSTNAME ?? 'local'}-${process.pid}-${randomUUID().slice(0, 8)}`

type EventHandler = (envelope: BusEnvelope) => void

let handler: EventHandler | null = null
let subscriber: ReturnType<typeof createRedisSubscriber> = null
let busMode: 'redis' | 'local' = 'local'

/**
 * Fan-out bus between backend instances.
 *
 * With REDIS_URL set: every instance SUBSCRIBEs to one Redis channel and every
 * broadcast is PUBLISHed. The instance that published ignores its own echoed
 * message (deduped by origin id) because it already delivered it locally, so
 * each connected client receives every event exactly once.
 *
 * Without REDIS_URL: events are delivered in-process (single instance).
 */
export async function initBus(onEvent: EventHandler): Promise<'redis' | 'local'> {
  handler = onEvent
  subscriber = createRedisSubscriber()

  if (!subscriber) {
    busMode = 'local'
    logger.info('bus', 'Event bus running in local mode (REDIS_URL not configured)')
    return busMode
  }

  try {
    await subscriber.subscribe(CHANNEL)
    subscriber.on('message', (channel, payload) => {
      if (channel !== CHANNEL) return
      try {
        const envelope = JSON.parse(payload) as BusEnvelope
        if (envelope.origin === INSTANCE_ID) return
        handler?.(envelope)
      } catch (error) {
        logger.warn('bus', 'Ignoring malformed bus message', { error: (error as Error).message })
      }
    })
    busMode = 'redis'
    logger.info('bus', 'Event bus connected to Redis Pub/Sub', { channel: CHANNEL, instanceId: INSTANCE_ID })
    return busMode
  } catch (error) {
    logger.warn('bus', 'Redis unavailable at startup, falling back to local bus', {
      error: (error as Error).message,
    })
    subscriber = null
    busMode = 'local'
    return busMode
  }
}

export function getBusMode(): 'redis' | 'local' {
  return busMode
}

export async function publishEvent(matchId: string, event: WsEvent): Promise<void> {
  const envelope: BusEnvelope = { matchId, event, origin: INSTANCE_ID }

  // Local delivery first: the instance that owns the simulator/HTTP request
  // must never wait on (or fail because of) Redis.
  handler?.(envelope)

  if (busMode === 'redis') {
    const redis = getRedis()
    if (redis) {
      try {
        await redis.publish(CHANNEL, JSON.stringify(envelope))
      } catch (error) {
        logger.warn('bus', 'Redis publish failed; event was still delivered locally', {
          error: (error as Error).message,
        })
      }
    }
  }
}

export async function closeBus(): Promise<void> {
  if (subscriber) {
    await subscriber.quit().catch(() => subscriber?.disconnect())
    subscriber = null
  }
}

export const busConfig = { channel: CHANNEL, mode: () => busMode, redisConfigured: Boolean(env.REDIS_URL) }

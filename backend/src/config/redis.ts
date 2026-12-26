// In-memory stub replacing ioredis when running without an external Redis server.
// Rate limiting and the realtime event bus automatically fall back to local mode.

export interface RedisStub {
  get: (key: string) => Promise<string | null>
  set: (key: string, value: string) => Promise<'OK'>
  del: (key: string) => Promise<number>
  incr: (key: string) => Promise<number>
  pexpire: (key: string, ms: number) => Promise<number>
  pttl: (key: string) => Promise<number>
  publish: (channel: string, message: string) => Promise<number>
  subscribe: (channel: string) => Promise<number>
  on: (event: string, listener: (channel: string, payload: string) => void) => void
  quit: () => Promise<'OK'>
  disconnect: () => void
}

export function hasRedis(): boolean {
  return false
}

export function getRedis(): RedisStub | null {
  return null
}

export function createRedisSubscriber(): RedisStub | null {
  return null
}

export async function closeRedis(): Promise<void> {
  // No external Redis connection to close in local mode.
}

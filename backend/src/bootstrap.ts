import http from 'node:http'
import { createApp } from './app'
import { env } from './config/env'
import { prisma } from './config/prisma'
import { closeRedis } from './config/redis'
import { recoverPendingCommentary } from './jobs/commentaryQueue'
import { closeBus, initBus } from './realtime/bus'
import { attachRealtimeHub, deliverLocal } from './realtime/hub'
import { startProviderScheduler, stopProviderScheduler } from './services/provider/scheduler'
import { hydrateUsersFromSupabase } from './services/userStorage.service'
import { demoSimulator } from './simulator/simulator'
import { logger } from './utils/logger'

export interface StartServerOptions {
  port?: number
  simulator?: boolean
  providerSync?: boolean
  host?: string
}

export async function startServer(options: StartServerOptions = {}) {
  const app = createApp()
  const server = http.createServer(app)
  const hub = attachRealtimeHub(server)
  const busMode = await initBus((envelope) => deliverLocal(envelope.matchId, envelope.event))
  const hydratedUsers = await hydrateUsersFromSupabase().catch((error) => {
    logger.warn('supabase', 'Initial user hydration failed', { error: (error as Error).message })
    return 0
  })

  const runSimulator = options.simulator ?? env.SIMULATOR_ENABLED
  if (runSimulator) demoSimulator.start()

  const providerSync = options.providerSync === false ? false : startProviderScheduler()

  const recovered = await recoverPendingCommentary().catch((error) => {
    logger.warn('commentary', 'Pending commentary recovery failed', { error: (error as Error).message })
    return 0
  })

  const requestedPort = options.port ?? env.PORT
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(requestedPort, options.host ?? '0.0.0.0', () => resolve())
  })
  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : requestedPort

  logger.info('server', 'Krikbuzz Live backend listening', {
    port,
    bus: busMode,
    simulator: runSimulator,
    providerSync,
    recoveredCommentary: recovered,
    hydratedUsers,
    nodeEnv: env.NODE_ENV,
  })

  let closed = false
  const close = async () => {
    if (closed) return
    closed = true
    demoSimulator.stop()
    stopProviderScheduler()
    await hub.close()
    await closeBus()
    await new Promise<void>((resolve) => {
      server.close(() => resolve())
      server.closeAllConnections?.()
    })
    await closeRedis()
    await prisma.$disconnect()
  }

  return { app, server, port, close, hub }
}

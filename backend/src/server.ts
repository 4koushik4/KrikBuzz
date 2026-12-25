import { startServer } from './bootstrap'
import { logger } from './utils/logger'

const instance = await startServer()

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    logger.info('server', `Received ${signal}, shutting down`)
    void instance.close().finally(() => process.exit(0))
  })
}

process.on('unhandledRejection', (reason) => {
  logger.error('process', 'Unhandled rejection', { error: reason instanceof Error ? reason.message : String(reason) })
})

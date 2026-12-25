type Level = 'debug' | 'info' | 'warn' | 'error'

function emit(level: Level, scope: string, message: string, meta?: Record<string, unknown>) {
  const entry = { time: new Date().toISOString(), level, scope, message, ...meta }
  const line = JSON.stringify(entry)
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else if (process.env.NODE_ENV !== 'test') console.log(line)
}

export const logger = {
  debug: (scope: string, message: string, meta?: Record<string, unknown>) => {
    if (process.env.DEBUG) emit('debug', scope, message, meta)
  },
  info: (scope: string, message: string, meta?: Record<string, unknown>) => emit('info', scope, message, meta),
  warn: (scope: string, message: string, meta?: Record<string, unknown>) => emit('warn', scope, message, meta),
  error: (scope: string, message: string, meta?: Record<string, unknown>) => emit('error', scope, message, meta),
}

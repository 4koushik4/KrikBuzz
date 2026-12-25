import type { NextFunction, Request, Response } from 'express'
import { Prisma } from '@prisma/client'
import { ZodError } from 'zod'
import { env } from '../config/env'
import { recordSystemError } from '../utils/errorLog'
import { AppError } from '../utils/errors'
import { logger } from '../utils/logger'

export function notFoundHandler(req: Request, _res: Response, next: NextFunction) {
  next(new AppError(404, 'NOT_FOUND', `Route ${req.method} ${req.originalUrl} does not exist`))
}

interface BodyParserError extends Error {
  type?: string
  status?: number
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) return

  if (err instanceof AppError) {
    if (err.status >= 500) recordSystemError('api', `${err.status} ${err.code}: ${err.message}`)
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    })
    return
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.issues.map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message })),
      },
    })
    return
  }

  const parserError = err as BodyParserError
  if (parserError?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON' } })
    return
  }
  if (parserError?.type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' } })
    return
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      res.status(409).json({ error: { code: 'CONFLICT', message: 'That record already exists' } })
      return
    }
    if (err.code === 'P2025') {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Resource not found' } })
      return
    }
  }

  const message = err instanceof Error ? err.message : String(err)
  recordSystemError('server', `${req.method} ${req.originalUrl}: ${message}`)
  logger.error('http', 'Unhandled error', {
    method: req.method,
    path: req.originalUrl,
    error: message,
    stack: env.NODE_ENV === 'development' && err instanceof Error ? err.stack : undefined,
  })
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on our side' } })
}

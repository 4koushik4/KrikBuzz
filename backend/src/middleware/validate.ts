import type { NextFunction, Request, Response } from 'express'
import type { ZodType } from 'zod'
import { AppError } from '../utils/errors'

interface ValidationSchemas {
  body?: ZodType
  query?: ZodType
  params?: ZodType
}

function issuesOf(error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  return error.issues.map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message }))
}

export function validate(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (schemas.params) {
      const result = schemas.params.safeParse(req.params)
      if (!result.success) {
        return next(new AppError(400, 'VALIDATION_ERROR', 'Invalid path parameters', issuesOf(result.error)))
      }
      req.params = result.data as typeof req.params
    }
    if (schemas.query) {
      const result = schemas.query.safeParse(req.query)
      if (!result.success) {
        return next(new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters', issuesOf(result.error)))
      }
      // Express 5 query is a getter; store the parsed copy where handlers read it.
      Object.defineProperty(req, 'validatedQuery', { value: result.data, configurable: true })
    }
    if (schemas.body) {
      const result = schemas.body.safeParse(req.body)
      if (!result.success) {
        return next(new AppError(400, 'VALIDATION_ERROR', 'Invalid request body', issuesOf(result.error)))
      }
      req.body = result.data
    }
    next()
  }
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      validatedQuery?: unknown
    }
  }
}

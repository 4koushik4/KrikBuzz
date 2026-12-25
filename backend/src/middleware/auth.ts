import type { NextFunction, Request, Response } from 'express'
import { prisma } from '../config/prisma'
import { AppError } from '../utils/errors'
import { verifyToken } from '../utils/jwt'

export interface AuthUser {
  id: string
  email: string
  name: string
  role: 'fan' | 'admin'
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser
    }
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization
  if (!header || !header.startsWith('Bearer ')) return null
  const token = header.slice('Bearer '.length).trim()
  return token.length > 0 ? token : null
}

/**
 * The JWT only identifies the account. Role and existence are re-read from the
 * database on every request so a role change (or deleted user) takes effect
 * immediately, and clients can never claim a role they do not have.
 */
export async function resolveUserFromToken(token: string): Promise<AuthUser | null> {
  const payload = verifyToken(token)
  if (!payload) return null
  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: { id: true, email: true, name: true, role: true, active: true },
  })
  // Deactivated accounts keep their token rejected on every request.
  if (!user || !user.active) return null
  return { id: user.id, email: user.email, name: user.name, role: user.role }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = extractBearerToken(req)
  if (!token) return next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'))
  resolveUserFromToken(token)
    .then((user) => {
      if (!user) return next(new AppError(401, 'INVALID_TOKEN', 'Your session is invalid or has expired'))
      req.user = user
      next()
    })
    .catch(next)
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'))
  if (req.user.role !== 'admin') return next(new AppError(403, 'FORBIDDEN', 'Admin access required'))
  next()
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const token = extractBearerToken(req)
  if (!token) return next()
  try {
    const user = await resolveUserFromToken(token)
    if (user) req.user = user
  } catch {
    // Public routes stay readable even if the token lookup fails.
  }
  next()
}

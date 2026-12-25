import jwt from 'jsonwebtoken'
import { env } from '../config/env'

export interface TokenPayload {
  sub: string
  role: 'fan' | 'admin'
}

const ISSUER = 'krikbuzz-live'

export function signToken(payload: TokenPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    issuer: ISSUER,
  })
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, { issuer: ISSUER })
    if (typeof decoded === 'object' && decoded !== null && typeof decoded.sub === 'string') {
      return { sub: decoded.sub, role: decoded.role === 'admin' ? 'admin' : 'fan' }
    }
    return null
  } catch {
    return null
  }
}

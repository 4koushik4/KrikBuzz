import bcrypt from 'bcryptjs'
import { Prisma, type User } from '@prisma/client'
import type { Request, Response } from 'express'
import { z } from 'zod'
import { prisma } from '../config/prisma'
import { conflict, forbidden, unauthorized } from '../utils/errors'
import { signToken } from '../utils/jwt'

const trimmedString = (min: number, max: number) =>
  z
    .string()
    .max(max)
    .transform((value) => value.trim())
    .pipe(z.string().min(min).max(max))

export const signupSchema = z.object({
  name: trimmedString(2, 40),
  email: trimmedString(3, 254).pipe(z.email('Enter a valid email address')),
  password: z.string().min(8, 'Password must be at least 8 characters').max(72, 'Password is too long'),
})

export const loginSchema = z.object({
  email: trimmedString(3, 254).transform((value) => value.toLowerCase()),
  password: z.string().min(1, 'Password is required').max(200),
})

function publicUser(user: Pick<User, 'id' | 'email' | 'name' | 'role'>) {
  return { id: user.id, email: user.email, name: user.name, role: user.role }
}

// Compared against when the email is unknown so response time does not reveal account existence.
const DUMMY_HASH = bcrypt.hashSync('krikbuzz-timing-equaliser', 10)

/** POST /api/auth/signup - always creates a fan account; the admin role cannot be self-assigned. */
export async function signup(req: Request, res: Response) {
  const { name, email, password } = req.body as z.infer<typeof signupSchema>
  const normalizedEmail = email.toLowerCase()

  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } })
  if (existing) throw conflict('An account with this email already exists', 'EMAIL_TAKEN')

  const passwordHash = await bcrypt.hash(password, 10)
  try {
    const user = await prisma.user.create({
      data: { name, email: normalizedEmail, passwordHash, role: 'fan' },
      select: { id: true, email: true, name: true, role: true },
    })
    res.status(201).json({ token: signToken({ sub: user.id, role: user.role }), user: publicUser(user) })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw conflict('An account with this email already exists', 'EMAIL_TAKEN')
    }
    throw error
  }
}

/** POST /api/auth/login */
export async function login(req: Request, res: Response) {
  const { email, password } = req.body as z.infer<typeof loginSchema>
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } })
  const valid = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH)
  if (!user || !valid) throw unauthorized('Invalid email or password', 'INVALID_CREDENTIALS')
  if (!user.active) {
    throw forbidden('This account has been deactivated. Contact an administrator.', 'ACCOUNT_DISABLED')
  }

  res.json({ token: signToken({ sub: user.id, role: user.role }), user: publicUser(user) })
}

/** GET /api/auth/me */
export async function me(req: Request, res: Response) {
  res.json({ user: req.user })
}

import bcrypt from 'bcryptjs'
import { Prisma } from '@prisma/client'
import type { Request, Response } from 'express'
import { z } from 'zod'
import { prisma } from '../config/prisma'
import {
  buildPublicProfile,
  setProfileMeta,
  syncUserToSupabase,
} from '../services/userStorage.service'
import { conflict, forbidden, notFound, unauthorized } from '../utils/errors'
import { signToken } from '../utils/jwt'

const trimmedString = (min: number, max: number) =>
  z
    .string()
    .max(max)
    .transform((value) => value.trim())
    .pipe(z.string().min(min).max(max))

const optionalProfileField = (max: number) =>
  z
    .string()
    .max(max)
    .transform((value) => value.replace(/[\u0000-\u001F\u007F]/g, '').trim())
    .optional()

export const signupSchema = z.object({
  name: trimmedString(2, 40),
  email: trimmedString(3, 254).pipe(z.email('Enter a valid email address')),
  password: z.string().min(8, 'Password must be at least 8 characters').max(72, 'Password is too long'),
})

export const loginSchema = z.object({
  email: trimmedString(3, 254).transform((value) => value.toLowerCase()),
  password: z.string().min(1, 'Password is required').max(200),
})

export const updateProfileSchema = z
  .object({
    name: trimmedString(2, 40).optional(),
    favoriteTeam: optionalProfileField(40),
    city: optionalProfileField(40),
    bio: optionalProfileField(160),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.favoriteTeam !== undefined ||
      data.city !== undefined ||
      data.bio !== undefined,
    { message: 'Provide at least one profile field to update.' },
  )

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
      select: { id: true, email: true, name: true, role: true, active: true, createdAt: true },
    })
    setProfileMeta(user.id, { lastSeenAt: new Date().toISOString() }, user.createdAt)
    void syncUserToSupabase(user.id)
    res.status(201).json({
      token: signToken({ sub: user.id, role: user.role }),
      user: buildPublicProfile(user),
    })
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

  setProfileMeta(user.id, { lastSeenAt: new Date().toISOString() }, user.createdAt)
  void syncUserToSupabase(user.id)

  res.json({
    token: signToken({ sub: user.id, role: user.role }),
    user: buildPublicProfile(user),
  })
}

/** GET /api/auth/me - always returns the latest stored profile so admin edits reflect immediately. */
export async function me(req: Request, res: Response) {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.id },
    select: { id: true, email: true, name: true, role: true, active: true, createdAt: true },
  })
  if (!user || !user.active) throw notFound('User not found')
  res.json({ user: buildPublicProfile(user) })
}

/** PATCH /api/auth/me - signed-in users may update their own display profile fields only. */
export async function updateMe(req: Request, res: Response) {
  const patch = req.body as z.infer<typeof updateProfileSchema>
  const userId = req.user!.id

  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, role: true, active: true, createdAt: true },
  })
  if (!existing || !existing.active) throw notFound('User not found')

  const updated =
    patch.name !== undefined
      ? await prisma.user.update({
          where: { id: userId },
          data: { name: patch.name },
          select: { id: true, email: true, name: true, role: true, active: true, createdAt: true },
        })
      : existing

  setProfileMeta(
    userId,
    {
      favoriteTeam: patch.favoriteTeam,
      city: patch.city,
      bio: patch.bio,
    },
    updated.createdAt,
  )

  const synced = await syncUserToSupabase(userId)
  res.json({ user: buildPublicProfile(updated), synced })
}

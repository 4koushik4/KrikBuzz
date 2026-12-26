import { env } from '../config/env'
import { prisma } from '../config/prisma'
import { logger } from '../utils/logger'

export interface UserProfileMeta {
  favoriteTeam: string
  city: string
  bio: string
  updatedAt: string
  lastSeenAt: string | null
}

export interface FullUserProfile {
  id: string
  name: string
  email: string
  role: 'fan' | 'admin'
  active: boolean
  favoriteTeam: string
  city: string
  bio: string
  createdAt: string
  updatedAt: string
  lastSeenAt: string | null
}

export interface UserStorageStatus {
  provider: 'supabase' | 'memory'
  configured: boolean
  hasServiceKey: boolean
  tableReady: boolean
  lastSyncedAt: string | null
  lastError: string | null
  setupHint: string | null
}

interface SupabaseUserRow {
  id: string
  email: string
  name: string
  role: 'fan' | 'admin'
  active: boolean
  favorite_team?: string | null
  city?: string | null
  bio?: string | null
  password_hash?: string | null
  created_at?: string | null
  updated_at?: string | null
  last_seen_at?: string | null
}

const profileMeta = new Map<string, UserProfileMeta>()
let supabaseTableReady = false
let lastSyncedAt: string | null = null
let lastError: string | null = null

const REQUEST_TIMEOUT_MS = 10_000

function safeSupabaseOrigin(): string | null {
  if (!env.SUPABASE_URL) return null
  try {
    const parsed = new URL(env.SUPABASE_URL)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    const host = parsed.hostname.toLowerCase()
    if (host === 'localhost' || host === '127.0.0.1' || host === '169.254.169.254' || host.endsWith('.local')) {
      return null
    }
    return parsed.origin
  } catch {
    return null
  }
}

function getServiceKey(): string | null {
  return env.SUPABASE_SERVICE_ROLE_KEY?.trim() || null
}

function isSupabaseWriteEnabled(): boolean {
  return Boolean(safeSupabaseOrigin() && getServiceKey())
}

function supabaseHeaders(extra?: Record<string, string>): Record<string, string> {
  const key = getServiceKey() ?? ''
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...extra,
  }
}

async function supabaseFetch(pathname: string, init: RequestInit = {}): Promise<Response> {
  const origin = safeSupabaseOrigin()
  if (!origin) throw new Error('Supabase URL is not configured')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    return await fetch(`${origin}${pathname}`, {
      ...init,
      headers: supabaseHeaders(init.headers as Record<string, string> | undefined),
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
}

export function getProfileMeta(userId: string, fallbackCreatedAt?: Date | string): UserProfileMeta {
  const existing = profileMeta.get(userId)
  if (existing) return existing
  const fallbackIso =
    fallbackCreatedAt instanceof Date
      ? fallbackCreatedAt.toISOString()
      : typeof fallbackCreatedAt === 'string'
        ? fallbackCreatedAt
        : new Date().toISOString()
  return {
    favoriteTeam: '',
    city: '',
    bio: '',
    updatedAt: fallbackIso,
    lastSeenAt: null,
  }
}

export function setProfileMeta(
  userId: string,
  patch: Partial<Pick<UserProfileMeta, 'favoriteTeam' | 'city' | 'bio' | 'lastSeenAt'>>,
  fallbackCreatedAt?: Date | string,
): UserProfileMeta {
  const current = getProfileMeta(userId, fallbackCreatedAt)
  const next: UserProfileMeta = {
    favoriteTeam: patch.favoriteTeam !== undefined ? patch.favoriteTeam.trim().slice(0, 40) : current.favoriteTeam,
    city: patch.city !== undefined ? patch.city.trim().slice(0, 40) : current.city,
    bio: patch.bio !== undefined ? patch.bio.trim().slice(0, 160) : current.bio,
    updatedAt: new Date().toISOString(),
    lastSeenAt: patch.lastSeenAt !== undefined ? patch.lastSeenAt : current.lastSeenAt,
  }
  profileMeta.set(userId, next)
  return next
}

export function buildPublicProfile(user: {
  id: string
  name: string
  email: string
  role: 'fan' | 'admin'
  active?: boolean
  createdAt?: Date | string
}): FullUserProfile {
  const meta = getProfileMeta(user.id, user.createdAt)
  const createdIso =
    user.createdAt instanceof Date
      ? user.createdAt.toISOString()
      : typeof user.createdAt === 'string'
        ? user.createdAt
        : meta.updatedAt
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    active: user.active ?? true,
    favoriteTeam: meta.favoriteTeam,
    city: meta.city,
    bio: meta.bio,
    createdAt: createdIso,
    updatedAt: meta.updatedAt,
    lastSeenAt: meta.lastSeenAt,
  }
}

function recordSupabaseError(message: string) {
  lastError = message.slice(0, 220)
  logger.warn('supabase', 'User storage sync issue', { error: lastError })
}

/** Pulls persisted users from Supabase `public.app_users` into the runtime store on startup. */
export async function hydrateUsersFromSupabase(): Promise<number> {
  if (!isSupabaseWriteEnabled()) {
    supabaseTableReady = false
    return 0
  }

  try {
    const query = new URLSearchParams({
      select: 'id,email,name,role,active,favorite_team,city,bio,password_hash,created_at,updated_at,last_seen_at',
      order: 'created_at.asc',
      limit: '500',
    })
    const response = await supabaseFetch(`/rest/v1/app_users?${query.toString()}`)
    if (!response.ok) {
      const body = await response.text().catch(() => '')
      supabaseTableReady = false
      if (response.status === 404 || body.includes('PGRST205')) {
        recordSupabaseError('Run supabase/schema.sql in your Supabase SQL Editor to create public.app_users.')
      } else {
        recordSupabaseError(`Supabase read returned HTTP ${response.status}`)
      }
      return 0
    }

    const rows = (await response.json()) as SupabaseUserRow[]
    supabaseTableReady = true
    lastSyncedAt = new Date().toISOString()
    lastError = null

    let loaded = 0
    for (const row of rows) {
      if (!row?.id || !row?.email) continue
      const normalizedEmail = row.email.toLowerCase()
      const role: 'fan' | 'admin' = row.role === 'admin' ? 'admin' : 'fan'
      const active = row.active !== false

      const existing = await prisma.user.findUnique({ where: { id: row.id }, select: { id: true } })
      const byEmail = !existing
        ? await prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } })
        : null

      if (existing) {
        await prisma.user.update({
          where: { id: row.id },
          data: {
            name: row.name,
            email: normalizedEmail,
            role,
            active,
            ...(row.password_hash ? { passwordHash: row.password_hash } : {}),
          },
        })
      } else if (byEmail) {
        await prisma.user.update({
          where: { id: byEmail.id },
          data: {
            name: row.name,
            role,
            active,
            ...(row.password_hash ? { passwordHash: row.password_hash } : {}),
          },
        })
      } else if (row.password_hash) {
        await prisma.user.create({
          data: {
            id: row.id,
            name: row.name,
            email: normalizedEmail,
            passwordHash: row.password_hash,
            role,
            active,
            ...(row.created_at ? { createdAt: new Date(row.created_at) } : {}),
          },
        })
      }

      const targetId = byEmail?.id ?? row.id
      profileMeta.set(targetId, {
        favoriteTeam: typeof row.favorite_team === 'string' ? row.favorite_team.slice(0, 40) : '',
        city: typeof row.city === 'string' ? row.city.slice(0, 40) : '',
        bio: typeof row.bio === 'string' ? row.bio.slice(0, 160) : '',
        updatedAt: row.updated_at ?? row.created_at ?? new Date().toISOString(),
        lastSeenAt: row.last_seen_at ?? null,
      })
      loaded += 1
    }

    // Push any local seeded accounts that don't yet exist in Supabase so the table mirrors all users.
    const allLocal = await prisma.user.findMany({
      select: { id: true, email: true, name: true, role: true, active: true, passwordHash: true, createdAt: true },
    })
    const remoteEmails = new Set(rows.map((r) => r.email?.toLowerCase()))
    for (const local of allLocal) {
      if (!remoteEmails.has(local.email.toLowerCase())) {
        await syncUserToSupabase(local.id)
      }
    }

    return loaded
  } catch (error) {
    supabaseTableReady = false
    recordSupabaseError(error instanceof Error ? error.message : 'Unable to reach Supabase')
    return 0
  }
}

/** Upserts one user's latest account + profile information to Supabase `public.app_users`. */
export async function syncUserToSupabase(userId: string): Promise<boolean> {
  if (!isSupabaseWriteEnabled()) return false

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, role: true, active: true, passwordHash: true, createdAt: true },
    })
    if (!user) return false

    const meta = getProfileMeta(user.id, user.createdAt)
    const body = {
      id: user.id,
      email: user.email.toLowerCase(),
      name: user.name,
      role: user.role,
      active: user.active,
      favorite_team: meta.favoriteTeam,
      city: meta.city,
      bio: meta.bio,
      password_hash: user.passwordHash,
      created_at: user.createdAt.toISOString(),
      updated_at: meta.updatedAt,
      last_seen_at: meta.lastSeenAt,
    }

    const query = new URLSearchParams({ on_conflict: 'email' })
    const response = await supabaseFetch(`/rest/v1/app_users?${query.toString()}`, {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(body),
    })

    if (!response.ok) {
      const text = await response.text().catch(() => '')
      supabaseTableReady = false
      if (response.status === 404 || text.includes('PGRST205')) {
        recordSupabaseError('Run supabase/schema.sql in your Supabase SQL Editor to create public.app_users.')
      } else {
        recordSupabaseError(`Supabase sync returned HTTP ${response.status}`)
      }
      return false
    }

    supabaseTableReady = true
    lastSyncedAt = new Date().toISOString()
    lastError = null
    return true
  } catch (error) {
    recordSupabaseError(error instanceof Error ? error.message : 'Supabase sync failed')
    return false
  }
}

export function getUserStorageStatus(): UserStorageStatus {
  const configuredUrl = Boolean(safeSupabaseOrigin())
  const hasServiceKey = Boolean(getServiceKey())
  const configured = configuredUrl && hasServiceKey

  let setupHint: string | null = null
  if (!configuredUrl) {
    setupHint = 'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Settings → Secrets, and run supabase/schema.sql in Supabase SQL Editor.'
  } else if (!hasServiceKey) {
    setupHint = 'Add SUPABASE_SERVICE_ROLE_KEY (your secret key) in Settings → Secrets and run supabase/schema.sql in Supabase SQL Editor to enable persistent cloud sync.'
  } else if (!supabaseTableReady) {
    setupHint = 'Run supabase/schema.sql in your Supabase SQL Editor to create the public.app_users table.'
  }

  return {
    provider: configured && supabaseTableReady ? 'supabase' : 'memory',
    configured,
    hasServiceKey,
    tableReady: supabaseTableReady,
    lastSyncedAt,
    lastError,
    setupHint,
  }
}

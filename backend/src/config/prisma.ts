import { PrismaClient } from '@prisma/client'
import { env } from './env'

// Prisma reads DATABASE_URL itself (loaded into process.env by ./env above).
export const prisma = new PrismaClient({
  log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
})

export type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0]

/**
 * Transaction-scoped PostgreSQL advisory lock, released automatically on commit
 * or rollback. Serializes work on the same key across every backend instance.
 */
export async function acquireAdvisoryLock(tx: Tx, key: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
}

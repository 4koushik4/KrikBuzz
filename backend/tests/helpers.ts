import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { prisma } from '../src/config/prisma'
import { DEMO_MATCH } from '../src/fixtures/demoMatch'
import { signToken } from '../src/utils/jwt'

export const TEST_EMAIL_DOMAIN = '@test.krikbuzz.local'

export function uniqueId(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`
}

/** Create an isolated live match so tests never touch the running demo match. */
export async function createTestMatch(overrides: { totalOvers?: number } = {}): Promise<string> {
  const id = uniqueId('test')
  await prisma.match.create({
    data: {
      id,
      name: `Test match ${id}`,
      teamA: DEMO_MATCH.teamA,
      teamB: DEMO_MATCH.teamB,
      teamAShort: DEMO_MATCH.teamAShort,
      teamBShort: DEMO_MATCH.teamBShort,
      venue: DEMO_MATCH.venue,
      totalOvers: overrides.totalOvers ?? DEMO_MATCH.totalOvers,
      squadA: [...DEMO_MATCH.squadA],
      squadB: [...DEMO_MATCH.squadB],
      status: 'live',
      currentInnings: 1,
      currentCycle: 1,
    },
  })
  return id
}

export interface TestUser {
  id: string
  email: string
  token: string
}

export async function createTestUser(role: 'fan' | 'admin' = 'fan', name = 'Test Fan'): Promise<TestUser> {
  const email = `${uniqueId('user')}${TEST_EMAIL_DOMAIN}`
  const user = await prisma.user.create({
    data: {
      email,
      name,
      passwordHash: await bcrypt.hash('TestPass123!', 4),
      role,
    },
  })
  return { id: user.id, email, token: signToken({ sub: user.id, role: user.role }) }
}

export async function deleteTestMatches(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await prisma.match.deleteMany({ where: { id: { in: ids } } })
}

export async function deleteTestUsers(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await prisma.user.deleteMany({ where: { id: { in: ids } } })
}

export async function purgeOldTestData(): Promise<void> {
  await prisma.match.deleteMany({ where: { id: { startsWith: 'test-' } } })
  await prisma.user.deleteMany({ where: { email: { endsWith: TEST_EMAIL_DOMAIN } } })
}

export function authHeaders(token?: string, json = true): Record<string, string> {
  const headers: Record<string, string> = {}
  if (json) headers['content-type'] = 'application/json'
  if (token) headers.authorization = `Bearer ${token}`
  return headers
}

import bcrypt from 'bcryptjs'
import { PrismaClient } from '@prisma/client'
import { env } from '../src/config/env'
import { DEMO_MATCH } from '../src/fixtures/demoMatch'

const prisma = new PrismaClient()

async function upsertUser(email: string, password: string, name: string, role: 'fan' | 'admin') {
  const passwordHash = await bcrypt.hash(password, 10)
  return prisma.user.upsert({
    where: { email },
    update: { name, role, active: true },
    create: { email, name, passwordHash, role },
  })
}

async function main() {
  const admin = await upsertUser(env.ADMIN_EMAIL, env.ADMIN_PASSWORD, 'Krikbuzz Admin', 'admin')
  const fan = await upsertUser(env.DEMO_FAN_EMAIL, env.DEMO_FAN_PASSWORD, 'Demo Fan', 'fan')

  // Upsert keeps the running demo match state intact on re-seed.
  const match = await prisma.match.upsert({
    where: { id: DEMO_MATCH.id },
    update: {
      sourceType: 'SIMULATOR',
      sourceMatchId: null,
      dataType: 'DELIVERY',
      kind: 'demo',
      name: DEMO_MATCH.name,
      teamA: DEMO_MATCH.teamA,
      teamB: DEMO_MATCH.teamB,
      teamAShort: DEMO_MATCH.teamAShort,
      teamBShort: DEMO_MATCH.teamBShort,
      venue: DEMO_MATCH.venue,
      totalOvers: DEMO_MATCH.totalOvers,
      squadA: [...DEMO_MATCH.squadA],
      squadB: [...DEMO_MATCH.squadB],
    },
    create: {
      id: DEMO_MATCH.id,
      name: DEMO_MATCH.name,
      teamA: DEMO_MATCH.teamA,
      teamB: DEMO_MATCH.teamB,
      teamAShort: DEMO_MATCH.teamAShort,
      teamBShort: DEMO_MATCH.teamBShort,
      venue: DEMO_MATCH.venue,
      totalOvers: DEMO_MATCH.totalOvers,
      squadA: [...DEMO_MATCH.squadA],
      squadB: [...DEMO_MATCH.squadB],
      status: 'live',
      currentInnings: 1,
      currentCycle: 1,
    },
  })

  console.log(`Seeded admin: ${admin.email} (role: ${admin.role})`)
  console.log(`Seeded fan:   ${fan.email} (role: ${fan.role})`)
  console.log(`Seeded match: ${match.id} - ${match.name}`)
}

main()
  .catch((error) => {
    console.error('Seed failed:', error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })

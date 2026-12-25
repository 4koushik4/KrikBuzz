/**
 * Secure admin provisioning.
 *
 * Usage:
 *   ADMIN_EMAIL=ops@example.com ADMIN_PASSWORD='long-password' pnpm admin:create
 *   pnpm admin:create --email ops@example.com --password 'long-password' --name "Ops Admin"
 *
 * There is no public API that can grant the admin role: the only way to create an
 * admin is this controlled operator command (or the seed script driven by env).
 */
import bcrypt from 'bcryptjs'
import { prisma } from '../src/config/prisma'
import { env } from '../src/config/env'

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : undefined
}

async function main() {
  const email = (arg('email') ?? env.ADMIN_EMAIL).trim().toLowerCase()
  const password = arg('password') ?? env.ADMIN_PASSWORD
  const name = arg('name') ?? 'Krikbuzz Admin'

  if (!email || !email.includes('@')) throw new Error('A valid --email is required')
  if (!password || password.length < 8) throw new Error('A --password of at least 8 characters is required')

  const passwordHash = await bcrypt.hash(password, 10)
  const user = await prisma.user.upsert({
    where: { email },
    update: { role: 'admin', name },
    create: { email, name, passwordHash, role: 'admin' },
  })
  console.log(`Admin ready: ${user.email} (id: ${user.id})`)
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })

export const ADMIN_HOME = '/admin'
export const FAN_HOME = '/'

/** Only allow same-site paths as post-login destinations (prevents open redirects). */
export function safeNextPath(value: string | null | undefined, fallback = FAN_HOME): string {
  if (!value) return fallback
  if (!value.startsWith('/') || value.startsWith('//')) return fallback
  return value
}

export function roleHomePath(role: string | null | undefined): string {
  return String(role ?? '').toLowerCase() === 'admin' ? ADMIN_HOME : FAN_HOME
}

function pathnameOf(path: string): string {
  return path.split(/[?#]/)[0] || '/'
}

function isProfilePath(path: string): boolean {
  const pathname = pathnameOf(path)
  return pathname === '/profile' || pathname.startsWith('/profile/')
}

function isAdminPath(path: string): boolean {
  const pathname = pathnameOf(path)
  return pathname === '/admin' || pathname.startsWith('/admin/')
}

/**
 * Default post-login destination:
 * - admin accounts land on /admin
 * - fans land on home (/)
 * An explicit in-app `next` is honoured, except /profile (no longer the post-login
 * landing page) and admin-only routes for non-admin accounts.
 */
export function resolvePostAuthPath(role: string | null | undefined, next: string | null | undefined): string {
  const home = roleHomePath(role)
  const isAdmin = String(role ?? '').toLowerCase() === 'admin'
  const requested = next ? safeNextPath(next, home) : null
  if (!requested || isProfilePath(requested)) return home
  if (!isAdmin && isAdminPath(requested)) return home
  return requested
}

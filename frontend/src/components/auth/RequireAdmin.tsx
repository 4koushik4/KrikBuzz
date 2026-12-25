import type { ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import { useAuth } from '../../store/auth'
import { buttonStyles } from '../ui/Button'

/**
 * Client-side gate for the admin dashboard. The server enforces the admin role
 * on every /api/admin route, so this only controls what is rendered.
 */
export function RequireAdmin({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth()
  const location = useLocation()

  if (!isAuthenticated) {
    const next = `${location.pathname}${location.search}`
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />
  }

  if (String(user?.role ?? '').toLowerCase() !== 'admin') {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-danger/15 text-danger" aria-hidden="true">
          <ShieldAlert className="size-6" />
        </span>
        <h1 className="mt-3 font-display text-4xl font-extrabold uppercase tracking-tight">Admins only</h1>
        <p className="mt-2 text-sm text-muted">
          This dashboard is reserved for platform administrators. Fan accounts cannot open it.
        </p>
        <Link to="/" className={buttonStyles('primary', 'md', 'mt-5')}>
          Back to home
        </Link>
      </div>
    )
  }

  return <>{children}</>
}

import { Navigate, useSearchParams } from 'react-router-dom'
import { AuthForm } from '../components/auth/AuthForm'
import { useTitle } from '../hooks/useTitle'
import { resolvePostAuthPath } from '../lib/navigation'
import { useAuthStore } from '../store/auth'

export function LoginPage() {
  useTitle('Log in')
  const token = useAuthStore((state) => state.token)
  const user = useAuthStore((state) => state.user)
  const [searchParams] = useSearchParams()
  const next = resolvePostAuthPath(user?.role, searchParams.get('next'))

  return (
    <div className="mx-auto w-full max-w-md py-6 sm:py-12">
      <div className="mb-6 text-center">
        <img src="/icons/icon-512.png" alt="" width={56} height={56} className="mx-auto size-14 rounded-2xl" />
        <h1 className="mt-3 font-display text-5xl font-extrabold uppercase leading-none tracking-tight">Welcome back</h1>
        <p className="mt-2 text-sm text-muted">Log in to predict overs, join the fan chat and track your points.</p>
      </div>
      <div className="panel p-5 sm:p-6">{token ? <Navigate to={next} replace /> : <AuthForm mode="login" />}</div>
    </div>
  )
}

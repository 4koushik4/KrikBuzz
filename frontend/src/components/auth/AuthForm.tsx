import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError, api } from '../../lib/api'
import { resolvePostAuthPath } from '../../lib/navigation'
import { useAuthStore } from '../../store/auth'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'

export function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const isSignup = mode === 'signup'

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setError(null)
    setSubmitting(true)
    try {
      const response = isSignup
        ? await api.signup({ name, email, password })
        : await api.login({ email, password })
      useAuthStore.getState().setSession(response.token, response.user)
      navigate(resolvePostAuthPath(response.user.role, searchParams.get('next')), { replace: true })
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Something went wrong. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  function fillDemoFan() {
    setEmail('fan@krikbuzz.test')
    setPassword('FanPass123!')
    setError(null)
  }
  function fillDemoAdmin() {
    setEmail('admin@krikbuzz.test')
    setPassword('AdminPass123!')
    setError(null)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {isSignup ? (
        <div className="space-y-1.5">
          <label htmlFor="name" className="text-xs font-semibold text-muted">
            Display name
          </label>
          <Input
            id="name"
            name="name"
            autoComplete="name"
            placeholder="How you'll appear on the leaderboard"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            minLength={2}
            maxLength={40}
          />
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor="email" className="text-xs font-semibold text-muted">
          Email
        </label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="password" className="text-xs font-semibold text-muted">
          Password
        </label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete={isSignup ? 'new-password' : 'current-password'}
          placeholder={isSignup ? 'At least 8 characters' : 'Your password'}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          minLength={isSignup ? 8 : 1}
          maxLength={72}
        />
      </div>

      {error ? (
        <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <Button type="submit" loading={submitting} className="w-full" size="lg">
        {isSignup ? 'Create fan account' : 'Log in'}
      </Button>

      {!isSignup ? (
        <div className="rounded-xl border border-border bg-surface-2/60 p-3.5 text-xs text-muted">
          <p className="font-semibold text-foreground">Just exploring?</p>
          <p className="mt-1">Use the demo fan account to try predictions and chat.</p>
          <div className="mt-2.5 flex flex-col items-start gap-2.5">
          <button
            type="button"
            onClick={fillDemoFan}
            className="mt-2 inline-flex rounded-full border border-border px-3 py-1.5 font-semibold text-foreground transition-colors hover:border-primary/60 hover:text-primary"
          >
            Fill demo fan credentials
          </button>
          <button
            type="button"
            onClick={fillDemoAdmin}
            className="mt-2 inline-flex rounded-full border border-border px-3 py-1.5 font-semibold text-foreground transition-colors hover:border-primary/60 hover:text-primary"
          >
            Fill demo admin credentials
          </button>
          </div>
        </div>
      ) : null}

      <p className="text-center text-sm text-muted">
        {isSignup ? 'Already have an account? ' : 'New to Krikbuzz? '}
        <Link to={isSignup ? '/login' : '/signup'} className="font-semibold text-primary hover:underline">
          {isSignup ? 'Log in' : 'Create one free'}
        </Link>
      </p>
    </form>
  )
}

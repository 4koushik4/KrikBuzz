import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../lib/api'
import { useAuthStore } from '../../store/auth'
import { AuthForm } from './AuthForm'

vi.mock('../../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api')>()
  return { ...actual, api: { ...actual.api, login: vi.fn(), signup: vi.fn() } }
})

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="path">{location.pathname}</div>
}

function renderLogin(entry = '/login') {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/login" element={<AuthForm mode="login" />} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

async function submitLogin(email: string, password: string) {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
}

beforeEach(() => {
  useAuthStore.setState({ token: null, user: null })
})

afterEach(() => {
  vi.clearAllMocks()
  useAuthStore.setState({ token: null, user: null })
})

describe('AuthForm role-based redirects', () => {
  it('sends an admin to /admin after login', async () => {
    vi.mocked(api.login).mockResolvedValue({
      token: 'admin-token',
      user: { id: 'a1', name: 'Admin', email: 'admin@krikbuzz.test', role: 'admin' },
    })
    renderLogin()
    await submitLogin('admin@krikbuzz.test', 'AdminPass123!')
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/admin'))
    expect(useAuthStore.getState().user?.role).toBe('admin')
  })

  it('sends a fan to home after login', async () => {
    vi.mocked(api.login).mockResolvedValue({
      token: 'fan-token',
      user: { id: 'f1', name: 'Fan', email: 'fan@krikbuzz.test', role: 'fan' },
    })
    renderLogin()
    await submitLogin('fan@krikbuzz.test', 'FanPass123!')
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/'))
    expect(useAuthStore.getState().user?.role).toBe('fan')
  })

  it('does not leave /profile as the post-login destination', async () => {
    vi.mocked(api.login).mockResolvedValue({
      token: 'fan-token',
      user: { id: 'f1', name: 'Fan', email: 'fan@krikbuzz.test', role: 'fan' },
    })
    renderLogin('/login?next=%2Fprofile')
    await submitLogin('fan@krikbuzz.test', 'FanPass123!')
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/'))
  })

  it('returns a fan to the guarded page they came from', async () => {
    vi.mocked(api.login).mockResolvedValue({
      token: 'fan-token',
      user: { id: 'f1', name: 'Fan', email: 'fan@krikbuzz.test', role: 'fan' },
    })
    renderLogin('/login?next=%2Fmatches%2Fdemo%2Fpredictions')
    await submitLogin('fan@krikbuzz.test', 'FanPass123!')
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/matches/demo/predictions'))
  })
})

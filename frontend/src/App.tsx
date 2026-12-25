import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { BrowserRouter, Link, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { RequireAdmin } from './components/auth/RequireAdmin'
import { RequireAuth } from './components/auth/RequireAuth'
import { AppShell } from './components/layout/AppShell'
import { buttonStyles } from './components/ui/Button'
import { CricketLiveProvider } from './context/CricketLiveProvider'
import { useLiveMatch } from './hooks/useLiveMatch'
import { ApiError, api } from './lib/api'
import { AskPage } from './pages/AskPage'
import { ChatPage } from './pages/ChatPage'
import { HomePage } from './pages/HomePage'
import { LeaderboardPage } from './pages/LeaderboardPage'
import { LivePage } from './pages/LivePage'
import { LoginPage } from './pages/LoginPage'
import { PredictionsPage } from './pages/PredictionsPage'
import { ProfilePage } from './pages/ProfilePage'
import { SignupPage } from './pages/SignupPage'
import { useAuthStore } from './store/auth'

// Route-level code splitting keeps the admin dashboard and provider match centre out of the first paint.
const MatchesPage = lazy(() => import('./pages/MatchesPage').then((module) => ({ default: module.MatchesPage })))
const ProviderMatchPage = lazy(() =>
  import('./pages/ProviderMatchPage').then((module) => ({ default: module.ProviderMatchPage })),
)
const MatchFeaturePage = lazy(() =>
  import('./pages/MatchFeaturePage').then((module) => ({ default: module.MatchFeaturePage })),
)
const AdminPage = lazy(() => import('./pages/AdminPage').then((module) => ({ default: module.AdminPage })))

function PageSuspense({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="panel h-48 animate-pulse" aria-busy="true" aria-label="Loading page" />}>
      {children}
    </Suspense>
  )
}

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [pathname])
  return null
}

/** `/matches/demo` reuses the demo match centre; any other id opens the provider match centre. */
function MatchRoute() {
  const { matchId } = useParams<{ matchId: string }>()
  if (!matchId || matchId === 'demo') return <LivePage />
  return <ProviderMatchPage />
}

function AppLayout() {
  // One shared live connection for the whole tab (scoreboard, header pill, chat, leaderboard).
  useLiveMatch('demo')

  const token = useAuthStore((state) => state.token)
  useEffect(() => {
    if (!token) return
    let cancelled = false
    api
      .me()
      .then(({ user }) => {
        if (!cancelled) useAuthStore.getState().setUser(user)
      })
      .catch((error) => {
        if (!cancelled && error instanceof ApiError && error.status === 401) useAuthStore.getState().logout()
      })
    return () => {
      cancelled = true
    }
  }, [token])

  return (
    <AppShell>
      <Outlet />
    </AppShell>
  )
}

function NotFoundPage() {
  return (
    <div className="mx-auto max-w-md py-20 text-center">
      <p className="eyebrow text-primary">404</p>
      <h1 className="mt-2 font-display text-5xl font-extrabold uppercase tracking-tight">Out of the ground</h1>
      <p className="mt-3 text-sm text-muted">That page does not exist. Head back to the match directory.</p>
      <Link to="/matches" className={buttonStyles('primary', 'md', 'mt-6')}>
        Browse matches
      </Link>
    </div>
  )
}

export function App() {
  return (
    <BrowserRouter>
      <CricketLiveProvider>
        <ScrollToTop />
        <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<HomePage />} />
          <Route path="live" element={<LivePage />} />
          <Route
            path="matches"
            element={
              <PageSuspense>
                <MatchesPage />
              </PageSuspense>
            }
          />
          <Route
            path="matches/:matchId"
            element={
              <PageSuspense>
                <MatchRoute />
              </PageSuspense>
            }
          />
          <Route
            path="matches/:matchId/:feature"
            element={
              <PageSuspense>
                <MatchFeaturePage />
              </PageSuspense>
            }
          />
          <Route path="predict" element={<PredictionsPage />} />
          <Route path="leaderboard" element={<LeaderboardPage />} />
          <Route path="chat" element={<ChatPage />} />
          <Route path="ask" element={<AskPage />} />
          <Route
            path="profile"
            element={
              <RequireAuth>
                <ProfilePage />
              </RequireAuth>
            }
          />
          <Route
            path="admin"
            element={
              <RequireAdmin>
                <PageSuspense>
                  <AdminPage />
                </PageSuspense>
              </RequireAdmin>
            }
          />
          <Route path="login" element={<LoginPage />} />
          <Route path="signup" element={<SignupPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        </Routes>
      </CricketLiveProvider>
    </BrowserRouter>
  )
}

import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  Activity,
  House,
  LogIn,
  MessagesSquare,
  Search,
  ShieldCheck,
  Target,
  Trophy,
  UserRound,
} from 'lucide-react'
import { useAuth } from '../../store/auth'
import { useLiveStore } from '../../store/live'
import { cn, initials } from '../../lib/utils'
import { buttonStyles } from '../ui/Button'
import { NotificationBell } from './NotificationBell'

interface DesktopNavItem {
  to: string
  label: string
  isActive: (pathname: string, search: string) => boolean
}

const DESKTOP_NAV: DesktopNavItem[] = [
  { to: '/', label: 'Home', isActive: (pathname) => pathname === '/' },
  {
    to: '/matches',
    label: 'Live Matches',
    isActive: (pathname, search) =>
      pathname.startsWith('/matches') && search !== '?status=upcoming' && search !== '?status=completed',
  },
  {
    to: '/matches?status=upcoming',
    label: 'Upcoming',
    isActive: (pathname, search) => pathname === '/matches' && search === '?status=upcoming',
  },
  {
    to: '/matches?status=completed',
    label: 'Results',
    isActive: (pathname, search) => pathname === '/matches' && search === '?status=completed',
  },
  { to: '/predict', label: 'Predictions', isActive: (pathname) => pathname.startsWith('/predict') },
  { to: '/leaderboard', label: 'Leaderboard', isActive: (pathname) => pathname.startsWith('/leaderboard') },
]

function Brand() {
  return (
    <Link to="/" className="flex shrink-0 items-center gap-2.5" aria-label="Krikbuzz Live home">
      <img src="/icons/icon-512.png" alt="" width={34} height={34} className="size-8.5 rounded-lg" />
      <span className="flex items-center gap-1.5">
        <span className="font-display text-2xl font-extrabold uppercase leading-none tracking-wide">Krikbuzz</span>
        <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-extrabold uppercase leading-none tracking-[0.16em] text-primary-foreground">
          Live
        </span>
      </span>
    </Link>
  )
}

function ConnectionPill() {
  const status = useLiveStore((state) => state.status)
  if (status === 'live') {
    return (
      <span className="hidden items-center gap-1.5 whitespace-nowrap rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-primary sm:inline-flex">
        <span className="size-1.5 animate-pulse-live rounded-full bg-primary" aria-hidden="true" />
        Live feed
      </span>
    )
  }
  if (status === 'reconnecting' || status === 'connecting') {
    return (
      <span className="hidden items-center gap-1.5 whitespace-nowrap rounded-full border border-accent/30 bg-accent/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-accent sm:inline-flex">
        <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
        {status === 'connecting' ? 'Connecting' : 'Reconnecting'}
      </span>
    )
  }
  if (status === 'offline') {
    return (
      <span className="hidden items-center gap-1.5 whitespace-nowrap rounded-full border border-accent/30 bg-accent/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-accent sm:inline-flex">
        Offline
      </span>
    )
  }
  // Signed-out visitors already see the Log in / Join free actions on the right.
  return null
}

function HeaderSearch() {
  const navigate = useNavigate()
  const [term, setTerm] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = term.trim()
    navigate(value ? `/matches?q=${encodeURIComponent(value)}` : '/matches')
    setTerm('')
  }

  return (
    <>
      <form onSubmit={submit} role="search" className="hidden 2xl:block">
        <label htmlFor="header-match-search" className="sr-only">
          Search matches by team
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input
            id="header-match-search"
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder="Search matches"
            maxLength={60}
            autoComplete="off"
            className="h-9 w-36 rounded-full border border-border bg-surface-2/60 pl-9 pr-3 text-sm text-foreground placeholder:text-muted focus:border-primary focus:outline-none 2xl:w-44"
          />
        </div>
      </form>
      <Link
        to="/matches"
        aria-label="Search matches"
        className="flex size-9 items-center justify-center rounded-full border border-border text-muted transition-colors hover:border-primary/50 hover:text-foreground 2xl:hidden"
      >
        <Search className="size-4" aria-hidden="true" />
      </Link>
    </>
  )
}

function HeaderAuth() {
  const { user, isAuthenticated } = useAuth()
  if (isAuthenticated && user) {
    return (
      <Link
        to="/profile"
        className="flex items-center gap-2 whitespace-nowrap rounded-full border border-border py-1 pl-1 pr-3 text-sm font-semibold hover:border-primary/50"
      >
        <span className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
          {initials(user.name)}
        </span>
        <span className="hidden max-w-24 truncate sm:inline">{user.name.split(' ')[0]}</span>
      </Link>
    )
  }
  return (
    <div className="flex items-center gap-2">
      <Link to="/login" className={buttonStyles('ghost', 'sm', 'px-3')}>
        <LogIn className="size-4" aria-hidden="true" />
        <span className="hidden sm:inline">Log in</span>
      </Link>
      <span className="hidden sm:inline-flex">
        <Link to="/signup" className={buttonStyles('primary', 'sm')}>
          Join free
        </Link>
      </span>
    </div>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const status = useLiveStore((state) => state.status)
  const error = useLiveStore((state) => state.error)
  const hasSnapshot = useLiveStore((state) => Boolean(state.snapshot))
  const { user, isAuthenticated } = useAuth()
  const { pathname, search } = useLocation()
  const isAdmin = isAuthenticated && user?.role === 'admin'

  const mobileNav = [
    { to: '/', label: 'Home', icon: House, active: pathname === '/' },
    { to: '/matches', label: 'Live', icon: Activity, active: pathname.startsWith('/matches') },
    { to: '/predict', label: 'Predict', icon: Target, active: pathname.startsWith('/predict') },
    { to: '/chat', label: 'Chat', icon: MessagesSquare, active: pathname.startsWith('/chat') },
    {
      to: isAuthenticated ? '/profile' : '/login',
      label: 'Profile',
      icon: UserRound,
      active: pathname.startsWith('/profile') || pathname.startsWith('/admin'),
    },
  ]

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-40 border-b border-border/80 bg-background/85 backdrop-blur">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-3 md:px-6">
          <Brand />
          <nav
            className="hidden min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] md:flex [&::-webkit-scrollbar]:hidden"
            aria-label="Primary"
          >
            {DESKTOP_NAV.map((item) => {
              const active = item.isActive(pathname, search)
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'shrink-0 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[13px] font-semibold transition-colors lg:px-3 lg:text-sm',
                    active ? 'bg-surface-2 text-foreground' : 'text-muted hover:text-foreground',
                  )}
                >
                  {item.label}
                </Link>
              )
            })}
          </nav>
          <div className="flex shrink-0 items-center gap-2">
            <ConnectionPill />
            <HeaderSearch />
            <NotificationBell />
            {isAdmin ? (
              <Link
                to="/admin"
                aria-label="Admin dashboard"
                className="flex size-9 items-center justify-center rounded-full border border-accent/40 bg-accent/10 text-accent transition-colors hover:border-accent"
              >
                <ShieldCheck className="size-4" aria-hidden="true" />
              </Link>
            ) : null}
            <HeaderAuth />
          </div>
        </div>
      </header>

      {status === 'offline' ? (
        <div role="status" className="border-b border-accent/25 bg-accent/10 px-4 py-2 text-center text-xs font-semibold text-accent">
          You&apos;re offline - showing the last scorecard. We&apos;ll reconnect automatically.
        </div>
      ) : error && hasSnapshot ? (
        <div role="status" className="border-b border-accent/25 bg-accent/10 px-4 py-2 text-center text-xs font-semibold text-accent">
          Live updates paused - retrying...
        </div>
      ) : null}

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-28 pt-5 md:px-6 md:pb-12 md:pt-8">{children}</main>

      <footer className="hidden border-t border-border/60 px-4 py-6 text-center text-xs text-muted md:block">
        Krikbuzz Live · Real-time cricket match centre · Demo deliveries from our simulator, real fixtures from
        our live data service · Every demo statistic is derived from stored deliveries.
      </footer>

      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
        aria-label="Primary mobile navigation"
      >
        <ul className="grid grid-cols-5">
          {mobileNav.map((item) => (
            <li key={item.to}>
              <Link
                to={item.to}
                aria-current={item.active ? 'page' : undefined}
                className={cn(
                  'relative flex flex-col items-center gap-1 py-3 text-[11px] font-bold uppercase tracking-wide transition-colors',
                  item.active ? 'text-primary' : 'text-muted',
                )}
              >
                <item.icon className="size-5" aria-hidden="true" />
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}

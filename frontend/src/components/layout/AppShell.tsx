import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Activity, House, MessagesSquare, ShieldCheck, Sparkles, Target, UserRound, X } from 'lucide-react'
import { useAuth } from '../../store/auth'
import { useLiveStore } from '../../store/live'
import { cn, initials } from '../../lib/utils'
import { LiveMatchPicker } from '../matches/LiveMatchPicker'
import { buttonStyles } from '../ui/Button'

interface DesktopNavItem {
  to: string
  label: string
  isActive: (pathname: string) => boolean
}

const isMatchSubRoute = (pathname: string, feature: string) =>
  pathname.startsWith('/matches/') && pathname.endsWith(`/${feature}`)

const DESKTOP_NAV: DesktopNavItem[] = [
  {
    to: '/matches',
    label: 'Matches',
    isActive: (pathname) =>
      pathname.startsWith('/matches') && !isMatchSubRoute(pathname, 'predictions') && !isMatchSubRoute(pathname, 'chat'),
  },
  { to: '/live', label: 'Live Demo', isActive: (pathname) => pathname === '/live' },
  {
    to: '/predict',
    label: 'Predict',
    isActive: (pathname) => pathname.startsWith('/predict') || isMatchSubRoute(pathname, 'predictions'),
  },
  { to: '/leaderboard', label: 'Leaderboard', isActive: (pathname) => pathname.startsWith('/leaderboard') },
  {
    to: '/chat',
    label: 'Chat',
    isActive: (pathname) => pathname.startsWith('/chat') || isMatchSubRoute(pathname, 'chat'),
  },
]

function Brand() {
  return (
    <Link
      to="/"
      className="flex shrink-0 items-center gap-2 whitespace-nowrap"
      aria-label="Krikbuzz Live home"
    >
      <img src="/icons/icon-512.png" alt="" width={28} height={28} className="size-7 rounded-lg" />
      <span className="font-display text-2xl font-extrabold uppercase leading-none tracking-wide text-foreground">
        Krikbuzz
      </span>
    </Link>
  )
}

function HeaderAuth() {
  const { user, isAuthenticated } = useAuth()
  const isAdmin = isAuthenticated && user?.role === 'admin'

  if (isAuthenticated && user) {
    return (
      <div className="flex shrink-0 items-center gap-2">
        {isAdmin ? (
          <Link
            to="/admin"
            aria-label="Admin dashboard"
            className="flex size-10 items-center justify-center rounded-xl border border-border bg-surface text-muted transition-colors hover:border-primary hover:text-primary sm:size-9"
          >
            <ShieldCheck className="size-4" aria-hidden="true" />
          </Link>
        ) : null}
        <Link
          to="/profile"
          className="flex min-h-10 items-center gap-2 whitespace-nowrap rounded-xl border border-border bg-surface py-1 pl-1 pr-3 text-sm font-semibold text-foreground transition-colors hover:border-primary sm:min-h-9"
        >
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">
            {initials(user.name)}
          </span>
          <span className="hidden max-w-24 truncate sm:inline">{user.name.split(' ')[0]}</span>
        </Link>
      </div>
    )
  }

  return (
    <Link to="/login" className={buttonStyles('primary', 'sm', 'px-4')}>
      Sign in
    </Link>
  )
}

function AiMatchPickerModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/45 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-chat-picker-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[82dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-border bg-surface shadow-2xl sm:rounded-3xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border/80 px-5 py-4">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary">
              <Sparkles className="size-3.5" aria-hidden="true" />
              AI Match Chat
            </p>
            <h2
              id="ai-chat-picker-title"
              className="mt-1 font-display text-2xl font-extrabold uppercase leading-none tracking-tight text-foreground"
            >
              Choose a live match
            </h2>
            <p className="mt-1 text-xs text-muted">
              Ask about live scores, batters, momentum, or recent overs.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI match picker"
            className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-2/60 text-muted transition-colors hover:border-primary hover:text-foreground"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4">
          <LiveMatchPicker feature="ask" compact onSelect={onClose} />
        </div>
      </div>
    </div>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const status = useLiveStore((state) => state.status)
  const error = useLiveStore((state) => state.error)
  const hasSnapshot = useLiveStore((state) => Boolean(state.snapshot))
  const { isAuthenticated } = useAuth()
  const { pathname } = useLocation()
  const [aiPickerOpen, setAiPickerOpen] = useState(false)

  // Close the picker if navigation happens outside its click handler.
  useEffect(() => {
    setAiPickerOpen(false)
  }, [pathname])

  const hideAiLauncher =
    pathname === '/ask' || isMatchSubRoute(pathname, 'ask') || isMatchSubRoute(pathname, 'chat')

  const mobileNav = [
    { to: '/', label: 'Home', icon: House, active: pathname === '/' },
    {
      to: '/matches',
      label: 'Matches',
      icon: Activity,
      active:
        (pathname.startsWith('/matches') &&
          !isMatchSubRoute(pathname, 'predictions') &&
          !isMatchSubRoute(pathname, 'chat')) ||
        pathname === '/live',
    },
    {
      to: '/predict',
      label: 'Predict',
      icon: Target,
      active: pathname.startsWith('/predict') || isMatchSubRoute(pathname, 'predictions'),
    },
    {
      to: '/chat',
      label: 'Chat',
      icon: MessagesSquare,
      active: pathname.startsWith('/chat') || isMatchSubRoute(pathname, 'chat'),
    },
    {
      to: isAuthenticated ? '/profile' : '/login',
      label: isAuthenticated ? 'Profile' : 'Sign in',
      icon: UserRound,
      active: pathname.startsWith('/profile') || pathname.startsWith('/admin') || pathname === '/login',
    },
  ]

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border/80 bg-surface/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-6 px-4 sm:h-16 sm:px-6 lg:gap-8">
          <Brand />

          <nav className="hidden items-center gap-6 md:flex" aria-label="Primary">
            {DESKTOP_NAV.map((item) => {
              const active = item.isActive(pathname)
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative shrink-0 whitespace-nowrap py-1 text-sm font-semibold transition-colors',
                    active ? 'text-primary' : 'text-muted hover:text-foreground',
                  )}
                >
                  {item.label}
                  {active ? (
                    <span className="absolute inset-x-0 -bottom-[19px] h-0.5 rounded-full bg-primary sm:-bottom-[23px]" aria-hidden="true" />
                  ) : null}
                </Link>
              )
            })}
          </nav>

          <HeaderAuth />
        </div>
      </header>

      {status === 'offline' ? (
        <div role="status" className="border-b border-accent/25 bg-accent/8 px-4 py-1.5 text-center text-xs font-semibold text-accent">
          Offline — showing last saved scorecard.
        </div>
      ) : error && hasSnapshot ? (
        <div role="status" className="border-b border-accent/25 bg-accent/8 px-4 py-1.5 text-center text-xs font-semibold text-accent">
          Live updates paused — reconnecting…
        </div>
      ) : null}

      <main className={cn('mx-auto w-full max-w-6xl flex-1 px-4 pt-5 sm:px-6 md:pt-8', hideAiLauncher ? 'pb-24 md:pb-12' : 'pb-36 md:pb-24')}>
        {children}
      </main>

      {!hideAiLauncher ? (
        <button
          type="button"
          onClick={() => setAiPickerOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={aiPickerOpen}
          className="neon-shadow fixed bottom-[calc(4rem+env(safe-area-inset-bottom)+12px)] right-4 z-40 inline-flex h-11 items-center gap-2 rounded-full border border-primary/40 bg-primary px-4 text-sm font-bold text-primary-foreground transition-all hover:brightness-95 active:scale-[0.98] md:bottom-16 md:right-6"
        >
          <Sparkles className="size-4" aria-hidden="true" />
          <span>AI Chat</span>
        </button>
      ) : null}

      <AiMatchPickerModal open={aiPickerOpen} onClose={() => setAiPickerOpen(false)} />

      <footer className="hidden border-t border-border/80 bg-surface px-6 py-5 text-center text-xs text-muted md:block">
        Krikbuzz Live · Real-time cricket scores, predictions &amp; fan chat
      </footer>

      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border/90 bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
        aria-label="Primary mobile navigation"
      >
        <ul className="grid h-16 grid-cols-5 items-center">
          {mobileNav.map((item) => (
            <li key={item.to}>
              <Link
                to={item.to}
                aria-current={item.active ? 'page' : undefined}
                className={cn(
                  'relative flex min-h-11 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors',
                  item.active ? 'text-primary' : 'text-muted hover:text-foreground',
                )}
              >
                {item.active ? (
                  <span className="absolute top-0 h-0.5 w-8 rounded-full bg-primary" aria-hidden="true" />
                ) : null}
                <item.icon className="size-5" aria-hidden="true" />
                <span className="whitespace-nowrap">{item.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}

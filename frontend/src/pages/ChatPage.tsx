import { Link } from 'react-router-dom'
import { LiveMatchPicker } from '../components/matches/LiveMatchPicker'
import { buttonStyles } from '../components/ui/Button'
import { useTitle } from '../hooks/useTitle'
import { useAuth } from '../store/auth'

/**
 * Live fan chat directory. Shows one room per live match (Demo Live plus every
 * live fixture from the cricket feed); tapping any room enters that match's
 * real-time fan chat with avatars and reactions.
 */
export function ChatPage() {
  useTitle('Fan chat rooms')
  const { isAuthenticated } = useAuth()

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-primary">The terrace</p>
          <h1 className="mt-1 font-display text-4xl font-extrabold uppercase leading-none tracking-tight sm:text-5xl">
            Live chat rooms
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted text-pretty">
            Jump into the room for any live match, share avatars, and react with fire, claps, 6s, and 4s.
          </p>
        </div>
        {!isAuthenticated ? (
          <Link to="/login?next=%2Fchat" className={buttonStyles('primary', 'sm')}>
            Sign in to chat
          </Link>
        ) : null}
      </header>

      <LiveMatchPicker feature="chat" />
    </div>
  )
}

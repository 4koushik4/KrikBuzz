import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CheckCircle2, LogOut, MapPin, PencilLine, Save, Shield, TriangleAlert, X } from 'lucide-react'
import { Badge } from '../components/ui/Badge'
import { Button, buttonStyles } from '../components/ui/Button'
import { Input, Textarea } from '../components/ui/Input'
import { useTitle } from '../hooks/useTitle'
import { ApiError, api } from '../lib/api'
import type { Prediction } from '../lib/types'
import { cn, initials, relativeTime } from '../lib/utils'
import { useAuth, useAuthStore } from '../store/auth'
import { useLiveStore } from '../store/live'

export function ProfilePage() {
  useTitle('Your profile')
  const { user } = useAuth()
  const navigate = useNavigate()
  const entries = useLiveStore((state) => state.leaderboard)
  const [predictions, setPredictions] = useState<Prediction[]>([])

  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [favoriteTeam, setFavoriteTeam] = useState('')
  const [city, setCity] = useState('')
  const [bio, setBio] = useState('')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  // Always refresh the latest saved profile (so admin updates reflect immediately for the user).
  useEffect(() => {
    let cancelled = false
    api
      .me()
      .then((result) => {
        if (!cancelled && result.user) {
          useAuthStore.getState().setUser(result.user)
        }
      })
      .catch(() => undefined)
    api
      .myPredictions('demo')
      .then((result) => {
        if (!cancelled) setPredictions(result.predictions)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!user || editing) return
    setName(user.name ?? '')
    setFavoriteTeam(user.favoriteTeam ?? '')
    setCity(user.city ?? '')
    setBio(user.bio ?? '')
  }, [user, editing])

  if (!user) return null

  const myEntry = entries.find((entry) => entry.userId === user.id)
  const points = myEntry?.points ?? predictions.reduce((sum, prediction) => sum + prediction.points, 0)
  const exact = myEntry?.correctPredictions ?? predictions.filter((prediction) => prediction.points === 10).length
  const recent = [...predictions].sort((a, b) => b.innings - a.innings || b.over - a.over).slice(0, 8)

  function openEditor() {
    if (!user) return
    setName(user.name ?? '')
    setFavoriteTeam(user.favoriteTeam ?? '')
    setCity(user.city ?? '')
    setBio(user.bio ?? '')
    setNotice(null)
    setEditing(true)
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmedName = name.trim()
    if (trimmedName.length < 2) {
      setNotice({ tone: 'error', text: 'Display name must be at least 2 characters.' })
      return
    }
    setSaving(true)
    setNotice(null)
    try {
      const result = await api.updateMe({
        name: trimmedName,
        favoriteTeam: favoriteTeam.trim(),
        city: city.trim(),
        bio: bio.trim(),
      })
      useAuthStore.getState().setUser(result.user)
      setEditing(false)
      setNotice({
        tone: 'ok',
        text: result.synced
          ? 'Profile saved and synced to Supabase & Admin.'
          : 'Profile saved and updated for you and Admin.',
      })
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Could not save your profile right now.',
      })
    } finally {
      setSaving(false)
    }
  }

  function signOut() {
    useAuthStore.getState().logout()
    navigate('/')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header className="panel space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-primary font-display text-2xl font-extrabold text-primary-foreground">
            {initials(user.name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="eyebrow text-primary">Fan profile</p>
            <h1 className="mt-0.5 truncate font-display text-4xl font-extrabold uppercase leading-none tracking-tight">
              {user.name}
            </h1>
            <p className="mt-1 truncate text-sm text-muted">{user.email}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={user.role === 'admin' ? 'accent' : 'outline'}>{user.role}</Badge>
            <Button variant="outline" size="sm" onClick={openEditor}>
              <PencilLine className="size-4" aria-hidden="true" />
              Edit
            </Button>
            <Button variant="outline" size="sm" onClick={signOut}>
              <LogOut className="size-4" aria-hidden="true" />
              Sign out
            </Button>
          </div>
        </div>

        {(user.favoriteTeam || user.city || user.bio || user.updatedAt) && !editing ? (
          <div className="space-y-2 border-t border-border/70 pt-3.5 text-sm">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
              {user.favoriteTeam ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                  <Shield className="size-3.5 text-primary" aria-hidden="true" />
                  {user.favoriteTeam}
                </span>
              ) : null}
              {user.city ? (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="size-3.5 text-primary" aria-hidden="true" />
                  {user.city}
                </span>
              ) : null}
              {user.updatedAt ? <span>Updated {relativeTime(user.updatedAt)}</span> : null}
            </div>
            {user.bio ? <p className="text-sm text-muted">{user.bio}</p> : null}
          </div>
        ) : null}
      </header>

      {notice ? (
        <p
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={cn(
            'flex items-start gap-2 rounded-2xl border px-4 py-3 text-sm',
            notice.tone === 'ok'
              ? 'border-primary/40 bg-primary/10 text-foreground'
              : 'border-danger/40 bg-danger/10 text-danger',
          )}
        >
          {notice.tone === 'ok' ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          ) : (
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          )}
          <span>{notice.text}</span>
        </p>
      ) : null}

      {editing ? (
        <section className="panel p-5 sm:p-6" aria-label="Edit your profile">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <p className="eyebrow text-primary">Profile details</p>
              <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Edit your info</h2>
            </div>
            <button
              type="button"
              onClick={() => setEditing(false)}
              aria-label="Cancel editing"
              className="flex size-9 items-center justify-center rounded-xl border border-border text-muted hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          <form onSubmit={saveProfile} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="profile-name" className="text-xs font-semibold text-foreground">
                Display name
              </label>
              <Input
                id="profile-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                minLength={2}
                maxLength={40}
                required
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="profile-team" className="text-xs font-semibold text-foreground">
                Favorite team
              </label>
              <Input
                id="profile-team"
                value={favoriteTeam}
                onChange={(e) => setFavoriteTeam(e.target.value)}
                maxLength={40}
                placeholder="e.g. India, Mumbai Indians"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="profile-city" className="text-xs font-semibold text-foreground">
                City
              </label>
              <Input
                id="profile-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                maxLength={40}
                placeholder="e.g. Hyderabad"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="profile-bio" className="text-xs font-semibold text-foreground">
                Short bio
              </label>
              <Textarea
                id="profile-bio"
                rows={2}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                maxLength={160}
                placeholder="Tell fellow fans a bit about your cricket vibe..."
              />
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" loading={saving}>
                <Save className="size-4" aria-hidden="true" />
                Save changes
              </Button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="grid grid-cols-2 gap-4 sm:grid-cols-4" aria-label="Your stats">
        <div className="panel p-4">
          <p className="eyebrow">Points</p>
          <p className="mt-1.5 font-display text-4xl font-extrabold leading-none text-primary tabular-nums">{points}</p>
        </div>
        <div className="panel p-4">
          <p className="eyebrow">Rank</p>
          <p className="mt-1.5 font-display text-4xl font-extrabold leading-none tabular-nums">
            {myEntry ? `#${myEntry.rank}` : '—'}
          </p>
        </div>
        <div className="panel p-4">
          <p className="eyebrow">Exact calls</p>
          <p className="mt-1.5 font-display text-4xl font-extrabold leading-none tabular-nums">{exact}</p>
        </div>
        <div className="panel p-4">
          <p className="eyebrow">Predictions</p>
          <p className="mt-1.5 font-display text-4xl font-extrabold leading-none tabular-nums">
            {myEntry?.predictionCount ?? predictions.length}
          </p>
        </div>
      </section>

      <section className="panel overflow-hidden" aria-label="Recent predictions">
        <header className="flex items-center justify-between px-5 py-3.5">
          <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Recent predictions</h2>
          <Link to="/predict" className={buttonStyles('outline', 'sm')}>
            Predict next over
          </Link>
        </header>
        {recent.length === 0 ? (
          <p className="border-t border-border/70 px-5 py-5 text-sm text-muted">
            No predictions yet.{' '}
            <Link to="/predict" className="font-semibold text-primary hover:underline">
              Lock in your first over
            </Link>
            .
          </p>
        ) : (
          <ol className="divide-y divide-border/60 border-t border-border/70">
            {recent.map((prediction) => (
              <li key={prediction.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <div>
                  <p className="text-sm font-semibold">
                    Innings {prediction.innings} · Over {prediction.over + 1}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    Picked {prediction.bucket}
                    {prediction.status === 'scored' && prediction.actualRuns != null
                      ? ` · actual ${prediction.actualRuns} runs (${prediction.actualBucket})`
                      : ' · awaiting result'}
                  </p>
                </div>
                <span
                  className={cn(
                    'rounded-full px-2.5 py-1 text-xs font-bold tabular-nums',
                    prediction.points >= 10
                      ? 'bg-primary text-primary-foreground'
                      : prediction.points > 0
                        ? 'bg-accent text-accent-foreground'
                        : 'bg-surface-2 text-muted',
                  )}
                >
                  {prediction.status === 'scored' ? `+${prediction.points}` : 'Pending'}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ')
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

const AVATAR_TONES = [
  'bg-emerald-500 text-white ring-2 ring-emerald-200',
  'bg-sky-500 text-white ring-2 ring-sky-200',
  'bg-amber-500 text-white ring-2 ring-amber-200',
  'bg-rose-500 text-white ring-2 ring-rose-200',
  'bg-violet-500 text-white ring-2 ring-violet-200',
  'bg-teal-600 text-white ring-2 ring-teal-200',
  'bg-indigo-500 text-white ring-2 ring-indigo-200',
  'bg-lime-600 text-white ring-2 ring-lime-200',
]

/** Stable tone per fan name so the same fan keeps the same avatar colour. */
export function avatarTone(name: string): string {
  let hash = 0
  for (let index = 0; index < name.length; index += 1) hash = (hash * 31 + name.charCodeAt(index)) % 997
  return AVATAR_TONES[hash % AVATAR_TONES.length]
}

export function relativeTime(iso: string, now = Date.now()): string {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const seconds = Math.max(0, Math.round((now - then) / 1000))
  if (seconds < 5) return 'just now'
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

export function clockTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

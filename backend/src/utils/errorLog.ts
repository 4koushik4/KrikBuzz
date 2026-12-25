export interface SystemErrorEntry {
  at: string
  source: string
  message: string
}

const MAX_ENTRIES = 25
const entries: SystemErrorEntry[] = []

/** In-memory ring buffer of recent server-side errors for the admin monitoring panel. */
export function recordSystemError(source: string, message: string): void {
  const clean = (message || 'Unknown error').replace(/\s+/g, ' ').trim().slice(0, 300)
  entries.unshift({ at: new Date().toISOString(), source, message: clean })
  if (entries.length > MAX_ENTRIES) entries.length = MAX_ENTRIES
}

export function recentSystemErrors(limit = 10): SystemErrorEntry[] {
  return entries.slice(0, limit)
}

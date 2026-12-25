/** Only allow same-site paths as post-login destinations (prevents open redirects). */
export function safeNextPath(value: string | null | undefined): string {
  if (!value) return '/live'
  if (!value.startsWith('/') || value.startsWith('//')) return '/live'
  return value
}

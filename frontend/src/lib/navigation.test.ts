import { describe, expect, it } from 'vitest'
import { resolvePostAuthPath, roleHomePath, safeNextPath } from './navigation'

describe('role-based post-auth routing', () => {
  it('sends admins to /admin and fans to home by default', () => {
    expect(roleHomePath('admin')).toBe('/admin')
    expect(roleHomePath('ADMIN')).toBe('/admin')
    expect(roleHomePath('fan')).toBe('/')
    expect(resolvePostAuthPath('admin', null)).toBe('/admin')
    expect(resolvePostAuthPath('fan', null)).toBe('/')
  })

  it('never lands either role on /profile after login', () => {
    expect(resolvePostAuthPath('admin', '/profile')).toBe('/admin')
    expect(resolvePostAuthPath('fan', '/profile')).toBe('/')
    expect(resolvePostAuthPath('fan', '/profile/')).toBe('/')
    expect(resolvePostAuthPath('admin', '/profile?tab=security')).toBe('/admin')
  })

  it('honours explicit in-app next destinations for the right role', () => {
    expect(resolvePostAuthPath('fan', '/matches/demo/predictions')).toBe('/matches/demo/predictions')
    expect(resolvePostAuthPath('admin', '/admin')).toBe('/admin')
    expect(resolvePostAuthPath('admin', '/matches/179353/ask')).toBe('/matches/179353/ask')
  })

  it('keeps fans out of admin routes and rejects off-site redirects', () => {
    expect(resolvePostAuthPath('fan', '/admin')).toBe('/')
    expect(resolvePostAuthPath('fan', '/admin/users')).toBe('/')
    expect(resolvePostAuthPath('admin', 'https://evil.example')).toBe('/admin')
    expect(resolvePostAuthPath('fan', '//evil.example')).toBe('/')
    expect(safeNextPath(null)).toBe('/')
  })
})

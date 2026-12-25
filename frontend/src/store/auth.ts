import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { setTokenGetter } from '../lib/api'
import type { User } from '../lib/types'

interface AuthState {
  token: string | null
  user: User | null
  setSession: (token: string, user: User) => void
  setUser: (user: User) => void
  logout: () => void
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      setSession: (token, user) => set({ token, user }),
      setUser: (user) => set({ user }),
      logout: () => set({ token: null, user: null }),
    }),
    {
      name: 'krikbuzz-auth',
      partialize: (state) => ({ token: state.token, user: state.user }),
    },
  ),
)

setTokenGetter(() => useAuthStore.getState().token)

export function useAuth() {
  const token = useAuthStore((state) => state.token)
  const user = useAuthStore((state) => state.user)
  return { token, user, isAuthenticated: Boolean(token && user) }
}

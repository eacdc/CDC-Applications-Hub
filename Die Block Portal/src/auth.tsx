import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { get, getToken, post, setLinkToken, setToken, whenSignedOut, type Role, type User } from './api'

type Auth = {
  user: User | null
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  can: (...roles: Role[]) => boolean
}

const Ctx = createContext<Auth | null>(null)
const LINK_REFRESH_MS = 4 * 3600 * 1000

async function loadLinkToken() {
  const r = await get<{ token: string }>('/api/auth/link-token')
  setLinkToken(r.token)
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  const signedOut = useCallback(() => {
    setToken('')
    setLinkToken('')
    setUser(null)
  }, [])

  useEffect(() => {
    whenSignedOut(signedOut)
    if (!getToken()) {
      setLoading(false)
      return
    }
    Promise.all([get<User>('/api/auth/me'), loadLinkToken()])
      .then(([u]) => setUser(u))
      .catch(() => signedOut())
      .finally(() => setLoading(false))
  }, [signedOut])

  // keep download links working through a long day
  useEffect(() => {
    if (!user) return
    const id = setInterval(() => { loadLinkToken().catch(() => {}) }, LINK_REFRESH_MS)
    return () => clearInterval(id)
  }, [user])

  const value: Auth = {
    user,
    loading,
    login: async (email, password) => {
      const r = await post<{ token: string; user: User }>('/api/auth/login', { email, password })
      setToken(r.token)
      await loadLinkToken()
      setUser(r.user)
    },
    logout: async () => {
      await post('/api/auth/logout').catch(() => {})
      signedOut()
    },
    can: (...roles) => !!user && (user.roles.includes('admin') || roles.some((r) => user.roles.includes(r))),
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth outside AuthProvider')
  return v
}

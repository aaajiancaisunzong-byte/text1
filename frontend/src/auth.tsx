import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { getToken, me, setToken, type User } from './api'

export function validateCredentials(username: string, password: string): string | null {
  if (username.length < 3) return '用户名至少 3 个字符'
  if (username.length > 32) return '用户名最多 32 个字符'
  if (password.length < 8) return '密码至少 8 个字符'
  if (password.length > 64) return '密码最多 64 个字符'
  return null
}

interface AuthState {
  user: User | null
  token: string | null
  setAuth: (token: string, user: User) => void
  logout: () => void
}

const AuthContext = createContext<AuthState>({
  user: null,
  token: null,
  setAuth: () => {},
  logout: () => {},
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setTokenState] = useState<string | null>(getToken())
  const [user, setUser] = useState<User | null>(null)

  useEffect(() => {
    if (!token) return
    me()
      .then(setUser)
      .catch(() => {
        setToken(null)
        setTokenState(null)
      })
  }, [token])

  const setAuth = (newToken: string, newUser: User) => {
    setToken(newToken)
    setTokenState(newToken)
    setUser(newUser)
  }

  const logout = () => {
    setToken(null)
    setTokenState(null)
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, token, setAuth, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}

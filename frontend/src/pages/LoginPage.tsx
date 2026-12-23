import { useState } from 'react'
import { login, register, ApiError } from '../api'
import { useAuth, validateCredentials } from '../auth'

export default function LoginPage() {
  const { setAuth } = useAuth()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const invalid = validateCredentials(username, password)
    if (invalid) {
      setError(invalid)
      return
    }
    setError('')
    setBusy(true)
    try {
      const result = mode === 'login' ? await login(username, password) : await register(username, password)
      setAuth(result.token, result.user)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '网络异常，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <h1>DeepSeek</h1>
        <p className="auth-sub">{mode === 'login' ? '登录以继续' : '创建新账号'}</p>
        <form onSubmit={submit}>
          <label>
            用户名
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoFocus
              placeholder="请输入用户名"
            />
          </label>
          <label>
            密码
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="至少 8 位"
            />
          </label>
          {error && <div className="auth-error">{error}</div>}
          <button className="primary" disabled={busy}>
            {busy ? '请稍候…' : mode === 'login' ? '登录' : '注册'}
          </button>
        </form>
        <button className="link" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError('') }}>
          {mode === 'login' ? '没有账号？注册' : '已有账号？登录'}
        </button>
      </div>
    </div>
  )
}

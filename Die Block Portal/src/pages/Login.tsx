import { useState, type FormEvent } from 'react'
import { useAuth } from '../auth'

export default function Login() {
  const { login } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await login(email, password)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center">
      <form onSubmit={submit} className="card w-80 space-y-3">
        <div>
          <h1 className="text-lg font-semibold">Die &amp; Block Purchase Portal</h1>
          <p className="text-xs text-slate-500">CDC Printers Pvt. Ltd.</p>
        </div>
        <div>
          <label className="label" htmlFor="email">Name or email</label>
          <input id="email" className="input" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email}
            onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <label className="label" htmlFor="pw">Password <span className="text-slate-400">(admins only)</span></label>
          <input id="pw" className="input" type="password" autoComplete="current-password" value={password}
            onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && <p className="text-red-600">{error}</p>}
        <button className="btn-primary w-full justify-center" disabled={busy}>Sign in</button>
      </form>
    </div>
  )
}

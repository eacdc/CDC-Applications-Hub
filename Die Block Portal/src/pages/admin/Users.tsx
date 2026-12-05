import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { get, patch, post, type Role, type User } from '../../api'

const ROLES: Role[] = ['prepress', 'coordinator', 'admin']

export default function Users() {
  const qc = useQueryClient()
  const users = useQuery({ queryKey: ['users'], queryFn: () => get<User[]>('/api/users') })
  const [form, setForm] = useState({ name: '', email: '', password: '', roles: ['prepress'] as Role[] })
  const [error, setError] = useState('')

  const refresh = () => qc.invalidateQueries({ queryKey: ['users'] })
  const run = async (fn: () => Promise<unknown>) => {
    setError('')
    try {
      await fn()
      refresh()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const toggle = (list: Role[], r: Role) => (list.includes(r) ? list.filter((x) => x !== r) : [...list, r])

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Users</h1>
      {error && <p className="text-red-600">{error}</p>}
      <div className="card">
        <table className="tbl">
          <thead><tr><th>Name</th><th>Login</th><th>Roles</th><th>Active</th><th></th></tr></thead>
          <tbody>
            {users.data?.map((u) => (
              <tr key={u.id} className={u.active ? '' : 'text-slate-400'}>
                <td>{u.name}</td>
                <td>{u.email}</td>
                <td className="space-x-3">
                  {ROLES.map((r) => (
                    <label key={r} className="inline-flex items-center gap-1">
                      <input type="checkbox" checked={u.roles.includes(r)}
                        onChange={() => run(async () => {
                          const roles = toggle(u.roles, r)
                          let password: string | null | undefined
                          if (r === 'admin' && roles.includes('admin')) {
                            password = prompt(`An admin signs in with a password. Password for ${u.name} (at least 8 characters)`)
                            if (!password) return
                          }
                          await patch(`/api/users/${u.id}`, password ? { roles, password } : { roles })
                        })} />
                      {r}
                    </label>
                  ))}
                  {u.roles.length === 0 && <span className="text-xs text-slate-500">view only</span>}
                </td>
                <td>
                  <input type="checkbox" checked={u.active}
                    onChange={() => run(() => patch(`/api/users/${u.id}`, { active: !u.active }))} />
                </td>
                <td>
                  {u.roles.includes('admin') && <button className="text-brand-600 hover:underline" onClick={() => {
                    const pw = prompt(`New password for ${u.name} (at least 8 characters)`)
                    if (pw) run(() => patch(`/api/users/${u.id}`, { password: pw }))
                  }}>Reset password</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form className="card flex flex-wrap items-end gap-3" onSubmit={(e) => {
        e.preventDefault()
        run(async () => {
          await post('/api/users', { ...form, email: form.email.trim() || form.name })
          setForm({ name: '', email: '', password: '', roles: ['prepress'] })
        })
      }}>
        <div><label className="label">Name</label>
          <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
        <div><label className="label">Login (name or email)</label>
          <input className="input" value={form.email} placeholder="same as name" onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
        {form.roles.includes('admin') && <div><label className="label">Password (admins only)</label>
          <input className="input" type="password" minLength={8} value={form.password} autoComplete="new-password"
            onChange={(e) => setForm({ ...form, password: e.target.value })} required /></div>}
        <div className="space-x-3 pb-2">
          {ROLES.map((r) => (
            <label key={r} className="inline-flex items-center gap-1">
              <input type="checkbox" checked={form.roles.includes(r)}
                onChange={() => setForm({ ...form, roles: toggle(form.roles, r) })} />{r}
            </label>
          ))}
        </div>
        <button className="btn-primary">Add user</button>
        <p className="w-full text-xs text-slate-500">Everyone signs in with their name only; admins also need a password. Tick no role for someone who only needs to look (sales, management).</p>
      </form>
    </div>
  )
}

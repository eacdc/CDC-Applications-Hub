import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { get, patch, type SettingsDoc } from '../../api'

export default function SettingsPage() {
  const qc = useQueryClient()
  const s = useQuery({ queryKey: ['settings'], queryFn: () => get<SettingsDoc>('/api/settings') })
  const [tol, setTol] = useState('')
  const [lists, setLists] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState('')

  useEffect(() => {
    if (!s.data) return
    setTol(String(s.data.tolerance_pct))
    setLists(Object.fromEntries(Object.entries(s.data.lists).map(([k, v]) => [k, v.join('\n')])))
  }, [s.data])

  async function save() {
    setMsg('')
    try {
      await patch('/api/settings', {
        tolerance_pct: Number(tol),
        lists: Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.split('\n')])),
      })
      qc.invalidateQueries({ queryKey: ['settings'] })
      setMsg('Saved')
    } catch (e) {
      setMsg((e as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Settings</h1>
      <div className="card w-64">
        <label className="label">Tolerance over tentative value (%)</label>
        <input className="input" type="number" step="0.1" value={tol} onChange={(e) => setTol(e.target.value)} />
        <p className="mt-1 text-xs text-slate-500">A bill line fails only when it is more than this above the estimate.</p>
      </div>
      <div className="card">
        <h2 className="mb-2 font-semibold">Dropdown lists (one value per line)</h2>
        <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-5">
          {Object.entries(lists).map(([k, v]) => (
            <div key={k}>
              <label className="label">{k.replace('_', ' ')}</label>
              <textarea className="input h-32 font-mono text-xs" value={v} onChange={(e) => setLists({ ...lists, [k]: e.target.value })} />
            </div>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-primary" onClick={save}>Save settings</button>
        {msg && <span className={msg === 'Saved' ? 'text-green-700' : 'text-red-600'}>{msg}</span>}
      </div>
    </div>
  )
}

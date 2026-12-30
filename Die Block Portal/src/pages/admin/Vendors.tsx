import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { get, post, put, TOOL_LABEL, lacksRateCard, type Vendor } from '../../api'

type Draft = Omit<Vendor, 'id' | 'rate_cards'> & { id?: string }
const blank: Draft = { name: '', aliases: [], address: '', gstin: '', state: '', email: '', tool_types: [], active: true }

export default function Vendors() {
  const qc = useQueryClient()
  const vendors = useQuery({ queryKey: ['vendors'], queryFn: () => get<Vendor[]>('/api/vendors') })
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState('')

  async function save() {
    if (!draft) return
    setError('')
    try {
      const { id, ...body } = draft
      if (id) await put(`/api/vendors/${id}`, body)
      else await post('/api/vendors', body)
      setDraft(null)
      qc.invalidateQueries({ queryKey: ['vendors'] })
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const text = (k: keyof Draft, label: string) => (
    <div><label className="label">{label}</label>
      <input className="input" value={String(draft?.[k] ?? '')} onChange={(e) => setDraft({ ...draft!, [k]: e.target.value })} /></div>
  )

  return (
    <div className="space-y-4">
      <div className="flex items-center">
        <h1 className="text-lg font-semibold">Vendors</h1>
        <button className="btn-primary ml-auto" onClick={() => setDraft({ ...blank })}>Add vendor</button>
      </div>
      <div className="card">
        <table className="tbl">
          <thead><tr><th>Name</th><th>Also written as</th><th>GSTIN</th><th>State</th><th>Supplies</th><th>Rate card</th><th></th></tr></thead>
          <tbody>
            {vendors.data?.map((v) => (
              <tr key={v.id} className={v.active ? '' : 'text-slate-400'}>
                <td className="font-medium">{v.name}</td>
                <td className="text-xs text-slate-500">{v.aliases.join(', ')}</td>
                <td>{v.gstin}</td>
                <td>{v.state}</td>
                <td>{v.tool_types.map((t) => TOOL_LABEL[t]).join(', ')}</td>
                <td>{v.rate_cards.length ? v.rate_cards.map((t) => TOOL_LABEL[t]).join(', ')
                  : lacksRateCard(v) ? <span className="text-amber-700">None: bills blocked</span> : <span className="text-slate-500">Not needed</span>}</td>
                <td><button className="text-brand-600 hover:underline" onClick={() => setDraft({ ...v })}>Edit</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {draft && (
        <div className="card space-y-3">
          <h2 className="font-semibold">{draft.id ? `Edit ${draft.name}` : 'New vendor'}</h2>
          <div className="grid grid-cols-3 gap-3">
            {text('name', 'Name')}
            {text('gstin', 'GSTIN')}
            {text('state', 'State')}
            {text('email', 'Email')}
            <div className="col-span-2">{text('address', 'Address')}</div>
            <div className="col-span-3"><label className="label">Also written as (comma separated, used when importing and reading bills)</label>
              <input className="input" value={draft.aliases.join(', ')}
                onChange={(e) => setDraft({ ...draft, aliases: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} /></div>
          </div>
          <div className="space-x-4">
            {Object.entries(TOOL_LABEL).map(([k, label]) => (
              <label key={k} className="inline-flex items-center gap-1">
                <input type="checkbox" checked={draft.tool_types.includes(k)} onChange={() => setDraft({
                  ...draft, tool_types: draft.tool_types.includes(k) ? draft.tool_types.filter((t) => t !== k) : [...draft.tool_types, k],
                })} />{label}
              </label>
            ))}
            <label className="inline-flex items-center gap-1">
              <input type="checkbox" checked={draft.active} onChange={() => setDraft({ ...draft, active: !draft.active })} />Active
            </label>
          </div>
          {error && <p className="text-red-600">{error}</p>}
          <div className="space-x-2">
            <button className="btn-primary" onClick={save}>Save</button>
            <button className="btn-ghost" onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  )
}

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ddmmyyyy, get, inr, post, TOOL_LABEL, type RateCard, type Vendor } from '../../api'

const FORMULA_LABEL: Record<string, string> = {
  die_rule_length: 'Die by rule length',
  block_piece_area: 'Block by piece area',
  plate_extent: 'Plate by extent',
}

/** Rate cards. A rate change is posted as a new card with a new start date (old orders keep their estimate). */
export default function RateCards() {
  const qc = useQueryClient()
  const vendors = useQuery({ queryKey: ['vendors'], queryFn: () => get<Vendor[]>('/api/vendors') })
  const cards = useQuery({ queryKey: ['rate-cards'], queryFn: () => get<RateCard[]>('/api/rate-cards') })
  const [editing, setEditing] = useState<{ base: RateCard; json: string; from: string } | null>(null)
  const [error, setError] = useState('')
  const vname = (id: string) => vendors.data?.find((v) => v.id === id)?.name ?? '?'

  async function save() {
    if (!editing) return
    setError('')
    try {
      const body = JSON.parse(editing.json)
      await post('/api/rate-cards', { ...body, vendor_id: editing.base.vendor_id, tool_type: editing.base.tool_type,
        formula: editing.base.formula, valid_from: editing.from })
      setEditing(null)
      qc.invalidateQueries({ queryKey: ['rate-cards'] })
      qc.invalidateQueries({ queryKey: ['vendors'] })
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Rate cards</h1>
      <p className="text-slate-500">
        A vendor without a rate card gets no tentative value, and its bills cannot be processed. To change rates, post a new
        card with a start date; the current card closes the day before.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {cards.data?.map((c) => (
          <div key={c.id} className={`card space-y-2 ${c.valid_to ? 'opacity-60' : ''}`}>
            <div className="flex items-baseline gap-2">
              <h2 className="font-semibold">{vname(c.vendor_id)} · {TOOL_LABEL[c.tool_type]}</h2>
              <span className="text-xs text-slate-500">
                {FORMULA_LABEL[c.formula]} · from {ddmmyyyy(c.valid_from)}{c.valid_to ? ` to ${ddmmyyyy(c.valid_to)}` : ''}
              </span>
              {!c.valid_to && (
                <button className="ml-auto text-brand-600 hover:underline" onClick={() => setEditing({
                  base: c, from: '',
                  json: JSON.stringify({ rates: c.rates, boards: c.boards, special_items: c.special_items,
                    header_charges: c.header_charges, tolerance_pct: c.tolerance_pct }, null, 2),
                })}>New version</button>
              )}
            </div>
            <table className="tbl">
              <tbody>
                {Object.entries(c.rates).map(([k, v]) => <tr key={k}><td>{k}</td><td className="text-right">{v}</td></tr>)}
                {Object.entries(c.boards ?? {}).map(([k, b]) => (
                  <tr key={k}><td>Board for {k}</td><td className="text-right">{b.w_in} × {b.h_in} in</td></tr>
                ))}
                {c.special_items.map((s) => (
                  <tr key={s.label}><td>Special item: {s.label}</td><td className="text-right">{inr(s.rate)} / {s.unit}</td></tr>
                ))}
                {c.header_charges.map((h) => (
                  <tr key={h.label}><td>Header charge: {h.label}</td><td className="text-right">up to {inr(h.max)}</td></tr>
                ))}
                <tr><td>Tolerance</td><td className="text-right">{c.tolerance_pct ?? 'global'}{c.tolerance_pct != null ? '%' : ''}</td></tr>
              </tbody>
            </table>
          </div>
        ))}
      </div>

      {editing && (
        <div className="card space-y-2">
          <h2 className="font-semibold">New version: {vname(editing.base.vendor_id)} · {TOOL_LABEL[editing.base.tool_type]}</h2>
          <div className="w-48"><label className="label">Valid from</label>
            <input className="input" type="date" value={editing.from} onChange={(e) => setEditing({ ...editing, from: e.target.value })} /></div>
          <label className="label">Rates (JSON)</label>
          <textarea className="input h-72 font-mono text-xs" value={editing.json}
            onChange={(e) => setEditing({ ...editing, json: e.target.value })} />
          {error && <p className="text-red-600">{error}</p>}
          <div className="space-x-2">
            <button className="btn-primary" disabled={!editing.from} onClick={save}>Post new card</button>
            <button className="btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  )
}

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ddmmyyyy, get, inr, post, TOOL_LABEL, type RateCard, type Vendor } from '../../api'

const FORMULA_LABEL: Record<string, string> = {
  die_rule_length: 'Die by rule length',
  block_piece_area: 'Block by piece area',
  plate_extent: 'Plate by extent',
  per_sq_inch: 'Per square inch',
}

/** The formula each tool type is priced by, and a blank card for it. Foil job work (its rate is on the PO) and EP (no fixed rate) have none. */
const FORMULA_OF: Record<string, string> = {
  die: 'die_rule_length', emboss_block: 'plate_extent', foil_block: 'block_piece_area',
  com_die: 'per_sq_inch', com_emboss: 'per_sq_inch', com_foil: 'per_sq_inch', film: 'per_sq_inch', neg_film: 'per_sq_inch',
}
/** The formulas a tool type can be priced by: a cutting die by its rule length or, for some vendors, by the square inch. */
const formulasOf = (toolType: string) => (toolType === 'die' ? ['die_rule_length', 'per_sq_inch'] : [FORMULA_OF[toolType]])
const BLANK_RATES: Record<string, Record<string, number>> = {
  die_rule_length: { rule_per_in: 0, perforation_per_in: 0, corner_clips_per_die: 0, plywood_per_sqft: 0 },
  block_piece_area: { per_sqcm: 0, border_cm: 2 },
  plate_extent: { male_per_sqcm: 0, female_per_sqcm: 0, border_cm: 2 },
  per_sq_inch: { per_sq_inch: 0, minimum: 0 },
}
const blankJson = (formula: string) => JSON.stringify({
  rates: BLANK_RATES[formula], boards: {}, special_items: [], header_charges: [], tolerance_pct: null,
}, null, 2)

const cardJson = (c: RateCard) => JSON.stringify({ rates: c.rates, boards: c.boards, special_items: c.special_items,
  header_charges: c.header_charges, tolerance_pct: c.tolerance_pct, item_aliases: c.item_aliases ?? {} }, null, 2)
const today = () => new Date().toLocaleDateString('en-CA')

/** Rate cards. A rate change is posted as a new card with a new start date (old orders keep their estimate). */
export default function RateCards() {
  const qc = useQueryClient()
  const vendors = useQuery({ queryKey: ['vendors'], queryFn: () => get<Vendor[]>('/api/vendors') })
  const cards = useQuery({ queryKey: ['rate-cards'], queryFn: () => get<RateCard[]>('/api/rate-cards') })
  const [editing, setEditing] = useState<{ base: RateCard; json: string; from: string } | null>(null)
  const [error, setError] = useState('')
  const [fresh, setFresh] = useState<{ vendor_id: string; tool_type: string; formula: string; from: string; json: string } | null>(null)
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

  async function saveFresh() {
    if (!fresh) return
    setError('')
    try {
      await post('/api/rate-cards', { ...JSON.parse(fresh.json), vendor_id: fresh.vendor_id, tool_type: fresh.tool_type,
        formula: fresh.formula, valid_from: fresh.from })
      setFresh(null)
      qc.invalidateQueries({ queryKey: ['rate-cards'] })
      qc.invalidateQueries({ queryKey: ['vendors'] })
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-baseline gap-3">
        <h1 className="text-lg font-semibold">Rate cards</h1>
        {!fresh && <button className="btn-ghost" onClick={() => setFresh({ vendor_id: '', tool_type: 'com_die', formula: 'per_sq_inch', from: '', json: blankJson('per_sq_inch') })}>New rate card</button>}
      </div>
      {fresh && (
        <div className="card space-y-2">
          <h2 className="font-semibold">New rate card</h2>
          <p className="text-xs text-slate-500">For a vendor's first card of a tool type; the vendor is then offered for that tool too. Per square inch: <i>minimum</i> is the
            least a piece is charged (0 for none). <i>header_charges</i> lists the charges a bill may add, e.g.
            {' '}[{'{'}"label": "Freight", "max": 500, "aliases": ["freight", "courier"]{'}'}].</p>
          <div className="flex flex-wrap gap-3">
            <div><label className="label">Vendor</label>
              <select className="input" value={fresh.vendor_id} onChange={(e) => setFresh({ ...fresh, vendor_id: e.target.value })}>
                <option value="">—</option>
                {vendors.data?.filter((v) => v.active).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select></div>
            <div><label className="label">Tool type</label>
              <select className="input" value={fresh.tool_type} onChange={(e) => {
                const formula = FORMULA_OF[e.target.value]
                setFresh({ ...fresh, tool_type: e.target.value, formula, json: blankJson(formula) })
              }}>
                {Object.keys(FORMULA_OF).map((t) => <option key={t} value={t}>{TOOL_LABEL[t]}</option>)}
              </select></div>
            <div><label className="label">Valid from</label>
              <input className="input" type="date" value={fresh.from} onChange={(e) => setFresh({ ...fresh, from: e.target.value })} /></div>
            {formulasOf(fresh.tool_type).length > 1 ? (
              <div><label className="label">Priced</label>
                <select className="input" value={fresh.formula} onChange={(e) => setFresh({ ...fresh, formula: e.target.value, json: blankJson(e.target.value) })}>
                  {formulasOf(fresh.tool_type).map((x) => <option key={x} value={x}>{FORMULA_LABEL[x]}</option>)}
                </select></div>
            ) : <div className="self-end pb-2 text-sm text-slate-500">{FORMULA_LABEL[fresh.formula]}</div>}
          </div>
          <label className="label">Rates (JSON)</label>
          <textarea className="input h-56 font-mono text-xs" value={fresh.json} onChange={(e) => setFresh({ ...fresh, json: e.target.value })} />
          {error && <p className="text-red-600">{error}</p>}
          <div className="space-x-2">
            <button className="btn-primary" disabled={!fresh.vendor_id || !fresh.from} onClick={saveFresh}>Post card</button>
            <button className="btn-ghost" onClick={() => { setFresh(null); setError('') }}>Cancel</button>
          </div>
        </div>
      )}
      <p className="text-slate-500">
        A vendor without a rate card gets no tentative value, and its bills cannot be processed. To change rates, post a new
        card with a start date; the current card closes the day before. Foil job work needs no card: its bills are checked
        against the amount on the PO.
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
                  json: cardJson(c),
                })}>New version</button>
              )}
              {c.tool_type === 'com_die' && !c.valid_to && !cards.data?.some((x) => x.vendor_id === c.vendor_id && x.tool_type === 'die' && !x.valid_to) && (
                <button className="text-brand-600 hover:underline" onClick={() => {
                  setFresh({ vendor_id: c.vendor_id, tool_type: 'die', formula: c.formula, from: today(), json: cardJson(c) })
                  window.scrollTo({ top: 0 })
                }}>Use for packaging cutting die</button>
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

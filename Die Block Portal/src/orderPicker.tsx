import { useState } from 'react'
import { ddmmyyyy, inr } from './api'

/** An order as the bill screen gets it. */
export type OrderBrief = {
  id: string; order_code: string; tool_no?: number | null; order_date: string | null; description: string | null
  tentative: number | null; repeat_no: number; jobs?: string[]; mis?: string[]; client?: string | null; product?: string | null
  size_cm?: { w: number; h: number } | null
  po_group?: string | null // the shared PO it is on, when that PO has several tools
}
type Size = [number, number] | null

const near = (a: number, b: number) => Math.abs(a - b) < 0.05
const sameSize = (o: OrderBrief, z: Size) =>
  !!z && !!o.size_cm && ((near(o.size_cm.w, z[0]) && near(o.size_cm.h, z[1])) || (near(o.size_cm.w, z[1]) && near(o.size_cm.h, z[0])))

/** The PO numbers of the bill as plain numbers: '2805, 2806' -> 2805, 2806. */
export const poTokens = (text: string) => [...new Set((text.match(/(?<![\d-])\d{1,6}(?![\d-])/g) ?? []).map(Number))]

/** Tick the orders one bill line covers; the line is then split, one for each. */
export function SplitPicker({ orders, start, total, onSplit, onClose }: {
  orders: OrderBrief[]; start: string[]; total: number | null; onSplit: (picked: OrderBrief[]) => void; onClose: () => void
}) {
  const [picked, setPicked] = useState<string[]>(start)
  const [text, setText] = useState('')
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const found = orders
    .filter((o) => {
      const all = [o.order_code, o.po_group, ...(o.jobs ?? []), ...(o.mis ?? []), o.client, o.product, o.description].join(' ').toLowerCase()
      return words.every((w) => all.includes(w))
    })
    .sort((a, b) => Number(start.includes(b.id)) - Number(start.includes(a.id)) || (b.order_date ?? '').localeCompare(a.order_date ?? '')
      || a.order_code.localeCompare(b.order_code, undefined, { numeric: true }))
  const chosen = picked.map((id) => orders.find((o) => o.id === id)).filter((o): o is OrderBrief => !!o)
  const value = chosen.every((o) => o.tentative != null) ? chosen.reduce((t, o) => t + o.tentative!, 0) : null
  return (
    <div className="mt-1 rounded-md border border-slate-300 bg-white">
      <p className="px-3 pt-2 text-sm">Tick every order this line is for. The amount is shared between them.</p>
      <input className="input rounded-none border-0 border-b" value={text} aria-label="Find an order to split to"
        placeholder="Find by PO, order, job or MIS number, client or product" onChange={(e) => setText(e.target.value)} />
      <ul className="max-h-72 overflow-y-auto">
        {found.slice(0, 40).map((o) => (
          <li key={o.id} className="border-t border-slate-100 first:border-0">
            <label className="flex cursor-pointer items-start gap-2 px-3 py-2 hover:bg-slate-100">
              <input type="checkbox" className="mt-1" checked={picked.includes(o.id)}
                onChange={(e) => setPicked(e.target.checked ? [...picked, o.id] : picked.filter((x) => x !== o.id))} />
              <span className="min-w-0"><Details o={o} /></span>
            </label>
          </li>
        ))}
        {!found.length && <li className="px-3 py-2 text-slate-500">No open order of this vendor matches.</li>}
        {found.length > 40 && <li className="px-3 py-2 text-xs text-slate-500">{found.length - 40} more: type a number or name to find one.</li>}
      </ul>
      <div className="flex flex-wrap items-center gap-2 border-t p-2">
        <button type="button" className="btn-primary" disabled={chosen.length < 2} onClick={() => onSplit(chosen)}>{chosen.length < 2 ? 'Pick two or more' : `Split into ${chosen.length} lines`}</button>
        <button type="button" className="btn-ghost" onClick={onClose}>Close</button>
        {chosen.length > 0 && <span className="text-xs text-slate-500">Billed {inr(total)} · the orders' value {inr(value)}</span>}
      </div>
    </div>
  )
}

/** Job, MIS, product: what tells one order from another. */
function Details({ o }: { o: OrderBrief }) {
  const name = o.description || o.product
  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-semibold">{o.order_code}</span>
        {o.po_group && <span>PO {o.po_group}</span>}
        {!!o.jobs?.length && <span>Job {o.jobs.join(', ')}</span>}
        {!!o.mis?.length && <span>MIS {o.mis.join(', ')}</span>}
        {o.size_cm && <span>{o.size_cm.w} × {o.size_cm.h} cm</span>}
      </div>
      {name && <div className="break-words text-xs text-slate-700">{name}</div>}
      <div className="text-xs text-slate-500">
        {[o.client, `ordered ${ddmmyyyy(o.order_date)}`, o.tentative != null ? `value ${inr(o.tentative)}` : 'no value on the order'].filter(Boolean).join(' · ')}
      </div>
    </>
  )
}

const SHOWN = 40

/**
 * Pick the order a bill line is for. The orders whose PO number is on the
 * bill come first, then those of the line's size, then the rest, newest first.
 */
export function OrderPicker({ orders, value, onChange, disabled, warn, poNumbers, options, size, usedOn }: {
  orders: OrderBrief[]; value: string | null; onChange: (id: string | null) => void; disabled: boolean; warn: boolean
  poNumbers: number[]; options: string[]; size: Size; usedOn: Record<string, number>
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const chosen = orders.find((o) => o.id === value)

  const onBill = (o: OrderBrief) => o.tool_no != null && poNumbers.includes(o.tool_no)
  const rank = (o: OrderBrief) => (onBill(o) || options.includes(o.id) ? 4 : 0) + (sameSize(o, size) ? 2 : 0) - (usedOn[o.id] ? 1 : 0)
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const found = orders
    .filter((o) => {
      const all = [o.order_code, o.po_group, ...(o.jobs ?? []), ...(o.mis ?? []), o.client, o.product, o.description].join(' ').toLowerCase()
      return words.every((w) => all.includes(w))
    })
    .sort((a, b) => rank(b) - rank(a) || (rank(a) > 1 ? a.order_code.localeCompare(b.order_code, undefined, { numeric: true }) : 0)
      || (b.order_date ?? '').localeCompare(a.order_date ?? '') || b.order_code.localeCompare(a.order_code, undefined, { numeric: true }))
  const pick = (id: string | null) => { onChange(id); setOpen(false); setText('') }

  return (
    <div>
      <button type="button" disabled={disabled} aria-expanded={open} onClick={() => setOpen(!open)}
        className={`input flex items-start gap-2 text-left ${warn ? 'border-amber-400 bg-amber-50' : ''}`}>
        <span className="min-w-0 flex-1">{chosen ? <Details o={chosen} /> : <span className="text-slate-500">Not mapped. {disabled ? '' : 'Pick the order this line is for'}</span>}</span>
        {!disabled && <span className="text-slate-400">{open ? '▴' : '▾'}</span>}
      </button>
      {open && !disabled && (
        <div className="mt-1 rounded-md border border-slate-300 bg-white">
          <input className="input rounded-b-none border-0 border-b" value={text} aria-label="Find an order"
            placeholder="Find by order, job or MIS number, client or product"
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }} />
          <ul className="max-h-80 overflow-y-auto">
            {value && <li><button type="button" className="w-full cursor-pointer px-3 py-2 text-left text-red-700 hover:bg-slate-100" onClick={() => pick(null)}>Remove the order from this line</button></li>}
            {found.slice(0, SHOWN).map((o) => (
              <li key={o.id} className="border-t border-slate-100 first:border-0">
                <button type="button" className={`w-full cursor-pointer px-3 py-2 text-left hover:bg-slate-100 ${o.id === value ? 'bg-brand-600/10' : ''}`} onClick={() => pick(o.id)}>
                  {(onBill(o) || sameSize(o, size) || !!usedOn[o.id]) && (
                    <span className="float-right ml-2 flex flex-wrap justify-end gap-1 text-xs">
                      {onBill(o) && <span className="rounded bg-green-100 px-1.5 text-green-900">PO no. on this bill</span>}
                      {sameSize(o, size) && <span className="rounded bg-green-100 px-1.5 text-green-900">same size</span>}
                      {!!usedOn[o.id] && <span className="rounded bg-amber-100 px-1.5 text-amber-900">already on line {usedOn[o.id]}</span>}
                    </span>
                  )}
                  <Details o={o} />
                </button>
              </li>
            ))}
            {!found.length && <li className="px-3 py-2 text-slate-500">{orders.length ? 'No open order of this vendor matches.' : 'This vendor has no open orders.'}</li>}
            {found.length > SHOWN && <li className="px-3 py-2 text-xs text-slate-500">{found.length - SHOWN} more: type a number or name to find one.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}

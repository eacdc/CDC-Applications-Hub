import { useEffect, useId, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ddmmyyyy, get, post } from './api'

/** A job card of the ERP (IndusEnterprise). */
export type ErpJob = {
  plant: string; job_booking_id: number | null; so_line_id?: number; job_no: string; job_date: string; client: string | null; job_name: string | null
  mis: string | null; qty: number | null; status: 'open' | 'closed' | 'cancelled' | 'sales_order'; matched_by: 'job_code' | 'mis'
}
/** A sales order line whose job card is not made yet. */
export type ErpSalesOrder = {
  plant: string; so_line_id: number; so_no: string; so_date: string; client: string | null; job_name: string | null; mis: string | null; qty: number | null
}
export type ErpLink = {
  status: 'job' | 'sales_order' | 'product' | 'not_found' | 'no_numbers' | 'before_erp' | 'error'
  jobs: ErpJob[]; sales_orders?: ErpSalesOrder[]; mis_checked: string[]; product_jobs: number; checked_at: string; error?: string
}

export const ERP_STATUS: Record<ErpLink['status'], [string, string]> = {
  job: ['Linked to ERP job', 'bg-green-100 text-green-800'],
  sales_order: ['Sales order booked, job card not made yet', 'bg-blue-100 text-blue-800'],
  product: ['Product in ERP, no job card near the order date', 'bg-amber-100 text-amber-800'],
  not_found: ['MIS number / job code not in the ERP', 'bg-red-100 text-red-800'],
  no_numbers: ['No MIS number or job code', 'bg-red-100 text-red-800'],
  before_erp: ['Before the ERP (April 2025)', 'bg-slate-100 text-slate-600'],
  error: ['ERP could not be read', 'bg-red-100 text-red-800'],
}

/** A client's product, from the ERP or from earlier orders. */
export type ErpProduct = { name: string; mis: string | null; source: 'erp' | 'portal' }

const same = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase()

/** Client: pick from the ERP's clients and those already on orders, or type a new one. */
export function ClientInput({ plant, value, onChange, label = 'Client' }: {
  plant: string; value: string; onChange: (v: string) => void; label?: string
}) {
  const id = useId()
  const q = useQuery({ queryKey: ['erp-clients', plant], queryFn: () => get<string[]>(`/api/erp/clients?plant=${encodeURIComponent(plant)}`), staleTime: 10 * 60_000 })
  const isNew = !!value.trim() && !!q.data && !q.data.some((n) => same(n, value))
  return (
    <div>
      <label className="label">{label}</label>
      <input className="input" list={id} value={value} autoComplete="off" placeholder="Type or pick"
        onChange={(e) => onChange(e.target.value)} />
      <datalist id={id}>{q.data?.map((n) => <option key={n} value={n} />)}</datalist>
      {isNew && <p className="text-xs text-slate-500">New client: kept as typed, and offered next time</p>}
    </div>
  )
}

/** Product: the chosen client's products (ERP and earlier orders), or type a new one. Picking one with an MIS number passes it on. */
export function ProductInput({ plant, client, value, onChange, onPick, label = 'Product name', required }: {
  plant: string; client: string; value: string; onChange: (v: string) => void; onPick?: (p: ErpProduct) => void; label?: string; required?: boolean
}) {
  const id = useId()
  const c = client.trim()
  const q = useQuery({
    queryKey: ['erp-products', plant, c.toLowerCase()], enabled: c.length > 1, staleTime: 5 * 60_000,
    queryFn: () => get<ErpProduct[]>(`/api/erp/products?plant=${encodeURIComponent(plant)}&client=${encodeURIComponent(c)}`),
  })
  return (
    <div>
      <label className="label">{label}{required && <span className="text-red-600"> *</span>}</label>
      <input className="input" list={id} value={value} autoComplete="off" placeholder={c ? 'Type or pick' : 'Pick the client first, or type'}
        onChange={(e) => {
          onChange(e.target.value)
          const hit = q.data?.find((p) => same(p.name, e.target.value))
          if (hit && onPick) onPick(hit)
        }} />
      <datalist id={id}>{q.data?.map((p) => <option key={p.name} value={p.name}>{p.mis ? `MIS ${p.mis}` : ''}</option>)}</datalist>
      {c.length > 1 && q.data && <p className="text-xs text-slate-500">{q.data.length ? `${q.data.length} products of this client` : 'No products of this client yet'}</p>}
    </div>
  )
}

/** "J01234_26_27" -> "1234" */
export const jobNumber = (jobNo: string) => (/^J?0*(\d+)/i.exec(jobNo)?.[1] ?? '')

function JobTable({ jobs, onPick }: { jobs: ErpJob[]; onPick?: (j: ErpJob) => void }) {
  return (
    <table className="tbl">
      <thead><tr><th>Job card</th><th>Date</th><th>Client</th><th>Job name</th><th>MIS</th><th className="text-right">Qty</th><th>Status</th>{onPick && <th></th>}</tr></thead>
      <tbody>
        {jobs.map((j) => (
          <tr key={`${j.plant}-${j.job_booking_id ?? 'so' + j.so_line_id}`} className={j.status === 'open' || j.status === 'sales_order' ? '' : 'text-slate-500'}>
            <td className="font-medium">{j.job_no}</td>
            <td>{ddmmyyyy(j.job_date)}</td>
            <td>{j.client}</td>
            <td>{j.job_name}</td>
            <td>{j.mis}</td>
            <td className="text-right">{j.qty ?? ''}</td>
            <td>{j.status === 'sales_order' ? 'sales order, no job card yet' : j.status}</td>
            {onPick && <td><button type="button" className="btn-ghost" onClick={() => onPick(j)}>Use</button></td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** A type-ahead hit: a product (MIS search) or a job card (job number search). */
export type ErpHit = {
  mis: string | null; product: string | null; client: string | null
  job_no: string | null; job_date: string | null; job_status: 'open' | 'closed' | 'cancelled' | null
  so_no: string | null; so_date: string | null
}

/** The part of the MIS box being typed: the text after the last comma. */
export const lastToken = (v: string) => v.split(/[,&/]/).pop()!.trim()

/** The job numbers chosen for an order (the forms keep them as one comma-separated text). */
export const jobList = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean)

/** A typed range of whole job numbers, '1201-1204' or 'J1201 to J1204' -> each number. Anything else ('1234-1') -> itself. */
export function expandJobRange(code: string): string[] {
  const m = /^\s*J?0*(\d{3,6})\s*(?:-|to)\s*J?0*(\d{3,6})\s*$/i.exec(code)
  const [from, to] = m ? [Number(m[1]), Number(m[2])] : [0, 0]
  if (to <= from || to - from > 30) return [code]
  return Array.from({ length: to - from + 1 }, (_, i) => String(from + i))
}

/** The chosen job numbers with one more (or a range of them), each once. */
export function withJob(v: string, code: string) {
  const codes = jobList(v)
  for (const typed of jobList(code)) {
    const range = expandJobRange(typed)
    for (const c of range) {
      // a range leaves out the jobs already chosen, however they are written (1203-1)
      if (!codes.some((x) => x.toUpperCase() === c.toUpperCase() || (range.length > 1 && jobNumber(x) === c))) codes.push(c)
    }
  }
  return codes
}

/** The job card of a job number that was typed, not picked from the list: the newest of that number. null: not found, or the ERP cannot be read. */
export async function findJob(code: string, plant: string, date: string): Promise<ErpHit | null> {
  // only a plain job number: '1234', '1234-1', 'J01234_26_27', 'J01234/26-27'
  if (!/^\s*J?0*\d{3,6}(?:[-_ /]\d{1,2}|[_/]\d{2}[_-]\d{2})?\s*$/i.test(code)) return null
  const p = new URLSearchParams({ field: 'job', q: code.trim(), plant })
  if (date) p.set('date', date)
  try {
    const hits = await get<ErpHit[]>(`/api/erp/search?${p}`)
    return hits.find((h) => h.job_no && jobNumber(h.job_no) === jobNumber(code)) ?? null
  } catch {
    return null // the order can still be typed in
  }
}

/**
 * A box that looks the ERP up while typing (from the third character):
 * field 'mis' lists the products whose MIS number starts with it, field 'job' the
 * job cards whose number starts with it. Nothing listed means it is not in the ERP.
 */
export function ErpSearchInput({ field, plant, date, value, onChange, onPick, label, placeholder, required, onEnter, children }: {
  field: 'mis' | 'job'; plant: string; date: string; value: string; onChange: (v: string) => void
  onPick: (h: ErpHit) => void; label: string; placeholder?: string; required?: boolean
  onEnter?: (hits: ErpHit[]) => void // Enter with nothing marked in the list
  children?: import('react').ReactNode // shown under the box
}) {
  const box = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [hits, setHits] = useState<ErpHit[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [at, setAt] = useState(-1)
  const [pos, setPos] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null)
  const q = field === 'mis' ? lastToken(value) : value.trim()
  const ready = q.length >= 3

  useEffect(() => {
    setHits(null); setErr(''); setAt(-1)
    if (!ready) return
    let live = true
    setBusy(true)
    const t = setTimeout(() => {
      const p = new URLSearchParams({ field, q, plant })
      if (date) p.set('date', date)
      get<ErpHit[]>(`/api/erp/search?${p}`)
        .then((r) => { if (live) setHits(r) })
        .catch((e) => { if (live) setErr((e as Error).message) })
        .finally(() => { if (live) setBusy(false) })
    }, 300)
    return () => { live = false; clearTimeout(t); setBusy(false) }
  }, [field, q, plant, date, ready])

  // the list floats over the page (fixed), kept inside the screen
  useEffect(() => {
    if (!open) return
    const place = () => {
      const r = box.current?.getBoundingClientRect()
      if (!r) return
      const width = Math.min(Math.max(r.width, 448), window.innerWidth - 16)
      setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), top: r.bottom + 4, width,
        maxHeight: Math.max(160, Math.min(320, window.innerHeight - r.bottom - 12)) })
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place) }
  }, [open])

  function pick(h: ErpHit) {
    onPick(h)
    setOpen(false)
  }
  const list = hits ?? []
  return (
    <div>
      <label className="label">{label}{required && <span className="text-red-600"> *</span>}</label>
      <input ref={box} className="input" value={value} placeholder={placeholder} autoComplete="off"
        inputMode={field === 'mis' ? 'numeric' : 'text'}
        onChange={(e) => { onChange(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false)
          else if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setAt((i) => Math.min(i + 1, list.length - 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(i - 1, 0)) }
          else if (e.key === 'Enter' && open && list[at]) { e.preventDefault(); pick(list[at]) }
          else if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(list) }
        }} />
      {ready && !busy && !err && hits && hits.length === 0 && (
        <p className="text-xs text-red-700">{field === 'mis' ? `No MIS number starting ${q} in the ERP` : `No job card ${q} in the ERP (this year and last)`}</p>
      )}
      {ready && busy && <p className="text-xs text-slate-500">Looking in the ERP…</p>}
      {err && <p className="text-xs text-amber-700">{err}</p>}
      {!ready && q.length > 0 && <p className="text-xs text-slate-500">Type 3 or more characters to see the ERP's list</p>}
      {children}
      {open && pos && list.length > 0 && (
        <ul className="fixed z-30 overflow-y-auto rounded-md border border-slate-300 bg-white text-sm shadow-lg"
          style={{ left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxHeight }}>
          {list.map((h, i) => (
            <li key={`${h.mis}-${h.job_no}-${h.client}-${h.product}-${i}`}
              className={`cursor-pointer border-b border-slate-100 px-3 py-2 last:border-0 ${i === at ? 'bg-brand-600/10' : 'hover:bg-slate-100'}`}
              onMouseDown={(e) => { e.preventDefault(); pick(h) }}>
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-semibold">{field === 'mis' ? `MIS ${h.mis}` : h.job_no}</span>
                <span>{h.product}</span>
              </div>
              <div className="text-xs text-slate-500">
                {[h.client,
                  field === 'job' && h.mis ? `MIS ${h.mis}` : '',
                  field === 'job' ? `${ddmmyyyy(h.job_date)}${h.job_status === 'closed' ? ' · closed' : ''}` : '',
                  field === 'mis' && h.so_no ? `sales order ${h.so_no} (${ddmmyyyy(h.so_date)}), job card not made yet` : '',
                  field === 'mis' && h.job_no ? `last job card ${h.job_no} (${ddmmyyyy(h.job_date)})` : '',
                  field === 'mis' && !h.job_no && !h.so_no ? 'no job card yet' : '',
                ].filter(Boolean).join(' · ')}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** On the order page: the ERP job cards the order is linked to. */
export function ErpPanel({ orderId, erp, canRefresh, onChange }: {
  orderId: string; erp: ErpLink | null | undefined; canRefresh: boolean; onChange: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [label, cls] = ERP_STATUS[erp?.status ?? 'not_found'] ?? ['', '']
  async function refresh() {
    setBusy(true); setErr('')
    try {
      await post(`/api/orders/${orderId}/erp`)
      onChange()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="card space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-semibold">ERP job card</h2>
        {erp ? <span className={`rounded px-2 py-0.5 text-xs ${cls}`}>{label}</span> : <span className="text-xs text-slate-500">Not checked yet</span>}
        {canRefresh && <button className="btn-ghost" disabled={busy} onClick={refresh}>{busy ? 'Checking…' : 'Check ERP again'}</button>}
        {erp?.checked_at && <span className="text-xs text-slate-500">checked {ddmmyyyy(erp.checked_at.slice(0, 10))}</span>}
      </div>
      {err && <p className="text-red-600">{err}</p>}
      {erp?.error && <p className="text-sm text-red-700">{erp.error}</p>}
      {erp?.status === 'product' && (
        <p className="text-sm text-slate-600">MIS {erp.mis_checked.join(', ')} has {erp.product_jobs} job card(s) in the ERP, none within 90 days of this order.</p>
      )}
      {erp?.status === 'not_found' && erp.mis_checked.length > 0 && <p className="text-sm text-slate-600">Looked for MIS {erp.mis_checked.join(', ')}.</p>}
      {erp && erp.jobs.length > 0 && <div className="overflow-x-auto"><JobTable jobs={erp.jobs} /></div>}
      {erp?.sales_orders && erp.sales_orders.length > 0 && (
        <div className="overflow-x-auto">
          <p className="text-sm text-slate-600">Booked on a sales order; its job card is not made yet. Check the ERP again once it is.</p>
          <table className="tbl">
            <thead><tr><th>Sales order</th><th>Date</th><th>Client</th><th>Job name</th><th>MIS</th><th className="text-right">Qty</th></tr></thead>
            <tbody>
              {erp.sales_orders.map((x) => (
                <tr key={x.so_line_id}><td className="font-medium">{x.so_no}</td><td>{ddmmyyyy(x.so_date)}</td><td>{x.client}</td>
                  <td>{x.job_name}</td><td>{x.mis}</td><td className="text-right">{x.qty ?? ''}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

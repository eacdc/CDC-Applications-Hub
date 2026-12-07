import { useId, useState } from 'react'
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
export function ProductInput({ plant, client, value, onChange, onPick, label = 'Product name' }: {
  plant: string; client: string; value: string; onChange: (v: string) => void; onPick?: (p: ErpProduct) => void; label?: string
}) {
  const id = useId()
  const c = client.trim()
  const q = useQuery({
    queryKey: ['erp-products', plant, c.toLowerCase()], enabled: c.length > 1, staleTime: 5 * 60_000,
    queryFn: () => get<ErpProduct[]>(`/api/erp/products?plant=${encodeURIComponent(plant)}&client=${encodeURIComponent(c)}`),
  })
  return (
    <div>
      <label className="label">{label}</label>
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

/** On the order form: look a job up in the ERP by job code or MIS number, and fill the order from it. */
export function ErpFinder({ plant, date, code, mis, onPick }: {
  plant: string; date: string; code: string; mis: string; onPick: (j: ErpJob) => void
}) {
  const [jobs, setJobs] = useState<ErpJob[] | null>(null)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  async function find() {
    setBusy(true); setMsg(''); setJobs(null)
    try {
      const q = new URLSearchParams({ plant })
      if (date) q.set('date', date)
      if (code.trim()) q.set('code', code.trim())
      else q.set('mis', mis)
      const r = await get<ErpJob[]>(`/api/erp/jobs?${q}`)
      setJobs(r)
      if (!r.length) setMsg(code.trim() ? `No job card ${code} in the ERP for this year.` : 'No job card with this MIS number in the ERP.')
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const can = !!(code.trim() || mis.trim())
  return (
    <div className="sm:col-span-2 md:col-span-4">
      <button type="button" className="btn-ghost" disabled={!can || busy} onClick={find}
        title="Uses the job code if given, otherwise the MIS numbers">
        {busy ? 'Looking in the ERP…' : 'Find job in ERP'}
      </button>
      {!can && <span className="ml-2 text-xs text-slate-500">Type a job code or MIS number first</span>}
      {msg && <span className="ml-2 text-sm text-amber-700">{msg}</span>}
      {jobs && jobs.length > 0 && (
        <div className="mt-2 overflow-x-auto">
          <JobTable jobs={jobs} onPick={(j) => { onPick(j); setJobs(null) }} />
        </div>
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

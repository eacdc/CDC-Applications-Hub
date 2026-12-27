import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ddmmyyyy, get, inr, TOOL_LABEL, type Vendor, href } from '../api'
import { useAuth } from '../auth'
import { UnitInput, UnitPicker, inUnit, useUnit, type Unit } from '../units'

type Row = {
  id: string; tool_type: string; tool_no: number | null; repeat_no: number; dup_no: number; order_code: string
  order_date: string | null; vendor_name: string | null; description: string; ups: number | null; ups_text: string | null
  ups_mixed: boolean; dimension_mm: { l: number; b: number; h: number | null } | null; received: boolean
  billing_status: string; status: string; invoice_line_value: number | null; legacy_invoice: { no: string } | null
  estimate?: { total: number | null }; legacy: boolean; cancelled: boolean
  po_group?: { no: string } | null // the shared PO of several tools
}
type Page = { total: number; page: number; page_size: number; rows: Row[] }
type DimHit = {
  order_id: string; order_code: string; tool_no: number; description: string; dimension_mm: { l: number; b: number; h: number | null }
  ups: number | null; ups_text: string | null; board: string | null; machine: string | null; vendor_name: string | null
  last_order_date: string | null; repeat_count: number; difference_mm: number; discarded?: boolean
}

export const toolNumber = (r: { tool_no: number | null; repeat_no: number; dup_no?: number; order_code: string; po_no?: string | null }) =>
  r.po_no ? r.po_no : r.tool_no == null ? r.order_code
    : `${r.tool_no}${r.repeat_no ? ` (RPT ${r.repeat_no})` : ''}${r.dup_no ? ` D${r.dup_no}` : ''}`

const dim = (d: { l: number; b: number; h: number | null } | null, unit: Unit = 'mm') =>
  (d ? [d.l, d.b, d.h].filter((x) => x != null).map((x) => inUnit(x, 'mm', unit)).join('×') : '')

export const STATUS: Record<string, [string, string]> = {
  ordered: ['Ordered', 'bg-amber-100 text-amber-800'],
  received: ['Received', 'bg-blue-100 text-blue-800'],
  billed: ['Billed', 'bg-green-100 text-green-800'],
  closed: ['Closed', 'bg-slate-100 text-slate-600'],
  cancelled: ['Cancelled', 'bg-red-100 text-red-700'],
  discarded: ['Discarded', 'bg-slate-700 text-white'],
}

export const StatusBadge = ({ status }: { status: string }) => (
  <span className={`rounded px-1.5 py-0.5 text-xs ${STATUS[status]?.[1] ?? ''}`}>{STATUS[status]?.[0] ?? status}</span>
)

function useDebounced<T>(v: T, ms = 300) {
  const [d, setD] = useState(v)
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms)
    return () => clearTimeout(t)
  }, [v, ms])
  return d
}

export default function Register() {
  const { can } = useAuth()
  const [q, setQ] = useState('')
  const [f, setF] = useState({ tool_type: '', vendor_id: '', date_from: '', date_to: '', received: '', billed: '', legacy: '', discarded: '' })
  const [page, setPage] = useState(1)
  const [showDim, setShowDim] = useState(false)
  const [showFilters, setShowFilters] = useState(false)
  const [dimUnit, setDimUnit] = useUnit('mm')
  const filtersOn = Object.values(f).filter(Boolean).length
  const dq = useDebounced(q)

  const params = useMemo(() => {
    const p = new URLSearchParams()
    if (dq.trim()) p.set('q', dq.trim())
    for (const [k, v] of Object.entries(f)) if (v) p.set(k, v)
    return p
  }, [dq, f])
  useEffect(() => setPage(1), [params])

  const vendors = useQuery({ queryKey: ['vendors'], queryFn: () => get<Vendor[]>('/api/vendors') })
  const data = useQuery({
    queryKey: ['orders', params.toString(), page],
    queryFn: () => get<Page>(`/api/orders?${params}&page=${page}&page_size=50`),
    placeholderData: keepPreviousData,
  })
  const pages = data.data ? Math.max(1, Math.ceil(data.data.total / data.data.page_size)) : 1
  const sel = (k: keyof typeof f, opts: [string, string][], label: string) => (
    <div>
      <label className="label">{label}</label>
      <select className="input" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}>
        <option value="">All</option>
        {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  )

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <h1 className="text-lg font-semibold">Register</h1>
        {can('prepress') && <Link to="/orders/new" className="btn-primary">New order</Link>}
        <button className="btn-ghost ml-auto" onClick={() => setShowDim(!showDim)}>
          {showDim ? 'Hide dimension search' : 'Dimension search'}
        </button>
        <a className="btn-ghost hidden sm:inline-flex" href={href(`/api/orders/export.xlsx?${params}`)}>Export to Excel</a>
      </div>

      {showDim && <DimensionSearch />}

      <div className="card grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-8">
        <div className="col-span-2">
          <label className="label">Search</label>
          <input className="input" placeholder="Die no, MIS no, job code, client, any word…" value={q}
            onChange={(e) => setQ(e.target.value)} />
        </div>
        <button className="btn-ghost col-span-2 justify-center md:hidden" onClick={() => setShowFilters(!showFilters)}>
          {showFilters ? 'Hide filters' : `Filters${filtersOn ? ` (${filtersOn} on)` : ''}`}
        </button>
        <div className={`${showFilters ? 'contents' : 'hidden'} md:contents`}>
        {sel('tool_type', Object.entries(TOOL_LABEL), 'Tool type')}
        {sel('vendor_id', (vendors.data ?? []).map((v) => [v.id, v.name]), 'Vendor')}
        <div><label className="label">From</label>
          <input className="input" type="date" value={f.date_from} onChange={(e) => setF({ ...f, date_from: e.target.value })} /></div>
        <div><label className="label">To</label>
          <input className="input" type="date" value={f.date_to} onChange={(e) => setF({ ...f, date_to: e.target.value })} /></div>
        {sel('received', [['true', 'Received'], ['false', 'Not received']], 'Received')}
        {sel('billed', [['true', 'Billed'], ['false', 'Not billed']], 'Billed')}
        {sel('legacy', [['true', 'From the sheet'], ['false', 'Entered in portal']], 'Source')}
        {sel('discarded', [['false', 'In use'], ['true', 'Discarded']], 'Discarded')}
        </div>
      </div>

      {/* on a phone: one card per order */}
      <div className={`space-y-2 md:hidden ${data.isPlaceholderData ? 'opacity-60' : ''}`}>
        {data.data?.rows.map((r) => (
          <Link key={r.id} to={`/orders/${r.id}`} className={`card block p-3 ${r.cancelled ? 'text-slate-400 line-through' : ''}`}>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-brand-600">{toolNumber(r)}</span>
              <span className="text-xs text-slate-500">{TOOL_LABEL[r.tool_type]}{r.po_group ? ` · PO ${r.po_group.no}` : ''}</span>
              <span className="ml-auto"><StatusBadge status={r.status} /></span>
            </div>
            <div className="mt-1 line-clamp-2 break-words text-xs">{r.description}</div>
            <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-500">
              <span>{ddmmyyyy(r.order_date)}</span>
              {r.vendor_name && <span>{r.vendor_name}</span>}
              {dim(r.dimension_mm) && <span>{dim(r.dimension_mm)}</span>}
              {(r.ups ?? r.ups_text) && <span>{r.ups != null ? `${r.ups} ups` : r.ups_text}</span>}
              {r.invoice_line_value != null && <span>billed {inr(r.invoice_line_value)}</span>}
            </div>
          </Link>
        ))}
        {data.data?.rows.length === 0 && <p className="card text-center text-slate-500">No orders match.</p>}
      </div>

      <div className="card hidden overflow-x-auto p-0 sm:p-0 md:block">
        <table className="tbl">
          <thead>
            <tr>
              <th>Number</th><th>Type</th><th>Date</th><th>Description</th><th>Ups</th><th className="whitespace-nowrap">Dimension <UnitPicker value={dimUnit} onChange={setDimUnit} /></th><th>Vendor</th>
              <th>Rcvd</th><th>Status</th><th className="text-right">Tentative</th><th className="text-right">Billed</th>
            </tr>
          </thead>
          <tbody className={data.isPlaceholderData ? 'opacity-60' : ''}>
            {data.data?.rows.map((r) => (
              <tr key={r.id} className={r.cancelled ? 'text-slate-400 line-through' : 'hover:bg-slate-50'}>
                <td className="whitespace-nowrap font-medium">
                  <Link className="text-brand-600 hover:underline" to={`/orders/${r.id}`}>{toolNumber(r)}</Link>
                  {r.po_group && <div className="text-xs font-normal text-slate-500">PO {r.po_group.no}</div>}
                </td>
                <td className="whitespace-nowrap text-xs">{TOOL_LABEL[r.tool_type]}</td>
                <td className="whitespace-nowrap">{ddmmyyyy(r.order_date)}</td>
                <td className="max-w-md text-xs">{r.description}</td>
                <td className="whitespace-nowrap">{r.ups ?? r.ups_text}{r.ups_mixed && r.ups != null ? ' mixed' : ''}</td>
                <td className="whitespace-nowrap text-xs">{dim(r.dimension_mm, dimUnit)}</td>
                <td className="whitespace-nowrap text-xs">{r.vendor_name}</td>
                <td>{r.received ? 'Yes' : ''}</td>
                <td><StatusBadge status={r.status} /></td>
                <td className="whitespace-nowrap text-right">{r.estimate?.total != null ? inr(r.estimate.total) : ''}</td>
                <td className="whitespace-nowrap text-right">{r.invoice_line_value != null ? inr(r.invoice_line_value) : ''}</td>
              </tr>
            ))}
            {data.data?.rows.length === 0 && (
              <tr><td colSpan={11} className="py-6 text-center text-slate-500">No orders match.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-slate-600 sm:gap-3">
        <span>{data.data?.total.toLocaleString('en-IN') ?? '…'} orders</span>
        <button className="btn-ghost ml-auto" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page} of {pages}</span>
        <button className="btn-ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </div>
  )
}

function DimensionSearch() {
  const [v, setV] = useState({ l: '', b: '', h: '', tol: '2' }) // in mm
  const [unit, setUnit] = useUnit('mm')
  const [params, setParams] = useState('')
  const hits = useQuery({
    queryKey: ['dim', params], enabled: !!params,
    queryFn: () => get<DimHit[]>(`/api/orders/dimension-search?${params}`),
  })
  function search() {
    const p = new URLSearchParams({ l: v.l, b: v.b, tol: v.tol || '2' })
    if (v.h) p.set('h', v.h)
    setParams(p.toString())
  }
  return (
    <div className="card space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="self-center">
          <label className="label">Unit</label>
          <UnitPicker value={unit} onChange={setUnit} />
        </div>
        {(['l', 'b', 'h'] as const).map((k) => (
          <div key={k} className="w-24">
            <label className="label">{k.toUpperCase()}</label>
            <UnitInput value={v[k]} base="mm" unit={unit} hint={false} onChange={(x) => setV((y) => ({ ...y, [k]: x }))}
              onKeyDown={(e) => e.key === 'Enter' && search()} />
          </div>
        ))}
        <div className="w-24">
          <label className="label">±</label>
          <UnitInput value={v.tol} base="mm" unit={unit} hint={false} onChange={(x) => setV((y) => ({ ...y, tol: x }))} />
        </div>
        <button className="btn-primary" disabled={!v.l || !v.b} onClick={search}>Find dies</button>
        {hits.data && <span className="text-slate-500">{hits.data.length} dies found</span>}
      </div>
      {hits.data && hits.data.length > 0 && (
        <table className="tbl">
          <thead>
            <tr><th>Die</th><th>Dimension</th><th>Description</th><th>Ups</th><th>Board</th><th>Machine</th><th>Vendor</th>
              <th>Last ordered</th><th>Repeats</th><th></th></tr>
          </thead>
          <tbody>
            {hits.data.map((d) => (
              <tr key={d.order_id}>
                <td className="font-medium"><Link className="text-brand-600 hover:underline" to={`/orders/${d.order_id}`}>{d.tool_no}</Link>
                  {d.discarded && <div><StatusBadge status="discarded" /></div>}</td>
                <td className="whitespace-nowrap">{dim(d.dimension_mm, unit)}</td>
                <td className="max-w-md text-xs">{d.description}</td>
                <td>{d.ups ?? d.ups_text}</td>
                <td className="text-xs">{d.board}</td>
                <td className="text-xs">{d.machine}</td>
                <td className="text-xs">{d.vendor_name}</td>
                <td>{ddmmyyyy(d.last_order_date)}</td>
                <td className="text-center">{d.repeat_count}</td>
                <td><Link className="btn-ghost" to={`/orders/new?tool_type=die&repeat_of=${d.order_id}`}>Repeat</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

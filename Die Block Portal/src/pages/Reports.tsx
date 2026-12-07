import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ddmmyyyy, get, inr, href } from '../api'

type Col = { key: string; label: string; type: 'text' | 'date' | 'money' | 'int' | 'pct' }
type Report = {
  title: string; columns: Col[]; rows: Record<string, any>[]; link?: string; note?: string
  summary?: Record<string, any>[]; summary_columns?: Col[]; totals?: Record<string, any>
}

const REPORTS: { key: string; title: string; why: string }[] = [
  { key: 'pending', title: 'Pending invoice', why: 'Orders not yet billed, oldest first' },
  { key: 'held', title: 'Held bills', why: 'Bills waiting for a reason or a rate card' },
  { key: 'exceptions', title: 'Exceptions log', why: 'Every failed check and its reason' },
  { key: 'billed_vs_tentative', title: 'Billed against tentative', why: 'Is a vendor consistently over the estimate?' },
  { key: 'vendor_spend', title: 'Vendor spend', why: 'Billed value by vendor, tool type, plant and month' },
  { key: 'job_cost', title: 'Tooling cost per job', why: 'Every tool ordered for one MIS number, job code or ERP job card' },
  { key: 'repeat_dies', title: 'Repeat dies', why: 'Dies remade most often, with their total cost' },
  { key: 'erp_unmatched', title: 'Not linked to an ERP job', why: 'Orders since April 2025 with no ERP job card, and why' },
]

function cell(c: Col, v: any) {
  if (v == null || v === '') return ''
  if (c.type === 'money') return inr(v)
  if (c.type === 'date') return ddmmyyyy(v)
  if (c.type === 'pct') return `${v > 0 ? '+' : ''}${v}%`
  return String(v)
}

function Table({ columns, rows, link, totals }: { columns: Col[]; rows: Record<string, any>[]; link?: string; totals?: Record<string, any> }) {
  const right = (c: Col) => (c.type === 'money' || c.type === 'int' || c.type === 'pct' ? 'text-right whitespace-nowrap' : '')
  return (
    <table className="tbl">
      <thead><tr>{columns.map((c) => <th key={c.key} className={right(c)}>{c.label}</th>)}</tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="hover:bg-slate-50">
            {columns.map((c, j) => (
              <td key={c.key} className={`${right(c)} ${c.key === 'description' || c.key === 'detail' || c.key === 'failed' ? 'max-w-md text-xs' : ''} ${c.key === 'reason' && r[c.key] ? 'bg-yellow-100' : ''}`}>
                {j === 0 && link && r.id ? <Link className="text-brand-600 hover:underline" to={`${link}${r.id}`}>{cell(c, r[c.key])}</Link> : cell(c, r[c.key])}
              </td>
            ))}
          </tr>
        ))}
        {totals && <tr className="font-semibold">{columns.map((c) => <td key={c.key} className={right(c)}>{cell(c, totals[c.key])}</td>)}</tr>}
        {rows.length === 0 && <tr><td colSpan={columns.length} className="py-6 text-center text-slate-500">Nothing to show.</td></tr>}
      </tbody>
    </table>
  )
}

export default function Reports() {
  const [name, setName] = useState('pending')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [mis, setMis] = useState('')
  const [misApplied, setMisApplied] = useState('')
  const params = useMemo(() => {
    const p = new URLSearchParams()
    if (from) p.set('date_from', from)
    if (to) p.set('date_to', to)
    if (name === 'job_cost' && misApplied) p.set('mis', misApplied)
    return p
  }, [from, to, name, misApplied])
  const ready = name !== 'job_cost' || !!misApplied
  const q = useQuery({ queryKey: ['report', name, params.toString()], queryFn: () => get<Report>(`/api/reports/${name}?${params}`), enabled: ready })
  const r = q.data
  const info = REPORTS.find((x) => x.key === name)!

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Reports</h1>
      <div className="flex flex-wrap gap-1">
        {REPORTS.map((x) => (
          <button key={x.key} className={name === x.key ? 'btn-primary' : 'btn-ghost'} onClick={() => setName(x.key)}>{x.title}</button>
        ))}
      </div>
      <div className="card flex flex-wrap items-end gap-3">
        <p className="w-full text-sm text-slate-600">{info.why}</p>
        <div><label className="label">From</label><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label className="label">To</label><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        {name === 'job_cost' && (
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); setMisApplied(mis.trim()) }}>
            <div><label className="label">MIS number, job code or ERP job card</label><input className="input" value={mis} onChange={(e) => setMis(e.target.value)} placeholder="12345, 1234-1 or J01234_26_27" /></div>
            <button className="btn-primary">Show</button>
          </form>
        )}
        {ready && <a className="btn-ghost ml-auto" href={href(`/api/reports/${name}?${params}${params.toString() ? '&' : ''}format=xlsx`)}>Export to Excel</a>}
        <a className="btn-ghost" href={href(`/api/reports/register.xlsx?${params}`)} title="All orders in the old Google Sheet's columns, one tab per tool type">Register in sheet layout (Excel)</a>
      </div>

      {q.isFetching && <p className="text-slate-500">Loading…</p>}
      {q.error && <p className="text-red-600">{(q.error as Error).message}</p>}
      {r && (
        <>
          {r.note && <p className="text-xs text-slate-500">{r.note}</p>}
          {r.summary && r.summary_columns && r.summary.length > 0 && (
            <div className="card overflow-x-auto p-0 sm:p-0">
              <h2 className="px-3 pt-2 font-semibold">Summary</h2>
              <Table columns={r.summary_columns} rows={r.summary} />
            </div>
          )}
          <div className="card overflow-x-auto p-0 sm:p-0">
            <h2 className="px-3 pt-2 font-semibold">{r.title} · {r.rows.length} rows</h2>
            <Table columns={r.columns} rows={r.rows.slice(0, 1000)} link={r.link} totals={r.totals} />
            {r.rows.length > 1000 && <p className="p-3 text-xs text-slate-500">Showing the first 1,000 rows. Export to Excel for all of them.</p>}
          </div>
        </>
      )}
    </div>
  )
}

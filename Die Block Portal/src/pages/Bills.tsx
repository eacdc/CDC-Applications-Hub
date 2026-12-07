import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ddmmyyyy, get, inr, post, type Vendor } from '../api'
import { useAuth } from '../auth'

type Row = {
  id: string; vendor_name: string | null; invoice_no: string | null; invoice_date: string | null; total: number | null
  status: string; lines: number; failed: number; uploaded_at: string
}

export const BILL_STATUS: Record<string, [string, string]> = {
  draft: ['Draft', 'bg-slate-100 text-slate-700'],
  held: ['Held', 'bg-red-100 text-red-700'],
  passed: ['Passed', 'bg-green-100 text-green-800'],
  passed_with_remarks: ['Passed with remarks', 'bg-amber-100 text-amber-800'],
  rejected: ['Rejected', 'bg-slate-200 text-slate-600 line-through'],
}
export const BillBadge = ({ status }: { status: string }) => (
  <span className={`rounded px-1.5 py-0.5 text-xs ${BILL_STATUS[status]?.[1] ?? ''}`}>{BILL_STATUS[status]?.[0] ?? status}</span>
)

/** Bills: the list, and the upload box for a new scan. */
export default function Bills() {
  const { can } = useAuth()
  const nav = useNavigate()
  const [status, setStatus] = useState('')
  const [vendorId, setVendorId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // a small preview of a photo, so the person can see it is sharp before it is read
  const preview = useMemo(() => (file && file.type.startsWith('image/') ? URL.createObjectURL(file) : ''), [file])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const vendors = useQuery({ queryKey: ['vendors'], queryFn: () => get<Vendor[]>('/api/vendors') })
  const rows = useQuery({ queryKey: ['bills', status], queryFn: () => get<Row[]>(`/api/invoices${status ? `?status=${status}` : ''}`) })

  async function uploadBill() {
    if (!file || !vendorId) return
    setBusy(true)
    setError('')
    try {
      const fd = new FormData()
      fd.append('vendor_id', vendorId)
      fd.append('file', file)
      const v = await post<{ id: string }>('/api/invoices', fd)
      nav(`/bills/${v.id}`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Bills</h1>
      {can('coordinator') && (
        <div className="card flex flex-wrap items-end gap-3">
          <div>
            <label className="label">Vendor</label>
            <select className="input" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
              <option value="">—</option>
              {(vendors.data ?? []).filter((v) => v.active).map((v) => (
                <option key={v.id} value={v.id}>{v.name}{v.rate_cards.length ? '' : ' (no rate card)'}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Scanned bill (PDF or photo)</label>
            <div className="flex flex-wrap items-center gap-2">
              <label className="btn-ghost cursor-pointer">
                Take photo
                <input type="file" accept="image/*" capture="environment" className="hidden"
                  onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = '' }} />
              </label>
              <label className="btn-ghost cursor-pointer">
                Choose file
                <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden"
                  onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = '' }} />
              </label>
              {file && <span className="text-sm text-slate-600">{file.name || 'photo'}</span>}
            </div>
            {preview && <img src={preview} alt="Bill photo" className="mt-2 max-h-48 rounded border" />}
          </div>
          <button className="btn-primary" disabled={!file || !vendorId || busy} onClick={uploadBill}>
            {busy ? 'Reading the bill…' : 'Upload and read'}
          </button>
          {busy && <span className="text-sm text-slate-500">This can take up to a minute.</span>}
          {error && <span className="text-sm text-red-600">{error}</span>}
        </div>
      )}

      <div className="card overflow-x-auto p-0 sm:p-0">
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
          <span className="text-sm text-slate-500">Show</span>
          {['', 'draft', 'held', 'passed', 'passed_with_remarks', 'rejected'].map((s) => (
            <button key={s} className={status === s ? 'btn-primary' : 'btn-ghost'} onClick={() => setStatus(s)}>
              {s ? BILL_STATUS[s][0] : 'All'}
            </button>
          ))}
        </div>
        {/* on a phone: one line per bill */}
        <div className="divide-y md:hidden">
          {rows.data?.map((r) => (
            <Link key={r.id} to={`/bills/${r.id}`} className="block px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="font-medium text-brand-600">{r.invoice_no ?? '(not read yet)'}</span>
                <span className="ml-auto"><BillBadge status={r.status} /></span>
              </div>
              <div className="flex flex-wrap gap-x-3 text-xs text-slate-500">
                <span>{r.vendor_name}</span><span>{ddmmyyyy(r.invoice_date)}</span><span>{inr(r.total)}</span>
                {r.status === 'held' && <span className="text-red-700">{r.failed} to explain</span>}
              </div>
            </Link>
          ))}
          {rows.data?.length === 0 && <p className="py-6 text-center text-slate-500">No bills.</p>}
        </div>
        <table className="tbl hidden md:table">
          <thead><tr><th>Vendor</th><th>Invoice</th><th>Date</th><th>Lines</th><th className="text-right">Total</th><th>Status</th><th>Uploaded</th></tr></thead>
          <tbody>
            {rows.data?.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td>{r.vendor_name}</td>
                <td><Link className="text-brand-600 hover:underline" to={`/bills/${r.id}`}>{r.invoice_no ?? '(not read yet)'}</Link></td>
                <td>{ddmmyyyy(r.invoice_date)}</td>
                <td>{r.lines}</td>
                <td className="text-right">{inr(r.total)}</td>
                <td><BillBadge status={r.status} />{r.status === 'held' && <span className="ml-1 text-xs text-red-700">{r.failed} to explain</span>}</td>
                <td className="text-xs">{ddmmyyyy(r.uploaded_at)}</td>
              </tr>
            ))}
            {rows.data?.length === 0 && <tr><td colSpan={7} className="py-6 text-center text-slate-500">No bills.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}

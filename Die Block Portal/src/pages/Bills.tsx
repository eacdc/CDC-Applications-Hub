import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ddmmyyyy, get, inr, lacksRateCard, post, type Vendor } from '../api'
import { useAuth } from '../auth'

type Row = {
  id: string; vendor_name: string | null; invoice_no: string | null; invoice_date: string | null; total: number | null
  status: string; lines: number; failed: number; uploaded_at: string
  read_state: string; queue_position: number | null; read_error: string | null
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

/** Bills are read in the background, one queue for everyone. */
export const WAITING = ['queued', 'reading']
export function ReadBadge({ state, position, error }: { state: string; position?: number | null; error?: string | null }) {
  if (state === 'queued') return <span className="rounded bg-blue-50 px-1.5 py-0.5 text-xs text-blue-800">In queue{position ? ` (no. ${position})` : ''}</span>
  if (state === 'reading') return <span className="animate-pulse rounded bg-blue-100 px-1.5 py-0.5 text-xs text-blue-900">Reading…</span>
  if (state === 'failed') return <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900" title={error ?? ''}>Could not read: type it in</span>
  return null
}

/** Bills: the list, and the upload box. Uploaded bills go in the reading queue; the next ones can be added straight away. */
export default function Bills() {
  const { can } = useAuth()
  const qc = useQueryClient()
  const [status, setStatus] = useState('')
  const [vendorId, setVendorId] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  // small previews of photos, so the person can see they are sharp before they are read
  const previews = useMemo(() => files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : '')), [files])
  useEffect(() => () => previews.forEach((p) => p && URL.revokeObjectURL(p)), [previews])
  const vendors = useQuery({ queryKey: ['vendors'], queryFn: () => get<Vendor[]>('/api/vendors') })
  const rows = useQuery({
    queryKey: ['bills', status], queryFn: () => get<Row[]>(`/api/invoices${status ? `?status=${status}` : ''}`),
    // while a bill is waiting or being read, the list refreshes itself
    refetchInterval: (q) => (q.state.data?.some((r) => WAITING.includes(r.read_state)) ? 4000 : false),
  })
  // copied at once: the box is emptied right after, which empties its file list too
  const add = (list: FileList | null) => {
    const picked = Array.from(list ?? [])
    if (picked.length) { setFiles((x) => [...x, ...picked]); setNotice('') }
  }

  async function uploadBills() {
    if (!files.length || !vendorId) return
    setError('')
    setNotice('')
    const left: File[] = []
    const errors: string[] = []
    let done = 0
    for (const [i, file] of files.entries()) {
      setBusy(files.length > 1 ? `Uploading ${i + 1} of ${files.length}…` : 'Uploading…')
      try {
        const fd = new FormData()
        fd.append('vendor_id', vendorId)
        fd.append('file', file)
        await post<{ id: string }>('/api/invoices', fd)
        done += 1
      } catch (e) {
        left.push(file) // kept, so it can be tried again
        errors.push(`${file.name || 'photo'}: ${(e as Error).message}`)
      }
    }
    setFiles(left)
    setBusy('')
    setError(errors.join(' · '))
    if (done) setNotice(`${done === 1 ? 'The bill is' : `${done} bills are`} in the queue. They are read in the background; the list below shows when each is ready. You can add more now.`)
    qc.invalidateQueries({ queryKey: ['bills'] })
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
                <option key={v.id} value={v.id}>{v.name}{lacksRateCard(v) ? ' (no rate card)' : ''}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Scanned bills (PDF or photo, one file per bill)</label>
            <div className="flex flex-wrap items-center gap-2">
              <label className="btn-ghost cursor-pointer">
                Take photo
                <input type="file" accept="image/*" capture="environment" className="hidden"
                  onChange={(e) => { add(e.target.files); e.target.value = '' }} />
              </label>
              <label className="btn-ghost cursor-pointer">
                Choose files
                <input type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden"
                  onChange={(e) => { add(e.target.files); e.target.value = '' }} />
              </label>
            </div>
            {files.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {files.map((f, i) => (
                  <div key={i} className="flex items-center gap-1 rounded border bg-slate-50 p-1 text-xs">
                    {previews[i] && <img src={previews[i]} alt="Bill photo" className="max-h-24 rounded" />}
                    <span className="max-w-40 truncate">{f.name || 'photo'}</span>
                    <button className="px-1 text-red-600" title="Remove" disabled={!!busy} onClick={() => setFiles(files.filter((_, j) => j !== i))}>×</button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <button className="btn-primary" disabled={!files.length || !vendorId || !!busy} onClick={uploadBills}>
            {busy || (files.length > 1 ? `Add ${files.length} bills to the queue` : 'Add to the reading queue')}
          </button>
          {notice && <span className="text-sm text-green-700">{notice}</span>}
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
                <span className="ml-auto"><ReadBadge state={r.read_state} position={r.queue_position} error={r.read_error} /> <BillBadge status={r.status} /></span>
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
                <td><ReadBadge state={r.read_state} position={r.queue_position} error={r.read_error} /> <BillBadge status={r.status} />{r.status === 'held' && <span className="ml-1 text-xs text-red-700">{r.failed} to explain</span>}</td>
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

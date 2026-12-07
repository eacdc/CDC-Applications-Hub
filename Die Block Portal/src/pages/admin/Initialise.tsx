import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { get, post, TOOL_LABEL, type Vendor, href } from '../../api'

type Tab = { tool_type: string; tab: string; rows_read: number; will_import: number; warnings: number; rejected: number; skipped: number; next_number: number | null }
type VendorRow = { raw: string; count: number; combined: boolean; vendor_id: string | null; vendor_name: string | null; proposed: string }
type Issue = { tool_type: string; row: number; severity: string; reason: string; order_code: string | null }
type Report = { file_id: string; register: string; tabs: Tab[]; vendors: VendorRow[]; issues_sample: Issue[]; issues_total: number; already_imported: number }
type Result = {
  orders: number; skipped_portal_orders: number; billed: number; open_unbilled: number; closed_legacy: number
  invoices: number; vendors_created: number; next_numbers: Record<string, number>
}

const ERP_LABEL: Record<string, string> = {
  job: 'linked to a job card', product: 'product found, no job card near the date', not_found: 'not found in the ERP',
  no_numbers: 'no MIS number or job code', before_erp: 'before the ERP (April 2025)', error: 'ERP could not be read',
}

/** Admin-only: check every order against the ERP's job cards again. */
function ErpLinkAll() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [counts, setCounts] = useState<Record<string, number> | null>(null)
  async function run() {
    setBusy(true); setError(''); setCounts(null)
    try {
      setCounts(await post<Record<string, number>>('/api/erp/link-all'))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="card space-y-2">
      <h2 className="font-semibold">Link orders to ERP job cards</h2>
      <p className="text-sm text-slate-600">
        Looks up every order's job code and MIS numbers in the ERP and stores the job cards found. New and edited orders
        are linked when saved; run this after fixing many orders, or to pick up job cards made after the order.
      </p>
      <button className="btn-primary" disabled={busy} onClick={run}>{busy ? 'Checking every order…' : 'Check all orders'}</button>
      {error && <p className="text-red-600">{error}</p>}
      {counts && (
        <ul className="list-disc pl-5 text-sm">
          {Object.entries(counts).map(([k, n]) => <li key={k}>{n} {ERP_LABEL[k] ?? k}</li>)}
        </ul>
      )}
    </div>
  )
}

/** The counter's name as shown: 'foil_work:26-27' -> 'Foil job work 26-27'. */
const counterLabel = (k: string) => { const [t, fy] = k.split(':'); return `${TOOL_LABEL[t] ?? t}${fy ? ` ${fy}` : ''}` }

/** Admin-only: import a Google Sheet register (again, to pick up rows added in the sheet). */
export default function Initialise() {
  const vendors = useQuery({ queryKey: ['vendors'], queryFn: () => get<Vendor[]>('/api/vendors') })
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [report, setReport] = useState<Report | null>(null)
  const [map, setMap] = useState<Record<string, string>>({})
  const [result, setResult] = useState<Result | null>(null)

  async function dryRun() {
    if (!file) return
    setBusy('Reading the workbook…')
    setError('')
    setResult(null)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const r = await post<Report>('/api/initialise/dry-run', fd)
      setReport(r)
      setMap(Object.fromEntries(r.vendors.map((v) => [v.raw, v.proposed])))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  async function runImport() {
    if (!report) return
    if (!confirm('Import the register now? Running it again with the same file updates the same records.')) return
    setBusy('Importing… this takes a minute')
    setError('')
    try {
      setResult(await post<Result>(`/api/initialise/${report.file_id}/import`, { vendor_map: map }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="space-y-4">
      <ErpLinkAll />
      <h1 className="text-lg font-semibold">Initialise: import a register</h1>
      <p className="text-slate-600">
        Upload one of the Google Sheets registers as .xlsx: <i>Die Block Register - Packaging</i>, <i>Die Block Register -
        Commercial</i>, the <i>Kongsberg Cutting Register</i> (only the films bought from outside are read; the in-house
        drawings are skipped) or the <i>Foil Order System</i>. The workbook is recognised by its tabs. Nothing is written
        until you confirm the import; importing a register again updates its orders and adds the new rows.
      </p>

      <div className="card flex flex-wrap items-center gap-3">
        <input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <button className="btn-primary" disabled={!file || !!busy} onClick={dryRun}>Dry run</button>
        {busy && <span className="text-slate-500">{busy}</span>}
        {error && <span className="text-red-600">{error}</span>}
      </div>

      {report && (
        <>
          {report.already_imported > 0 && (
            <p className="rounded bg-amber-50 p-2 text-amber-800">
              {report.already_imported.toLocaleString('en-IN')} register rows are already imported. Importing again updates
              them; it does not create duplicates.
            </p>
          )}
          <div className="card">
            <h2 className="mb-2 font-semibold">Dry run: {report.register}</h2>
            <table className="tbl">
              <thead>
                <tr><th>Tab</th><th className="text-right">Rows read</th><th className="text-right">Will import</th>
                  <th className="text-right">With warnings</th><th className="text-right">Rejected</th><th className="text-right">Skipped</th><th className="text-right">Next number</th></tr>
              </thead>
              <tbody>
                {report.tabs.map((t) => (
                  <tr key={t.tool_type}>
                    <td>{t.tab} <span className="text-xs text-slate-500">({TOOL_LABEL[t.tool_type]})</span></td>
                    <td className="text-right">{t.rows_read.toLocaleString('en-IN')}</td>
                    <td className="text-right">{t.will_import.toLocaleString('en-IN')}</td>
                    <td className="text-right">{t.warnings}</td>
                    <td className="text-right">{t.rejected}</td>
                    <td className="text-right">{t.skipped ? t.skipped.toLocaleString('en-IN') : ''}</td>
                    <td className="text-right font-semibold">{t.next_number ?? 'per year'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 flex items-center gap-3">
              <a className="btn-ghost" href={href(`/api/initialise/${report.file_id}/issues.xlsx`)}>
                Download warnings and rejections ({report.issues_total})
              </a>
              <span className="text-xs text-slate-500">Excel file with tab, row number and reason.</span>
            </div>
          </div>

          <div className="card">
            <h2 className="mb-1 font-semibold">Vendor mapping</h2>
            <p className="mb-2 text-xs text-slate-500">
              Each vendor name written in the register goes to a vendor in the portal. Combined names such as
              “VENDOR A &amp; VENDOR B” go to the first vendor. Names not on the list are created as new vendors unless
              you pick one.
            </p>
            <table className="tbl">
              <thead><tr><th>Written in the register</th><th className="text-right">Rows</th><th>Goes to</th></tr></thead>
              <tbody>
                {report.vendors.map((v) => (
                  <tr key={v.raw} className={!v.vendor_id ? 'bg-amber-50/60' : ''}>
                    <td>{v.raw}{v.combined && <span className="ml-2 text-xs text-amber-700">combined: first vendor used</span>}</td>
                    <td className="text-right">{v.count}</td>
                    <td>
                      <select className="input max-w-72" value={map[v.raw] ?? ''} onChange={(e) => setMap({ ...map, [v.raw]: e.target.value })}>
                        <option value="new">Create new vendor</option>
                        <option value="none">No vendor</option>
                        {vendors.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card">
            <h2 className="mb-2 font-semibold">First {Math.min(200, report.issues_total)} warnings</h2>
            <div className="max-h-72 overflow-auto">
              <table className="tbl">
                <thead><tr><th>Tab</th><th>Row</th><th>Order code</th><th>Severity</th><th>Reason</th></tr></thead>
                <tbody>
                  {report.issues_sample.map((i, k) => (
                    <tr key={k}>
                      <td>{TOOL_LABEL[i.tool_type]}</td><td>{i.row}</td><td className="font-mono text-xs">{i.order_code}</td>
                      <td className={i.severity === 'rejected' ? 'text-red-600' : 'text-amber-700'}>{i.severity}</td><td>{i.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button className="btn-primary" disabled={!!busy} onClick={runImport}>Confirm and import</button>
            <span className="text-xs text-slate-500">
              Unbilled orders older than 30 days are closed (never offered for bill mapping); newer ones stay open.
            </span>
          </div>
        </>
      )}

      {result && (
        <div className="card border-green-300 bg-green-50">
          <h2 className="mb-2 font-semibold text-green-800">Import finished</h2>
          <ul className="space-y-0.5">
            <li>{result.orders.toLocaleString('en-IN')} orders written ({result.billed.toLocaleString('en-IN')} billed,
              {' '}{result.open_unbilled} open and unbilled, {result.closed_legacy.toLocaleString('en-IN')} closed)</li>
            <li>{result.invoices.toLocaleString('en-IN')} invoices created from the register</li>
            <li>{result.vendors_created} new vendors created</li>
            {result.skipped_portal_orders > 0 && <li>{result.skipped_portal_orders} rows skipped: already entered in the portal</li>}
            <li>Next numbers: {Object.entries(result.next_numbers).map(([t, n]) => `${counterLabel(t)}: ${n}`).join(' · ')}</li>
          </ul>
        </div>
      )}
    </div>
  )
}

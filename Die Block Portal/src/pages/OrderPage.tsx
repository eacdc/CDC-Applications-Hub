import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ddmmyyyy, del, get, inr, post, TOOL_LABEL, REPEAT_TYPES, href, plantName } from '../api'
import { useAuth } from '../auth'
import { StatusBadge, toolNumber } from './Register'
import PoCard from './PoCard'
import { ErpPanel } from '../erp'
import { AREAS, LENGTHS, UnitPicker, inUnit, useUnit, type Unit } from '../units'
import { FmsJobsOnOrder } from '../fmsJobs'

type Order = Record<string, any> & {
  id: string; tool_type: string; tool_no: number | null; repeat_no: number; dup_no: number; order_code: string
}

const SPEC_LABEL: Record<string, string> = {
  board: 'Board', machine: 'Machine', pertinax: 'Pertinax', nick: 'Nick', wood_size: 'Wood size', emboss: 'Emboss',
  attached: 'Attached', metal: 'Metal', thickness: 'Thickness', pieces: 'Pieces',
  width_cm: 'Width', height_cm: 'Height',
  requested_by: 'Requested by', sq_inch: 'Area', sales_person: 'Sales person', foil_type: 'Foil type',
  foil_colour: 'Foil colour', foil_description: 'Foil description', quantity: 'Quantity', rate: 'Rate per impression',
}
/** Sizes and the unit the order keeps them in; the page shows each in the unit picked next to it. */
const SIZE: Record<string, Unit> = { width_cm: 'cm', height_cm: 'cm', sq_inch: 'sq in', total_in: 'in', perforation_in: 'in' }
const FIG_LABEL: Record<string, string> = {
  total_in: 'Total rule', perforation_in: 'Perforation', width_cm: 'Width', height_cm: 'Height', sq_inch: 'Area', pieces: 'Pieces',
}

/** Edit, repeat, mark received, cancel, and delete (an order entered in the portal, still only ordered). */
function Actions({ o }: { o: Order }) {
  const { can } = useAuth()
  const qc = useQueryClient()
  const nav = useNavigate()
  const [open, setOpen] = useState<'' | 'received' | 'cancel' | 'discard'>('')
  const [date, setDate] = useState(new Date().toLocaleDateString('en-CA'))
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const locked = o.cancelled || o.billing_status === 'billed' || !!o.invoice_id

  async function run(path: string, body: unknown) {
    setError('')
    try {
      await post(`/api/orders/${o.id}/${path}`, body)
      setOpen('')
      qc.invalidateQueries({ queryKey: ['order', o.id] })
      qc.invalidateQueries({ queryKey: ['orders'] })
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function remove() {
    if (!confirm(`Delete ${o.order_code} for good? It disappears from the register; the audit log keeps a copy.`)) return
    setError('')
    try {
      await del(`/api/orders/${o.id}`)
      qc.invalidateQueries({ queryKey: ['orders'] })
      nav('/')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="flex w-full flex-wrap items-center gap-2 md:ml-auto md:w-auto md:justify-end">
      {!locked && can('prepress') && <Link className="btn-ghost" to={`/orders/${o.id}/edit`}>Edit</Link>}
      {REPEAT_TYPES.includes(o.tool_type) && o.tool_no != null && can('prepress') && (
        <Link className="btn-ghost" to={`/orders/new?tool_type=${o.tool_type}&repeat_of=${o.id}`}>Repeat this {o.tool_type.endsWith('die') ? 'die' : o.tool_type.endsWith('film') ? 'film' : o.tool_type === 'ep' ? 'EP' : 'block'}</Link>
      )}
      {o.tool_type === 'foil_work' && can('prepress') && (
        <Link className="btn-ghost" to={`/orders/new?tool_type=foil_work&copy_of=${o.id}`}>Order again</Link>
      )}
      {!locked && can('prepress', 'coordinator') && (o.received
        ? <button className="btn-ghost" onClick={() => run('received', { received: false })}>Undo received</button>
        : <button className="btn-ghost" onClick={() => setOpen(open === 'received' ? '' : 'received')}>Mark received</button>)}
      {!locked && can('admin') && (
        <button className="btn-ghost text-red-700" onClick={() => setOpen(open === 'cancel' ? '' : 'cancel')}>Cancel order</button>
      )}
      {o.can_delete && <button className="btn-ghost text-red-700" onClick={remove}>Delete order</button>}
      {!o.cancelled && o.tool_type !== 'foil_work' && can('prepress', 'coordinator') && (o.discarded
        ? <button className="btn-ghost" onClick={() => run('discard', { discarded: false })}>Undo discard</button>
        : <button className="btn-ghost" onClick={() => setOpen(open === 'discard' ? '' : 'discard')}>Discard</button>)}
      {open === 'received' && (
        <div className="flex w-full flex-wrap items-end gap-2 md:justify-end">
          <div><label className="label">Received on</label>
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <button className="btn-primary" onClick={() => run('received', { received: true, received_date: date })}>Save</button>
        </div>
      )}
      {open === 'discard' && (
        <div className="flex w-full flex-wrap items-end gap-2 md:justify-end">
          <p className="w-full text-sm text-slate-600 md:text-right">Discard means the die or block has been thrown away and can no longer be used.</p>
          <div><label className="label">Discarded on</label>
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="w-full sm:w-72"><label className="label">Reason (optional)</label>
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <button className="btn-primary" onClick={() => run('discard', { discarded: true, date, reason })}>Confirm discard</button>
        </div>
      )}
      {open === 'cancel' && (
        <div className="flex w-full flex-wrap items-end gap-2 md:justify-end">
          <div className="w-full sm:w-96"><label className="label">Reason for cancelling (kept on the order)</label>
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <button className="btn-primary" disabled={reason.trim().length < 3}
            onClick={() => run('cancel', { reason })}>Confirm cancel</button>
        </div>
      )}
      {error && <p className="w-full text-sm text-red-600 md:text-right">{error}</p>}
    </div>
  )
}

/** The order page. Phase 2 shows the register data; PDF, estimate, POs and checks arrive in later phases. */
export default function OrderPage() {
  const { id } = useParams()
  const { can } = useAuth()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['order', id], queryFn: () => get<Order>(`/api/orders/${id}`) })
  const o = q.data
  const [dimUnit, setDimUnit] = useUnit('mm')
  const [sizeUnit, setSizeUnit] = useUnit('cm')
  const [ruleUnit, setRuleUnit] = useUnit('in')
  const [areaUnit, setAreaUnit] = useUnit('sq in')
  const unitOf = (k: string) => {
    const base = SIZE[k]
    if (base === 'cm') return { base, unit: sizeUnit, set: setSizeUnit, units: LENGTHS }
    if (base === 'in') return { base, unit: ruleUnit, set: setRuleUnit, units: LENGTHS }
    if (base === 'sq in') return { base, unit: areaUnit, set: setAreaUnit, units: AREAS }
    return null
  }
  const picker = (k: string) => {
    const u = unitOf(k)
    return u && <UnitPicker units={u.units} value={u.unit} onChange={u.set} />
  }
  const sized = (k: string, v: unknown) => {
    const u = unitOf(k)
    return u ? inUnit(v, u.base, u.unit) : v
  }
  if (q.error) return <p className="text-red-600">{(q.error as Error).message}</p>
  if (!o) return <p className="text-slate-500">Loading…</p>

  const facts: [string, React.ReactNode][] = [
    ['Order code', <span className="font-mono">{o.order_code}</span>],
    ['PO number', o.po_no ?? o.po_group?.no],
    ['Tool type', TOOL_LABEL[o.tool_type]],
    ['Plant', plantName(o.plant)],
    ['Drop-off location', o.drop_off],
    ['Order date', ddmmyyyy(o.order_date)],
    ['Vendor', o.vendor_name],
    ['MIS numbers', (o.mis_numbers ?? []).join(', ')],
    [o.more_job_codes?.length ? 'Job codes' : 'Job code', [o.job_code, ...(o.more_job_codes ?? [])].filter(Boolean).join(', ')],
    [/^UN-/i.test(o.so_no ?? '') ? 'Unordered no.' : 'Sales order', o.so_no],
    ['Filled in from', o.copied_from_code],
    ['Prepress FMS jobs', o.fms_tool_id || o.fms_more_tool_ids?.length ? <FmsJobsOnOrder orderId={o.id} /> : null],
    ['Client', o.client],
    ['Ups', `${o.ups ?? o.ups_text ?? ''}${o.ups_mixed ? ' (mixed)' : ''}`],
    ['Job dimension', o.dimension_mm
      ? <>{[o.dimension_mm.l, o.dimension_mm.b, o.dimension_mm.h].filter((x) => x != null).map((x) => inUnit(x, 'mm', dimUnit)).join(' × ')} <UnitPicker value={dimUnit} onChange={setDimUnit} /></>
      : o.dimension_text],
    ...Object.entries(o.spec ?? {}).filter(([, v]) => v).map(([k, v]) => [SPEC_LABEL[k] ?? k,
      SIZE[k] ? <>{sized(k, v)} {picker(k)}</> : k.endsWith('_date') ? ddmmyyyy(String(v)) : String(v)] as [string, React.ReactNode]),
    ['Plan date', ddmmyyyy(o.plan_date)],
    ['Remarks', o.remarks],
    ['Received', o.received ? `Yes${o.received_date ? `, ${ddmmyyyy(o.received_date)}` : ''}` : 'No'],
    ['Billing', o.billing_status === 'closed_legacy' ? 'Closed (imported, older than 30 days)' : o.billing_status],
    ['Entered by', o.created_by_name],
  ]
  const meas = o.measurement
  const files = o.files ?? {}

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-2 sm:gap-3">
        <Link to="/" className="text-brand-600 hover:underline">← Register</Link>
        <h1 className="text-lg font-semibold">{TOOL_LABEL[o.tool_type]} {toolNumber(o)}</h1>
        <StatusBadge status={o.status} />
        {o.legacy && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">Imported from the sheet</span>}
        <Actions o={o} />
      </div>
      {o.cancelled && (
        <p className="rounded bg-red-50 p-2 text-sm text-red-800">
          Cancelled{o.cancelled_by_name ? ` by ${o.cancelled_by_name}` : ''}: {o.cancel_reason}
        </p>
      )}
      {o.discarded && (
        <p className="rounded bg-slate-700 p-2 text-sm text-white">
          Discarded{o.discarded_date ? ` on ${ddmmyyyy(o.discarded_date)}` : ''}{o.discarded_by_name ? ` by ${o.discarded_by_name}` : ''}
          {o.discard_reason ? `: ${o.discard_reason}` : ''}. This die or block can no longer be used; a repeat makes a new one.
        </p>
      )}
      <p className="card font-mono text-xs">{o.description}</p>

      <ErpPanel orderId={o.id} erp={o.erp} canRefresh={can('prepress', 'coordinator')}
        onChange={() => qc.invalidateQueries({ queryKey: ['order', o.id] })} />

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card">
          <h2 className="mb-2 font-semibold">Order</h2>
          <table className="tbl"><tbody>
            {facts.filter(([, v]) => v !== '' && v != null).map(([k, v]) => <tr key={k}><td className="w-28 text-slate-500 sm:w-40">{k}</td><td>{v}</td></tr>)}
          </tbody></table>
        </div>

        <div className="space-y-4">
          <div className="card">
            <h2 className="mb-2 font-semibold">Value</h2>
            <table className="tbl"><tbody>
              {o.estimate?.available ? <>
                {o.estimate.lines.map((l: any) => (
                  <tr key={l.label}>
                    <td className="text-slate-500">{l.label}<div className="text-xs">{l.qty} {l.unit} × {inr(l.rate)}</div></td>
                    <td className="text-right">{inr(l.amount)}</td>
                  </tr>
                ))}
                <tr className="font-semibold"><td>Tentative (before GST)</td><td className="text-right">{inr(o.estimate.total)}</td></tr>
                {(o.estimate.warnings ?? []).map((w: string) => <tr key={w}><td colSpan={2} className="text-xs text-amber-700">{w}</td></tr>)}
              </> : (
                <tr><td className="w-28 text-slate-500 sm:w-40">Tentative</td>
                  <td className="text-slate-500">{o.legacy ? 'No estimate (no size or amount in the register)' : (o.estimate?.warnings ?? []).join(' ') || 'No estimate'}</td></tr>
              )}
              {o.legacy_invoice && <>
                <tr><td className="text-slate-500">Invoice</td><td>{o.legacy_invoice.no}{o.legacy_invoice.date ? `, ${ddmmyyyy(o.legacy_invoice.date)}` : ''}</td></tr>
                <tr><td className="text-slate-500">Billed value</td><td>{inr(o.invoice_line_value)}</td></tr>
              </>}
              {o.invoice && !o.invoice.legacy && <>
                <tr><td className="text-slate-500">Bill</td><td>
                  <Link className="text-brand-600 hover:underline" to={`/bills/${o.invoice.id}`}>{o.invoice.invoice_no}</Link>
                  {o.invoice.invoice_date ? `, ${ddmmyyyy(o.invoice.invoice_date)}` : ''} · {String(o.invoice.status).replace(/_/g, ' ')}
                </td></tr>
                <tr><td className="text-slate-500">Billed value</td><td>{inr(o.invoice_line_value)}</td></tr>
              </>}
              {o.invoice && o.invoice.lines?.length > 1 && (
                <tr><td className="text-slate-500">Same invoice</td>
                  <td className="text-xs">{o.invoice.lines.filter((l: any) => l.order_code !== o.order_code)
                    .map((l: any) => <div key={l.order_code}>
                      <Link className="text-brand-600 hover:underline" to={`/orders/${l.order_id}`}>{l.order_code}</Link> · {inr(l.line_total)}
                    </div>)}</td></tr>
              )}
            </tbody></table>
          </div>

          {o.po_group && o.po_tools?.length > 0 && (
            <div className="card">
              <h2 className="mb-2 font-semibold">Tools on PO {o.po_group.no}</h2>
              <table className="tbl"><tbody>
                {o.po_tools.map((x: any) => (
                  <tr key={x.id} className={x.id === o.id ? 'font-semibold' : ''}>
                    <td className="whitespace-nowrap"><Link className="text-brand-600 hover:underline" to={`/orders/${x.id}`}>{x.order_code}</Link></td>
                    <td><StatusBadge status={x.status} /></td>
                    <td className="text-right">{inr(x.tentative)}</td>
                  </tr>
                ))}
              </tbody></table>
              <p className="mt-1 text-xs text-slate-500">Each tool is received and billed on its own. They share one PO.</p>
            </div>
          )}

          <PoCard order={o} />

          {(files.main_pdf || meas) && (
            <div className="card space-y-2">
              <h2 className="font-semibold">PDF and measurement</h2>
              {meas?.preview_id && (
                <a href={href(`/api/files/${files.main_pdf}`)} target="_blank" rel="noreferrer">
                  <img src={href(`/api/files/${meas.preview_id}`)} alt="PDF preview" className="max-h-80 w-full rounded border object-contain" />
                </a>
              )}
              {meas && (
                <table className="tbl">
                  <thead><tr><th></th><th className="text-right">From the PDF</th><th className="text-right">Used</th></tr></thead>
                  <tbody>
                    {Object.entries(meas.used ?? {}).map(([k, v]) => (
                      <tr key={k} className={meas.corrected_fields?.includes(k) ? 'text-amber-800' : ''}>
                        <td className="text-slate-500">{FIG_LABEL[k] ?? k}{picker(k)}</td>
                        <td className="text-right">{meas.measured?.[k] != null ? sized(k, meas.measured[k]) as string : '—'}</td>
                        <td className="text-right">{v != null ? String(sized(k, v)) : '—'}{meas.corrected_fields?.includes(k) ? ' (corrected)' : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {meas && <p className="text-xs text-slate-500">Method: {meas.method}</p>}
              <div className="text-sm">
                {[files.main_pdf, ...(files.extra ?? [])].filter(Boolean).map((fid: string) => (
                  <div key={fid}>
                    <a className="text-brand-600 hover:underline" href={href(`/api/files/${fid}?inline=false`)}>{o.file_info?.[fid]?.name ?? 'file'}</a>
                    {fid === files.main_pdf ? ' (main PDF)' : ''}
                  </div>
                ))}
              </div>
            </div>
          )}

          {o.siblings && o.siblings.length > 1 && (
            <div className="card">
              <h2 className="mb-2 font-semibold">All orders of this number</h2>
              <table className="tbl"><tbody>
                {o.siblings.map((s: any) => (
                  <tr key={s.id} className={s.id === o.id ? 'font-semibold' : ''}>
                    <td><Link className="text-brand-600 hover:underline" to={`/orders/${s.id}`}>{s.order_code}</Link></td>
                    <td>{ddmmyyyy(s.order_date)}</td><td>{s.billing_status}</td>
                    <td className="text-right">{s.invoice_line_value != null ? inr(s.invoice_line_value) : ''}</td>
                  </tr>
                ))}
              </tbody></table>
            </div>
          )}

          {o.legacy_data && (
            <div className="card">
              <h2 className="mb-2 font-semibold">As written in the sheet</h2>
              <table className="tbl"><tbody>
                <tr><td className="w-28 text-slate-500 sm:w-40">Row</td><td>{o.legacy_data.row}</td></tr>
                {o.number_text && <tr><td className="text-slate-500">Number cell</td><td>{o.number_text}</td></tr>}
                {o.legacy_data.remarks && <tr><td className="text-slate-500">Remarks</td><td>{o.legacy_data.remarks}</td></tr>}
                {o.legacy_data.sheet_tentative && <tr><td className="text-slate-500">Sheet tentative</td><td>{o.legacy_data.sheet_tentative}</td></tr>}
                {o.vendor_raw && <tr><td className="text-slate-500">Vendor</td><td>{o.vendor_raw}</td></tr>}
              </tbody></table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

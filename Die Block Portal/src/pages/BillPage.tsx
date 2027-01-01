import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ddmmyyyy, get, inr, post, put, href } from '../api'
import { useAuth } from '../auth'
import { OrderPicker, SplitPicker, poTokens, type OrderBrief } from '../orderPicker'
import { splitLine } from '../splitLine'
import { BillBadge, ReadBadge, WAITING } from './Bills'

type Item = { label: string; qty: number | null; unit: string | null; rate: number | null; amount: number | null; size_cm: number[] | null; code?: string | null }
type Line = {
  description: string; items: Item[]; line_total: number | null; order_id: string | null; needs_pick?: boolean
  options?: string[]; split_from?: string | null; tentative?: number | null; variance_pct?: number | null
}
type Check = {
  key: string; code: string; label: string; line: number | null; passed: boolean; message: string; blocking: boolean
  reason: string | null; reason_by_name: string | null; reason_at: string | null
}
type Bill = {
  id: string; vendor_name: string; status: string; scan_file: string; scan_pages: string[]; scan_type: string
  invoice_no: string | null; invoice_date: string | null; po_numbers: string[]; lines: Line[]
  header_charges: { label: string; amount: number | null }[]; taxable_value: number | null
  tax: { cgst: number; sgst: number; igst: number }; round_off: number; total: number | null
  checks: Check[]; notes: string[]; extraction: { error: string | null; model: string | null } | null
  orders: Record<string, OrderBrief>; candidate_ids: string[]; uploaded_by: string; uploaded_by_name?: string
  confirmed_by_name?: string; approved_by_name?: string; rejected_reason?: string; vendor_name_on_bill?: string
  read_state: string; queue_position: number | null
  edit_week?: boolean; edit_until?: string | null; revision?: number // a passed bill can be edited for 7 days
  edits?: { revision: number; at: string; by_name: string | null; changes: string[] }[]
  same_bills?: { id: string | null; invoice_no: string; invoice_date: string | null; status: string | null }[] // this bill, uploaded or registered before
  billed_orders?: Record<string, { order_code: string; invoice_no: string | null; billed_date: string | null }[]> // by saved line: the orders it names that are billed already
}
type Form = {
  invoice_no: string; invoice_date: string; po_numbers: string; lines: Line[]
  header_charges: { label: string; amount: string }[]; taxable_value: string; cgst: string; sgst: string; igst: string
  round_off: string; total: string
}

/** '08/01/2027 16:30', in Indian time. */
const stamp = (iso: string) => {
  const ist = new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString()
  return `${ddmmyyyy(ist.slice(0, 10))} ${ist.slice(11, 16)}`
}
const s = (v: unknown) => (v == null ? '' : String(v))
const n = (v: string) => (v.trim() === '' ? null : Number(v.replace(/,/g, '')))

function toForm(b: Bill): Form {
  return {
    invoice_no: s(b.invoice_no), invoice_date: s(b.invoice_date), po_numbers: b.po_numbers.join(', '),
    lines: b.lines.map((l) => ({ ...l, items: l.items.map((i) => ({ ...i })) })),
    header_charges: b.header_charges.map((h) => ({ label: h.label, amount: s(h.amount) })),
    taxable_value: s(b.taxable_value), cgst: s(b.tax.cgst), sgst: s(b.tax.sgst), igst: s(b.tax.igst),
    round_off: s(b.round_off), total: s(b.total),
  }
}

function toBody(f: Form) {
  return {
    invoice_no: f.invoice_no, invoice_date: f.invoice_date,
    // '2805 TO 2807' stays one entry: the server makes it every number of the range
    po_numbers: f.po_numbers.replace(/(\d)\s*to\s*(\d)/gi, '$1_TO_$2').split(/[\s,&/]+/).filter(Boolean).map((x) => x.replace('_TO_', ' TO ')),
    lines: f.lines.map((l) => ({ description: l.description, items: l.items, line_total: l.line_total, order_id: l.order_id || null, split_from: l.split_from ?? null })),
    header_charges: f.header_charges.filter((h) => h.label.trim()).map((h) => ({ label: h.label, amount: n(h.amount) })),
    taxable_value: n(f.taxable_value), cgst: n(f.cgst) ?? 0, sgst: n(f.sgst) ?? 0, igst: n(f.igst) ?? 0,
    round_off: n(f.round_off) ?? 0, total: n(f.total),
  }
}

export default function BillPage() {
  const { id } = useParams()
  const { user, can } = useAuth()
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['bill', id], queryFn: () => get<Bill>(`/api/invoices/${id}`),
    // while it waits in the reading queue, the page refreshes itself
    refetchInterval: (x) => (WAITING.includes(x.state.data?.read_state ?? '') ? 3000 : false),
  })
  const b = q.data
  const [f, setF] = useState<Form | null>(null)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [rejecting, setRejecting] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [page, setPage] = useState(0)
  const [showPassed, setShowPassed] = useState(false)
  const [editing, setEditing] = useState(false) // a passed bill, opened for editing
  const [splitting, setSplitting] = useState<number | null>(null) // the line being split over several orders

  useEffect(() => { if (b) setF(toForm(b)) }, [b])
  if (q.error) return <p className="text-red-600">{(q.error as Error).message}</p>
  if (!b || !f) return <p className="text-slate-500">Loading…</p>

  const open = b.status === 'draft' || b.status === 'held'
  const waiting = WAITING.includes(b.read_state)
  const passed = b.status === 'passed' || b.status === 'passed_with_remarks'
  const editingPassed = passed && editing && !!b.edit_week
  const editable = (open || editingPassed) && can('coordinator') && !waiting
  const stopEditing = () => { setEditing(false); setRejecting(false); setSplitting(null); setError(''); setF(toForm(b)) }
  const isUploader = user?.id === b.uploaded_by
  const failed = b.checks.filter((c) => !c.passed)
  const scans = b.scan_pages.length ? b.scan_pages : [b.scan_file]

  const setLine = (i: number, patch: Partial<Line>) => setF({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) })
  const setItem = (i: number, k: number, patch: Partial<Item>) =>
    setLine(i, { items: f.lines[i].items.map((it, j) => (j === k ? { ...it, ...patch } : it)) })

  async function act(label: string, fn: () => Promise<unknown>) {
    setBusy(label)
    setError('')
    try {
      await fn()
      await qc.invalidateQueries({ queryKey: ['bill', id] })
      qc.invalidateQueries({ queryKey: ['bills'] })
      qc.invalidateQueries({ queryKey: ['orders'] })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const poNumbers = poTokens(f.po_numbers)
  // PO numbers on the bill that no order offered here has: the reason a line cannot be mapped
  const missingPos = editable && f.lines.some((l) => !l.order_id)
    ? poNumbers.filter((p) => !Object.values(b.orders).some((o) => o.tool_no === p)) : []
  /** The plate or block size of a line, in cm. */
  const sizeOf = (l: Line): [number, number] | null => {
    const z = l.items.find((it) => it.size_cm?.length === 2)?.size_cm
    return z ? [z[0], z[1]] : null
  }
  /** The orders to tick first when a line is split: its own order with the rest of that shared PO, or the ones that matched. */
  const splitStart = (l: Line, usedOn: Record<string, number>) => {
    const own = l.order_id ? b.orders[l.order_id] : undefined
    const ids = own?.po_group ? b.candidate_ids.filter((x) => b.orders[x]?.po_group === own.po_group) : l.options?.length ? l.options : l.order_id ? [l.order_id] : []
    return ids.filter((x) => !(x in usedOn) && b.candidate_ids.includes(x))
  }
  const lineChecks = (i: number) => b.checks.filter((c) => c.line === i && !c.passed)
  const linesSum = f.lines.reduce((t, l) => t + (l.line_total ?? 0), 0)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-3">
        <Link to="/bills" className="text-brand-600 hover:underline">← Bills</Link>
        <h1 className="text-lg font-semibold">{b.vendor_name} · {b.invoice_no ?? 'new bill'}</h1>
        <ReadBadge state={b.read_state} position={b.queue_position} />
        <BillBadge status={b.status} />
        <span className="text-xs text-slate-500">
          uploaded by {b.uploaded_by_name}{b.confirmed_by_name ? ` · confirmed by ${b.confirmed_by_name}` : ''}
          {b.approved_by_name ? ` · passed by ${b.approved_by_name}` : ''}
        </span>
      </div>
      {passed && (
        <div className="card flex flex-wrap items-center gap-2 border-green-300 bg-green-50">
          <span className="text-sm font-semibold text-green-900">Approval packet for accounts</span>
          <span className="text-xs text-green-900">approval sheet, the bill as uploaded, and the PO of every order on it</span>
          <a className="btn-primary ml-auto" href={href(`/api/invoices/${id}/packet`)}>Download packet</a>
          <a className="btn-ghost" href={href(`/api/invoices/${id}/packet?inline=true`)} target="_blank" rel="noreferrer">View</a>
          {can('coordinator') && <button className="btn-ghost" disabled={!!busy} onClick={() => act('Rebuilding…', () => post(`/api/invoices/${id}/packet`))}>{busy === 'Rebuilding…' ? busy : 'Make it again'}</button>}
        </div>
      )}
      {passed && can('coordinator') && b.edit_until && (
        <div className={`card flex flex-wrap items-center gap-2 text-sm ${editingPassed ? 'border-amber-300 bg-amber-50 text-amber-900' : ''}`}>
          {!b.edit_week ? <span className="text-slate-500">The 7 days for editing this bill ended on {stamp(b.edit_until)}.</span>
            : editingPassed ? <span>You are editing a passed bill. When you save, all the checks run again and a new approval packet is made. If a check fails, the bill goes back to held.</span>
              : <>
                <span>This bill can be edited until {stamp(b.edit_until)}.</span>
                <button className="btn-ghost ml-auto" onClick={() => setEditing(true)}>Edit the bill</button>
              </>}
        </div>
      )}
      {!!b.edits?.length && (
        <details className="card text-sm" open={b.status === 'held'}>
          <summary className="cursor-pointer font-semibold">Edited after it passed ({b.edits.length})</summary>
          {passed && <p className="mt-1 text-amber-800">If accounts already has the older packet, send them the new one.</p>}
          {[...b.edits].reverse().map((e) => (
            <div key={e.revision} className="mt-2">
              <p className="text-xs text-slate-500">Revision {e.revision}, {stamp(e.at)}, by {e.by_name}</p>
              <ul className="ml-4 list-disc">{e.changes.map((c, i) => <li key={i}>{c}</li>)}</ul>
            </div>
          ))}
        </details>
      )}
      {b.status === 'rejected' && <p className="rounded bg-slate-100 p-2 text-sm">Rejected: {b.rejected_reason}</p>}
      {waiting && (
        <p className="rounded bg-blue-50 p-2 text-sm text-blue-900">
          {b.read_state === 'reading' ? 'This bill is being read now.' : `This bill is waiting to be read${b.queue_position ? ` (number ${b.queue_position} in the queue)` : ''}.`}
          {' '}This page fills in by itself when it is done; you can upload other bills meanwhile.
        </p>
      )}
      {open && !waiting && b.extraction?.error && <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">{b.extraction.error}</p>}
      {b.notes?.map((x) => <p key={x} className="rounded bg-blue-50 p-2 text-sm text-blue-800">{x}</p>)}

      {editable && !!b.same_bills?.length && (
        <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">This bill is already in the portal</p>
          {b.same_bills.map((x, i) => (
            <p key={x.id ?? i}>
              {x.id ? <Link className="text-brand-600 underline" to={`/bills/${x.id}`}>{x.invoice_no}</Link> : x.invoice_no}
              {x.invoice_date ? ` of ${ddmmyyyy(x.invoice_date)}` : ''}{x.id ? <> <BillBadge status={x.status ?? ''} /></> : ' (from the old register)'}
            </p>
          ))}
          <p>If this is the same bill uploaded again, reject this copy.</p>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="card space-y-2 self-start xl:sticky xl:top-2">
          <div className="flex items-center gap-2 text-sm">
            <span className="font-semibold">Scan</span>
            {scans.length > 1 && scans.map((_, i) => (
              <button key={i} className={page === i ? 'btn-primary' : 'btn-ghost'} onClick={() => setPage(i)}>Page {i + 1}</button>
            ))}
            <a className="ml-auto text-brand-600 hover:underline" href={href(`/api/files/${b.scan_file}`)} target="_blank" rel="noreferrer">Open the original</a>
          </div>
          <img src={href(`/api/files/${scans[page]}`)} alt="Bill scan" className="max-h-[85vh] w-full rounded border object-contain" />
        </div>

        <div className="space-y-4">
          <div className="card grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
            <div><label className="label">Invoice number</label>
              <input className="input" disabled={!editable} value={f.invoice_no} onChange={(e) => setF({ ...f, invoice_no: e.target.value })} /></div>
            <div><label className="label">Invoice date</label>
              <input className="input" type="date" disabled={!editable} value={f.invoice_date} onChange={(e) => setF({ ...f, invoice_date: e.target.value })} /></div>
            <div><label className="label">PO numbers quoted</label>
              <input className="input" disabled={!editable} value={f.po_numbers} onChange={(e) => setF({ ...f, po_numbers: e.target.value })} /></div>
            {missingPos.length > 0 && (
              <p className="col-span-full rounded bg-amber-50 p-2 text-xs text-amber-900">
                PO {missingPos.join(', ')}: not among this vendor's open orders. It may not be entered yet, be under another vendor, or be billed already.
              </p>
            )}
            {b.vendor_name_on_bill && <p className="col-span-full text-xs text-slate-500">Supplier on the bill: {b.vendor_name_on_bill}</p>}
          </div>

          {f.lines.map((l, i) => {
            const opts = [...new Set([...(l.options ?? []), ...(l.order_id ? [l.order_id] : []), ...b.candidate_ids])]
            const usedOn = Object.fromEntries(f.lines.flatMap((x, j) => (x.order_id && j !== i ? [[x.order_id, j + 1]] : [])))
            const bad = lineChecks(i)
            // matched by the text: lines may have been removed or edited since the bill was read
            const at = b.lines.findIndex((x) => x.description === l.description)
            const billed = editable && !l.order_id ? b.billed_orders?.[at] ?? [] : []
            return (
              <div key={i} className={`card space-y-2 ${bad.length ? 'border-red-300' : ''}`}>
                <div className="flex items-start gap-2">
                  <span className="font-semibold">Line {i + 1}</span>
                  <textarea className="input flex-1 font-mono text-xs" rows={2} disabled={!editable} value={l.description}
                    onChange={(e) => setLine(i, { description: e.target.value })} />
                  {editable && <button className="text-xs text-red-600 hover:underline" onClick={() => { setSplitting(null); setF({ ...f, lines: f.lines.filter((_, j) => j !== i) }) }}>remove</button>}
                </div>
                <div>
                  <label className="label">Order {l.needs_pick && <span className="text-amber-700">· more than one open order matches; pick the right one</span>}</label>
                  <OrderPicker orders={opts.map((oid) => b.orders[oid]).filter(Boolean)} value={l.order_id} disabled={!editable} warn={!!l.needs_pick}
                    poNumbers={poNumbers} options={l.options ?? []} size={sizeOf(l)} usedOn={usedOn}
                    onChange={(order_id) => setLine(i, { order_id, needs_pick: false })} />
                  {editable && splitting !== i && b.candidate_ids.length > 1 && (
                    <button type="button" className="mt-1 text-xs text-brand-600 hover:underline" onClick={() => setSplitting(i)}>This line is for several tools: split it</button>
                  )}
                  {editable && splitting === i && (
                    <SplitPicker orders={b.candidate_ids.filter((oid) => !(oid in usedOn)).map((oid) => b.orders[oid]).filter(Boolean)}
                      start={splitStart(l, usedOn)} total={l.line_total} onClose={() => setSplitting(null)}
                      onSplit={(picked) => { setSplitting(null); setF({ ...f, lines: f.lines.flatMap((x, j) => (j === i ? splitLine(x, picked) : [x])) }) }} />
                  )}
                  {billed.length > 0 && (
                    <p className="mt-1 rounded bg-amber-50 p-2 text-xs text-amber-900">
                      {billed.map((o) => `${o.order_code} is already billed${o.invoice_no ? ` on ${o.invoice_no}` : ''}${o.billed_date ? ` (${ddmmyyyy(o.billed_date)})` : ''}`).join('; ')}, so it is not in this list.
                    </p>
                  )}
                </div>
                {/* on a phone: each item on its own, the name above its figures */}
                <div className="space-y-2 sm:hidden">
                  {l.items.map((it, k) => (
                    <div key={k} className="space-y-1 rounded border border-slate-200 p-2">
                      <div className="flex gap-2">
                        <input className="input" placeholder="Item" disabled={!editable} value={it.label} onChange={(e) => setItem(i, k, { label: e.target.value })} />
                        {editable && <button className="px-2 text-red-600" onClick={() => setLine(i, { items: l.items.filter((_, j) => j !== k) })}>×</button>}
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {([['Qty', 'qty'], ['Unit', 'unit'], ['Rate', 'rate'], ['Amount', 'amount']] as const).map(([lab, key]) => (
                          <div key={key}><label className="label">{lab}</label>
                            <input className={`input px-1 ${key === 'amount' ? 'text-right' : ''}`} disabled={!editable} value={s(it[key])}
                              onChange={(e) => setItem(i, k, { [key]: key === 'unit' ? e.target.value || null : n(e.target.value) })} /></div>
                        ))}
                      </div>
                    </div>
                  ))}
                  <div className="flex items-end gap-2">
                    {editable && <button className="text-brand-600 hover:underline" onClick={() => setLine(i, { items: [...l.items, { label: '', qty: null, unit: null, rate: null, amount: null, size_cm: null }] })}>+ item</button>}
                    <div className="ml-auto w-36"><label className="label">Line total</label>
                      <input className="input text-right font-semibold" disabled={!editable} value={s(l.line_total)} onChange={(e) => setLine(i, { line_total: n(e.target.value) })} /></div>
                  </div>
                </div>
                <table className="tbl hidden text-xs sm:table">
                  <thead><tr><th>Item</th><th>Qty</th><th>Unit</th><th>Rate</th><th className="text-right">Amount</th>{editable && <th></th>}</tr></thead>
                  <tbody>
                    {l.items.map((it, k) => (
                      <tr key={k}>
                        <td><input className="input text-xs" disabled={!editable} value={it.label} onChange={(e) => setItem(i, k, { label: e.target.value })} /></td>
                        <td className="w-20"><input className="input text-xs" disabled={!editable} value={s(it.qty)} onChange={(e) => setItem(i, k, { qty: n(e.target.value) })} /></td>
                        <td className="w-16"><input className="input text-xs" disabled={!editable} value={s(it.unit)} onChange={(e) => setItem(i, k, { unit: e.target.value || null })} /></td>
                        <td className="w-20"><input className="input text-xs" disabled={!editable} value={s(it.rate)} onChange={(e) => setItem(i, k, { rate: n(e.target.value) })} /></td>
                        <td className="w-24"><input className="input text-right text-xs" disabled={!editable} value={s(it.amount)} onChange={(e) => setItem(i, k, { amount: n(e.target.value) })} /></td>
                        {editable && <td><button className="text-red-600" onClick={() => setLine(i, { items: l.items.filter((_, j) => j !== k) })}>×</button></td>}
                      </tr>
                    ))}
                    <tr>
                      <td colSpan={4} className="text-right font-semibold">
                        {editable && <button className="mr-3 font-normal text-brand-600 hover:underline" onClick={() => setLine(i, { items: [...l.items, { label: '', qty: null, unit: null, rate: null, amount: null, size_cm: null }] })}>+ item</button>}
                        Line total
                      </td>
                      <td><input className="input text-right text-xs font-semibold" disabled={!editable} value={s(l.line_total)} onChange={(e) => setLine(i, { line_total: n(e.target.value) })} /></td>
                    </tr>
                  </tbody>
                </table>
                {l.tentative != null && (
                  <p className="text-xs text-slate-600">Tentative {inr(l.tentative)} · billed {inr(l.line_total)} ·{' '}
                    <span className={(l.variance_pct ?? 0) > 7 ? 'font-semibold text-red-700' : ''}>{(l.variance_pct ?? 0) > 0 ? '+' : ''}{l.variance_pct}%</span></p>
                )}
                {bad.map((c) => <p key={c.key} className="text-xs text-red-700">✗ {c.label}: {c.message}</p>)}
              </div>
            )
          })}
          {editable && (
            <button className="btn-ghost" onClick={() => setF({ ...f, lines: [...f.lines, { description: '', items: [], line_total: null, order_id: null }] })}>+ Add a line</button>
          )}

          <div className="card space-y-2">
            <h2 className="font-semibold">Totals</h2>
            {f.header_charges.map((h, i) => (
              <div key={i} className="flex gap-2">
                <input className="input" disabled={!editable} value={h.label} onChange={(e) => setF({ ...f, header_charges: f.header_charges.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                <input className="input w-32 text-right" disabled={!editable} value={h.amount} onChange={(e) => setF({ ...f, header_charges: f.header_charges.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)) })} />
                {editable && <button className="text-red-600" onClick={() => setF({ ...f, header_charges: f.header_charges.filter((_, j) => j !== i) })}>×</button>}
              </div>
            ))}
            {editable && <button className="text-xs text-brand-600 hover:underline" onClick={() => setF({ ...f, header_charges: [...f.header_charges, { label: '', amount: '' }] })}>+ charge (delivery, freight…)</button>}
            <div className="grid grid-cols-3 gap-2">
              {([['taxable_value', 'Taxable value'], ['cgst', 'CGST'], ['sgst', 'SGST'], ['igst', 'IGST'], ['round_off', 'Round off'], ['total', 'Total']] as const).map(([k, label]) => (
                <div key={k}><label className="label">{label}</label>
                  <input className="input text-right" disabled={!editable} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>
              ))}
            </div>
            <p className="text-xs text-slate-500">Lines add up to {inr(linesSum)}.</p>
          </div>

          {b.checks.length > 0 && (
            <div className="card space-y-2">
              <h2 className="font-semibold">Checks</h2>
              <ul className="space-y-1 text-sm">
                {[...failed, ...(showPassed ? b.checks.filter((c) => c.passed) : [])].map((c) => (
                  <li key={c.key} className={c.passed ? 'text-green-800' : 'text-red-700'}>
                    {c.passed ? '✓' : '✗'} {c.label}{c.line != null ? ` (line ${c.line + 1})` : ''}{c.message ? `: ${c.message}` : ''}
                    {c.reason && <div className="ml-4 rounded bg-yellow-100 px-2 py-1 text-slate-800">Reason: {c.reason} <span className="text-xs text-slate-500">— {c.reason_by_name}, {ddmmyyyy(c.reason_at)}</span></div>}
                    {b.status === 'held' && !c.passed && !c.reason && isUploader && !c.blocking && (
                      <textarea className="input mt-1 text-sm" rows={2} placeholder="Why is this acceptable?" value={reasons[c.key] ?? ''}
                        onChange={(e) => setReasons({ ...reasons, [c.key]: e.target.value })} />
                    )}
                    {c.blocking && <div className="ml-4 text-xs">This cannot be released by a reason.</div>}
                  </li>
                ))}
              </ul>
              <button className="text-xs text-brand-600 hover:underline" onClick={() => setShowPassed(!showPassed)}>
                {showPassed ? 'Hide' : 'Show'} the {b.checks.length - failed.length} checks that passed
              </button>
              {b.status === 'held' && !isUploader && <p className="text-xs text-slate-500">Only {b.uploaded_by_name}, who uploaded this bill, can post the reasons.</p>}
              {b.status === 'held' && isUploader && failed.some((c) => !c.reason && !c.blocking) && (
                <button className="btn-primary" disabled={!!busy}
                  onClick={() => act('Posting…', () => post(`/api/invoices/${id}/reasons`, { reasons }).then(() => setReasons({})))}>
                  Post reasons{failed.every((c) => c.reason || (reasons[c.key] ?? '').trim()) ? ' and pass the bill' : ''}
                </button>
              )}
            </div>
          )}

          {editable && (
            <div className="card space-y-2">
              {error && <p className="rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>}
              <div className="flex flex-wrap gap-2">
                <button className="btn-primary" disabled={!!busy || !f.invoice_no || !f.invoice_date}
                  onClick={() => act('Checking…', () => post(`/api/invoices/${id}/confirm`, { ...toBody(f), revision: b.revision ?? 0 }).then(() => setEditing(false)))}>
                  {busy === 'Checking…' ? busy : editingPassed ? 'Save the changes and run the checks again' : b.status === 'held' ? 'Save and run the checks again' : 'Confirm and run the checks'}
                </button>
                {editingPassed
                  ? <button className="btn-ghost" disabled={!!busy} onClick={stopEditing}>Cancel editing</button>
                  : <button className="btn-ghost" disabled={!!busy} onClick={() => act('Saving…', () => put(`/api/invoices/${id}`, toBody(f)))}>Save draft</button>}
                {b.status === 'draft' && (
                  <button className="btn-ghost" disabled={!!busy} onClick={() => act('Queuing…', () => post(`/api/invoices/${id}/extract`))}>
                    {busy === 'Queuing…' ? busy : 'Read the scan again'}
                  </button>
                )}
                <button className="btn-ghost ml-auto text-red-700" onClick={() => setRejecting(!rejecting)}>Reject the bill</button>
              </div>
              {rejecting && (
                <div className="flex items-end gap-2">
                  <div className="flex-1"><label className="label">Reason for returning it to the vendor</label>
                    <input className="input" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} /></div>
                  <button className="btn-primary" disabled={rejectReason.trim().length < 3}
                    onClick={() => act('Rejecting…', () => post(`/api/invoices/${id}/reject`, { reason: rejectReason }).then(() => setEditing(false)))}>Confirm reject</button>
                </div>
              )}
              <p className="text-xs text-slate-500">Check every figure against the scan before confirming. {editingPassed ? 'If you reject it, its orders become unbilled again.' : 'Nothing goes to accounts until the bill passes.'}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

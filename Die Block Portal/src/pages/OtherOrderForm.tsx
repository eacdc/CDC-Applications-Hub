import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { get, inr, post, put, TOOL_LABEL, needsRateCard, plantName, dropOffsFor, dropOffAfter, type SettingsDoc, type Vendor } from '../api'
import { JobsBox, keepsFmsJob } from '../fmsJobs'
import { ClientInput, ProductInput, findJob, jobList, withJob, type ErpHit } from '../erp'
import type { FmsTool } from './OrderForm'
import { useAuth } from '../auth'
import { AREAS, UnitInput, UnitPicker, useUnit, alsoIn } from '../units'

type Estimate = { available: boolean; total: number | null; warnings: string[]; lines: { label: string; qty: number; unit: string; rate: number; amount: number }[] }

const localToday = () => new Date().toLocaleDateString('en-CA')
const num = (v: string) => (v.trim() === '' ? null : Number(v))
const str = (v: unknown) => (v == null ? '' : String(v))
/** A field that must be filled before saving. */
const Star = () => <span className="text-red-600"> *</span>

function DropOffSelect({ plant, value, onChange }: { plant: string; value: string; onChange: (v: string) => void }) {
  const options = dropOffsFor(plant)
  if (!options.length) return null
  return (
    <div>
      <label className="label">Drop-off location{options.length > 1 && <Star />}</label>
      <select className="input" value={value} disabled={options.length === 1} onChange={(e) => onChange(e.target.value)}>
        {options.length > 1 && <option value="">— pick —</option>}
        {options.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
    </div>
  )
}

const EMPTY = {
  plant: 'kolkata', drop_off: '', order_date: localToday(), plan_date: '', vendor_id: '', job_code: '', so_no: '', client: '', description: '', remarks: '',
  requested_by: '', sq_inch: '', sales_person: '', foil_type: 'Gloss', foil_colour: 'Gold', foil_description: '',
  quantity: '', ups: '1', rate: '', delivery_date: '',
}
type Form = typeof EMPTY

function fromOrder(o: any): Form {
  const s = o.spec ?? {}
  return {
    ...EMPTY, plant: o.plant ?? 'kolkata', drop_off: o.drop_off ?? '', order_date: o.order_date ?? localToday(), plan_date: o.plan_date ?? '', vendor_id: o.vendor_id ?? '',
    job_code: [o.job_code, ...(o.more_job_codes ?? [])].filter(Boolean).join(', '), so_no: o.so_no ?? '', client: o.client ?? '', description: o.description ?? '', remarks: o.remarks ?? '',
    requested_by: s.requested_by ?? '', sq_inch: str(s.sq_inch), sales_person: s.sales_person ?? '', foil_type: s.foil_type ?? '',
    foil_colour: s.foil_colour ?? '', foil_description: s.foil_description ?? '', quantity: str(s.quantity), ups: str(o.ups ?? 1),
    rate: str(s.rate), delivery_date: s.delivery_date ?? '',
  }
}

/**
 * The order form for commercial dies and blocks, positive and negative films, EP
 * (priced per square inch, EP at no fixed rate; no PDF to measure) and foil job work (a PO at an
 * agreed rate per impression, numbered per financial year).
 * repeatOf: a commercial die, block or film ordered again; it keeps its number.
 * copyFrom: an old foil job work PO (its id) to fill a new PO in from.
 * fms: the Prepress FMS job this order is made for (its Create PO link).
 * Requested by starts as the person signed in to the portal (also on repeats and copies).
 */
export default function OtherOrderForm({ toolType, id, orig, repeatOf = null, copyFrom = null, fms = null, onChangeRepeat }: {
  toolType: string; id?: string; orig?: any; repeatOf?: number | null; copyFrom?: string | null; fms?: FmsTool | null
  onChangeRepeat?: () => void
}) {
  const nav = useNavigate()
  const me = useAuth().user?.name ?? ''
  const [areaUnit, setAreaUnit] = useUnit('sq in') // shown and typed in; saved in sq inches
  const qc = useQueryClient()
  const editing = !!id
  const isFoil = toolType === 'foil_work'
  const [f, setF] = useState<Form>(EMPTY)
  const [no, setNo] = useState('')
  const [jobTyping, setJobTyping] = useState('') // in the job box, not chosen yet
  const [numberEdited, setNumberEdited] = useState(false)
  const [repeatNo, setRepeatNo] = useState(0)
  const [erpName, setErpName] = useState('') // the description last filled from the ERP, replaced by the next pick
  const [copiedCode, setCopiedCode] = useState('')
  const [extras, setExtras] = useState<{ file_id: string; name: string }[]>([])
  const [est, setEst] = useState<Estimate | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const set = (patch: Partial<Form>) => setF((x) => ({ ...x, ...patch }))

  const vendors = useQuery({ queryKey: ['vendors'], queryFn: () => get<Vendor[]>('/api/vendors') })
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => get<SettingsDoc>('/api/settings') })
  const lists = settings.data?.lists ?? {}
  const choices = (vendors.data ?? []).filter((v) => v.active && v.tool_types.includes(toolType))

  useEffect(() => {
    if (!orig) return
    setF(fromOrder(orig))
    setNo(orig.po_no ?? String(orig.tool_no ?? ''))
    setRepeatNo(orig.repeat_no ?? 0)
    setExtras((orig.files?.extra ?? []).map((x: string) => ({ file_id: x, name: orig.file_info?.[x]?.name ?? 'file' })))
  }, [orig])

  // a repeat: the latest order of that number, with today's date
  useEffect(() => {
    if (repeatOf == null || editing) return
    get<any>(`/api/orders/repeat-source?tool_type=${toolType}&tool_no=${repeatOf}`).then((src) => {
      setF({ ...fromOrder(src), order_date: localToday(), plan_date: '', delivery_date: '', remarks: '', drop_off: dropOffAfter(src.plant, ''), requested_by: me, vendor_id: '' })
      setNo(String(repeatOf))
      setRepeatNo(src.next_repeat_no)
    }).catch((e) => setError(e.message))
  }, [repeatOf, toolType, editing]) // eslint-disable-line react-hooks/exhaustive-deps

  // foil job work ordered again: a new PO filled in from the old one
  useEffect(() => {
    if (!copyFrom || editing) return
    get<any>(`/api/orders/${copyFrom}`).then((src) => {
      setF({ ...fromOrder(src), order_date: localToday(), plan_date: '', delivery_date: '', remarks: '', drop_off: dropOffAfter(src.plant, ''), requested_by: me, vendor_id: '' })
      setCopiedCode(src.order_code)
    }).catch((e) => setError(e.message))
  }, [copyFrom, editing]) // eslint-disable-line react-hooks/exhaustive-deps

  // a new order is requested by whoever is signed in here (typed over if someone else asked for it)
  useEffect(() => {
    if (editing || !me) return
    setF((x) => (x.requested_by ? x : { ...x, requested_by: me }))
  }, [me, editing])

  // Create PO from the Prepress FMS: the job's details
  useEffect(() => {
    if (!fms || editing) return
    setF((x) => ({
      ...x, plant: fms.plant || x.plant, job_code: fms.job_no ?? '', so_no: fms.so_no ?? x.so_no, client: fms.client ?? x.client,
      description: fms.job_name ?? x.description, remarks: fms.remarks ?? x.remarks,
      ...(isFoil ? { delivery_date: fms.plan_date ?? x.delivery_date } : { plan_date: fms.plan_date ?? x.plan_date }),
    }))
    if (fms.job_name) setErpName(fms.job_name)
  }, [fms, editing, isFoil])

  // the number a new order would get (foil job work: per financial year of the order date)
  useEffect(() => {
    if (editing || repeatOf != null) return
    get<{ tool_no: number; po_no?: string }>(`/api/orders/next-number?tool_type=${toolType}&date=${f.order_date || localToday()}`)
      .then((r) => { setNo(r.po_no ?? String(r.tool_no)); setNumberEdited(false) }).catch(() => {})
  }, [toolType, editing, f.order_date, repeatOf])

  // tentative value: square inches x the vendor's rate card; foil job work: quantity x ups x rate
  const foilAmount = isFoil && num(f.quantity) && num(f.rate) ? Math.round(num(f.quantity)! * (num(f.ups) || 1) * num(f.rate)! * 100) / 100 : null
  useEffect(() => {
    if (!needsRateCard(toolType) || !f.vendor_id || num(f.sq_inch) == null) return setEst(null)
    const t = setTimeout(() => {
      post<Estimate>('/api/measure/estimate', { vendor_id: f.vendor_id, tool_type: toolType, on: f.order_date, figures: { sq_inch: num(f.sq_inch) } })
        .then(setEst).catch(() => setEst(null))
    }, 250)
    return () => clearTimeout(t)
  }, [f.vendor_id, f.sq_inch, f.order_date, toolType])

  async function uploadExtra(file: File) {
    setBusy('Uploading…')
    try {
      const fd = new FormData()
      fd.append('file', file)
      const r = await post<{ file_id: string; name: string }>('/api/files', fd)
      setExtras((x) => [...x, r])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  // the ERP type-ahead: a job card fills the job number, the client, and the description (unless typed by hand)
  function pickJob(h: ErpHit) {
    if (!h.job_no) return
    const codes = withJob(f.job_code, h.job_no)
    setJobTyping('')
    // more jobs on one PO: the first job names the client and the description
    if (codes.length > 1) return set({ job_code: codes.join(', '), client: f.client || h.client || '' })
    const typed = f.description.trim() && f.description !== erpName
    set({ job_code: codes.join(', '), client: h.client ?? f.client, ...(typed || !h.product ? {} : { description: h.product }) })
    if (!typed && h.product) setErpName(h.product)
  }

  function addJob(code: string) {
    const before = jobList(f.job_code)
    const codes = withJob(f.job_code, code)
    set({ job_code: codes.join(', ') })
    setJobTyping('')
    // typed, not picked: the first job's client and description still come from the ERP, where they are empty
    if (before.length || !codes.length) return
    findJob(codes[0], f.plant, f.order_date).then((h) => {
      if (!h) return
      setF((x) => (jobList(x.job_code).includes(codes[0])
        ? { ...x, client: x.client.trim() || (h.client ?? ''), description: x.description.trim() || (h.product ?? '') } : x))
      if (h.product) setErpName(h.product)
    })
  }
  const removeJob = (code: string) => set({ job_code: jobList(f.job_code).filter((c) => c !== code).join(', ') })

  async function save() {
    setError('')
    const body = {
      tool_type: toolType, repeat_of: repeatOf, tool_no: isFoil ? null : repeatOf ?? num(no), number_edited: !isFoil && repeatOf == null && numberEdited,
      plant: f.plant, drop_off: f.drop_off || null, order_date: f.order_date, vendor_id: f.vendor_id, plan_date: (isFoil ? f.delivery_date : f.plan_date) || null,
      remarks: f.remarks, mis_numbers: [], job_code: jobList(f.job_code)[0] ?? '', more_job_codes: jobList(f.job_code).slice(1), so_no: f.so_no, client: f.client, product: null,
      ups: isFoil ? num(f.ups) : null, description: f.description,
      spec: isFoil
        ? { sales_person: f.sales_person, foil_type: f.foil_type, foil_colour: f.foil_colour, foil_description: f.foil_description,
            quantity: f.quantity, rate: f.rate, delivery_date: f.delivery_date || null }
        : { requested_by: f.requested_by, sq_inch: f.sq_inch },
      main_pdf: null, extra_files: extras.map((x) => x.file_id), figures: {},
      fms_tool_id: !editing && fms && keepsFmsJob(fms.job_no, f.job_code) ? fms.id : null, copied_from: editing ? null : copyFrom,
    }
    setBusy('Saving…')
    try {
      const o = editing ? await put<any>(`/api/orders/${id}`, body) : await post<any>('/api/orders', body)
      qc.invalidateQueries({ queryKey: ['orders'] })
      qc.invalidateQueries({ queryKey: ['order', o.id] })
      nav(`/orders/${o.id}`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const missing = [
    !f.vendor_id && 'vendor', !f.order_date && 'order date', f.description.trim().length < 3 && (isFoil ? 'job name' : 'description'),
    isFoil && !num(f.quantity) && 'quantity', isFoil && !num(f.rate) && 'rate',
    dropOffsFor(f.plant).length > 1 && !f.drop_off && !(editing && orig && !orig.drop_off) && 'drop-off location',
    jobTyping.trim() && `job ${jobTyping.trim()}: press Enter to add it, or clear it`,
  ].filter(Boolean) as string[]

  // a plant with one drop-off location fills it in; a plant change clears one the new plant does not have
  useEffect(() => {
    const d = dropOffAfter(f.plant, f.drop_off)
    if (d !== f.drop_off) set({ drop_off: d })
  }, [f.plant]) // eslint-disable-line react-hooks/exhaustive-deps

  const txt = (key: keyof Form, label: string, props: Record<string, unknown> = {}, required = false) => (
    <div>
      <label className="label">{label}{required && <Star />}</label>
      <input className="input" value={f[key]} onChange={(e) => set({ [key]: e.target.value } as Partial<Form>)} {...props} />
    </div>
  )

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
      <div className="space-y-4">
        <div className="card grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
          <div>
            <label className="label">{isFoil ? 'PO number' : 'Order number'}</label>
            {repeatOf != null || repeatNo > 0 ? (
              <div className="py-1.5 font-semibold">{no} (RPT {repeatNo})
                {!editing && onChangeRepeat && <button className="ml-2 text-xs text-brand-600 hover:underline" onClick={onChangeRepeat}>change</button>}
              </div>
            ) : isFoil || editing ? <div className="py-1.5 font-semibold">{no}</div> : (
              <input className="input font-semibold" value={no} inputMode="numeric"
                onChange={(e) => { setNo(e.target.value.replace(/\D/g, '')); setNumberEdited(true) }} />
            )}
            {isFoil && !editing && <p className="text-xs text-slate-500">Given when saved</p>}
            {copiedCode && !editing && (
              <p className="text-xs text-slate-500">Filled in from {copiedCode}
                {onChangeRepeat && <button className="ml-2 text-brand-600 hover:underline" onClick={onChangeRepeat}>change</button>}</p>
            )}
            {numberEdited && !editing && <p className="text-xs text-amber-700">Typed by hand; must not be in use</p>}
          </div>
          <div>
            <label className="label">Plant</label>
            <select className="input" value={f.plant} onChange={(e) => set({ plant: e.target.value })}>
              {[...new Set([...(lists.plant ?? ['kolkata']), f.plant])].map((x) => <option key={x} value={x}>{plantName(x)}</option>)}
            </select>
          </div>
          <DropOffSelect plant={f.plant} value={f.drop_off} onChange={(v) => set({ drop_off: v })} />
          {txt('order_date', 'Order date', { type: 'date' }, true)}
          {isFoil ? txt('delivery_date', 'Delivery date', { type: 'date' }) : txt('plan_date', 'Plan date', { type: 'date' })}
          <div className="sm:col-span-2">
            <label className="label">Vendor<Star /></label>
            <select className="input" value={f.vendor_id} onChange={(e) => set({ vendor_id: e.target.value })}>
              <option value="">—</option>
              {choices.map((v) => <option key={v.id} value={v.id}>{v.name}{!needsRateCard(toolType) || v.rate_cards.includes(toolType) ? '' : ' (no rate card)'}</option>)}
            </select>
            {!choices.length && <p className="text-xs text-amber-700">No vendor supplies {TOOL_LABEL[toolType]}: tick it on the vendor (Vendors page).</p>}
          </div>
          <JobsBox toolType={toolType} plant={f.plant} date={f.order_date} orderId={id} label="Job numbers" placeholder={isFoil ? 'J01234_26_27' : 'J01234'}
            value={f.job_code} typing={jobTyping} onTyping={setJobTyping} onPick={pickJob} onAdd={addJob} onRemove={removeJob} />
          {txt('so_no', 'Sales order / unordered no. (if no job card yet)', { placeholder: 'SL01234_26_27 or UN-004300' })}
          <ClientInput plant={f.plant} value={f.client} onChange={(v) => set({ client: v })} />
          <div className="sm:col-span-2 md:col-span-4">
            <ProductInput plant={f.plant} client={f.client} value={f.description} onChange={(v) => set({ description: v })} required
              label={isFoil ? 'Job name (on the PO): pick the client\'s product or type' : 'Description (on the PO and in the register): pick the client\'s product or type'} />
          </div>
          {!isFoil && <>
            {txt('requested_by', 'Requested by')}
            <div>
              <label className="label">Area <UnitPicker units={AREAS} value={areaUnit} onChange={setAreaUnit} /></label>
              <UnitInput value={f.sq_inch} base="sq in" unit={areaUnit} placeholder="if known" onChange={(v) => set({ sq_inch: v })} />
            </div>
          </>}
        </div>

        {isFoil && (
          <div className="card grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
            {txt('sales_person', 'Sales person')}
            {txt('foil_type', 'Foil type', { list: 'foil-types' })}
            {txt('foil_colour', 'Foil colour', { list: 'foil-colours' })}
            {txt('foil_description', 'Foil description')}
            {txt('quantity', 'Quantity', { inputMode: 'numeric' }, true)}
            {txt('ups', 'Ups', { inputMode: 'numeric' })}
            {txt('rate', 'Rate per impression (₹)', { inputMode: 'decimal' }, true)}
            <div><label className="label">Amount</label><div className="py-1.5 font-semibold">{inr(foilAmount)}</div></div>
            <datalist id="foil-types">{['Gloss', 'Matt', 'Emboss', 'Holographic', 'Pigment'].map((x) => <option key={x} value={x} />)}</datalist>
            <datalist id="foil-colours">{['Gold', 'Silver', 'Copper', 'Rose Gold', 'Black', 'Red', 'Blue'].map((x) => <option key={x} value={x} />)}</datalist>
            <p className="col-span-full text-xs text-slate-500">Amount = quantity × ups × rate. The PO shows the rate; the bill is checked against this amount.</p>
          </div>
        )}

        <div className="card">{txt('remarks', 'Remarks')}</div>
      </div>

      <div className="space-y-4">
        <div className="card space-y-2">
          <h2 className="font-semibold">Files (optional)</h2>
          <input type="file" disabled={!!busy} onChange={(e) => { if (e.target.files?.[0]) uploadExtra(e.target.files[0]); e.target.value = '' }} />
          {extras.map((x) => (
            <div key={x.file_id} className="flex items-center gap-2 text-xs">
              {x.name}
              <button className="text-red-600 hover:underline" onClick={() => setExtras(extras.filter((y) => y.file_id !== x.file_id))}>remove</button>
            </div>
          ))}
        </div>

        {needsRateCard(toolType) && (
          <div className="card space-y-1">
            <h2 className="font-semibold">Tentative value</h2>
            {!est && <p className="text-sm text-slate-500">Shown once the area and a vendor with a rate card are given.</p>}
            {est && (est.available ? (
              <table className="tbl"><tbody>
                {est.lines.map((l) => (
                  <tr key={l.label}><td>{l.label}<div className="text-xs text-slate-500">{l.qty} {l.unit} × {inr(l.rate)}{alsoIn(l.qty, l.unit, areaUnit)}</div></td>
                    <td className="text-right">{inr(l.amount)}</td></tr>
                ))}
                <tr className="font-semibold"><td>Total before GST</td><td className="text-right">{inr(est.total)}</td></tr>
              </tbody></table>
            ) : <p className="text-sm text-red-600">No tentative value</p>)}
            {est?.warnings.map((w) => <p key={w} className="rounded bg-amber-50 p-2 text-xs text-amber-800">{w}</p>)}
          </div>
        )}

        <div className="card space-y-2">
          {missing.length > 0 && <p className="text-sm text-slate-500">Still needed: {missing.join(', ')}</p>}
          <p className="text-xs text-slate-500"><Star /> must be filled before saving</p>
          {error && <p className="rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>}
          <button className="btn-primary w-full" disabled={!!busy || missing.length > 0} onClick={save}>
            {busy || (editing ? 'Save changes' : 'Save order')}
          </button>
        </div>
      </div>
    </div>
  )
}

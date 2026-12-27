import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { get, inr, post, put, TOOL_LABEL, TYPE_GROUPS, plantName, dropOffsFor, dropOffAfter, canRepeat, isPackaging, ddmmyyyy, type SettingsDoc, type Vendor, href } from '../api'
import OtherOrderForm from './OtherOrderForm'
import { toolNumber } from './Register'
import { ClientInput, ErpSearchInput, ProductInput, findJob, jobList, jobNumber, withJob, type ErpHit } from '../erp'
import { AREAS, UnitInput, UnitPicker, useUnit, alsoIn, showSize, squared } from '../units'
import { JobsBox, keepsFmsJob } from '../fmsJobs'

type Measurement = Record<string, any> & { method: string; warnings: string[] }
type Upload = { file_id: string; preview_id: string | null; measurement: Measurement | null; name: string }
type Extra = { file_id: string; name: string }
type Estimate = {
  available: boolean; total: number | null; warnings: string[]
  lines: { label: string; qty: number; unit: string; rate: number; amount: number }[]
}
type Hit = { id: string; tool_no: number | null; repeat_no: number; dup_no: number; order_code: string; description: string; order_date: string | null }
/** A tool the Prepress FMS asked for (its Create PO link: /orders/new?fms=<id>). */
export type FmsTool = {
  id: string; tool_type: string; plant: string; job_no: string | null; so_no?: string | null; client: string | null; mis: string | null; job_name: string | null
  plan_date: string | null; remarks: string | null; username: string | null; executive: string | null
}

const localToday = () => new Date().toLocaleDateString('en-CA')
const num = (v: unknown) => (v === '' || v == null ? null : Number(v))
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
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
  plant: 'kolkata', drop_off: '', order_date: localToday(), vendor_id: '', plan_date: '', remarks: '',
  mis: '', job_code: '', so_no: '', client: '', product: '', ups: '', ups_mixed: false,
  l: '', b: '', h: '',
  board: '', machine: '', wood_size: '', pertinax: 'NO', nick: 'NO', emboss: 'NO', attached: 'PDF',
  width_cm: '', height_cm: '', pieces: '1', thickness: '7 MM', metal: 'BRASS',
  total_in: '', perforation_in: '', sq_inch: '',
}
type Form = typeof EMPTY
/** What each tool of a PO has of its own; the rest of the form (vendor, plant, dates, job) is the same for all of them. */
const TOOL_KEYS = ['remarks', 'ups', 'ups_mixed', 'l', 'b', 'h', 'board', 'machine', 'wood_size', 'pertinax', 'nick', 'emboss', 'attached',
  'width_cm', 'height_cm', 'pieces', 'thickness', 'metal', 'total_in', 'perforation_in', 'sq_inch'] as const
type ToolFields = Pick<Form, (typeof TOOL_KEYS)[number]>
const toolFields = (f: Form) => Object.fromEntries(TOOL_KEYS.map((k) => [k, f[k]])) as ToolFields
/** One tool on the PO being entered. The one open in the form lives in the form's own state; the others wait here. */
type Draft = { key: number; f: ToolFields; desc: string; descEdited: boolean; main: Upload | null; extras: Extra[]; copies: number }
const MAX_TOOLS = 30

/** The figures the tentative value is worked out from, or null while one is missing. */
function figuresOf(toolType: string, f: ToolFields, byArea: boolean) {
  if (byArea) return num(f.sq_inch) == null ? null : { sq_inch: num(f.sq_inch) }
  if (toolType === 'die') return num(f.total_in) == null ? null : { total_in: num(f.total_in), perforation_in: num(f.perforation_in) ?? 0, wood_size: f.wood_size }
  return num(f.width_cm) == null || num(f.height_cm) == null ? null : { width_cm: num(f.width_cm), height_cm: num(f.height_cm), pieces: num(f.pieces) ?? 1 }
}
/** What tells one tool from another in the list. */
function toolSummary(toolType: string, f: ToolFields) {
  if (toolType !== 'die') return [f.width_cm && f.height_cm && `${f.width_cm} × ${f.height_cm} cm`, toolType === 'foil_block' && f.pieces && `${f.pieces} pcs`].filter(Boolean).join(' · ')
  return [[f.l, f.b, f.h].filter(Boolean).join(' × '), f.ups && `${f.ups} ups`, f.machine, f.wood_size].filter(Boolean).join(' · ')
}

/** The description used on the PO and in the register, in the sheet's naming style. */
export function composeDescription(toolType: string, no: string, f: Form): string {
  const mis = f.mis.split(/[\s,&/]+/).filter(Boolean).join(' & ')
  const parts: string[] = []
  if (toolType === 'die') {
    parts.push(`DIE_${no || '?'}`)
    if (mis) parts.push(`MIS_${mis}`)
    if (f.client) parts.push(f.client)
    if (f.product) parts.push(f.product)
    const dims = [f.l, f.b, f.h].filter(Boolean).join('X')
    if (dims) parts.push(dims)
    if (f.ups) parts.push(`${f.ups} ${Number(f.ups) === 1 ? 'UP' : 'UPS'}${f.ups_mixed ? ' MIXED' : ''}`)
  } else {
    for (const p of [jobList(f.job_code).join(' & '), mis, f.client, f.product]) if (p) parts.push(p)
    parts.push(toolType === 'emboss_block' ? 'EMBOSS BLOCK' : `FOIL BLOCK${f.thickness ? ' ' + f.thickness : ''}`)
  }
  return parts.join('_').toUpperCase()
}

function fromOrder(o: any): Form {
  const s = o.spec ?? {}
  const used = o.measurement?.used ?? {}
  const str = (v: unknown) => (v == null ? '' : String(v))
  return {
    ...EMPTY,
    plant: o.plant ?? 'kolkata', drop_off: o.drop_off ?? '', vendor_id: o.vendor_id ?? '', remarks: o.remarks ?? '',
    plan_date: o.plan_date ?? '', order_date: o.order_date ?? localToday(),
    mis: (o.mis_numbers ?? []).join(', '), job_code: [o.job_code, ...(o.more_job_codes ?? [])].filter(Boolean).join(', '), so_no: o.so_no ?? '', client: o.client ?? '', product: o.product ?? '',
    ups: str(o.ups), ups_mixed: !!o.ups_mixed,
    l: str(o.dimension_mm?.l), b: str(o.dimension_mm?.b), h: str(o.dimension_mm?.h),
    board: s.board ?? '', machine: s.machine ?? '', wood_size: s.wood_size ?? '',
    pertinax: s.pertinax ?? 'NO', nick: s.nick ?? 'NO', emboss: s.emboss ?? 'NO', attached: s.attached ?? 'PDF',
    width_cm: str(s.width_cm), height_cm: str(s.height_cm), pieces: str(s.pieces ?? 1),
    thickness: s.thickness ?? '7 MM', metal: s.metal ?? 'BRASS',
    total_in: str(used.total_in), perforation_in: str(used.perforation_in), sq_inch: str(s.sq_inch),
  }
}

function uploadFromOrder(o: any): Upload | null {
  const id = o.files?.main_pdf
  if (!id) return null
  return { file_id: id, preview_id: o.measurement?.preview_id ?? null, measurement: o.measurement?.measured ?? null,
    name: o.file_info?.[id]?.name ?? 'PDF' }
}

export default function OrderForm() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const nav = useNavigate()
  const qc = useQueryClient()
  const editing = !!id

  const [toolType, setToolType] = useState(params.get('tool_type') ?? 'die')
  const [mode, setMode] = useState<'new' | 'repeat'>(params.get('repeat_of') ? 'repeat' : 'new')
  const [repeatOf, setRepeatOf] = useState<number | null>(null)
  const [repeatNo, setRepeatNo] = useState(0)
  const [toolNo, setToolNo] = useState('')
  const [numberEdited, setNumberEdited] = useState(false)
  const [f, setF] = useState<Form>(EMPTY)
  const [desc, setDesc] = useState('')
  const [descEdited, setDescEdited] = useState(false)
  const [main, setMain] = useState<Upload | null>(null)
  const [extras, setExtras] = useState<Extra[]>([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [ests, setEsts] = useState<Record<number, Estimate | null>>({}) // by tool key
  const [list, setList] = useState<Draft[]>([{ key: 1, f: toolFields(EMPTY), desc: '', descEdited: false, main: null, extras: [], copies: 1 }])
  const [active, setActive] = useState(1) // the tool open in the form
  const [copies, setCopies] = useState(1)
  const lastKey = useRef(1)
  const [nextNo, setNextNo] = useState('') // the number the next new tool gets
  const [orig, setOrig] = useState<any>(null)
  const [copyOf, setCopyOf] = useState<string | null>(params.get('copy_of')) // foil job work filled in from an old PO
  const [fms, setFms] = useState<FmsTool | null>(null)
  const [jobTyping, setJobTyping] = useState('') // in the job box, not chosen yet
  const misOfJob = useRef(new Map<string, string>()) // the MIS number a picked job brought, taken off with it
  // the unit each size is shown and typed in (saved in mm, cm and inches as always)
  const [dimUnit, setDimUnit] = useUnit('mm')
  const [sizeUnit, setSizeUnit] = useUnit('cm')
  const [ruleUnit, setRuleUnit] = useUnit('in')
  const [areaUnit, setAreaUnit] = useUnit('sq in')

  const vendors = useQuery({ queryKey: ['vendors'], queryFn: () => get<Vendor[]>('/api/vendors') })
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => get<SettingsDoc>('/api/settings') })
  const lists = settings.data?.lists ?? {}
  const choices = (vendors.data ?? []).filter((v) => v.active && v.tool_types.includes(toolType))
  // most vendors charge a cutting die by its rule length, some by the square inch
  const byArea = toolType === 'die' && vendors.data?.find((v) => v.id === f.vendor_id)?.formulas?.die === 'per_sq_inch'
  const set = (patch: Partial<Form>) => setF((x) => ({ ...x, ...patch }))

  // load the order being edited
  useEffect(() => {
    if (!id) return
    get<any>(`/api/orders/${id}`).then((o) => {
      setOrig(o)
      setToolType(o.tool_type)
      setToolNo(String(o.tool_no ?? ''))
      setRepeatNo(o.repeat_no ?? 0)
      setF(fromOrder(o))
      setDesc(o.description)
      setDescEdited(true)
      setMain(uploadFromOrder(o))
      setExtras((o.files?.extra ?? []).map((x: string) => ({ file_id: x, name: o.file_info?.[x]?.name ?? 'file' })))
    }).catch((e) => setError(e.message))
  }, [id])

  // the FMS jobs listed depend on the tool and the plant: a new order starts again when either changes

  // repeat started from the dimension search: ?repeat_of=<order id>
  useEffect(() => {
    const rid = params.get('repeat_of')
    if (!rid || editing) return
    get<any>(`/api/orders/${rid}`).then((o) => { if (o.tool_no != null) pickRepeat(o.tool_no, o.tool_type) }).catch((e) => setError(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Create PO from the Prepress FMS: the job's details, and the tool it asked for
  useEffect(() => {
    const fid = params.get('fms')
    if (!fid || editing) return
    get<FmsTool>(`/api/fms-tools/${fid}`).then((t) => {
      setFms(t)
      setToolType(t.tool_type)
      setMode('new')
      if (isPackaging(t.tool_type)) {
        set({
          plant: t.plant || 'kolkata', mis: t.mis ?? '', client: t.client ?? '', product: t.job_name ?? '',
          job_code: t.job_no ? (jobNumber(t.job_no) ? `${jobNumber(t.job_no)}-1` : t.job_no) : '', so_no: t.so_no ?? '', plan_date: t.plan_date ?? '', remarks: t.remarks ?? '',
        })
      }
    }).catch((e) => setError(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // a new order: the proposed number and sensible defaults
  useEffect(() => {
    if (editing || mode === 'repeat') return
    get<{ tool_no: number }>(`/api/orders/next-number?tool_type=${toolType}`).then((r) => {
      setToolNo(String(r.tool_no))
      setNextNo(String(r.tool_no))
      setNumberEdited(false)
    })
  }, [toolType, mode, editing])

  useEffect(() => {
    if (!lists.machine || f.machine || editing) return
    set({ machine: lists.machine[0], wood_size: lists.wood_size?.[0] ?? '', board: lists.board?.[0] ?? '' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.data])

  // several tools on one PO: new packaging tools only
  const canAdd = !editing && mode === 'new' && isPackaging(toolType)
  const drafts: Draft[] = list.map((d) => (d.key === active ? { key: active, f: toolFields(f), desc, descEdited, main, extras, copies } : d))
  const count = drafts.reduce((t, d) => t + d.copies, 0)
  const several = canAdd && count > 1
  /** The number a tool is expected to get (its first copy); the server gives the real one on saving. */
  const numberOf = (key: number) => {
    const from = drafts.slice(0, drafts.findIndex((d) => d.key === key)).reduce((t, d) => t + d.copies, 0)
    return several ? (nextNo ? String(Number(nextNo) + from) : '') : toolNo
  }
  const ownNo = numberOf(active)
  const descOf = (d: Draft) => (d.descEdited ? d.desc : composeDescription(toolType, numberOf(d.key), { ...f, ...d.f }))

  function openDraft(d: Draft, all: Draft[]) {
    setList(all)
    setActive(d.key)
    setF((x) => ({ ...x, ...d.f }))
    setDesc(d.desc); setDescEdited(d.descEdited); setMain(d.main); setExtras(d.extras); setCopies(d.copies)
  }
  function addTool(from?: Draft) {
    lastKey.current += 1
    const blank = { ...toolFields(EMPTY), machine: lists.machine?.[0] ?? '', wood_size: lists.wood_size?.[0] ?? '', board: lists.board?.[0] ?? '' }
    const d: Draft = from ? { ...from, key: lastKey.current, copies: 1 } : { key: lastKey.current, f: blank, desc: '', descEdited: false, main: null, extras: [], copies: 1 }
    const at = from ? drafts.findIndex((x) => x.key === from.key) + 1 : drafts.length
    openDraft(d, [...drafts.slice(0, at), d, ...drafts.slice(at)])
  }
  function removeTool(key: number) {
    const all = drafts.filter((d) => d.key !== key)
    if (key === active) openDraft(all[Math.max(0, drafts.findIndex((d) => d.key === key) - 1)], all)
    else setList(all)
  }
  function setHowMany(key: number, n: number) {
    const v = Math.max(1, Math.min(MAX_TOOLS, Math.trunc(n) || 1))
    if (key === active) setCopies(v)
    else setList(drafts.map((d) => (d.key === key ? { ...d, copies: v } : d)))
  }
  /** Back to one tool. False when the person keeps the tools already entered. */
  function dropOthers(): boolean {
    if (drafts.length > 1 && !confirm(`This removes the ${drafts.length} tools entered on this PO. Go on?`)) return false
    setList(drafts.filter((d) => d.key === active))
    setCopies(1)
    return true
  }

  const composed = useMemo(() => composeDescription(toolType, ownNo, f), [toolType, ownNo, f])
  useEffect(() => {
    if (!descEdited) setDesc(composed)
  }, [composed, descEdited])

  function switchType(t: string) {
    if (!dropOthers()) return
    setToolType(t)
    setMode('new')
    setRepeatOf(null)
    setMain(null)
    set({ vendor_id: '', width_cm: '', height_cm: '', pieces: '1', total_in: '', perforation_in: '' })
  }

  async function pickRepeat(dieNo: number, type = toolType, orderId?: string) {
    setError('')
    if (type === 'foil_work') { // a new PO filled in from the old one
      setMode('repeat')
      setCopyOf(orderId ?? null)
      return
    }
    if (!isPackaging(type)) { // the commercial form loads its own pre-fill
      setToolType(type)
      setMode('repeat')
      setRepeatOf(dieNo)
      return
    }
    try {
      const src = await get<any>(`/api/orders/repeat-source?tool_type=${type}&tool_no=${dieNo}`)
      setMode('repeat')
      setToolType(type)
      setRepeatOf(dieNo)
      setRepeatNo(src.next_repeat_no)
      setToolNo(String(dieNo))
      // a repeat goes where it is picked now, not where the last one went; the vendor is picked every time
      setF({ ...fromOrder(src), order_date: localToday(), plan_date: '', remarks: '', drop_off: dropOffAfter(src.plant, ''), vendor_id: '' })
      setDesc(src.description)
      setDescEdited(true)
      setMain(uploadFromOrder(src))
      setExtras([])
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function uploadMain(file: File) {
    setBusy('Measuring the PDF…')
    setError('')
    try {
      const fd = new FormData()
      fd.append('tool_type', toolType)
      fd.append('file', file)
      const r = await post<{ file_id: string; preview_id: string; measurement: Measurement }>('/api/measure', fd)
      setMain({ ...r, name: file.name })
      const m = r.measurement
      const s = (v: unknown) => (v == null ? '' : String(v))
      if (toolType === 'die') set({ total_in: s(m.total_in), perforation_in: s(m.perforation_in) })
      else set({ width_cm: s(m.width_cm), height_cm: s(m.height_cm), ...(toolType === 'foil_block' && m.pieces ? { pieces: s(m.pieces) } : {}) })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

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

  // live tentative value of every tool
  const figures = drafts.map((d) => ({ key: d.key, figures: figuresOf(toolType, d.f, byArea) }))
  const figKey = JSON.stringify([f.vendor_id, toolType, f.order_date, figures])
  useEffect(() => {
    let old = false
    const t = setTimeout(async () => {
      const got = await Promise.all(figures.map(async (x) => [x.key, !f.vendor_id || !x.figures ? null
        : await post<Estimate>('/api/measure/estimate', { vendor_id: f.vendor_id, tool_type: toolType, on: f.order_date, figures: x.figures }).catch(() => null)] as const))
      if (!old) setEsts(Object.fromEntries(got))
    }, 250)
    return () => { old = true; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [figKey])
  const est = ests[active] ?? null

  // the ERP type-ahead: picking a product (MIS) or a job card fills client, product, MIS and job code
  const misList = (v: string) => v.split(/[,&/]/).map((x) => x.trim()).filter(Boolean)
  function pickMis(h: ErpHit) {
    const mis = misList(f.mis)
    mis.pop() // the part being typed
    if (h.mis && !mis.includes(h.mis)) mis.push(h.mis)
    const near = h.job_no && h.job_date && f.order_date && days(h.job_date, f.order_date) <= 90
    set({
      mis: mis.join(', '), client: h.client ?? f.client, product: h.product ?? f.product,
      job_code: f.job_code || (toolType !== 'die' && near ? `${jobNumber(h.job_no!)}-1` : ''),
    })
  }
  function pickJob(h: ErpHit) {
    const content = /^\s*J?0*\d{1,6}-(\d{1,2})\s*$/i.exec(jobTyping)?.[1] ?? '1'
    const code = `${jobNumber(h.job_no!)}-${content}`
    const codes = withJob(f.job_code, code)
    const mis = misList(f.mis)
    if (h.mis && !mis.includes(h.mis)) { mis.push(h.mis); misOfJob.current.set(code, h.mis) }
    setJobTyping('')
    // the first job names the client and product; more jobs only fill them while empty
    const first = codes.length === 1
    set({
      job_code: codes.join(', '), mis: mis.join(', '),
      client: first ? h.client ?? f.client : f.client || h.client || '', product: first ? h.product ?? f.product : f.product || h.product || '',
    })
  }

  function addJob(code: string) {
    const before = jobList(f.job_code)
    const codes = withJob(f.job_code, code)
    set({ job_code: codes.join(', ') })
    setJobTyping('')
    // typed, not picked: the MIS number, client and product still come from the ERP
    for (const c of codes.filter((x) => !before.includes(x))) {
      findJob(c, f.plant, f.order_date).then((h) => {
        if (!h) return
        setF((x) => {
          if (!jobList(x.job_code).includes(c)) return x // taken off meanwhile
          const mis = misList(x.mis)
          if (h.mis && !mis.includes(h.mis)) { mis.push(h.mis); misOfJob.current.set(c, h.mis) }
          return { ...x, mis: mis.join(', '), client: x.client.trim() || (h.client ?? ''), product: x.product.trim() || (h.product ?? '') }
        })
      })
    }
  }
  function removeJob(code: string) {
    const mis = misOfJob.current.get(code)
    misOfJob.current.delete(code)
    set({ job_code: jobList(f.job_code).filter((c) => c !== code).join(', '), ...(mis ? { mis: misList(f.mis).filter((m) => m !== mis).join(', ') } : {}) })
  }

  async function save() {
    setError('')
    const isDie = toolType === 'die'
    const shared = {
      tool_type: toolType,
      plant: f.plant, drop_off: f.drop_off || null, order_date: f.order_date, vendor_id: f.vendor_id, plan_date: f.plan_date || null,
      mis_numbers: f.mis ? [f.mis] : [], job_code: jobList(f.job_code)[0] ?? '', more_job_codes: jobList(f.job_code).slice(1), so_no: f.so_no, client: f.client, product: f.product,
      fms_tool_id: !editing && fms && keepsFmsJob(fms.job_no, f.job_code) ? fms.id : null,
    }
    /** A tool's own part of the order. */
    const own = (d: Draft) => ({
      remarks: d.f.remarks, ups: num(d.f.ups), ups_mixed: d.f.ups_mixed,
      dimension_mm: isDie && d.f.l && d.f.b ? { l: num(d.f.l), b: num(d.f.b), h: num(d.f.h) } : null,
      spec: isDie
        ? { board: d.f.board, machine: d.f.machine, wood_size: d.f.wood_size, pertinax: d.f.pertinax, nick: d.f.nick, emboss: d.f.emboss, attached: d.f.attached,
            ...(byArea ? { sq_inch: d.f.sq_inch } : {}) }
        : { attached: d.f.attached, width_cm: d.f.width_cm, height_cm: d.f.height_cm,
            ...(toolType === 'foil_block' ? { pieces: d.f.pieces, thickness: d.f.thickness, metal: d.f.metal } : {}) },
      description: descOf(d), main_pdf: d.main?.file_id ?? null, extra_files: d.extras.map((x) => x.file_id),
      figures: isDie ? { total_in: d.f.total_in, perforation_in: d.f.perforation_in || 0 } : {},
    })
    const body = several
      // the number written in a die's description is replaced by the one it gets
      ? { shared, tools: drafts.map((d) => ({ ...own(d), copies: d.copies, tool_no: num(/^DIE_(\d+)/i.exec(descOf(d))?.[1]) || null })) }
      : { ...shared, ...own({ ...drafts.find((d) => d.key === active)!, desc, descEdited: true }),
          repeat_of: mode === 'repeat' && !editing ? repeatOf : null, tool_no: num(toolNo), number_edited: numberEdited }
    setBusy('Saving…')
    try {
      const o = editing ? await put<any>(`/api/orders/${id}`, body) : several ? (await post<{ orders: any[] }>('/api/orders/set', body)).orders[0] : await post<any>('/api/orders', body)
      qc.invalidateQueries({ queryKey: ['orders'] })
      qc.invalidateQueries({ queryKey: ['order', o.id] })
      nav(`/orders/${o.id}`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  // a plant with one drop-off location fills it in; a plant change clears one the new plant does not have
  useEffect(() => {
    const d = dropOffAfter(f.plant, f.drop_off)
    if (d !== f.drop_off) set({ drop_off: d })
  }, [f.plant]) // eslint-disable-line react-hooks/exhaustive-deps

  const m = main?.measurement
  const isDie = toolType === 'die'
  /** What a tool still needs before saving. */
  const toolMissing = (d: Draft) => [
    !d.main && !orig?.legacy && 'main PDF',
    descOf(d).trim().length < 3 && 'description',
    isDie && !byArea && !d.f.total_in && d.main && 'rule length',
    !isDie && (!d.f.width_cm || !d.f.height_cm) && d.main && 'size',
  ].filter(Boolean) as string[]
  const missing = [
    !f.vendor_id && 'vendor', !f.order_date && 'order date',
    dropOffsFor(f.plant).length > 1 && !f.drop_off && !(editing && orig && !orig.drop_off) && 'drop-off location',
    ...drafts.flatMap((d, i) => toolMissing(d).map((x) => (drafts.length > 1 ? `${x} of tool ${i + 1}` : x))),
    several && count > MAX_TOOLS && `at most ${MAX_TOOLS} tools on one PO (now ${count})`,
    jobTyping.trim() && `job ${jobTyping.trim()}: press Enter to add it, or clear it`,
  ].filter(Boolean) as string[]

  const sel = (key: keyof Form, list: string[] | undefined, label: string, show: (x: string) => string = (x) => x) => (
    <div>
      <label className="label">{label}</label>
      <select className="input" value={f[key] as string} onChange={(e) => set({ [key]: e.target.value } as Partial<Form>)}>
        <option value="">—</option>
        {[...new Set([...(list ?? []), ...(f[key] ? [f[key] as string] : [])])].map((x) => <option key={x} value={x}>{show(x)}</option>)}
      </select>
    </div>
  )
  const txt = (key: keyof Form, label: string, props: Record<string, unknown> = {}, required = false) => (
    <div>
      <label className="label">{label}{required && <Star />}</label>
      <input className="input" value={f[key] as string} onChange={(e) => set({ [key]: e.target.value } as Partial<Form>)} {...props} />
    </div>
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-2 sm:gap-3">
        <Link to={editing ? `/orders/${id}` : '/'} className="text-brand-600 hover:underline">← Back</Link>
        <h1 className="text-lg font-semibold">
          {editing ? `Edit ${orig ? TOOL_LABEL[orig.tool_type] + ' ' + toolNumber(orig) : ''}` : 'New order'}
        </h1>
      </div>

      {fms && !editing && (
        <div className="card border-l-4 border-brand-600 text-sm">
          <b>Prepress FMS:</b> {TOOL_LABEL[fms.tool_type]} for {fms.job_no ? <>job <b>{fms.job_no}</b></> : fms.so_no ? (/^UN-/i.test(fms.so_no) ? <>unordered job <b>{fms.so_no}</b> (not in the ERP yet)</> : <>sales order <b>{fms.so_no}</b> (no job card yet)</>) : 'a job with no number'}{fms.client ? ` · ${fms.client}` : ''}{fms.job_name ? ` · ${fms.job_name}` : ''}
          {fms.plan_date ? ` · plan ${ddmmyyyy(fms.plan_date)}` : ''}
          <div className="text-xs text-slate-500">Saving this order marks the tool Ordered in the FMS, as long as its job number stays on the order; it shows Received there once the order is received.</div>
        </div>
      )}

      {!editing && (
        <div className="card flex flex-wrap items-center gap-4">
          {TYPE_GROUPS.map(([group, types]) => (
            <div key={group} className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-xs uppercase text-slate-500">{group}</span>
              {types.map((k) => (
                <button key={k} className={toolType === k ? 'btn-primary' : 'btn-ghost'} disabled={!!fms && k !== toolType}
                  title={fms && k !== toolType ? 'The Prepress FMS asked for this tool type' : undefined} onClick={() => switchType(k)}>{TOOL_LABEL[k]}</button>
              ))}
            </div>
          ))}
          {canRepeat(toolType) && (
            <div className="flex gap-1 sm:border-l sm:pl-4">
              <button className={mode === 'new' ? 'btn-primary' : 'btn-ghost'} onClick={() => {
                if (mode === 'new' || !dropOthers()) return
                setMode('new'); setRepeatOf(null); setCopyOf(null); setRepeatNo(0); setDescEdited(false); setMain(null)
                setF({ ...EMPTY, machine: f.machine, wood_size: f.wood_size, board: f.board }); setJobTyping('')
              }}>New {isDie ? 'die' : 'order'}</button>
              <button className={mode === 'repeat' ? 'btn-primary' : 'btn-ghost'} onClick={() => { if (!dropOthers()) return; setMode('repeat'); setRepeatOf(null); setCopyOf(null) }}>Repeat</button>
            </div>
          )}
        </div>
      )}

      {mode === 'repeat' && !editing && repeatOf == null && copyOf == null && <RepeatPicker key={toolType} toolType={toolType} onPick={(n, oid) => pickRepeat(n, toolType, oid)} />}

      {editing && !orig && !error && <p className="text-slate-500">Loading…</p>}
      {!isPackaging(toolType) && (!editing || orig) && (mode === 'new' || repeatOf != null || copyOf != null || editing) && (!params.get('fms') || fms) && (
        <OtherOrderForm key={`${toolType}-${repeatOf ?? copyOf ?? 'new'}`} toolType={toolType} id={id} orig={orig ?? undefined}
          repeatOf={mode === 'repeat' && !editing ? repeatOf : null} copyFrom={!editing ? copyOf : null} fms={editing ? null : fms}
          onChangeRepeat={() => { setRepeatOf(null); setCopyOf(null); setMode('repeat') }} />
      )}

      {isPackaging(toolType) && (!editing || orig) && (mode === 'new' || repeatOf != null || editing) && (
        <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
          <div className="space-y-4">
            <div className="card grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
              <div>
                <label className="label">{isDie ? 'Die number' : 'Order number'}</label>
                {mode === 'repeat' || repeatNo > 0 ? (
                  <div className="py-1.5 font-semibold">{toolNo} (RPT {repeatNo})
                    {!editing && <button className="ml-2 text-xs text-brand-600 hover:underline" onClick={() => setRepeatOf(null)}>change</button>}
                  </div>
                ) : several ? (
                  <div className="py-1.5 font-semibold">{nextNo ? `${nextNo} to ${Number(nextNo) + count - 1}` : 'next numbers'}
                    <p className="text-xs font-normal text-slate-500">Each tool gets its own number on saving</p></div>
                ) : (
                  <input className="input font-semibold" value={toolNo} inputMode="numeric"
                    onChange={(e) => { setToolNo(e.target.value.replace(/\D/g, '')); setNumberEdited(true) }} />
                )}
                {numberEdited && !editing && !several && <p className="text-xs text-amber-700">Typed by hand; must not be in use</p>}
              </div>
              {sel('plant', lists.plant, 'Plant', plantName)}
              <DropOffSelect plant={f.plant} value={f.drop_off} onChange={(v) => set({ drop_off: v })} />
              {txt('order_date', 'Order date', { type: 'date' }, true)}
              {txt('plan_date', 'Plan date', { type: 'date' })}
              <div className="sm:col-span-2">
                <label className="label">Vendor<Star /></label>
                <select className="input" value={f.vendor_id} onChange={(e) => set({ vendor_id: e.target.value })}>
                  <option value="">—</option>
                  {choices.map((v) => <option key={v.id} value={v.id}>{v.name}{v.rate_cards.includes(toolType) ? '' : ' (no rate card)'}</option>)}
                </select>
              </div>
              <ErpSearchInput field="mis" label="MIS numbers" placeholder="12345, 12346" plant={f.plant} date={f.order_date}
                value={f.mis} onChange={(v) => set({ mis: v })} onPick={pickMis} />
              <JobsBox toolType={toolType} plant={f.plant} date={f.order_date} orderId={id} label="Job codes" placeholder="1234-1"
                value={f.job_code} typing={jobTyping} onTyping={setJobTyping} onPick={pickJob} onAdd={addJob} onRemove={removeJob} />
              {txt('so_no', 'Sales order / unordered no. (if no job card yet)', { placeholder: 'SL01234_26_27 or UN-004300' })}
              <ClientInput plant={f.plant} value={f.client} onChange={(v) => set({ client: v })} />
              <div className="sm:col-span-2">
                <ProductInput plant={f.plant} client={f.client} value={f.product} onChange={(v) => set({ product: v })}
                  onPick={(p) => { if (p.mis && !f.mis.split(/[\s,&/]+/).includes(p.mis)) set({ mis: f.mis.trim() ? `${f.mis}, ${p.mis}` : p.mis }) }} />
              </div>
            </div>

            {editing && orig?.po_group && (
              <p className="rounded bg-blue-50 p-2 text-sm text-blue-900">
                This tool is on PO {orig.po_group.no} with others. A change to the vendor, plant, drop-off or dates applies to every tool on that PO; anything else changes only this tool.
              </p>
            )}

            {canAdd && (
              <div className="card space-y-2">
                <h2 className="font-semibold">Tools on this PO{several ? ` (${count})` : ''}</h2>
                <ul className="space-y-2">
                  {drafts.map((d, i) => {
                    const e = ests[d.key]
                    const need = toolMissing(d)
                    const on = d.key === active
                    return (
                      <li key={d.key} className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border p-2 ${on ? 'border-brand-600 bg-brand-600/5' : 'border-slate-200'}`}>
                        <div className="min-w-0 flex-1 basis-48">
                          <span className="font-semibold">Tool {i + 1}</span>
                          {several && numberOf(d.key) && <span className="ml-2 text-sm">no. {numberOf(d.key)}{d.copies > 1 ? ` to ${Number(numberOf(d.key)) + d.copies - 1}` : ''}</span>}
                          {on && drafts.length > 1 && <span className="ml-2 text-xs text-brand-600">open below</span>}
                          <div className="break-words text-xs text-slate-500">{toolSummary(toolType, d.f) || 'No details yet'}{d.main ? ` · ${d.main.name}` : ''}</div>
                          {drafts.length > 1 && need.length > 0 && <div className="text-xs text-amber-700">Needs {need.join(', ')}</div>}
                        </div>
                        <label className="flex items-center gap-1 text-sm">How many
                          <input className="input w-16" type="number" min={1} max={MAX_TOOLS} value={d.copies} aria-label={`How many of tool ${i + 1}`}
                            onChange={(ev) => setHowMany(d.key, Number(ev.target.value))} />
                        </label>
                        <span className="w-24 text-right text-sm">{e?.available ? inr((e.total ?? 0) * d.copies) : '—'}</span>
                        <span className="flex gap-1">
                          {!on && <button className="btn-ghost" disabled={!!busy} onClick={() => openDraft(d, drafts)}>Edit</button>}
                          <button className="btn-ghost" disabled={!!busy} onClick={() => addTool(d)}>Copy</button>
                          {drafts.length > 1 && <button className="btn-ghost text-red-700" disabled={!!busy} onClick={() => removeTool(d.key)}>Remove</button>}
                        </span>
                      </li>
                    )
                  })}
                </ul>
                <button className="btn-ghost" disabled={!!busy} onClick={() => addTool()}>+ Add another tool</button>
                {several && <p className="text-xs text-slate-500">One PO for all {count} tools. Vendor, plant, dates and job above are the same for each; everything below is only for tool {drafts.findIndex((d) => d.key === active) + 1}.</p>}
              </div>
            )}

            {isDie ? (
              <div className="card grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="label">Job dimension L × B × H <UnitPicker value={dimUnit} onChange={setDimUnit} /></label>
                  <div className="flex gap-1">
                    {(['l', 'b', 'h'] as const).map((k) => (
                      <UnitInput key={k} box="flex-1" placeholder={k.toUpperCase()} value={f[k]} base="mm" unit={dimUnit} hint={false}
                        onChange={(v) => set({ [k]: v })} />
                    ))}
                  </div>
                  {dimUnit !== 'mm' && f.l && f.b && <p className="text-xs text-slate-500">= {[f.l, f.b, f.h].filter(Boolean).join(' × ')} mm</p>}
                </div>
                {sel('board', lists.board, 'Board GSM and type')}
                {sel('machine', lists.machine, 'Machine')}
                {sel('wood_size', lists.wood_size, 'Wood size')}
                {sel('pertinax', lists.pertinax, 'Pertinax')}
                {sel('nick', lists.nick, 'Nick')}
                {sel('emboss', lists.emboss, 'Emboss')}
                <div className="flex items-end gap-2">
                  <div className="w-20">{txt('ups', 'Ups', { inputMode: 'numeric' })}</div>
                  <label className="mb-2 flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={f.ups_mixed} onChange={(e) => set({ ups_mixed: e.target.checked })} /> Mixed
                  </label>
                </div>
                {sel('attached', lists.attached, 'Attached file')}
                {byArea && (
                  <div>
                    <label className="label">Area <UnitPicker units={AREAS} value={areaUnit} onChange={setAreaUnit} /></label>
                    <UnitInput value={f.sq_inch} base="sq in" unit={areaUnit} placeholder="for the value" onChange={(v) => set({ sq_inch: v })} />
                    <p className="text-xs text-slate-500">This vendor charges by the square inch.</p>
                  </div>
                )}
              </div>
            ) : (
              <div className="card grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
                {(['width_cm', 'height_cm'] as const).map((k) => (
                  <div key={k}>
                    <label className="label">{toolType === 'foil_block' ? 'Block' : 'Artwork'} {k === 'width_cm' ? 'width' : 'height'}
                      <UnitPicker value={sizeUnit} onChange={setSizeUnit} />{!!main && <Star />}</label>
                    <UnitInput value={f[k]} base="cm" unit={sizeUnit} onChange={(v) => set({ [k]: v })} />
                  </div>
                ))}
                {toolType === 'foil_block' && <>
                  {txt('pieces', 'Pieces', { inputMode: 'numeric' })}
                  {sel('thickness', lists.block_thickness, 'Thickness')}
                  {sel('metal', lists.metal, 'Metal')}
                </>}
                <div className="flex items-end gap-2">
                  <div className="w-20">{txt('ups', 'Ups', { inputMode: 'numeric' })}</div>
                  <label className="mb-2 flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={f.ups_mixed} onChange={(e) => set({ ups_mixed: e.target.checked })} /> Mixed
                  </label>
                </div>
                {sel('attached', lists.attached, 'Attached file')}
                <p className="col-span-full text-xs text-slate-500">
                  Size before the vendor's border; filled from the PDF, correct it if needed.
                </p>
              </div>
            )}

            <div className="card space-y-2">
              <label className="label">Description (on the PO and in the register)<Star /></label>
              <textarea className="input font-mono text-xs" rows={2} value={desc}
                onChange={(e) => { setDesc(e.target.value); setDescEdited(true) }} />
              {descEdited && desc !== composed && (
                <button className="text-xs text-brand-600 hover:underline" onClick={() => setDescEdited(false)}>
                  Rebuild from the fields: <span className="font-mono">{composed}</span>
                </button>
              )}
              {txt('remarks', 'Remarks')}
            </div>
          </div>

          <div className="space-y-4">
            <div className="card space-y-2">
              <h2 className="font-semibold">{isDie ? 'Keyline PDF' : 'Artwork PDF'}{!orig?.legacy && <Star />}</h2>
              <input type="file" accept="application/pdf" disabled={!!busy}
                onChange={(e) => e.target.files?.[0] && uploadMain(e.target.files[0])} />
              {main && <p className="text-xs text-slate-600">{main.name}{m ? ` · measured by ${m.method}` : ''}</p>}
              {main?.preview_id && <img src={href(`/api/files/${main.preview_id}`)} alt="PDF preview" className="max-h-72 w-full rounded border object-contain" />}
              {m?.warnings?.map((w: string) => <p key={w} className="rounded bg-amber-50 p-2 text-xs text-amber-800">{w}</p>)}
              {m?.method === 'manual' && <p className="rounded bg-amber-50 p-2 text-xs text-amber-800">The PDF could not be measured. Type the figures below.</p>}
              {main && isDie && (
                <div className="grid grid-cols-2 gap-2">
                  {(['total_in', 'perforation_in'] as const).map((k) => (
                    <div key={k}>
                      <label className="label">{k === 'total_in' ? 'Total rule' : 'Of which perforation'}
                        <UnitPicker value={ruleUnit} onChange={setRuleUnit} />{k === 'total_in' && !byArea && <Star />}</label>
                      <UnitInput value={f[k]} base="in" unit={ruleUnit} onChange={(v) => set({ [k]: v })} />
                    </div>
                  ))}
                  {m && (String(m.total_in) !== f.total_in || String(m.perforation_in) !== f.perforation_in) && (
                    <p className="col-span-2 text-xs text-amber-700">Corrected; the PDF measured {showSize(m.total_in, 'in', ruleUnit)}, {showSize(m.perforation_in, 'in', ruleUnit)} perforation. Both are kept.</p>
                  )}
                </div>
              )}
              <div className="border-t pt-2">
                <label className="label">Extra files (optional, e.g. MFG)</label>
                <input type="file" disabled={!!busy} onChange={(e) => { if (e.target.files?.[0]) uploadExtra(e.target.files[0]); e.target.value = '' }} />
                {extras.map((x) => (
                  <div key={x.file_id} className="flex items-center gap-2 text-xs">
                    {x.name}
                    <button className="text-red-600 hover:underline" onClick={() => setExtras(extras.filter((y) => y.file_id !== x.file_id))}>remove</button>
                  </div>
                ))}
              </div>
            </div>

            <div className="card space-y-1">
              <h2 className="font-semibold">Tentative value{several ? ` · tool ${drafts.findIndex((d) => d.key === active) + 1}, each` : ''}</h2>
              {!est && <p className="text-sm text-slate-500">{byArea ? 'Shown once the area is typed.' : 'Shown once the PDF is measured and a vendor is chosen.'}</p>}
              {est && (est.available ? (
                <table className="tbl"><tbody>
                  {est.lines.map((l) => (
                    <tr key={l.label}>
                      <td>{l.label}<div className="text-xs text-slate-500">{l.qty} {l.unit} × {inr(l.rate)}{alsoIn(l.qty, l.unit, byArea ? areaUnit : isDie ? ruleUnit : squared(sizeUnit))}</div></td>
                      <td className="text-right">{inr(l.amount)}</td>
                    </tr>
                  ))}
                  <tr className="font-semibold"><td>Total before GST</td><td className="text-right">{inr(est.total)}</td></tr>
                </tbody></table>
              ) : <p className="text-sm text-red-600">No tentative value</p>)}
              {several && drafts.every((d) => ests[d.key]?.available) && (
                <p className="border-t pt-1 text-right font-semibold">All {count} tools: {inr(drafts.reduce((t, d) => t + (ests[d.key]!.total ?? 0) * d.copies, 0))}</p>
              )}
              {est?.warnings.map((w) => <p key={w} className="rounded bg-amber-50 p-2 text-xs text-amber-800">{w}</p>)}
            </div>

            <div className="card space-y-2">
              {missing.length > 0 && <p className="text-sm text-slate-500">Still needed: {missing.join(', ')}</p>}
              <p className="text-xs text-slate-500"><Star /> must be filled before saving</p>
              {error && <p className="rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>}
              <button className="btn-primary w-full" disabled={!!busy || missing.length > 0} onClick={save}>
                {busy || (editing ? 'Save changes' : several ? `Save ${count} tools on one PO` : 'Save order')}
              </button>
            </div>
          </div>
        </div>
      )}
      {error && ((mode === 'repeat' && repeatOf == null) || (params.get('fms') && !fms)) && <p className="text-red-600">{error}</p>}
    </div>
  )
}

/** Repeat: find the die or block by number, MIS, job code or any word, then pick it. */
export function RepeatPicker({ toolType, onPick }: { toolType: string; onPick: (dieNo: number, orderId: string) => void }) {
  const foil = toolType === 'foil_work' // foil POs are numbered per year: pick the PO itself
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Hit[]>([])
  useEffect(() => {
    if (!q.trim()) return setHits([])
    const t = setTimeout(() => {
      get<{ rows: Hit[] }>(`/api/orders?tool_type=${toolType}&page_size=15&q=${encodeURIComponent(q.trim())}`)
        .then((r) => setHits(r.rows)).catch(() => setHits([]))
    }, 250)
    return () => clearTimeout(t)
  }, [q, toolType])
  return (
    <div className="card space-y-2">
      <label className="label">{foil ? 'Which foil job work PO is ordered again? Type its PO number, job number or a word of the job name. It gets a new PO number.'
        : `Which ${TOOL_LABEL[toolType].toLowerCase()} is being repeated? Type its number, ${isPackaging(toolType) ? 'MIS number, ' : ''}job number or a word of the name`}</label>
      <input className="input max-w-lg" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="1234" />
      {hits.length > 0 && (
        <table className="tbl"><tbody>
          {hits.filter((h, i) => h.tool_no != null && (foil || hits.findIndex((x) => x.tool_no === h.tool_no) === i)).map((h) => (
            <tr key={h.id}>
              <td className="whitespace-nowrap font-semibold">{foil ? h.order_code : toolNumber(h)}</td>
              <td className="text-xs">{h.description}</td>
              <td><button className="btn-ghost" onClick={() => onPick(h.tool_no!, h.id)}>{foil ? 'Order again' : `Repeat ${h.tool_no}`}</button></td>
            </tr>
          ))}
        </tbody></table>
      )}
      {q.trim() && hits.length === 0 && <p className="text-xs text-slate-500">No {TOOL_LABEL[toolType].toLowerCase()} found</p>}
      <p className="text-xs text-slate-500">The order page has a Repeat button too{toolType === 'die' ? ', and so does the dimension search on the Register page' : ''}.</p>
    </div>
  )
}

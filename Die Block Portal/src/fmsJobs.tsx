import { useQuery } from '@tanstack/react-query'
import { get } from './api'
import { ErpSearchInput, expandJobRange, jobList, jobNumber, type ErpHit } from './erp'

/** A Prepress FMS job a PO can be for (GET /api/fms-tools). */
export type FmsJob = {
  id: string; tool_type: string; plant: string; job_no: string | null; so_no: string | null; client: string | null
  job_name: string | null; mis: string | null; plan_date: string | null
  on_this_po: boolean; from_create_po: boolean; other_pos: string[]
}

export const fmsJobName = (j: Pick<FmsJob, 'job_no' | 'so_no'>) =>
  j.job_no ? `Job ${j.job_no}` : j.so_no ? `${/^UN-/i.test(j.so_no) ? 'Unordered' : 'SO'} ${j.so_no}` : '(no number)'

/** What the Prepress FMS has for each chosen job number (GET /api/fms-tools/match). */
type FmsMatch = {
  code: string
  tools: { id: string; job_no: string; job_name: string | null; client: string | null; from_create_po: boolean; other_pos: string[] }[]
}

/**
 * The job number box. A job picked from the ERP list (or typed, then Enter)
 * moves below the box, each with an x to take it off, and the box is empty for
 * the next one. Each job says what the Prepress FMS will do: a job needing this
 * tool shows Ordered there once the PO is saved; a job already on another PO
 * keeps that PO. value: the chosen jobs, comma separated; typing: the box's text.
 */
export function JobsBox({ toolType, plant, date, orderId, label, placeholder, value, typing, onTyping, onPick, onAdd, onRemove }: {
  toolType: string; plant: string; date: string; orderId?: string; label: string; placeholder: string
  value: string; typing: string; onTyping: (v: string) => void
  onPick: (h: ErpHit) => void; onAdd: (code: string) => void; onRemove: (code: string) => void
}) {
  const codes = jobList(value)
  const key = codes.join(',')
  const match = useQuery({
    queryKey: ['fms-match', toolType, plant, date, key, orderId ?? ''],
    enabled: key.length > 0,
    placeholderData: (old: FmsMatch[] | undefined) => old,
    queryFn: () => get<FmsMatch[]>(`/api/fms-tools/match?tool_type=${toolType}&plant=${encodeURIComponent(plant)}&date=${date}&jobs=${encodeURIComponent(key)}${orderId ? `&order=${orderId}` : ''}`),
  })
  const found = new Map((match.data ?? []).map((m) => [m.code, m.tools]))
  const anyInFms = codes.some((c) => found.get(c)?.length)
  const typed = typing.trim()
  const range = expandJobRange(typed)

  function change(v: string) {
    const cut = v.lastIndexOf(',')
    if (cut < 0) return onTyping(v)
    // a comma (typed or pasted) also ends a job number
    if (v.slice(0, cut).trim()) onAdd(v.slice(0, cut))
    onTyping(v.slice(cut + 1).trimStart())
  }
  function enter(hits: ErpHit[]) {
    if (!typed) return
    if (range.length > 1) return onAdd(typed)
    const same = hits.filter((h) => h.job_no && jobNumber(h.job_no) === jobNumber(typed))
    if (same.length === 1) onPick(same[0])
    else onAdd(typed)
  }
  function note(code: string): [string, string] | null {
    const tools = found.get(code)
    if (!tools) return null
    if (tools.some((t) => !t.other_pos.length)) return ['Will show Ordered in the FMS', 'text-emerald-700']
    if (tools.length) return [`Already on PO ${[...new Set(tools.flatMap((t) => t.other_pos))].join(', ')}, stays there`, 'text-amber-700']
    return anyInFms ? ['Not needing this tool in the FMS', 'text-slate-500'] : null
  }
  return (
    <ErpSearchInput field="job" label={label} placeholder={codes.length ? 'Add another job' : placeholder} plant={plant} date={date}
      value={typing} onChange={change} onPick={onPick} onEnter={enter}>
      {typed && (
        <button type="button" className="mt-1 text-xs text-brand-600 underline" onClick={() => onAdd(typed)}>{range.length > 1 ? `Add ${range.length} jobs: ${range[0]} to ${range[range.length - 1]}` : `Add ${typed} as typed`}</button>
      )}
      {codes.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {codes.map((c) => {
            const n = note(c)
            return (
              <li key={c} className="flex items-center justify-between gap-2 rounded-md border border-slate-300 bg-slate-50 py-1 pl-2 pr-1 text-sm">
                <span className="min-w-0">
                  <span className="block break-words font-semibold">{c}</span>
                  {n && <span className={`block text-xs ${n[1]}`}>{n[0]}</span>}
                </span>
                <button type="button" aria-label={`Remove job ${c}`} title="Remove this job"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-lg leading-none text-slate-500 hover:bg-red-100 hover:text-red-700"
                  onClick={() => onRemove(c)}>×</button>
              </li>
            )
          })}
        </ul>
      )}
    </ErpSearchInput>
  )
}

/** A new order keeps its Create PO link while that job's number is still chosen (a job with no number: always). */
export const keepsFmsJob = (jobNo: string | null | undefined, value: string) =>
  !jobNo || !jobNumber(jobNo) || jobList(value).some((c) => jobNumber(c) === jobNumber(jobNo))

/** The order page: the Prepress FMS jobs whose tooling status follows this order. */
export function FmsJobsOnOrder({ orderId }: { orderId: string }) {
  const jobs = useQuery({ queryKey: ['fms-jobs-of', orderId], queryFn: () => get<FmsJob[]>(`/api/fms-tools?order=${orderId}`) })
  const mine = (jobs.data ?? []).filter((j) => j.on_this_po)
  if (!mine.length) return null
  return (
    <span>
      {mine.map((j, i) => (
        <span key={j.id}>{i > 0 && ', '}{fmsJobName(j)}{j.from_create_po ? ' (Create PO)' : ''}</span>
      ))}
      <span className="block text-xs text-slate-500">Their tooling status in the FMS follows this order</span>
    </span>
  )
}

import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ddmmyyyy, get, plantName, TOOL_LABEL } from './api'

/** A Prepress FMS job a PO can be for (GET /api/fms-tools). */
export type FmsJob = {
  id: string; tool_type: string; plant: string; job_no: string | null; so_no: string | null; client: string | null
  job_name: string | null; mis: string | null; plan_date: string | null
  on_this_po: boolean; from_create_po: boolean; other_pos: string[]
}

export const fmsJobName = (j: Pick<FmsJob, 'job_no' | 'so_no'>) =>
  j.job_no ? `Job ${j.job_no}` : j.so_no ? `${/^UN-/i.test(j.so_no) ? 'Unordered' : 'SO'} ${j.so_no}` : '(no number)'

const SHOWN = 40

/**
 * The other Prepress FMS jobs this PO is for. Ticked jobs show Ordered in the
 * FMS once the PO is saved, and Received with it. Only jobs whose tool the FMS
 * marks Required are listed; a job already on another PO cannot be ticked.
 * fromFms: the job of the Create PO this form came from (always on the PO).
 */
export function FmsJobsPicker({ toolType, plant, orderId, fromFms, value, onChange }: {
  toolType: string; plant: string; orderId?: string; fromFms?: string | null; value: string[]; onChange: (ids: string[]) => void
}) {
  const [q, setQ] = useState('')
  const jobs = useQuery({
    queryKey: ['fms-jobs', toolType, plant, orderId ?? ''],
    queryFn: () => get<FmsJob[]>(`/api/fms-tools?tool_type=${toolType}&plant=${encodeURIComponent(plant)}${orderId ? `&order=${orderId}` : ''}`),
  })
  const label = (TOOL_LABEL[toolType] ?? toolType).toLowerCase()
  const all = useMemo(() => (jobs.data ?? []).filter((j) => j.id !== fromFms && !j.from_create_po), [jobs.data, fromFms])
  const picked = all.filter((j) => value.includes(j.id))
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const rest = all.filter((j) => !value.includes(j.id))
    .filter((j) => words.every((w) => [j.job_no, j.so_no, j.client, j.job_name, j.mis].some((x) => String(x ?? '').toLowerCase().includes(w))))
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])

  const row = (j: FmsJob) => {
    const blocked = j.other_pos.length > 0 && !value.includes(j.id)
    return (
      <label key={j.id} className={`flex items-start gap-2 rounded px-1 py-0.5 text-sm ${blocked ? 'text-slate-400' : 'hover:bg-slate-50'}`}
        title={blocked ? `Already on PO ${j.other_pos.join(', ')}: it keeps that PO` : undefined}>
        <input type="checkbox" className="mt-1" checked={value.includes(j.id)} disabled={blocked} onChange={() => toggle(j.id)} />
        <span>
          <b>{fmsJobName(j)}</b>{j.client ? ` · ${j.client}` : ''}{j.job_name ? ` · ${j.job_name}` : ''}
          <span className="text-xs text-slate-500">{j.mis ? ` · MIS ${j.mis}` : ''}{j.plan_date ? ` · plan ${ddmmyyyy(j.plan_date)}` : ''}</span>
          {blocked && <span className="ml-1 text-xs text-amber-700">already on PO {j.other_pos.join(', ')}</span>}
        </span>
      </label>
    )
  }

  return (
    <div className="card space-y-2">
      <div>
        <h2 className="font-semibold">Prepress FMS jobs on this PO</h2>
        <p className="text-xs text-slate-500">
          Tick every other job this {label} is for. Each ticked job shows Ordered in the Prepress FMS once the PO is saved, and Received when the PO is received.
          Only {plantName(plant)} jobs where the FMS marks the {label} Required are listed.
        </p>
      </div>
      {jobs.error && <p className="text-sm text-red-600">{(jobs.error as Error).message}</p>}
      {picked.length > 0 && <div className="space-y-0.5 rounded border border-blue-200 bg-blue-50/50 p-1">{picked.map(row)}</div>}
      {all.length > picked.length && (
        <>
          <input className="input" placeholder="Find a job: number, client, job name or MIS" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="max-h-72 space-y-0.5 overflow-y-auto">
            {rest.slice(0, SHOWN).map(row)}
            {rest.length > SHOWN && <p className="text-xs text-slate-500">{rest.length - SHOWN} more: type to narrow the list.</p>}
            {rest.length === 0 && <p className="text-xs text-slate-500">No job matches.</p>}
          </div>
        </>
      )}
      {jobs.isSuccess && all.length === 0 && <p className="text-sm text-slate-500">No other {plantName(plant)} job needs a {label} in the Prepress FMS now.</p>}
    </div>
  )
}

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

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { get, TOOL_LABEL } from './api'

/** A Prepress FMS job a PO can be for (GET /api/fms-tools). */
export type FmsJob = {
  id: string; tool_type: string; plant: string; job_no: string | null; so_no: string | null; client: string | null
  job_name: string | null; mis: string | null; plan_date: string | null
  on_this_po: boolean; from_create_po: boolean; other_pos: string[]
}

export const fmsJobName = (j: Pick<FmsJob, 'job_no' | 'so_no'>) =>
  j.job_no ? `Job ${j.job_no}` : j.so_no ? `${/^UN-/i.test(j.so_no) ? 'Unordered' : 'SO'} ${j.so_no}` : '(no number)'

/** What the Prepress FMS has for each typed job number (GET /api/fms-tools/match). */
type FmsMatch = {
  code: string
  tools: { id: string; job_no: string; job_name: string | null; client: string | null; from_create_po: boolean; other_pos: string[] }[]
}

/**
 * Under the Job number box: for each job typed, whether the Prepress FMS has
 * it needing this tool. Such jobs show Ordered in the FMS once the PO is
 * saved, and Received with it; a job already on another PO keeps that PO.
 */
export function FmsJobsCheck({ toolType, plant, date, codes, orderId }: {
  toolType: string; plant: string; date: string; codes: string[]; orderId?: string
}) {
  const key = codes.join(',')
  const [asked, setAsked] = useState(key)
  useEffect(() => {
    const t = setTimeout(() => setAsked(key), 400)
    return () => clearTimeout(t)
  }, [key])
  const match = useQuery({
    queryKey: ['fms-match', toolType, plant, date, asked, orderId ?? ''],
    enabled: asked.length > 0,
    queryFn: () => get<FmsMatch[]>(`/api/fms-tools/match?tool_type=${toolType}&plant=${encodeURIComponent(plant)}&date=${date}&jobs=${encodeURIComponent(asked)}${orderId ? `&order=${orderId}` : ''}`),
  })
  const label = (TOOL_LABEL[toolType] ?? toolType).toLowerCase()
  const rows = (match.data ?? []).filter((m) => codes.includes(m.code))
  if (!rows.length || (codes.length < 2 && !rows.some((m) => m.tools.length))) return null
  return (
    <ul className="mt-1 space-y-0.5 text-xs">
      {rows.map((m) => {
        const free = m.tools.filter((t) => !t.other_pos.length)
        const taken = [...new Set(m.tools.flatMap((t) => t.other_pos))]
        return (
          <li key={m.code}>
            <span className="font-semibold">{m.code}</span>
            {!m.tools.length && <span className="text-slate-500">: not in the Prepress FMS as needing a {label}</span>}
            {free.length > 0 && <span className="text-emerald-700">: the Prepress FMS will show the {label} Ordered with this PO</span>}
            {taken.length > 0 && !free.length && <span className="text-amber-700">: already on PO {taken.join(', ')} in the Prepress FMS, so it stays with that PO</span>}
          </li>
        )
      })}
    </ul>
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

import { useQuery } from '@tanstack/react-query'
import { get } from '../../api'

type Entry = { id: string; time: string; user_name: string; entity: string; entity_id: string; action: string }

export default function AuditPage() {
  const log = useQuery({ queryKey: ['audit'], queryFn: () => get<Entry[]>('/api/audit?limit=300') })
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Audit log</h1>
      <div className="card">
        <table className="tbl">
          <thead><tr><th>When</th><th>Who</th><th>What</th><th>Action</th><th>Record</th></tr></thead>
          <tbody>
            {log.data?.map((a) => (
              <tr key={a.id}>
                <td>{new Date(a.time).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata' })}</td>
                <td>{a.user_name}</td>
                <td>{a.entity}</td>
                <td>{a.action}</td>
                <td className="font-mono text-xs text-slate-500">{a.entity_id}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

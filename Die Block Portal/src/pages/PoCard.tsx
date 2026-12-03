import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { get, post, href } from '../api'
import { useAuth } from '../auth'

type Version = { version: number; file_id: string; generated_at: string; generated_by_name: string | null; reason: string }
type Email = { to: string; subject: string; body: string }

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** PO versions, downloads, regenerate and the email text to paste into the mail. */
export default function PoCard({ order }: { order: any }) {
  const { can } = useAuth()
  const qc = useQueryClient()
  const versions: Version[] = order.files?.po_versions ?? []
  const latest = versions[versions.length - 1]
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [email, setEmail] = useState<Email | null>(null)
  const [copied, setCopied] = useState('')
  const base = `/api/orders/${order.id}/po`

  async function regenerate() {
    setBusy(true)
    setError('')
    try {
      await post(base)
      qc.invalidateQueries({ queryKey: ['order', order.id] })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function showEmail() {
    if (email) return setEmail(null)
    setEmail(await get<Email>(`/api/orders/${order.id}/email`))
  }

  async function copy(what: string, text: string) {
    await navigator.clipboard.writeText(text)
    setCopied(what)
    setTimeout(() => setCopied(''), 1500)
  }

  if (!latest && order.legacy) return null
  return (
    <div className="card space-y-2">
      <h2 className="font-semibold">PO</h2>
      {!latest && <p className="text-sm text-slate-500">No PO yet.</p>}
      {latest && (
        <div className="flex flex-wrap gap-2">
          <a className="btn-primary" href={href(`${base}?inline=false`)}>Download PO</a>
          {order.files?.main_pdf && <a className="btn-ghost" href={href(`${base}/bundle.zip`)}>PO + PDF (zip)</a>}
          <a className="btn-ghost" href={href(`${base}?inline=true`)} target="_blank" rel="noreferrer">View</a>
          <button className="btn-ghost" onClick={showEmail}>{email ? 'Hide email text' : 'Email text'}</button>
        </div>
      )}
      {email && (
        <div className="space-y-1 rounded border bg-slate-50 p-2 text-xs">
          {email.to && <div><span className="text-slate-500">To:</span> {email.to}</div>}
          <div className="flex items-start gap-2">
            <div className="flex-1"><span className="text-slate-500">Subject:</span> {email.subject}</div>
            <button className="text-brand-600 hover:underline" onClick={() => copy('subject', email.subject)}>
              {copied === 'subject' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <div className="flex items-start gap-2">
            <pre className="flex-1 whitespace-pre-wrap font-sans">{email.body}</pre>
            <button className="text-brand-600 hover:underline" onClick={() => copy('body', email.body)}>
              {copied === 'body' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="text-slate-500">Attach the PO and the PDF (the zip holds both).</p>
        </div>
      )}
      {versions.length > 0 && (
        <table className="tbl text-xs"><tbody>
          {[...versions].reverse().map((v) => (
            <tr key={v.version}>
              <td className="whitespace-nowrap">Version {v.version}</td>
              <td className="whitespace-nowrap">{when(v.generated_at)}</td>
              <td>{v.generated_by_name} · {v.reason}</td>
              <td><a className="text-brand-600 hover:underline" href={href(`${base}?version=${v.version}&inline=true`)} target="_blank" rel="noreferrer">open</a></td>
            </tr>
          ))}
        </tbody></table>
      )}
      {!order.cancelled && can('prepress') && (
        <button className="btn-ghost" disabled={busy} onClick={regenerate}>{busy ? 'Making PO…' : latest ? 'Regenerate PO' : 'Make PO'}</button>
      )}
      {latest && <p className="text-xs text-slate-500">A new version is made by itself when an edit changes what the PO shows.</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  )
}
